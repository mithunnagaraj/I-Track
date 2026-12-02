import path from 'node:path'
import { promises as fs } from 'node:fs'
import { app, globalShortcut, ipcMain, screen, systemPreferences } from 'electron'
import { MouseController } from './mouse/MouseController'
import { createMainWindow } from './window'
import {
  CALIBRATION_CHANNELS,
  MOUSE_CHANNELS,
  PAUSE_CHANNELS,
  PROFILES_CHANNELS,
  SETTINGS_CHANNELS,
  SYSTEM_CHANNELS,
  UPDATER_CHANNELS
} from '../shared/ipc-channels'
import type {
  AppSettings,
  CalibrationPayload,
  CalibrationProfilePayload,
  UpdateInfo
} from '../shared/ipc'
import { DEFAULT_SETTINGS } from '../shared/constants'
import {
  ButtonHoldTracker,
  RateLimiter,
  validateButton,
  validateMove,
  sanitizeSettings,
  validateScreenIndex,
  validateSettingEntry
} from './ipcValidation'

const PAUSE_ACCELERATOR = 'CommandOrControl+Shift+P'
let paused = false
let hotkeyRegistered = false
const heldButtons = new ButtonHoldTracker()
const moveLimiter = new RateLimiter(8) // ~120 Hz max
const clickLimiter = new RateLimiter(250) // max 4 clicks/s (dwell defense in depth)
const doubleClickLimiter = new RateLimiter(500)
const downUpLimiter = new RateLimiter(20)

let mainWindow: ReturnType<typeof createMainWindow> | null = null
const mouseController = new MouseController()

let cachedSettings: AppSettings | null = null
const releaseHeldButtons = (): void => {
  for (const b of heldButtons.drain()) {
    try {
      mouseController.mouseUp(b)
    } catch {
      // best effort
    }
  }
}

const setPaused = (value: boolean): void => {
  paused = value
  if (paused) releaseHeldButtons()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(PAUSE_CHANNELS.CHANGED, paused)
  }
}

let calibrationData: CalibrationPayload | null = null
let profilesData: CalibrationProfilePayload[] | null = null

// Auto-update is not configured (no signed release feed). Report that honestly.
const UPDATES_UNCONFIGURED: UpdateInfo = {
  state: 'unconfigured',
  version: '0.1.0',
  releaseNotes: 'Automatic updates are not configured for this build.'
}
let updateInfo: UpdateInfo = UPDATES_UNCONFIGURED

const settingsFilePath = (): string => path.join(app.getPath('userData'), 'settings.json')
const calibrationFilePath = (): string => path.join(app.getPath('userData'), 'calibration.json')
const profilesFilePath = (): string => path.join(app.getPath('userData'), 'profiles.json')

const loadSettingsFromDisk = async (): Promise<AppSettings | null> => {
  try {
    const raw = await fs.readFile(settingsFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    if (parsed && typeof parsed === 'object') {
      return sanitizeSettings(parsed)
    }
    return null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const saveSettingsToDisk = async (payload: AppSettings): Promise<void> => {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(settingsFilePath(), JSON.stringify(payload, null, 2), 'utf-8')
}

const loadCalibrationFromDisk = async (): Promise<CalibrationPayload | null> => {
  try {
    const raw = await fs.readFile(calibrationFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as CalibrationPayload
    if (
      Array.isArray(parsed.h) &&
      typeof parsed.createdAt === 'number' &&
      typeof parsed.accuracy === 'number'
    ) {
      return parsed
    }
    return null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const saveCalibrationToDisk = async (payload: CalibrationPayload): Promise<void> => {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(calibrationFilePath(), JSON.stringify(payload), 'utf-8')
}

const loadProfilesFromDisk = async (): Promise<CalibrationProfilePayload[] | null> => {
  try {
    const raw = await fs.readFile(profilesFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as CalibrationProfilePayload[]
    if (Array.isArray(parsed)) {
      return parsed
    }
    return null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const saveProfilesToDisk = async (payload: CalibrationProfilePayload[]): Promise<void> => {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(profilesFilePath(), JSON.stringify(payload, null, 2), 'utf-8')
}

const broadcastUpdateStatus = (status: UpdateInfo): void => {
  updateInfo = status
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(UPDATER_CHANNELS.STATUS_CHANGED, status)
  }
}

const getRendererEntry = (): { kind: 'url' | 'file'; value: string } => {
  if (!app.isPackaged) {
    return { kind: 'url', value: process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173' }
  }
  return { kind: 'file', value: path.join(__dirname, '../../renderer/index.html') }
}

const registerIpcHandlers = (): void => {
  ipcMain.handle(MOUSE_CHANNELS.MOVE, (_event, x: unknown, y: unknown, screenIndex?: unknown) => {
    const v = validateMove(x, y, screenIndex, screen.getAllDisplays().length)
    if (!v.ok) throw new Error(v.error)
    if (paused || !moveLimiter.allow()) return
    mouseController.moveTo(v.value.x, v.value.y, v.value.screenIndex)
  })
  ipcMain.handle(MOUSE_CHANNELS.CLICK, (_event, button: unknown) => {
    const b = validateButton(button)
    if (!b.ok) throw new Error(b.error)
    if (paused || !clickLimiter.allow()) return
    mouseController.click(b.value)
  })
  ipcMain.handle(MOUSE_CHANNELS.DOUBLE_CLICK, (_event, button?: unknown) => {
    const b = validateButton(button, 'left')
    if (!b.ok) throw new Error(b.error)
    if (paused || !doubleClickLimiter.allow()) return
    mouseController.doubleClick(b.value)
  })
  ipcMain.handle(MOUSE_CHANNELS.MOUSE_DOWN, (_event, button?: unknown) => {
    const b = validateButton(button, 'left')
    if (!b.ok) throw new Error(b.error)
    if (paused || !downUpLimiter.allow()) return
    heldButtons.down(b.value)
    mouseController.mouseDown(b.value)
  })
  ipcMain.handle(MOUSE_CHANNELS.MOUSE_UP, (_event, button?: unknown) => {
    const b = validateButton(button, 'left')
    if (!b.ok) throw new Error(b.error)
    // Only releases buttons we pressed; not blocked by pause or the rate limiter.
    if (!heldButtons.isHeld(b.value)) return
    heldButtons.up(b.value)
    mouseController.mouseUp(b.value)
  })
  ipcMain.handle(PAUSE_CHANNELS.GET, () => ({ paused, hotkeyRegistered }))
  ipcMain.handle(MOUSE_CHANNELS.GET_SCREEN_SIZE, (_event, screenIndex?: unknown) => {
    const idx = validateScreenIndex(screenIndex, screen.getAllDisplays().length)
    if (!idx.ok) throw new Error(idx.error)
    return mouseController.getScreenSize(idx.value)
  })
  ipcMain.handle(MOUSE_CHANNELS.GET_DISPLAYS, () => mouseController.getDisplays())

  // Settings
  ipcMain.handle(SETTINGS_CHANNELS.LOAD_ALL, async () => {
    if (cachedSettings) return cachedSettings
    cachedSettings = await loadSettingsFromDisk()
    return cachedSettings ?? DEFAULT_SETTINGS
  })
  ipcMain.handle(SETTINGS_CHANNELS.SAVE_ALL, async (_event, settings: unknown) => {
    if (!cachedSettings) {
      cachedSettings = (await loadSettingsFromDisk()) ?? { ...DEFAULT_SETTINGS }
    }
    cachedSettings = sanitizeSettings(settings, cachedSettings)
    await saveSettingsToDisk(cachedSettings)
  })
  ipcMain.handle(SETTINGS_CHANNELS.GET, async (_event, key: string) => {
    if (!cachedSettings) {
      cachedSettings = (await loadSettingsFromDisk()) ?? DEFAULT_SETTINGS
    }
    return key in cachedSettings ? (cachedSettings as unknown as Record<string, unknown>)[key] : null
  })
  ipcMain.handle(SETTINGS_CHANNELS.SET, async (_event, key: unknown, value: unknown) => {
    const entry = validateSettingEntry(key, value)
    if (!entry.ok) throw new Error(entry.error)
    if (!cachedSettings) {
      cachedSettings = (await loadSettingsFromDisk()) ?? DEFAULT_SETTINGS
    }
    cachedSettings = { ...cachedSettings, [entry.value.key]: entry.value.value }
    await saveSettingsToDisk(cachedSettings)
  })
  ipcMain.handle(SETTINGS_CHANNELS.RESET, async () => {
    cachedSettings = { ...DEFAULT_SETTINGS }
    await saveSettingsToDisk(cachedSettings)
  })

  // Calibration
  ipcMain.handle(CALIBRATION_CHANNELS.SAVE, async (_event, data: CalibrationPayload) => {
    calibrationData = data
    await saveCalibrationToDisk(data)
  })
  ipcMain.handle(CALIBRATION_CHANNELS.LOAD, async () => {
    if (calibrationData) return calibrationData
    calibrationData = await loadCalibrationFromDisk()
    return calibrationData
  })
  ipcMain.handle(CALIBRATION_CHANNELS.DELETE, async () => {
    calibrationData = null
    try {
      await fs.unlink(calibrationFilePath())
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  })
  ipcMain.handle(CALIBRATION_CHANNELS.GET_ACCURACY, () => {
    if (!calibrationData) return null
    return calibrationData.accuracy
  })

  // Profiles
  ipcMain.handle(PROFILES_CHANNELS.LOAD_ALL, async () => {
    if (profilesData) return profilesData
    profilesData = await loadProfilesFromDisk()
    return profilesData
  })
  ipcMain.handle(PROFILES_CHANNELS.SAVE_ALL, async (_event, profiles: CalibrationProfilePayload[]) => {
    profilesData = profiles
    await saveProfilesToDisk(profiles)
  })

  // System & Accessibility
  ipcMain.handle(SYSTEM_CHANNELS.CHECK_ACCESSIBILITY, () => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.isTrustedAccessibilityClient(false)
  })
  ipcMain.handle(SYSTEM_CHANNELS.REQUEST_ACCESSIBILITY, () => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.isTrustedAccessibilityClient(true)
  })

  // Updater
  ipcMain.handle(UPDATER_CHANNELS.GET_STATUS, () => updateInfo)
  ipcMain.handle(UPDATER_CHANNELS.CHECK, () => {
    broadcastUpdateStatus(UPDATES_UNCONFIGURED)
    return UPDATES_UNCONFIGURED
  })
  ipcMain.handle(UPDATER_CHANNELS.DOWNLOAD, () => {
    broadcastUpdateStatus(UPDATES_UNCONFIGURED)
  })
  ipcMain.handle(UPDATER_CHANNELS.INSTALL, () => {
    // No update can have been downloaded; do not relaunch.
    broadcastUpdateStatus(UPDATES_UNCONFIGURED)
  })
}

const createWindow = async (): Promise<void> => {
  mainWindow = createMainWindow()
  mainWindow.on('blur', releaseHeldButtons)
  mainWindow.on('closed', () => {
    releaseHeldButtons()
    mainWindow = null
  })
  const entry = getRendererEntry()
  if (entry.kind === 'url') {
    await mainWindow.loadURL(entry.value)
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    await mainWindow.loadFile(entry.value)
  }
}

app.whenReady().then(async () => {
  registerIpcHandlers()
  hotkeyRegistered = globalShortcut.register(PAUSE_ACCELERATOR, () => setPaused(!paused))
  if (!hotkeyRegistered) {
    console.warn(`Could not register pause hotkey ${PAUSE_ACCELERATOR}`)
  }
  await createWindow()

  app.on('activate', async () => {
    if (mainWindow === null) {
      await createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', releaseHeldButtons)
app.on('will-quit', () => {
  releaseHeldButtons()
  globalShortcut.unregisterAll()
})

import type { AppSettings, MouseButton } from '../shared/ipc'
import { DEFAULT_SETTINGS } from '../shared/constants'

export const MAX_COORDINATE = 100_000
const BUTTONS: readonly MouseButton[] = ['left', 'right', 'middle']

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string }

export const validateButton = (value: unknown, fallback?: MouseButton): Validated<MouseButton> => {
  if (value === undefined && fallback) return { ok: true, value: fallback }
  if (typeof value === 'string' && (BUTTONS as readonly string[]).includes(value)) {
    return { ok: true, value: value as MouseButton }
  }
  return { ok: false, error: 'invalid mouse button' }
}

export const validateScreenIndex = (value: unknown, displayCount: number): Validated<number> => {
  const v = value === undefined ? 0 : value
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= Math.max(1, displayCount)) {
    return { ok: false, error: 'invalid screenIndex' }
  }
  return { ok: true, value: v }
}

/** Coordinates are display-relative pixels; clamped to 0..MAX_COORDINATE (the controller clamps to the display). */
export const validateMove = (
  x: unknown,
  y: unknown,
  screenIndex: unknown,
  displayCount: number
): Validated<{ x: number; y: number; screenIndex: number }> => {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'x and y must be finite numbers' }
  }
  const idx = validateScreenIndex(screenIndex, displayCount)
  if (!idx.ok) return idx
  const clamp = (n: number): number => Math.min(MAX_COORDINATE, Math.max(0, n))
  return { ok: true, value: { x: clamp(x), y: clamp(y), screenIndex: idx.value } }
}

const NUMBER_RANGES: Record<string, readonly [number, number]> = {
  mouseSmoothing: [0, 1],
  minConfidence: [0, 1],
  calibrationRecency: [0, 365],
  screenIndex: [0, 64],
  mouseSpeed: [0.05, 10],
  gazeGainX: [0, 20],
  gazeGainY: [0, 20],
  offsetX: [-2, 2],
  offsetY: [-2, 2],
  baselineX: [0, 1],
  baselineY: [0, 1],
  headGainX: [0, 20],
  headGainY: [0, 20],
  dwellTimeMs: [300, 5000],
  dwellRadius: [0.005, 0.2]
}

/** Validates a settings key/value against DEFAULT_SETTINGS (key must exist, type must match, numbers finite). */
export const validateSettingEntry = (
  key: unknown,
  value: unknown,
  defaults: AppSettings = DEFAULT_SETTINGS
): Validated<{ key: keyof AppSettings; value: unknown }> => {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(defaults, key)) {
    return { ok: false, error: 'unknown setting key' }
  }
  const def = (defaults as unknown as Record<string, unknown>)[key]
  if (typeof value !== typeof def) return { ok: false, error: 'setting type mismatch' }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { ok: false, error: 'setting must be finite' }
  }
  const range = NUMBER_RANGES[key]
  if (range && typeof value === 'number' && (value < range[0] || value > range[1])) {
    return { ok: false, error: 'setting out of range' }
  }
  if (key === 'targetFps' && value !== 15 && value !== 30 && value !== 60) {
    return { ok: false, error: 'invalid targetFps' }
  }
  if (key === 'calibrationMode' && value !== '5-point' && value !== '9-point') {
    return { ok: false, error: 'invalid calibrationMode' }
  }
  if (key === 'screenIndex' && !Number.isInteger(value)) {
    return { ok: false, error: 'invalid screenIndex' }
  }
  return { ok: true, value: { key: key as keyof AppSettings, value } }
}

/** Builds a full settings object from untrusted input: known keys only, invalid entries keep `base`. */
export const sanitizeSettings = (
  raw: unknown,
  base: AppSettings = DEFAULT_SETTINGS
): AppSettings => {
  const out: AppSettings = { ...base }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const rec = raw as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!Object.prototype.hasOwnProperty.call(rec, key)) continue
    const r = validateSettingEntry(key, rec[key])
    if (r.ok) (out as unknown as Record<string, unknown>)[key] = r.value.value
  }
  return out
}

/** Minimum-interval limiter. `now` is injectable for tests. */
export class RateLimiter {
  private last = -Infinity
  constructor(private readonly minIntervalMs: number) {}
  allow(now: number = Date.now()): boolean {
    if (now - this.last < this.minIntervalMs) return false
    this.last = now
    return true
  }
}

/** Tracks held buttons so they can be released on blur/quit/pause. */
export class ButtonHoldTracker {
  private held = new Set<MouseButton>()
  down(b: MouseButton): void {
    this.held.add(b)
  }
  isHeld(b: MouseButton): boolean {
    return this.held.has(b)
  }
  up(b: MouseButton): void {
    this.held.delete(b)
  }
  drain(): MouseButton[] {
    const out = [...this.held]
    this.held.clear()
    return out
  }
}

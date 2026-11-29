import type {
  AccuracyTestResult,
  CalibrationGridMode,
  CalibrationMatrix,
  CalibrationPoint,
  CalibrationProfile,
  VerificationTarget
} from '../types/calibration'
import {
  addImplicitSample,
  fitGazeCalibration,
  leaveOneOutError,
  predict as predictGaze,
  solveLinear,
  trainingError,
  type GazeFit,
  type HeadWeights
} from '../utils/gazeCalibration'
import { ipcService } from './ipcService'
import { storageService } from './storageService'

const STORAGE_KEY = 'i-track.calibration'
const PROFILES_STORAGE_KEY = 'i-track.profiles'

interface Point {
  x: number
  y: number
}

export const CALIBRATION_TARGETS_5POINT: Point[] = [
  { x: 0.15, y: 0.15 },
  { x: 0.85, y: 0.15 },
  { x: 0.5, y: 0.5 },
  { x: 0.15, y: 0.85 },
  { x: 0.85, y: 0.85 }
]

export const TARGET_NAMES_5POINT = [
  '1. Top-Left',
  '2. Top-Right',
  '3. Center Screen',
  '4. Bottom-Left',
  '5. Bottom-Right'
]

export const CALIBRATION_TARGETS_9POINT: Point[] = [
  { x: 0.15, y: 0.15 },
  { x: 0.5, y: 0.15 },
  { x: 0.85, y: 0.15 },
  { x: 0.15, y: 0.5 },
  { x: 0.5, y: 0.5 },
  { x: 0.85, y: 0.5 },
  { x: 0.15, y: 0.85 },
  { x: 0.5, y: 0.85 },
  { x: 0.85, y: 0.85 }
]

export const TARGET_NAMES_9POINT = [
  '1. Top-Left',
  '2. Top-Center',
  '3. Top-Right',
  '4. Middle-Left',
  '5. Center Screen',
  '6. Middle-Right',
  '7. Bottom-Left',
  '8. Bottom-Center',
  '9. Bottom-Right'
]

export const VERIFICATION_TARGETS: Point[] = [
  { x: 0.25, y: 0.25 },
  { x: 0.75, y: 0.25 },
  { x: 0.5, y: 0.5 },
  { x: 0.25, y: 0.75 },
  { x: 0.75, y: 0.75 }
]

export const VERIFICATION_TARGET_NAMES = [
  'Test Target 1 (Upper Left)',
  'Test Target 2 (Upper Right)',
  'Test Target 3 (Center)',
  'Test Target 4 (Lower Left)',
  'Test Target 5 (Lower Right)'
]

export const CALIBRATION_TARGETS = CALIBRATION_TARGETS_5POINT

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

const solve3x3 = (a: number[][], b: number[]): number[] => solveLinear(a, b) ?? [0, 0, 0.5]

/**
 * Legacy eye-only affine solver with ridge regularization.
 * Still computed for every calibration so the `h` field stays valid for older builds.
 */
const computeRobustAffineMatrix = (points: CalibrationPoint[]): number[][] => {
  if (points.length < 3) {
    return [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ]
  }

  const lambda = 0.001
  const mTm = [
    [lambda, 0, 0],
    [0, lambda, 0],
    [0, 0, lambda]
  ]
  const mTsX = [0, 0, 0]
  const mTsY = [0, 0, 0]

  for (const pt of points) {
    const row = [pt.gazeX, pt.gazeY, 1]
    for (let i = 0; i < 3; i += 1) {
      for (let j = 0; j < 3; j += 1) mTm[i][j] += row[i] * row[j]
      mTsX[i] += row[i] * pt.screenX
      mTsY[i] += row[i] * pt.screenY
    }
  }

  const coeffX = solve3x3(mTm, mTsX)
  const coeffY = solve3x3(mTm, mTsY)

  return [
    [coeffX[0], coeffX[1], coeffX[2]],
    [coeffY[0], coeffY[1], coeffY[2]],
    [0, 0, 1]
  ]
}

const applyHomography = (x: number, y: number, h: number[][]): { x: number; y: number } => {
  if (!h || h.length < 3 || !h[0] || !h[1] || !h[2]) return { x, y }
  const nx = h[0][0] * x + h[0][1] * y + h[0][2]
  const ny = h[1][0] * x + h[1][1] * y + h[1][2]
  const w = h[2][0] * x + h[2][1] * y + h[2][2]
  if (Math.abs(w) < 1e-6 || !Number.isFinite(nx) || !Number.isFinite(ny)) {
    return { x, y }
  }
  return { x: nx / w, y: ny / w }
}

const isFiniteArray = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every((v) => Number.isFinite(v))

/** Returns the v2 fit stored in a matrix, or null if absent/malformed (-> legacy path). */
const toFit = (matrix: CalibrationMatrix): GazeFit | null => {
  if (matrix.version !== 2 || !matrix.model || !matrix.norm) return null
  const size = matrix.model === 'quadratic' ? 6 : matrix.model === 'affine' ? 3 : 0
  if (!size || !isFiniteArray(matrix.coeffX, size) || !isFiniteArray(matrix.coeffY, size)) return null
  const { meanU, meanV, stdU, stdV } = matrix.norm
  if (![meanU, meanV, stdU, stdV].every(Number.isFinite) || stdU <= 0 || stdV <= 0) return null
  return {
    model: matrix.model,
    coeffX: matrix.coeffX,
    coeffY: matrix.coeffY,
    headWeightX: Number.isFinite(matrix.headWeightX) ? (matrix.headWeightX as number) : 0,
    headWeightY: Number.isFinite(matrix.headWeightY) ? (matrix.headWeightY as number) : 0,
    norm: matrix.norm
  }
}

const errorToAccuracy = (meanError: number): number => clamp01(1 - meanError) * 100

const buildMatrix = (
  points: CalibrationPoint[],
  gridMode: CalibrationGridMode,
  headWeights: HeadWeights,
  createdAt = Date.now()
): CalibrationMatrix => {
  const h = computeRobustAffineMatrix(points.filter((p) => !p.implicit))
  const fit = fitGazeCalibration(points, headWeights)
  if (!fit) {
    // Not enough / degenerate data: legacy-only matrix, scored on its training points.
    const meanError =
      points.length === 0
        ? 1
        : points.reduce((sum, p) => {
            const e = applyHomography(p.gazeX, p.gazeY, h)
            return sum + Math.hypot(clamp01(e.x) - p.screenX, clamp01(e.y) - p.screenY)
          }, 0) / points.length
    return { h, createdAt, accuracy: errorToAccuracy(meanError), gridMode }
  }
  const looError = leaveOneOutError(points, headWeights, fit.model)
  // LOO is the honest score; training error only when there are too few points to hold one out.
  const scoreError = looError ?? trainingError(fit, points)
  return {
    h,
    createdAt,
    accuracy: errorToAccuracy(scoreError),
    gridMode,
    version: 2,
    model: fit.model,
    coeffX: fit.coeffX,
    coeffY: fit.coeffY,
    headWeightX: fit.headWeightX,
    headWeightY: fit.headWeightY,
    norm: fit.norm,
    looError,
    samples: points
  }
}

export const calibrationService = {
  getTargets(mode: CalibrationGridMode = '5-point'): Point[] {
    return mode === '9-point' ? CALIBRATION_TARGETS_9POINT : CALIBRATION_TARGETS_5POINT
  },
  getTargetNames(mode: CalibrationGridMode = '5-point'): string[] {
    return mode === '9-point' ? TARGET_NAMES_9POINT : TARGET_NAMES_5POINT
  },
  startCalibration(): CalibrationPoint[] {
    return []
  },
  finishCalibration(
    points: CalibrationPoint[],
    gridMode: CalibrationGridMode = '5-point',
    headWeights: HeadWeights = { x: 0, y: 0 }
  ): CalibrationMatrix {
    return buildMatrix(points, gridMode, headWeights)
  },
  /**
   * Map an eye-tracker sample to screen space. Uses the v2 head-compensated model when present,
   * otherwise the legacy eye-only affine `h` matrix (yaw/pitch ignored).
   */
  applyCalibration(
    raw: { x: number; y: number; yaw?: number; pitch?: number },
    matrix: CalibrationMatrix | null
  ): { x: number; y: number } {
    if (matrix === null) return { x: raw.x, y: raw.y }
    const fit = toFit(matrix)
    if (fit) return predictGaze(fit, raw)
    if (!matrix.h) return { x: raw.x, y: raw.y }
    const transformed = applyHomography(raw.x, raw.y, matrix.h)
    return {
      x: clamp01(Number.isFinite(transformed.x) ? transformed.x : raw.x),
      y: clamp01(Number.isFinite(transformed.y) ? transformed.y : raw.y)
    }
  },
  /**
   * Add a ground-truth refinement sample and refit. Only v2 matrices with stored samples can be
   * refined; anything else is returned unchanged. Keeps the original head weights so the model's
   * input space doesn't shift under the user.
   */
  refineCalibration(matrix: CalibrationMatrix, sample: CalibrationPoint): CalibrationMatrix {
    if (!toFit(matrix) || !Array.isArray(matrix.samples) || matrix.samples.length === 0) return matrix
    const samples = addImplicitSample(matrix.samples, sample) as CalibrationPoint[]
    const next = buildMatrix(
      samples,
      matrix.gridMode ?? '5-point',
      { x: matrix.headWeightX ?? 0, y: matrix.headWeightY ?? 0 },
      matrix.createdAt
    )
    return next.version === 2 ? next : matrix
  },
  async saveCalibration(matrix: CalibrationMatrix): Promise<void> {
    storageService.set(STORAGE_KEY, matrix)
    await ipcService.saveCalibration(matrix)
  },
  async loadCalibration(): Promise<CalibrationMatrix | null> {
    const fromIpc = await ipcService.loadCalibration()
    if (fromIpc && Array.isArray(fromIpc.h)) {
      storageService.set(STORAGE_KEY, fromIpc)
      return fromIpc
    }
    return storageService.get<CalibrationMatrix>(STORAGE_KEY)
  },
  async deleteCalibration(): Promise<void> {
    storageService.remove(STORAGE_KEY)
    await ipcService.deleteCalibration()
  },

  // Multi-Profile Management
  async listProfiles(): Promise<CalibrationProfile[]> {
    const ipcProfiles = await ipcService.loadProfiles()
    if (ipcProfiles && Array.isArray(ipcProfiles) && ipcProfiles.length > 0) {
      storageService.set(PROFILES_STORAGE_KEY, ipcProfiles)
      return ipcProfiles
    }
    const local = storageService.get<CalibrationProfile[]>(PROFILES_STORAGE_KEY)
    if (local && Array.isArray(local) && local.length > 0) {
      return local
    }
    // If an existing calibration exists, seed the Default profile
    const existing = await this.loadCalibration()
    if (existing) {
      const defaultProfile: CalibrationProfile = {
        id: 'default',
        name: 'Default Profile',
        createdAt: existing.createdAt,
        updatedAt: existing.createdAt,
        gridMode: existing.gridMode ?? '5-point',
        matrix: existing,
        isDefault: true
      }
      const initial = [defaultProfile]
      storageService.set(PROFILES_STORAGE_KEY, initial)
      await ipcService.saveProfiles(initial)
      return initial
    }
    return []
  },

  async saveProfile(profile: CalibrationProfile): Promise<CalibrationProfile[]> {
    const profiles = await this.listProfiles()
    const index = profiles.findIndex((p) => p.id === profile.id)
    let updated: CalibrationProfile[]
    if (index >= 0) {
      updated = profiles.map((p) => (p.id === profile.id ? { ...profile, updatedAt: Date.now() } : p))
    } else {
      updated = [...profiles, { ...profile, createdAt: Date.now(), updatedAt: Date.now() }]
    }
    storageService.set(PROFILES_STORAGE_KEY, updated)
    await ipcService.saveProfiles(updated)
    return updated
  },

  async deleteProfile(id: string): Promise<CalibrationProfile[]> {
    const profiles = await this.listProfiles()
    const updated = profiles.filter((p) => p.id !== id)
    storageService.set(PROFILES_STORAGE_KEY, updated)
    await ipcService.saveProfiles(updated)
    return updated
  },

  // Accuracy Verification Test
  evaluateAccuracy(
    samples: Array<{ targetX: number; targetY: number; gazeX: number; gazeY: number }>,
    screenWidth = 1920,
    screenHeight = 1080
  ): AccuracyTestResult {
    if (samples.length === 0) {
      return {
        accuracyPercentage: 0,
        meanErrorDistance: 1,
        meanErrorPx: 1000,
        targets: [],
        testedAt: Date.now(),
        rating: 'poor'
      }
    }

    const targets: VerificationTarget[] = samples.map((s, idx) => {
      const errDist = Math.hypot(s.gazeX - s.targetX, s.gazeY - s.targetY)
      const dxPx = (s.gazeX - s.targetX) * screenWidth
      const dyPx = (s.gazeY - s.targetY) * screenHeight
      const errPx = Math.hypot(dxPx, dyPx)
      return {
        id: idx + 1,
        name: VERIFICATION_TARGET_NAMES[idx] ?? `Target ${idx + 1}`,
        targetX: s.targetX,
        targetY: s.targetY,
        measuredX: s.gazeX,
        measuredY: s.gazeY,
        errorDistance: errDist,
        errorPx: Math.round(errPx)
      }
    })

    const meanDist = targets.reduce((sum, t) => sum + t.errorDistance, 0) / targets.length
    const meanPx = targets.reduce((sum, t) => sum + (t.errorPx ?? 0), 0) / targets.length
    const accuracyPercentage = Math.round(clamp01(1 - meanDist * 2.5) * 100)

    let rating: AccuracyTestResult['rating'] = 'excellent'
    if (accuracyPercentage < 60) rating = 'poor'
    else if (accuracyPercentage < 75) rating = 'fair'
    else if (accuracyPercentage < 88) rating = 'good'

    return {
      accuracyPercentage,
      meanErrorDistance: Math.round(meanDist * 1000) / 1000,
      meanErrorPx: Math.round(meanPx),
      targets,
      testedAt: Date.now(),
      rating
    }
  }
}

export { computeRobustAffineMatrix as computeHomography, applyHomography }

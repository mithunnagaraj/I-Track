export type CalibrationGridMode = '5-point' | '9-point'

export interface CalibrationPoint {
  screenX: number
  screenY: number
  gazeX: number
  gazeY: number
  timestamp: number
  /** Head pose at capture (median over the capture window). Optional for legacy data. */
  yaw?: number
  pitch?: number
  /** True for refinement samples added after the initial calibration. */
  implicit?: boolean
}

export interface CalibrationNorm {
  meanU: number
  meanV: number
  stdU: number
  stdV: number
}

export interface CalibrationMatrix {
  /** Legacy affine matrix (eye-only). Kept so old calibrations/profiles still load and work. */
  h: number[][]
  createdAt: number
  accuracy: number
  gridMode?: CalibrationGridMode
  // v2: head-compensated polynomial model. All optional so legacy payloads stay valid.
  version?: 2
  model?: 'affine' | 'quadratic'
  coeffX?: number[]
  coeffY?: number[]
  headWeightX?: number
  headWeightY?: number
  norm?: CalibrationNorm
  /** Leave-one-out mean error (normalized screen units); null when too few points. */
  looError?: number | null
  /** Training samples, retained for refinement. */
  samples?: CalibrationPoint[]
}

export interface ScreenPoint {
  x: number
  y: number
}

export interface CalibrationProfile {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  gridMode: CalibrationGridMode
  matrix: CalibrationMatrix
  isDefault?: boolean
}

export interface VerificationTarget {
  id: number
  name: string
  targetX: number
  targetY: number
  measuredX: number
  measuredY: number
  errorDistance: number // 0-1 normalized distance
  errorPx?: number
}

export interface AccuracyTestResult {
  accuracyPercentage: number
  meanErrorDistance: number
  meanErrorPx?: number
  targets: VerificationTarget[]
  testedAt: number
  rating: 'excellent' | 'good' | 'fair' | 'poor'
}

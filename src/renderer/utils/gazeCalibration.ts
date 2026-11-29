/**
 * Pure gaze-calibration math (no React / Electron imports).
 *
 * Input space: head-compensated iris coordinates
 *   u = eyeRawX + headWeightX * yaw
 *   v = eyeRawY + headWeightY * pitch
 * This mirrors the additive eye + head fusion in EyeGazeEstimator
 * (x ∝ gazeGain·eye + headGain·yaw  ⇒  x ∝ eye + (headGain/gazeGain)·yaw).
 * Gaze-in-world = eye-in-head + head-in-world, so when the head turns right while
 * fixating a point, the iris moves left in the socket and the two terms cancel.
 */

export type GazeModel = 'affine' | 'quadratic'

export interface GazeSample {
  /** Target screen position, normalized 0..1 */
  screenX: number
  screenY: number
  /** Eye-only iris ratio */
  gazeX: number
  gazeY: number
  yaw?: number
  pitch?: number
  timestamp?: number
  /** True for samples added after the initial calibration (refinement). */
  implicit?: boolean
}

export interface HeadWeights {
  x: number
  y: number
}

export interface InputNorm {
  meanU: number
  meanV: number
  stdU: number
  stdV: number
}

export interface GazeFit {
  model: GazeModel
  coeffX: number[]
  coeffY: number[]
  headWeightX: number
  headWeightY: number
  norm: InputNorm
}

export const RIDGE_LAMBDA = 1e-3
export const MAX_IMPLICIT_SAMPLES = 40
const QUADRATIC_MIN_POINTS = 9
const AFFINE_MIN_POINTS = 3

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

/** head weight = headGain / gazeGain, guarded against zero/invalid gains. */
export const computeHeadWeights = (
  gazeGainX: number,
  gazeGainY: number,
  headGainX: number,
  headGainY: number
): HeadWeights => {
  const ratio = (head: number, gaze: number): number =>
    Number.isFinite(head) && Number.isFinite(gaze) && Math.abs(gaze) > 1e-3 ? head / gaze : 0
  return { x: ratio(headGainX, gazeGainX), y: ratio(headGainY, gazeGainY) }
}

export const compensate = (
  input: { x: number; y: number; yaw?: number; pitch?: number },
  headWeightX: number,
  headWeightY: number
): { u: number; v: number } => ({
  u: input.x + headWeightX * (input.yaw ?? 0),
  v: input.y + headWeightY * (input.pitch ?? 0)
})

/**
 * Solve A·x = b with Gaussian elimination and partial pivoting.
 * Returns null if the system is singular (or contains non-finite values).
 */
export const solveLinear = (a: number[][], b: number[]): number[] | null => {
  const n = b.length
  if (a.length !== n || a.some((row) => row.length !== n)) return null
  const aug = a.map((row, i) => [...row, b[i]])
  const scale = Math.max(1e-300, ...aug.flat().map((v) => Math.abs(v)))
  const eps = 1e-12 * scale

  for (let p = 0; p < n; p += 1) {
    let maxRow = p
    for (let r = p + 1; r < n; r += 1) {
      if (Math.abs(aug[r][p]) > Math.abs(aug[maxRow][p])) maxRow = r
    }
    if (!Number.isFinite(aug[maxRow][p]) || Math.abs(aug[maxRow][p]) < eps) return null
    ;[aug[p], aug[maxRow]] = [aug[maxRow], aug[p]]

    for (let r = p + 1; r < n; r += 1) {
      const factor = aug[r][p] / aug[p][p]
      if (factor === 0) continue
      for (let c = p; c <= n; c += 1) aug[r][c] -= factor * aug[p][c]
    }
  }

  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = aug[r][n]
    for (let c = r + 1; c < n; c += 1) sum -= aug[r][c] * x[c]
    x[r] = sum / aug[r][r]
  }
  return x.every(Number.isFinite) ? x : null
}

export const selectModel = (pointCount: number): GazeModel | null => {
  if (pointCount >= QUADRATIC_MIN_POINTS) return 'quadratic'
  if (pointCount >= AFFINE_MIN_POINTS) return 'affine'
  return null
}

const features = (model: GazeModel, nu: number, nv: number): number[] =>
  model === 'quadratic' ? [1, nu, nv, nu * nv, nu * nu, nv * nv] : [1, nu, nv]

const computeNorm = (uv: Array<{ u: number; v: number }>): InputNorm => {
  const n = uv.length
  const meanU = uv.reduce((s, p) => s + p.u, 0) / n
  const meanV = uv.reduce((s, p) => s + p.v, 0) / n
  const std = (vals: number[], mean: number): number => {
    const sd = Math.sqrt(vals.reduce((s, x) => s + (x - mean) ** 2, 0) / n)
    return sd > 1e-9 ? sd : 1
  }
  return {
    meanU,
    meanV,
    stdU: std(uv.map((p) => p.u), meanU),
    stdV: std(uv.map((p) => p.v), meanV)
  }
}

const ridgeSolve = (rows: number[][], targets: number[], lambda: number): number[] | null => {
  const k = rows[0].length
  const ata = Array.from({ length: k }, () => new Array<number>(k).fill(0))
  const atb = new Array<number>(k).fill(0)
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]
    for (let a = 0; a < k; a += 1) {
      atb[a] += r[a] * targets[i]
      for (let b = 0; b < k; b += 1) ata[a][b] += r[a] * r[b]
    }
  }
  // Bias (index 0) is not regularized.
  for (let d = 1; d < k; d += 1) ata[d][d] += lambda
  return solveLinear(ata, atb)
}

const fitWithModel = (
  samples: GazeSample[],
  model: GazeModel,
  headWeightX: number,
  headWeightY: number,
  lambda: number
): GazeFit | null => {
  const uv = samples.map((s) =>
    compensate({ x: s.gazeX, y: s.gazeY, yaw: s.yaw, pitch: s.pitch }, headWeightX, headWeightY)
  )
  if (uv.some((p) => !Number.isFinite(p.u) || !Number.isFinite(p.v))) return null
  const norm = computeNorm(uv)
  const rows = uv.map((p) => features(model, (p.u - norm.meanU) / norm.stdU, (p.v - norm.meanV) / norm.stdV))
  const coeffX = ridgeSolve(rows, samples.map((s) => s.screenX), lambda)
  const coeffY = ridgeSolve(rows, samples.map((s) => s.screenY), lambda)
  if (!coeffX || !coeffY) return null
  return { model, coeffX, coeffY, headWeightX, headWeightY, norm }
}

/**
 * Fit gaze -> screen. Quadratic for 9+ points, affine for 3-8; quadratic falls back to
 * affine if its system is singular. Returns null with <3 points or a singular affine system.
 */
export const fitGazeCalibration = (
  samples: GazeSample[],
  headWeights: HeadWeights = { x: 0, y: 0 },
  options?: { model?: GazeModel; lambda?: number }
): GazeFit | null => {
  const auto = selectModel(samples.length)
  if (!auto) return null
  const lambda = options?.lambda ?? RIDGE_LAMBDA
  let model: GazeModel = options?.model ?? auto
  if (model === 'quadratic' && samples.length < QUADRATIC_MIN_POINTS) model = 'affine'
  if (model === 'quadratic') {
    const quad = fitWithModel(samples, 'quadratic', headWeights.x, headWeights.y, lambda)
    if (quad) return quad
  }
  return fitWithModel(samples, 'affine', headWeights.x, headWeights.y, lambda)
}

export const predict = (
  fit: GazeFit,
  input: { x: number; y: number; yaw?: number; pitch?: number }
): { x: number; y: number } => {
  const { u, v } = compensate(input, fit.headWeightX, fit.headWeightY)
  const f = features(fit.model, (u - fit.norm.meanU) / fit.norm.stdU, (v - fit.norm.meanV) / fit.norm.stdV)
  const dot = (c: number[]): number => c.reduce((s, ci, i) => s + ci * (f[i] ?? 0), 0)
  const px = dot(fit.coeffX)
  const py = dot(fit.coeffY)
  return {
    x: clamp01(Number.isFinite(px) ? px : input.x),
    y: clamp01(Number.isFinite(py) ? py : input.y)
  }
}

/** Mean Euclidean training error in normalized screen units. */
export const trainingError = (fit: GazeFit, samples: GazeSample[]): number => {
  if (samples.length === 0) return 1
  const total = samples.reduce((sum, s) => {
    const p = predict(fit, { x: s.gazeX, y: s.gazeY, yaw: s.yaw, pitch: s.pitch })
    return sum + Math.hypot(p.x - s.screenX, p.y - s.screenY)
  }, 0)
  return total / samples.length
}

/**
 * Leave-one-out error: refit without each point (same model family) and score the held-out
 * point. Returns null when there are too few points to refit after removing one.
 */
export const leaveOneOutError = (
  samples: GazeSample[],
  headWeights: HeadWeights,
  model?: GazeModel
): number | null => {
  const n = samples.length
  const family = model ?? selectModel(n)
  if (!family) return null
  // Refit with the SAME model family so the score reflects the deployed model. Ridge keeps the
  // quadratic solvable on n-1 points as long as n-1 >= its 6 parameters.
  const params = family === 'quadratic' ? 6 : 3
  if (n - 1 < params) return null
  const holdoutModel: GazeModel = family

  let total = 0
  for (let i = 0; i < n; i += 1) {
    const train = samples.filter((_, j) => j !== i)
    const fit = fitWithModel(train, holdoutModel, headWeights.x, headWeights.y, RIDGE_LAMBDA)
    if (!fit) return null
    const s = samples[i]
    const p = predict(fit, { x: s.gazeX, y: s.gazeY, yaw: s.yaw, pitch: s.pitch })
    total += Math.hypot(p.x - s.screenX, p.y - s.screenY)
  }
  return total / n
}

/**
 * Append a refinement sample. Original calibration points are always kept (they anchor the
 * screen edges); only the newest MAX_IMPLICIT_SAMPLES implicit samples are retained.
 */
export const addImplicitSample = (
  samples: GazeSample[],
  sample: GazeSample,
  maxImplicit = MAX_IMPLICIT_SAMPLES
): GazeSample[] => {
  const anchors = samples.filter((s) => !s.implicit)
  const implicit = [...samples.filter((s) => s.implicit), { ...sample, implicit: true }]
  return [...anchors, ...implicit.slice(-maxImplicit)]
}

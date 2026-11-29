import { describe, expect, it } from 'vitest'
import {
  addImplicitSample,
  computeHeadWeights,
  fitGazeCalibration,
  leaveOneOutError,
  predict,
  selectModel,
  solveLinear,
  type GazeSample
} from '../gazeCalibration'
import { calibrationService } from '../../services/calibrationService'

const GRID_9 = calibrationService.getTargets('9-point')
const GRID_5 = calibrationService.getTargets('5-point')

// Defaults from DEFAULT_SETTINGS: headGain/gazeGain.
const WEIGHTS = computeHeadWeights(3.0, 2.3, 0.6, 1.6)

/** Deterministic PRNG so noisy tests are reproducible. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296 - 0.5
}

/**
 * Synthetic user: gaze-in-world is a mildly non-linear function of the screen target; the iris
 * ratio is gaze-in-world minus head rotation (eye counter-rotates when the head turns).
 */
const simulate = (
  sx: number,
  sy: number,
  yaw = 0,
  pitch = 0,
  noise = 0,
  rand: () => number = () => 0
): GazeSample => {
  const gx = 0.5 + 0.28 * (sx - 0.5) + 0.04 * (sx - 0.5) ** 2
  const gy = 0.55 + 0.18 * (sy - 0.5) + 0.03 * (sx - 0.5) * (sy - 0.5)
  return {
    screenX: sx,
    screenY: sy,
    gazeX: gx - WEIGHTS.x * yaw + noise * rand(),
    gazeY: gy - WEIGHTS.y * pitch + noise * rand(),
    yaw,
    pitch
  }
}

const meanError = (fit: NonNullable<ReturnType<typeof fitGazeCalibration>>, samples: GazeSample[]) =>
  samples.reduce((sum, s) => {
    const p = predict(fit, { x: s.gazeX, y: s.gazeY, yaw: s.yaw, pitch: s.pitch })
    return sum + Math.hypot(p.x - s.screenX, p.y - s.screenY)
  }, 0) / samples.length

describe('solveLinear', () => {
  it('solves a well-conditioned system (needs pivoting)', () => {
    const x = solveLinear(
      [
        [0, 2, 1],
        [1, 1, 1],
        [2, 1, 3]
      ],
      [7, 6, 13]
    )
    expect(x).not.toBeNull()
    expect(x![0]).toBeCloseTo(1, 10)
    expect(x![1]).toBeCloseTo(2, 10)
    expect(x![2]).toBeCloseTo(3, 10)
  })

  it('returns null for a singular system', () => {
    expect(
      solveLinear(
        [
          [1, 2, 3],
          [2, 4, 6],
          [1, 0, 1]
        ],
        [1, 2, 3]
      )
    ).toBeNull()
  })
})

describe('model selection', () => {
  it('uses affine below 9 points and quadratic at 9+', () => {
    expect(selectModel(2)).toBeNull()
    expect(selectModel(5)).toBe('affine')
    expect(selectModel(9)).toBe('quadratic')
    expect(fitGazeCalibration(GRID_5.map((t) => simulate(t.x, t.y)), WEIGHTS)?.model).toBe('affine')
    expect(fitGazeCalibration(GRID_9.map((t) => simulate(t.x, t.y)), WEIGHTS)?.model).toBe('quadratic')
  })

  it('returns null with too few points', () => {
    expect(fitGazeCalibration([simulate(0.2, 0.2), simulate(0.8, 0.8)], WEIGHTS)).toBeNull()
  })

  it('degrades a forced quadratic to affine with fewer than 9 points', () => {
    const five = GRID_5.map((t) => simulate(t.x, t.y))
    expect(fitGazeCalibration(five, WEIGHTS, { model: 'quadratic' })?.model).toBe('affine')
  })

  it('falls back to affine when quadratic terms are exactly collinear', () => {
    // Only two distinct u/v levels: normalized u^2 == v^2 == 1 == bias column -> singular.
    const twoLevel: GazeSample[] = []
    for (const x of [0.2, 0.8]) for (const y of [0.2, 0.8]) for (let k = 0; k < 3; k += 1) twoLevel.push(simulate(x, y))
    const fit = fitGazeCalibration(twoLevel, WEIGHTS, { lambda: 0 })
    expect(fit).not.toBeNull()
    expect(fit!.model).toBe('affine')
  })
})

describe('fit', () => {
  it('recovers a synthetic quadratic mapping (9 points)', () => {
    const train = GRID_9.map((t) => simulate(t.x, t.y))
    const fit = fitGazeCalibration(train, WEIGHTS)!
    const held = [
      [0.3, 0.3],
      [0.7, 0.4],
      [0.5, 0.75],
      [0.25, 0.6]
    ].map(([x, y]) => simulate(x, y))
    expect(meanError(fit, held)).toBeLessThan(0.01)
  })

  it('recovers an affine mapping (5 points) near the training targets', () => {
    const train = GRID_5.map((t) => simulate(t.x, t.y))
    const fit = fitGazeCalibration(train, WEIGHTS)!
    expect(meanError(fit, train)).toBeLessThan(0.02)
  })

  it('stores normalization so tiny iris ranges are well conditioned', () => {
    const fit = fitGazeCalibration(GRID_9.map((t) => simulate(t.x, t.y)), WEIGHTS)!
    expect(fit.norm.stdU).toBeGreaterThan(0)
    expect(fit.norm.stdU).toBeLessThan(0.2)
    expect(fit.norm.meanU).toBeCloseTo(0.5, 1)
  })

  it('predict clamps to 0..1', () => {
    const fit = fitGazeCalibration(GRID_9.map((t) => simulate(t.x, t.y)), WEIGHTS)!
    const p = predict(fit, { x: 5, y: -5 })
    expect(p.x).toBeGreaterThanOrEqual(0)
    expect(p.x).toBeLessThanOrEqual(1)
    expect(p.y).toBeGreaterThanOrEqual(0)
    expect(p.y).toBeLessThanOrEqual(1)
  })
})

describe('head compensation (key test)', () => {
  it('keeps error < 0.02 after head yaw/pitch, where an eye-only fit errs > 0.1', () => {
    // Calibrate with the head (nearly) still.
    const rand = rng(7)
    const train = GRID_9.map((t) => simulate(t.x, t.y, 0.02 * rand(), 0.02 * rand()))
    const compensated = fitGazeCalibration(train, WEIGHTS)!
    const eyeOnly = fitGazeCalibration(train, { x: 0, y: 0 })!

    // Then the user turns/tilts their head and looks at new targets.
    const yaw = 0.6
    const pitch = -0.3
    const test = [
      [0.3, 0.3],
      [0.5, 0.5],
      [0.7, 0.6],
      [0.4, 0.75]
    ].map(([x, y]) => simulate(x, y, yaw, pitch))

    expect(meanError(compensated, test)).toBeLessThan(0.02)
    expect(meanError(eyeOnly, test)).toBeGreaterThan(0.1)
  })
})

describe('leave-one-out error', () => {
  it('is low for clean data and higher for noisy data', () => {
    const clean = GRID_9.map((t) => simulate(t.x, t.y))
    const rand = rng(42)
    const noisy = GRID_9.map((t) => simulate(t.x, t.y, 0, 0, 0.02, rand))
    const cleanLoo = leaveOneOutError(clean, WEIGHTS)!
    const noisyLoo = leaveOneOutError(noisy, WEIGHTS)!
    expect(cleanLoo).toBeLessThan(0.02)
    expect(noisyLoo).toBeGreaterThan(cleanLoo * 2)
  })

  it('is null when there are too few points to hold one out', () => {
    expect(leaveOneOutError(GRID_5.slice(0, 3).map((t) => simulate(t.x, t.y)), WEIGHTS)).toBeNull()
  })
})

describe('addImplicitSample', () => {
  it('keeps calibration anchors and only the newest implicit samples', () => {
    let samples: GazeSample[] = GRID_9.map((t) => simulate(t.x, t.y))
    for (let i = 0; i < 50; i += 1) samples = addImplicitSample(samples, simulate(0.5, 0.5), 40)
    expect(samples.filter((s) => !s.implicit)).toHaveLength(9)
    expect(samples.filter((s) => s.implicit)).toHaveLength(40)
  })
})

describe('calibrationService', () => {
  it('saves new calibrations as v2 with LOO accuracy and keeps a legacy h matrix', () => {
    const points = GRID_9.map((t) => ({ ...simulate(t.x, t.y), timestamp: 0 }))
    const m = calibrationService.finishCalibration(points, '9-point', WEIGHTS)
    expect(m.version).toBe(2)
    expect(m.model).toBe('quadratic')
    expect(m.h).toHaveLength(3)
    expect(m.looError).not.toBeNull()
    expect(m.accuracy).toBeCloseTo((1 - (m.looError as number)) * 100, 6)
  })

  it('applies v2 with head pose and legacy matrices without it', () => {
    const points = GRID_9.map((t) => ({ ...simulate(t.x, t.y), timestamp: 0 }))
    const m = calibrationService.finishCalibration(points, '9-point', WEIGHTS)
    const s = simulate(0.4, 0.6, 0.5, 0.2)
    const p = calibrationService.applyCalibration({ x: s.gazeX, y: s.gazeY, yaw: s.yaw, pitch: s.pitch }, m)
    expect(Math.hypot(p.x - 0.4, p.y - 0.6)).toBeLessThan(0.02)

    const legacy = { h: m.h, createdAt: 0, accuracy: 90 }
    const q = calibrationService.applyCalibration({ x: 0.5, y: 0.55, yaw: 3, pitch: 3 }, legacy)
    const qNoHead = calibrationService.applyCalibration({ x: 0.5, y: 0.55 }, legacy)
    expect(q).toEqual(qNoHead)
  })

  it('falls back to legacy h if the v2 fields are malformed', () => {
    const legacyH = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ]
    const broken = { h: legacyH, createdAt: 0, accuracy: 0, version: 2 as const, model: 'quadratic' as const, coeffX: [1] }
    expect(calibrationService.applyCalibration({ x: 0.3, y: 0.4 }, broken)).toEqual({ x: 0.3, y: 0.4 })
  })

  it('refineCalibration adds an implicit sample and refits; legacy is unchanged', () => {
    const points = GRID_9.map((t) => ({ ...simulate(t.x, t.y), timestamp: 0 }))
    const m = calibrationService.finishCalibration(points, '9-point', WEIGHTS)
    const refined = calibrationService.refineCalibration(m, { ...simulate(0.3, 0.3), timestamp: 1 })
    expect(refined.samples).toHaveLength(10)
    expect(refined.version).toBe(2)
    const legacy = { h: m.h, createdAt: 0, accuracy: 90 }
    expect(calibrationService.refineCalibration(legacy, { ...simulate(0.3, 0.3), timestamp: 1 })).toBe(legacy)
  })
})

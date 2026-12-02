import { describe, expect, it } from 'vitest'
import { calibrationService } from '../calibrationService'

/** One target at screen centre with measured gaze offset horizontally by `offset` (normalised). */
const evalOffset = (offset: number, w = 1920, h = 1080) =>
  calibrationService.evaluateAccuracy(
    [{ targetX: 0.5, targetY: 0.5, gazeX: 0.5 + offset, gazeY: 0.5 }],
    w,
    h
  )

describe('calibrationService.evaluateAccuracy', () => {
  it('rates an empty sample set as poor with 0% accuracy', () => {
    const r = calibrationService.evaluateAccuracy([])
    expect(r.rating).toBe('poor')
    expect(r.accuracyPercentage).toBe(0)
    expect(r.targets).toHaveLength(0)
  })

  it('rates a perfect hit as excellent, 100%, 0 px', () => {
    const r = evalOffset(0)
    expect(r.accuracyPercentage).toBe(100)
    expect(r.rating).toBe('excellent')
    expect(r.meanErrorPx).toBe(0)
  })

  it.each([
    [0.04, 'excellent'],
    [0.08, 'good'],
    [0.14, 'fair'],
    [0.2, 'poor']
  ] as const)('offset %f of screen is rated %s', (offset, rating) => {
    expect(evalOffset(offset).rating).toBe(rating)
  })

  it('places rating boundaries at 88%, 75% and 60% accuracy', () => {
    expect(evalOffset(0.048).rating).toBe('excellent') // 88%
    expect(evalOffset(0.052).rating).toBe('good') // 87%
    expect(evalOffset(0.1).rating).toBe('good') // 75%
    expect(evalOffset(0.104).rating).toBe('fair') // 74%
    expect(evalOffset(0.16).rating).toBe('fair') // 60%
    expect(evalOffset(0.164).rating).toBe('poor') // 59%
  })

  it('clamps accuracy at 0% for very large errors', () => {
    const r = evalOffset(-0.5)
    expect(r.accuracyPercentage).toBe(0)
    expect(r.rating).toBe('poor')
  })

  it('reports pixel error using the given resolution', () => {
    expect(evalOffset(0.1, 1920, 1080).meanErrorPx).toBe(192)
    expect(evalOffset(0.1, 1000, 1080).meanErrorPx).toBe(100)
  })

  it('weights vertical error by screen height', () => {
    const r = calibrationService.evaluateAccuracy(
      [{ targetX: 0.5, targetY: 0.5, gazeX: 0.5, gazeY: 0.6 }],
      1920,
      1000
    )
    expect(r.meanErrorPx).toBe(100)
  })

  it('averages error across targets', () => {
    const r = calibrationService.evaluateAccuracy(
      [
        { targetX: 0.25, targetY: 0.25, gazeX: 0.25, gazeY: 0.25 },
        { targetX: 0.75, targetY: 0.75, gazeX: 0.85, gazeY: 0.75 }
      ],
      1000,
      1000
    )
    expect(r.targets).toHaveLength(2)
    expect(r.meanErrorPx).toBe(50)
  })
})

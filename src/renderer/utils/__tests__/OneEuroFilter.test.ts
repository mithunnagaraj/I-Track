import { describe, expect, it } from 'vitest'
import { OneEuroFilter, OneEuroFilter2D } from '../OneEuroFilter'

const STEP_MS = 33 // ~30 fps

const run = (f: OneEuroFilter, values: number[], startMs = 0): number[] =>
  values.map((v, i) => f.filter(v, startMs + i * STEP_MS))

describe('OneEuroFilter', () => {
  it('passes the first sample through unchanged', () => {
    expect(new OneEuroFilter().filter(0.42, 1000)).toBe(0.42)
  })

  it('converges to a constant input', () => {
    const f = new OneEuroFilter()
    f.filter(0, 0)
    const out = run(f, Array(200).fill(0.7), STEP_MS)
    expect(out[out.length - 1]).toBeCloseTo(0.7, 3)
  })

  it('tracks a step change, smoothed at first, settling at the new level without overshoot', () => {
    const f = new OneEuroFilter()
    run(f, Array(30).fill(0.2))
    const out = run(f, Array(150).fill(0.8), 30 * STEP_MS)
    expect(out[0]).toBeGreaterThan(0.2)
    expect(out[0]).toBeLessThan(0.8)
    expect(out[out.length - 1]).toBeCloseTo(0.8, 2)
    expect(Math.max(...out)).toBeLessThanOrEqual(0.8 + 1e-9)
    for (let i = 1; i < out.length; i += 1) expect(out[i]).toBeGreaterThanOrEqual(out[i - 1] - 1e-12)
  })

  it('reduces jitter around a fixation', () => {
    const f = new OneEuroFilter()
    const noisy = Array.from({ length: 100 }, (_, i) => 0.5 + (i % 2 === 0 ? 0.01 : -0.01))
    const out = run(f, noisy).slice(20)
    const spread = Math.max(...out) - Math.min(...out)
    expect(spread).toBeLessThan(0.01) // input peak-to-peak is 0.02
  })

  it('follows fast movement with less lag when beta is higher', () => {
    const ramp = Array.from({ length: 40 }, (_, i) => i * 0.02)
    const lagOf = (beta: number): number => {
      const out = run(new OneEuroFilter({ beta }), ramp)
      return ramp[ramp.length - 1] - out[out.length - 1]
    }
    expect(lagOf(5)).toBeLessThan(lagOf(0))
  })

  it('reset discards history so the next sample passes through unchanged', () => {
    const f = new OneEuroFilter()
    run(f, Array(50).fill(0.1))
    f.reset()
    expect(f.filter(0.9, 10_000)).toBe(0.9)
  })
})

describe('OneEuroFilter2D', () => {
  it('filters axes independently and resets both', () => {
    const f = new OneEuroFilter2D()
    f.filter(0.1, 0.9, 0)
    const a = f.filter(0.1, 0.9, STEP_MS)
    expect(a.x).toBeCloseTo(0.1, 6)
    expect(a.y).toBeCloseTo(0.9, 6)
    f.reset()
    expect(f.filter(0.6, 0.3, 5000)).toEqual({ x: 0.6, y: 0.3 })
  })
})

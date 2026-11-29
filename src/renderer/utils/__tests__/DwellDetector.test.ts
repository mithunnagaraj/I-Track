import { describe, expect, it } from 'vitest'
import { DwellDetector } from '../DwellDetector'

const FRAME = 33 // ~30 fps

/** Feed a constant point for `durationMs`, returning how many times it fired. */
const hold = (d: DwellDetector, x: number, y: number, startMs: number, durationMs: number) => {
  let fired = 0
  let lastProgress = 0
  let t = startMs
  for (; t <= startMs + durationMs; t += FRAME) {
    const r = d.update(x, y, t)
    if (r.fired) fired += 1
    lastProgress = r.progress
  }
  return { fired, lastProgress, endMs: t }
}

describe('DwellDetector', () => {
  it('fires exactly once while gaze stays inside the radius', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    const { fired } = hold(d, 0.5, 0.5, 0, 3000)
    expect(fired).toBe(1)
  })

  it('reports progress before firing', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    const { fired, lastProgress } = hold(d, 0.5, 0.5, 0, 450)
    expect(fired).toBe(0)
    expect(lastProgress).toBeGreaterThan(0.4)
    expect(lastProgress).toBeLessThan(0.6)
  })

  it('tolerates jitter within the radius', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    let fired = 0
    for (let t = 0, i = 0; t <= 1500; t += FRAME, i += 1) {
      // ±0.011 per axis = 0.03 peak-to-peak diagonal, inside the 0.035 radius.
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.011
      if (d.update(0.5 + jitter, 0.5 - jitter, t).fired) fired += 1
    }
    expect(fired).toBe(1)
  })

  it('never fires while gaze keeps moving', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    let fired = 0
    for (let t = 0, i = 0; t <= 5000; t += FRAME, i += 1) {
      const x = 0.1 + ((i * 0.05) % 0.8)
      if (d.update(x, 0.5, t).fired) fired += 1
    }
    expect(fired).toBe(0)
  })

  it('re-arms only after gaze leaves the radius', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    const first = hold(d, 0.5, 0.5, 0, 1200)
    expect(first.fired).toBe(1)
    // Small drift inside the radius: still disarmed.
    const inside = hold(d, 0.52, 0.5, first.endMs, 2000)
    expect(inside.fired).toBe(0)
    expect(inside.lastProgress).toBe(0)
    // Leave the radius and dwell on a new target: fires again.
    const moved = hold(d, 0.8, 0.5, inside.endMs, 1200)
    expect(moved.fired).toBe(1)
  })

  it('resets the dwell after a tracking gap > 250ms', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    const part = hold(d, 0.5, 0.5, 0, 600) // 2/3 of the way
    expect(part.fired).toBe(0)
    // 400 ms with no samples (blink / face lost), then resume at the same point.
    const resumeAt = part.endMs + 400
    const after = hold(d, 0.5, 0.5, resumeAt, 600)
    // Without a reset this would have fired (600 + 600 > 900).
    expect(after.fired).toBe(0)
    const rest = hold(d, 0.5, 0.5, after.endMs, 400)
    expect(rest.fired).toBe(1)
  })

  it('re-arms after a tracking gap even without leaving the radius', () => {
    const d = new DwellDetector({ dwellMs: 900, radius: 0.035 })
    expect(hold(d, 0.5, 0.5, 0, 1200).fired).toBe(1)
    expect(hold(d, 0.5, 0.5, 2000, 1200).fired).toBe(1)
  })
})

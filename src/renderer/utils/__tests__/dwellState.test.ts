import { describe, expect, it } from 'vitest'
import { getDwellState } from '../dwellState'

describe('getDwellState', () => {
  it('is off whenever dwell click is not enabled, even with progress or paused', () => {
    expect(getDwellState(false, 0, false)).toBe('off')
    expect(getDwellState(false, 0.5, true)).toBe('off')
  })

  it('is on when enabled and idle, dwelling when progress > 0', () => {
    expect(getDwellState(true, 0, false)).toBe('on')
    expect(getDwellState(true, 0.4, false)).toBe('dwelling')
  })

  it('reports paused when enabled and paused', () => {
    expect(getDwellState(true, 0.4, true)).toBe('paused')
  })
})

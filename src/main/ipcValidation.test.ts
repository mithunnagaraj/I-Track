import { describe, expect, it } from 'vitest'
import {
  ButtonHoldTracker,
  MAX_COORDINATE,
  RateLimiter,
  validateButton,
  validateMove,
  validateSettingEntry
} from './ipcValidation'

describe('validateMove', () => {
  it('accepts and clamps', () => {
    expect(validateMove(-5, 1e9, 0, 2)).toEqual({
      ok: true,
      value: { x: 0, y: MAX_COORDINATE, screenIndex: 0 }
    })
  })
  it('rejects non-finite / non-number', () => {
    expect(validateMove(NaN, 1, 0, 1).ok).toBe(false)
    expect(validateMove(Infinity, 1, 0, 1).ok).toBe(false)
    expect(validateMove('1', 1, 0, 1).ok).toBe(false)
  })
  it('rejects bad screenIndex', () => {
    expect(validateMove(1, 1, 2, 2).ok).toBe(false)
    expect(validateMove(1, 1, -1, 2).ok).toBe(false)
    expect(validateMove(1, 1, 0.5, 2).ok).toBe(false)
    expect(validateMove(1, 1, undefined, 2).ok).toBe(true)
  })
})

describe('validateButton', () => {
  it('whitelists', () => {
    expect(validateButton('left').ok).toBe(true)
    expect(validateButton('back').ok).toBe(false)
    expect(validateButton(undefined).ok).toBe(false)
    expect(validateButton(undefined, 'left')).toEqual({ ok: true, value: 'left' })
  })
})

describe('validateSettingEntry', () => {
  it('accepts matching type', () => {
    expect(validateSettingEntry('mouseSmoothing', 0.5).ok).toBe(true)
    expect(validateSettingEntry('dwellClickEnabled', true).ok).toBe(true)
  })
  it('rejects unknown, prototype and mismatched keys', () => {
    expect(validateSettingEntry('evil', 1).ok).toBe(false)
    expect(validateSettingEntry('__proto__', {}).ok).toBe(false)
    expect(validateSettingEntry('constructor', 1).ok).toBe(false)
    expect(validateSettingEntry('mouseSmoothing', '0.5').ok).toBe(false)
    expect(validateSettingEntry('mouseSmoothing', NaN).ok).toBe(false)
    expect(validateSettingEntry(5, 1).ok).toBe(false)
  })
  it('enforces enums', () => {
    expect(validateSettingEntry('targetFps', 45).ok).toBe(false)
    expect(validateSettingEntry('targetFps', 60).ok).toBe(true)
    expect(validateSettingEntry('calibrationMode', 'x').ok).toBe(false)
  })
})

describe('RateLimiter', () => {
  it('enforces min interval', () => {
    const r = new RateLimiter(100)
    expect(r.allow(1000)).toBe(true)
    expect(r.allow(1050)).toBe(false)
    expect(r.allow(1100)).toBe(true)
  })
})

describe('ButtonHoldTracker', () => {
  it('drains held buttons', () => {
    const t = new ButtonHoldTracker()
    t.down('left')
    t.down('right')
    t.up('right')
    expect(t.drain()).toEqual(['left'])
    expect(t.drain()).toEqual([])
  })
})

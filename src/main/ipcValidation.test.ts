import { DEFAULT_SETTINGS } from '../shared/constants'
import { describe, expect, it } from 'vitest'
import {
  ButtonHoldTracker,
  MAX_COORDINATE,
  RateLimiter,
  validateButton,
  validateMove,
  sanitizeSettings,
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

describe('setting ranges and sanitizeSettings', () => {
  it('rejects out of range', () => {
    expect(validateSettingEntry('dwellTimeMs', 10).ok).toBe(false)
    expect(validateSettingEntry('dwellTimeMs', 900).ok).toBe(true)
    expect(validateSettingEntry('dwellRadius', 0.5).ok).toBe(false)
    expect(validateSettingEntry('minConfidence', 2).ok).toBe(false)
    expect(validateSettingEntry('mouseSmoothing', -0.1).ok).toBe(false)
    expect(validateSettingEntry('screenIndex', 1.5).ok).toBe(false)
  })
  it('drops unknown keys and keeps base for invalid values', () => {
    const out = sanitizeSettings({
      evil: 1,
      __proto__: { x: 1 },
      dwellTimeMs: 99999,
      mouseSmoothing: 0.2,
      trackingEnabled: 'yes'
    })
    expect(out).not.toHaveProperty('evil')
    expect(out.dwellTimeMs).toBe(DEFAULT_SETTINGS.dwellTimeMs)
    expect(out.mouseSmoothing).toBe(0.2)
    expect(out.trackingEnabled).toBe(DEFAULT_SETTINGS.trackingEnabled)
    expect(Object.keys(out).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
  })
  it('handles non-objects', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings([1])).toEqual(DEFAULT_SETTINGS)
  })
})

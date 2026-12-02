import type { AppSettings, MouseButton } from '../shared/ipc'
import { DEFAULT_SETTINGS } from '../shared/constants'

export const MAX_COORDINATE = 100_000
const BUTTONS: readonly MouseButton[] = ['left', 'right', 'middle']

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string }

export const validateButton = (value: unknown, fallback?: MouseButton): Validated<MouseButton> => {
  if (value === undefined && fallback) return { ok: true, value: fallback }
  if (typeof value === 'string' && (BUTTONS as readonly string[]).includes(value)) {
    return { ok: true, value: value as MouseButton }
  }
  return { ok: false, error: 'invalid mouse button' }
}

export const validateScreenIndex = (value: unknown, displayCount: number): Validated<number> => {
  const v = value === undefined ? 0 : value
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= Math.max(1, displayCount)) {
    return { ok: false, error: 'invalid screenIndex' }
  }
  return { ok: true, value: v }
}

/** Coordinates are display-relative pixels; clamped to 0..MAX_COORDINATE (the controller clamps to the display). */
export const validateMove = (
  x: unknown,
  y: unknown,
  screenIndex: unknown,
  displayCount: number
): Validated<{ x: number; y: number; screenIndex: number }> => {
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { ok: false, error: 'x and y must be finite numbers' }
  }
  const idx = validateScreenIndex(screenIndex, displayCount)
  if (!idx.ok) return idx
  const clamp = (n: number): number => Math.min(MAX_COORDINATE, Math.max(0, n))
  return { ok: true, value: { x: clamp(x), y: clamp(y), screenIndex: idx.value } }
}

/** Validates a settings key/value against DEFAULT_SETTINGS (key must exist, type must match, numbers finite). */
export const validateSettingEntry = (
  key: unknown,
  value: unknown,
  defaults: AppSettings = DEFAULT_SETTINGS
): Validated<{ key: keyof AppSettings; value: unknown }> => {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(defaults, key)) {
    return { ok: false, error: 'unknown setting key' }
  }
  const def = (defaults as unknown as Record<string, unknown>)[key]
  if (typeof value !== typeof def) return { ok: false, error: 'setting type mismatch' }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { ok: false, error: 'setting must be finite' }
  }
  if (key === 'targetFps' && value !== 15 && value !== 30 && value !== 60) {
    return { ok: false, error: 'invalid targetFps' }
  }
  if (key === 'calibrationMode' && value !== '5-point' && value !== '9-point') {
    return { ok: false, error: 'invalid calibrationMode' }
  }
  if (key === 'screenIndex' && !Number.isInteger(value)) {
    return { ok: false, error: 'invalid screenIndex' }
  }
  return { ok: true, value: { key: key as keyof AppSettings, value } }
}

/** Minimum-interval limiter. `now` is injectable for tests. */
export class RateLimiter {
  private last = -Infinity
  constructor(private readonly minIntervalMs: number) {}
  allow(now: number = Date.now()): boolean {
    if (now - this.last < this.minIntervalMs) return false
    this.last = now
    return true
  }
}

/** Tracks held buttons so they can be released on blur/quit/pause. */
export class ButtonHoldTracker {
  private held = new Set<MouseButton>()
  down(b: MouseButton): void {
    this.held.add(b)
  }
  up(b: MouseButton): void {
    this.held.delete(b)
  }
  drain(): MouseButton[] {
    const out = [...this.held]
    this.held.clear()
    return out
  }
}

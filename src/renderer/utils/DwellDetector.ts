/**
 * Pure dwell-to-click detector.
 *
 * Fires once when gaze stays within `radius` (normalized screen units) of the dwell's running
 * centroid for `dwellMs`. Using the centroid (not the first sample) keeps one noisy first frame
 * from shrinking the effective tolerance. After firing it disarms until gaze leaves the radius, so a
 * steady stare never produces repeated clicks. A tracking gap longer than `gapResetMs`
 * (no samples, e.g. blink / face lost) resets the dwell.
 */

export interface DwellConfig {
  dwellMs: number
  radius: number
  gapResetMs?: number
}

export interface DwellUpdate {
  /** 0..1 progress of the current dwell (0 while disarmed). */
  progress: number
  /** True exactly once, on the frame the dwell completes. */
  fired: boolean
}

export const DEFAULT_GAP_RESET_MS = 250

export class DwellDetector {
  private anchor: { x: number; y: number } | null = null
  private count = 0
  private startTime = 0
  private lastTime: number | null = null
  private armed = true
  private config: Required<DwellConfig>

  constructor(config: DwellConfig) {
    this.config = { gapResetMs: DEFAULT_GAP_RESET_MS, ...config }
  }

  setConfig(config: Partial<DwellConfig>): void {
    this.config = { ...this.config, ...config }
  }

  reset(): void {
    this.anchor = null
    this.count = 0
    this.lastTime = null
    this.armed = true
    this.startTime = 0
  }

  update(x: number, y: number, timeMs: number): DwellUpdate {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(timeMs)) {
      this.reset()
      return { progress: 0, fired: false }
    }

    if (this.lastTime !== null && timeMs - this.lastTime > this.config.gapResetMs) {
      this.reset()
    }
    this.lastTime = timeMs

    if (this.anchor === null) {
      this.anchor = { x, y }
      this.count = 1
      this.startTime = timeMs
      return { progress: 0, fired: false }
    }

    const moved = Math.hypot(x - this.anchor.x, y - this.anchor.y) > this.config.radius
    if (moved) {
      // Leaving the radius re-arms and starts a new dwell at the new location.
      this.anchor = { x, y }
      this.count = 1
      this.startTime = timeMs
      this.armed = true
      return { progress: 0, fired: false }
    }

    this.count += 1
    this.anchor = {
      x: this.anchor.x + (x - this.anchor.x) / this.count,
      y: this.anchor.y + (y - this.anchor.y) / this.count
    }

    if (!this.armed) return { progress: 0, fired: false }

    const dwellMs = Math.max(1, this.config.dwellMs)
    const progress = Math.min(1, (timeMs - this.startTime) / dwellMs)
    if (progress >= 1) {
      this.armed = false
      return { progress: 1, fired: true }
    }
    return { progress, fired: false }
  }
}

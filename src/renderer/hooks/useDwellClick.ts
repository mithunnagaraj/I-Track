import { useCallback, useEffect, useRef, useState } from 'react'
import { ipcService } from '../services/ipcService'
import { DwellDetector } from '../utils/DwellDetector'

export interface DwellClickOptions {
  dwellMs: number
  radius: number
  minConfidence: number
}

// Hard floors so a corrupted/hand-edited settings file can't turn dwell into a click storm.
const MIN_DWELL_MS = 300
const MIN_RADIUS = 0.005
const MAX_RADIUS = 0.2
// Only re-render when progress changes by at least this much (or crosses 0/1).
const PROGRESS_STEP = 0.05

/**
 * Dwell-to-click. Calls ipcService.click('left') once per dwell and returns progress 0..1.
 * `point` must be the same calibrated point that drives the system mouse.
 */
export const useDwellClick = (
  active: boolean,
  point: { x: number; y: number; confidence: number; timestamp: number } | null,
  options: DwellClickOptions
): number => {
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)
  const detectorRef = useRef<DwellDetector>(
    new DwellDetector({ dwellMs: Math.max(MIN_DWELL_MS, options.dwellMs), radius: options.radius })
  )

  useEffect(() => {
    detectorRef.current.setConfig({
      dwellMs: Math.max(MIN_DWELL_MS, Number.isFinite(options.dwellMs) ? options.dwellMs : 900),
      radius: Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, Number.isFinite(options.radius) ? options.radius : 0.035))
    })
  }, [options.dwellMs, options.radius])

  const publish = useCallback((next: number): void => {
    const prev = progressRef.current
    if (next === prev) return
    if (Math.abs(next - prev) >= PROGRESS_STEP || next === 0 || next === 1) {
      progressRef.current = next
      setProgress(next)
    }
  }, [])

  useEffect(() => {
    if (!active) {
      detectorRef.current.reset()
      publish(0)
    }
  }, [active, publish])

  useEffect(() => {
    if (!active || !point) return
    // Low-confidence frames are treated as missing; the detector's gap timer handles resets.
    if (point.confidence < options.minConfidence) return
    const result = detectorRef.current.update(point.x, point.y, point.timestamp)
    if (result.fired) {
      void ipcService.click('left').catch(() => {
        // Click failures (e.g. missing accessibility permission) are non-fatal.
      })
    }
    publish(result.progress)
  }, [active, point, options.minConfidence, publish])

  return progress
}

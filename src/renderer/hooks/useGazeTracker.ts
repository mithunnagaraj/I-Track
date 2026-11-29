import { useCallback, useEffect, useRef, useState } from 'react'
import { estimateGaze } from '../ml/EyeGazeEstimator'
import { FaceDetector } from '../ml/FaceDetector'
import { MediaPipeWrapper } from '../ml/MediaPipeWrapper'
import type { GazePoint } from '../types/gaze'
import type { TargetFps } from '../types/ipc'
import { OneEuroFilter2D } from '../utils/OneEuroFilter'

export interface UseGazeTrackerOptions {
  gainX?: number
  gainY?: number
  invertX?: boolean
  invertY?: boolean
  smoothing?: number
  baselineX?: number
  baselineY?: number
  headGainX?: number
  headGainY?: number
  targetFps?: TargetFps
  gpuAcceleration?: boolean
}

export const useGazeTracker = (options?: UseGazeTrackerOptions) => {
  const [gazePoint, setGazePoint] = useState<GazePoint | null>(null)
  const [isTracking, setIsTracking] = useState(false)
  const [isReady, setIsReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const frameRef = useRef<number | null>(null)
  const lastTimestampRef = useRef(0)
  const lastFrameProcessedTimeRef = useRef(0)
  const detectorRef = useRef<FaceDetector | null>(null)
  const initializationRef = useRef<Promise<void> | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const filterRef = useRef<OneEuroFilter2D>(
    new OneEuroFilter2D({ minCutoff: 0.9, beta: 0.08, dCutoff: 1.0 })
  )
  // Calibration inputs get their own filters so the calibrated cursor is as stable as the
  // uncalibrated one (previously the calibrated path used unfiltered rawX/rawY).
  const rawFilterRef = useRef<OneEuroFilter2D>(
    new OneEuroFilter2D({ minCutoff: 0.9, beta: 0.08, dCutoff: 1.0 })
  )
  const headFilterRef = useRef<OneEuroFilter2D>(
    new OneEuroFilter2D({ minCutoff: 0.9, beta: 0.08, dCutoff: 1.0 })
  )
  const optionsRef = useRef<UseGazeTrackerOptions>(options ?? {})

  const resetFilters = useCallback(() => {
    filterRef.current.reset()
    rawFilterRef.current.reset()
    headFilterRef.current.reset()
  }, [])

  useEffect(() => {
    optionsRef.current = options ?? {}
    const smoothing = options?.smoothing ?? 0.65
    // Map smoothing (0.1 - 0.95) to minCutoff (higher smoothing = lower cutoff = more stable fixations)
    const minCutoff = Math.max(0.2, (1 - smoothing) * 2.5)
    filterRef.current.setParameters({ minCutoff, beta: 0.08 })
    // Iris ratios span ~0.3 (vs 0..1 for x/y), so velocity is ~3x smaller: scale beta up to keep
    // the same saccade responsiveness. Head pose spans a few units, so scale beta down.
    rawFilterRef.current.setParameters({ minCutoff, beta: 0.25 })
    headFilterRef.current.setParameters({ minCutoff, beta: 0.03 })
  }, [options])

  const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

  const initialize = useCallback(async () => {
    if (detectorRef.current) return
    if (initializationRef.current) return initializationRef.current

    const initializeDetector = async () => {
      try {
        const detector = new FaceDetector(new MediaPipeWrapper())
        await detector.initialize({
          gpuAcceleration: optionsRef.current.gpuAcceleration ?? true
        })
        detectorRef.current = detector
        setIsReady(true)
      } catch (initError) {
        const message =
          initError instanceof Error ? initError.message : 'Failed to initialize MediaPipe face detector.'
        setError(message)
        setIsReady(false)
      }
    }

    const pendingInitialization = initializeDetector()
    initializationRef.current = pendingInitialization
    try {
      await pendingInitialization
    } finally {
      if (initializationRef.current === pendingInitialization) {
        initializationRef.current = null
      }
    }
  }, [])

  const loop = useCallback(() => {
    try {
      const detector = detectorRef.current
      const video = videoRef.current
      const now = performance.now()

      // Target FPS and Battery Saver throttling
      const targetFps = optionsRef.current.targetFps ?? 30
      // If window is backgrounded/hidden, throttle heavily to 5 FPS to preserve CPU/battery
      const effectiveIntervalMs = document.hidden ? 200 : 1000 / targetFps
      const elapsedSinceLast = now - lastFrameProcessedTimeRef.current

      if (elapsedSinceLast >= effectiveIntervalMs) {
        lastFrameProcessedTimeRef.current = now

        if (
          detector &&
          video &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          const timestampMs = Math.max(lastTimestampRef.current + 1, Math.round(now))
          lastTimestampRef.current = timestampMs
          const detection = detector.detect(video, timestampMs)
          if (detection) {
            const estimated = estimateGaze(detection.landmarks, optionsRef.current)
            if (estimated) {
              const targetX = clamp01(estimated.x)
              const targetY = clamp01(estimated.y)

              // One Euro Filter adaptively filters noise based on eye velocity:
              // High speed (saccades) -> cutoff increases -> zero latency
              // Low speed (fixations) -> cutoff stays low -> rock-solid jitter-free
              const filtered = filterRef.current.filter(targetX, targetY, timestampMs)
              const stabilizedX = clamp01(filtered.x)
              const stabilizedY = clamp01(filtered.y)
              const smoothRaw = rawFilterRef.current.filter(estimated.rawX, estimated.rawY, timestampMs)
              const smoothHead = headFilterRef.current.filter(
                estimated.yaw ?? 0,
                estimated.pitch ?? 0,
                timestampMs
              )

              setGazePoint({
                x: stabilizedX,
                y: stabilizedY,
                rawX: estimated.rawX,
                rawY: estimated.rawY,
                yaw: estimated.yaw,
                pitch: estimated.pitch,
                smoothRawX: smoothRaw.x,
                smoothRawY: smoothRaw.y,
                smoothYaw: smoothHead.x,
                smoothPitch: smoothHead.y,
                eyeOpenness: estimated.eyeOpenness,
                confidence: Math.min(1, Math.max(0, estimated.confidence * (detection.confidence ?? 1))),
                timestamp: Date.now()
              })
              setError(null)
            } else {
              setGazePoint(null)
            }
          } else {
            setGazePoint(null)
          }
        }
      }
    } catch (detectError) {
      const message =
        detectError instanceof Error
          ? detectError.message
          : 'Face detection failed while processing video frames.'
      setError(message)
      setGazePoint(null)
    } finally {
      frameRef.current = window.requestAnimationFrame(loop)
    }
  }, [])

  const startTracking = useCallback(async () => {
    if (isTracking) return
    if (!detectorRef.current) {
      await initialize()
    }
    if (!detectorRef.current) return
    if (!videoRef.current) {
      setError('Camera video element is not ready yet.')
      return
    }
    lastTimestampRef.current = 0
    lastFrameProcessedTimeRef.current = 0
    resetFilters()
    setIsTracking(true)
    frameRef.current = window.requestAnimationFrame(loop)
  }, [initialize, isTracking, loop, resetFilters])

  const stopTracking = useCallback(() => {
    setIsTracking(false)
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    lastTimestampRef.current = 0
    lastFrameProcessedTimeRef.current = 0
    resetFilters()
  }, [resetFilters])

  const attachVideoElement = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video
  }, [])

  useEffect(
    () => () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current)
      }
      if (detectorRef.current) {
        detectorRef.current.dispose()
        detectorRef.current = null
      }
    },
    []
  )

  return { gazePoint, isTracking, isReady, error, initialize, startTracking, stopTracking, attachVideoElement }
}

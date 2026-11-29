import { useCallback, useEffect, useMemo, useState } from 'react'
import { calibrationService } from '../services/calibrationService'
import type { CalibrationMatrix, CalibrationPoint } from '../types/calibration'

export const useCalibration = () => {
  const [matrix, setMatrix] = useState<CalibrationMatrix | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      const loaded = await calibrationService.loadCalibration()
      if (active) setMatrix(loaded)
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  const apply = useCallback(
    (point: { x: number; y: number; yaw?: number; pitch?: number }) => calibrationService.applyCalibration(point, matrix),
    [matrix]
  )

  const save = useCallback(async (next: CalibrationMatrix) => {
    await calibrationService.saveCalibration(next)
    setMatrix(next)
  }, [])

  /** Fold ground-truth samples into the current v2 matrix, refit, and persist. */
  const refine = useCallback(
    async (samples: CalibrationPoint[]): Promise<CalibrationMatrix | null> => {
      if (!matrix || matrix.version !== 2 || samples.length === 0) return null
      const next = samples.reduce((m, s) => calibrationService.refineCalibration(m, s), matrix)
      if (next === matrix) return null
      await calibrationService.saveCalibration(next)
      setMatrix(next)
      return next
    },
    [matrix]
  )

  const clear = useCallback(async () => {
    await calibrationService.deleteCalibration()
    setMatrix(null)
  }, [])

  return useMemo(
    () => ({
      matrix,
      apply,
      save,
      refine,
      clear
    }),
    [apply, clear, matrix, refine, save]
  )
}

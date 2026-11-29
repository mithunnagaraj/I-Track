/**
 * True on touch-first devices (phones/tablets). On these, calibration captures automatically:
 * tapping a button means looking at the button, which would corrupt the gaze samples.
 */
export const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(pointer: coarse)').matches

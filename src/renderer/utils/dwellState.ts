/** Pure state derivation for the home-screen dwell indicator. */
export type DwellState = 'off' | 'paused' | 'on' | 'dwelling'

export const getDwellState = (enabled: boolean, progress: number, paused: boolean): DwellState => {
  if (!enabled) return 'off'
  if (paused) return 'paused'
  return progress > 0 ? 'dwelling' : 'on'
}

import { getDwellState, type DwellState } from '../utils/dwellState'
import { Box, Chip, LinearProgress, Paper, Typography } from '@mui/material'

interface DwellStatusProps {
  /** settings.dwellClickEnabled (opt-in; default off). */
  enabled: boolean
  /** 0..1 dwell progress from useDwellClick. */
  progress: number
  /**
   * Seam for a future pause API. When true (and dwell is enabled) the indicator shows "Paused".
   * Nothing passes this yet; do not derive it from anything other than the platform pause state.
   */
  paused?: boolean
}

const LABELS: Record<DwellState, string> = {
  off: 'Dwell click: Off',
  paused: 'Dwell click: Paused',
  on: 'Dwell click: On',
  dwelling: 'Dwell click: On, dwelling'
}

const COLORS: Record<DwellState, string> = {
  off: '#94a3b8',
  paused: '#fbbf24',
  on: '#34d399',
  dwelling: '#60a5fa'
}

export const DwellStatus = ({
  enabled,
  progress,
  paused = false
}: DwellStatusProps): JSX.Element => {
  const state = getDwellState(enabled, progress, paused)
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100)
  const color = COLORS[state]

  return (
    <Paper
      elevation={0}
      data-testid="dwell-status"
      data-state={state}
      role="status"
      aria-live="polite"
      sx={{
        p: 2,
        mb: 2,
        borderRadius: 2.5,
        border: `2px solid ${color}`,
        bgcolor: 'rgba(24, 26, 32, 0.85)'
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
          flexWrap: 'wrap'
        }}
      >
        <Typography variant="subtitle1" sx={{ fontWeight: 700, color }}>
          {LABELS[state]}
        </Typography>
        <Chip
          size="medium"
          label={state === 'off' ? 'OFF' : state === 'paused' ? 'PAUSED' : 'ON'}
          sx={{ fontWeight: 800, color: '#0f172a', bgcolor: color }}
        />
      </Box>
      {state === 'off' && (
        <Typography variant="caption" sx={{ color: '#94a3b8' }}>
          Enable in Settings to click by holding your gaze still.
        </Typography>
      )}
      {(state === 'on' || state === 'dwelling') && (
        <LinearProgress
          variant="determinate"
          value={pct}
          aria-label="Dwell progress"
          sx={{ mt: 1, height: 12, borderRadius: 6, bgcolor: 'rgba(255,255,255,0.08)' }}
        />
      )}
    </Paper>
  )
}

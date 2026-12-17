import type { RiskState } from '../api/types';

const ICONS: Record<RiskState, string> = {
  CALM: '●',
  WATCH: '▲',
  ACT: '◆',
  UNKNOWN: '?',
};

export function StateBadge({ state }: { state: RiskState }) {
  return (
    <span className={`signal-tag signal-${state}`} aria-label={`Connection signal: ${state}`}>
      <span aria-hidden="true">{ICONS[state]}</span>
      <span>{state}</span>
    </span>
  );
}

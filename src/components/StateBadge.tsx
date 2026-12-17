import type { RiskState } from '../api/types';

const ICONS: Record<RiskState, string> = {
  CALM: '●',
  WATCH: '▲',
  ACT: '◆',
  UNKNOWN: '?',
};

export function StateBadge({ state }: { state: RiskState }) {
  return (
    <span className={`state-badge state-${state}`} aria-label={`Connection state: ${state}`}>
      <span aria-hidden="true">{ICONS[state]}</span>
      <span>{state}</span>
    </span>
  );
}

import type { CorridorTrainObservation, DataSourceKind, FogCorridorAnalysis, FogSeverity } from '../types.ts';

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function titleCaseSeverity(sev: FogSeverity): string {
  return sev
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function applyFogOverride(
  corridorId: string,
  severity: FogSeverity,
  leg1AgeMinutes = 0.0
): FogCorridorAnalysis {
  const params: Record<FogSeverity, [number, number, number, number]> = {
    CLEAR: [0.05, 1.0, 4.0, 0],
    MODERATE_FOG: [0.18, 1.12, 16.0, 0],
    DENSE_FOG: [0.35, 1.28, 30.0, 1],
    SEVERE_FOG: [0.55, 1.45, 48.0, 2],
  };

  const [drift, baseMult, meanDelay, severeCnt] = params[severity];
  const stalenessAmp = 1.0 + Math.min(Math.max(leg1AgeMinutes - 6.0, 0.0) * 0.015, 0.25);
  const mult = roundTo(baseMult * stalenessAmp, 3);
  const label = titleCaseSeverity(severity);

  return {
    corridor_id: corridorId,
    severity,
    trains_analysed: Math.max(2, severeCnt),
    severe_delay_count: severeCnt,
    mean_corridor_delay_minutes: meanDelay,
    drift_per_minute: drift,
    uncertainty_multiplier: mult,
    source: 'WHAT_IF_SIMULATION',
    is_simulated: true,
    summary: `What-If ${label}: simulated drift +${drift.toFixed(2)} min/min and ${mult}x uncertainty spread.`,
    factors: [`Simulated ${label} fog regime (+${drift.toFixed(2)} min/min drift, ${mult}x uncertainty)`],
  };
}

export function analyseFogCorridor(
  corridorId: string,
  observations: CorridorTrainObservation[],
  leg1AgeMinutes = 0.0
): FogCorridorAnalysis {
  if (!observations.length) {
    return {
      corridor_id: corridorId,
      severity: 'CLEAR',
      trains_analysed: 0,
      severe_delay_count: 0,
      mean_corridor_delay_minutes: 0.0,
      drift_per_minute: 0.0,
      uncertainty_multiplier: 1.0,
      source: 'ESTIMATED_CORRIDOR',
      is_simulated: false,
      summary: 'No corridor congestion reported ahead.',
      factors: ['No upstream corridor delays observed'],
    };
  }

  const delays = observations.map((o) => Math.max(0.0, o.delay_minutes));
  const meanDelay = delays.reduce((a, b) => a + b, 0) / delays.length;
  const severe40Plus = delays.filter((d) => d >= 40.0).length;
  const moderate20Plus = delays.filter((d) => d >= 20.0).length;
  const isSimulated = observations.some(
    (o) => o.source === 'SIMULATION_REPLAY' || o.source === 'WHAT_IF_SIMULATION'
  );
  const dominantSource: DataSourceKind = isSimulated ? 'SIMULATION_REPLAY' : 'ESTIMATED_CORRIDOR';

  let severity: FogSeverity;
  let driftPerMin: number;
  let baseMult: number;

  if (severe40Plus >= 2 || meanDelay >= 42.0) {
    severity = 'SEVERE_FOG';
    driftPerMin = 0.55;
    baseMult = 1.45;
  } else if (severe40Plus >= 1 || meanDelay >= 25.0) {
    severity = 'DENSE_FOG';
    driftPerMin = 0.35;
    baseMult = 1.28;
  } else if (moderate20Plus >= 1 || meanDelay >= 12.0) {
    severity = 'MODERATE_FOG';
    driftPerMin = 0.18;
    baseMult = 1.12;
  } else {
    severity = 'CLEAR';
    driftPerMin = 0.05;
    baseMult = 1.0;
  }

  const stalenessAmp = 1.0 + Math.min(Math.max(leg1AgeMinutes - 6.0, 0.0) * 0.015, 0.25);
  const uncertaintyMultiplier = roundTo(baseMult * stalenessAmp, 3);

  const factors: string[] = [];
  if (severe40Plus > 0) {
    factors.push(
      `${severe40Plus} train${severe40Plus > 1 ? 's' : ''} ahead on corridor ${corridorId} running 40+ min late`
    );
  } else if (moderate20Plus > 0) {
    factors.push(
      `${moderate20Plus} train${moderate20Plus > 1 ? 's' : ''} ahead running 20+ min late`
    );
  } else {
    factors.push(
      `${observations.length} corridor train${observations.length > 1 ? 's' : ''} moving with minor delay (avg +${Math.round(meanDelay)} min)`
    );
  }

  if (leg1AgeMinutes >= 12.0 && (severity === 'DENSE_FOG' || severity === 'SEVERE_FOG')) {
    factors.push(
      `Feed silent for ${Math.round(leg1AgeMinutes)} min during ${severity.toLowerCase().replace(/_/g, ' ')} — drift +${driftPerMin.toFixed(2)} min/min applied`
    );
  }

  const summary = `${titleCaseSeverity(severity)}: ${observations.length} corridor trains averaging +${Math.round(meanDelay)} min delay (${severe40Plus} severe 40+ min).`;

  return {
    corridor_id: corridorId,
    severity,
    trains_analysed: observations.length,
    severe_delay_count: severe40Plus,
    mean_corridor_delay_minutes: roundTo(meanDelay, 1),
    drift_per_minute: driftPerMin,
    uncertainty_multiplier: uncertaintyMultiplier,
    source: dominantSource,
    is_simulated: isSimulated,
    summary,
    factors,
  };
}

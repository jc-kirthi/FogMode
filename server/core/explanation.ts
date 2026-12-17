import type { Journey, RiskAssessment } from '../types.ts';

function formatClock(d: Date): string {
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

export function buildDecisionExplanation(journey: Journey, assessment: RiskAssessment) {
  const pct = Math.round(assessment.p_miss * 100);
  const fresh = assessment.leg1_freshness;
  const expectedLeg1Arr = new Date(
    new Date(journey.leg1.scheduled_arrival).getTime() +
      assessment.leg1_expected_delay_minutes * 60000.0
  );
  const expectedLeg2Dep = new Date(
    new Date(journey.leg2.scheduled_departure).getTime() +
      assessment.leg2_expected_delay_minutes * 60000.0
  );

  let infoReceived: string;
  let freshnessText: string;

  if (fresh.age_minutes >= 900) {
    infoReceived = `No live or simulated delay update has been received yet for Leg 1 (${journey.leg1.train_number}).`;
    freshnessText = 'No observation received (classified as Stale).';
  } else {
    infoReceived = `Leg 1 (${journey.leg1.train_number}) reported +${Math.round(assessment.leg1_expected_delay_minutes)} min expected delay from ${fresh.source_name}; Leg 2 (${journey.leg2.train_number}) expected delay is +${Math.round(assessment.leg2_expected_delay_minutes)} min.`;
    freshnessText = `Latest Leg 1 update is ${Math.round(fresh.age_minutes)} min old (${fresh.label}; delay uncertainty spread ±${fresh.uncertainty_spread_minutes.toFixed(1)} min).`;
  }

  const transferText = `Transfer at ${journey.junction_station} is estimated at ${Math.round(assessment.transfer.min_minutes)}–${Math.round(assessment.transfer.max_minutes)} min (mode ${assessment.transfer.mode_minutes.toFixed(1)} min), accounting for station layout and passenger profile.`;

  const marginText = `With scheduled buffer ${Math.round(assessment.scheduled_buffer_minutes)} min and ${journey.boarding_cutoff_minutes} min boarding cutoff, median remaining margin is ${assessment.margin_p50_minutes.toFixed(1)} min (p10: ${assessment.margin_p10_minutes.toFixed(1)} min, p90: ${assessment.margin_p90_minutes.toFixed(1)} min).`;

  const fogText = `Corridor ${assessment.fog.corridor_id} is in ${assessment.fog.severity.replace(/_/g, ' ')} (uncertainty multiplier ${assessment.fog.uncertainty_multiplier}x, drift +${assessment.fog.drift_per_minute.toFixed(2)} min/min).`;

  let nextAction: string;
  if (assessment.state === 'ACT') {
    if (assessment.alternatives.length > 0) {
      const top = assessment.alternatives[0];
      nextAction = `High risk (${pct}% miss chance). Review top backup ${top.train_number} (${top.train_name}) and prepare to switch if Leg 1 does not recover.`;
    } else {
      nextAction = `High risk (${pct}% miss chance). Prepare an alternative connection at ${journey.junction_station}.`;
    }
  } else if (assessment.state === 'WATCH') {
    nextAction = `Moderate risk (${pct}% miss chance). Stay ready at arrival, confirm platform signage at ${journey.junction_station}, and keep backup options handy.`;
  } else if (assessment.state === 'UNKNOWN') {
    nextAction =
      'Feed data is missing or stale. Do not assume the connection is safe — check station announcements and keep a backup train identified.';
  } else {
    nextAction = `Connection looks safe (${pct}% miss chance). Proceed with normal transfer at ${journey.junction_station}.`;
  }

  const narrative = `Leg 1 (${journey.leg1.train_number}) is expected to arrive around ${formatClock(expectedLeg1Arr)} (+${Math.round(assessment.leg1_expected_delay_minutes)} min). Your estimated transfer takes ${Math.round(assessment.transfer.min_minutes)}–${Math.round(assessment.transfer.max_minutes)} min before Leg 2 (${journey.leg2.train_number}) departs around ${formatClock(expectedLeg2Dep)}. Across ${assessment.sample_count.toLocaleString()} Monte Carlo trials, the estimated miss risk is ${pct}% (${assessment.state}).`;

  return {
    narrative,
    expected_leg1_arrival: expectedLeg1Arr.toISOString(),
    expected_leg2_departure: expectedLeg2Dep.toISOString(),
    information_received: infoReceived,
    data_freshness: freshnessText,
    estimated_delay: `Leg 1 +${assessment.leg1_expected_delay_minutes.toFixed(1)} min, Leg 2 +${assessment.leg2_expected_delay_minutes.toFixed(1)} min`,
    transfer_needed: transferText,
    connection_margin: marginText,
    fog_influence: fogText,
    alert_reason: assessment.alert_decision.reason,
    next_action: nextAction,
  };
}

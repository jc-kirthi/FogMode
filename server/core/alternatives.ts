import type { CandidateTrain, Journey, RankedAlternative } from '../types.ts';
import { estimateTransferTime } from './transfer.ts';

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function triangularQuantile(low: number, mode: number, high: number, u: number): number {
  if (high <= low) return low;
  const fc = (mode - low) / (high - low);
  if (u < fc) {
    return low + Math.sqrt(u * (high - low) * (mode - low));
  }
  return high - Math.sqrt((1.0 - u) * (high - low) * (high - mode));
}

export function rankAlternativeTrains(params: {
  journey: Journey;
  candidates: CandidateTrain[];
  leg1ArrivalSamples: number[];
  leg1ExpectedArrivalMinutes: number;
  extraTransferMinutes?: number;
  leg1PlatformOverride?: string | null;
  leg1PlatformVerifiedOverride?: boolean | null;
}): RankedAlternative[] {
  const {
    journey,
    candidates,
    leg1ArrivalSamples,
    leg1ExpectedArrivalMinutes,
    extraTransferMinutes = 0.0,
    leg1PlatformOverride = null,
    leg1PlatformVerifiedOverride = null,
  } = params;

  if (!candidates.length || !leg1ArrivalSamples.length) return [];

  const baseTimeMs = new Date(journey.leg1.scheduled_arrival).getTime();
  const sampleCount = leg1ArrivalSamples.length;

  const scored = candidates.map((cand) => {
    const delay = Math.max(0.0, cand.estimated_delay_minutes);
    const candDepMs = new Date(cand.scheduled_departure).getTime();
    const candArrMs = new Date(cand.scheduled_arrival).getTime();

    const candDepOffset = (candDepMs - baseTimeMs) / 60000.0 + delay;
    const candCutoffOffset = candDepOffset - cand.boarding_cutoff_minutes;

    const transfer = estimateTransferTime(journey, {
      leg1PlatformOverride,
      leg1PlatformVerifiedOverride,
      leg2PlatformOverride: cand.platform,
      leg2PlatformVerifiedOverride: cand.platform_verified,
      extraTransferMinutes,
    });

    let caught = 0;
    for (let idx = 0; idx < sampleCount; idx++) {
      const q = (idx + 0.5) / sampleCount;
      const tWalk = triangularQuantile(
        transfer.min_minutes,
        transfer.mode_minutes,
        transfer.max_minutes,
        q
      );
      if (leg1ArrivalSamples[idx] + tWalk <= candCutoffOffset) {
        caught += 1;
      }
    }

    const pCatch = caught / sampleCount;
    const expectedDep = new Date(candDepMs + delay * 60000.0);
    const expectedArr = new Date(candArrMs + delay * 60000.0);
    const expectedLeg1ArrMs = baseTimeMs + leg1ExpectedArrivalMinutes * 60000.0;
    const waitMinutes = Math.max(0.0, (expectedDep.getTime() - expectedLeg1ArrMs) / 60000.0);

    const tripHours = Math.max(0.0, (expectedArr.getTime() - baseTimeMs) / 3600000.0);
    const waitPenalty = Math.min(waitMinutes / 150.0, 1.0) * 0.28;
    const arrivalPenalty = Math.min(tripHours / 8.0, 1.0) * 0.16;
    const verifiedBonus = cand.platform_verified ? 0.06 : 0.0;
    const infeasiblePenalty = pCatch < 0.5 ? 0.5 : 0.0;
    const compositeScore = roundTo(
      pCatch * 1.0 - waitPenalty - arrivalPenalty + verifiedBonus - infeasiblePenalty,
      4
    );

    const platformValue = cand.platform_verified ? cand.platform : null;
    const platformDisplay =
      cand.platform_verified && cand.platform
        ? `Platform ${cand.platform}`
        : 'Platform unverified — check station display';

    return {
      cand,
      pCatch: roundTo(pCatch, 4),
      waitMinutes: roundTo(waitMinutes, 1),
      expectedDep: expectedDep.toISOString(),
      expectedArr: expectedArr.toISOString(),
      platformValue,
      platformDisplay,
      score: compositeScore,
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.pCatch !== a.pCatch) return b.pCatch - a.pCatch;
    return a.waitMinutes - b.waitMinutes;
  });

  return scored.map((item, idx) => {
    const rank = idx + 1;
    const isSimulated =
      item.cand.source === 'SIMULATION_REPLAY' || item.cand.source === 'WHAT_IF_SIMULATION';
    const explanation = `Ranked #${rank}: ${Math.round(item.pCatch * 100)}% catch probability, ~${Math.round(item.waitMinutes)} min wait, ${item.platformDisplay.toLowerCase()}.`;

    return {
      train_number: item.cand.train_number,
      train_name: item.cand.train_name,
      scheduled_departure: item.cand.scheduled_departure,
      expected_departure: item.expectedDep,
      scheduled_arrival: item.cand.scheduled_arrival,
      expected_arrival: item.expectedArr,
      catch_probability: item.pCatch,
      wait_minutes: item.waitMinutes,
      platform: item.platformValue,
      platform_verified: item.cand.platform_verified,
      platform_display: item.platformDisplay,
      score: item.score,
      rank,
      explanation,
      source: item.cand.source,
      is_simulated: isSimulated,
    };
  });
}

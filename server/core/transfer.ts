import type { Journey, StationLayout, TransferEstimate } from '../types.ts';

const LAYOUT_BASE_RANGES: Record<StationLayout, [number, number, number]> = {
  small_overbridge: [4.0, 6.0, 9.0],
  major_junction_overbridge: [6.0, 8.5, 11.5],
  subway_escalator: [5.0, 7.0, 10.0],
  terminal_concourse: [7.0, 10.0, 14.0],
};

const SAME_PLATFORM_BASE: [number, number, number] = [1.5, 2.5, 4.0];

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function normalizePlatform(platform: string | null | undefined): string | null {
  if (platform === null || platform === undefined) return null;
  const cleaned = platform.trim().toUpperCase();
  return cleaned ? cleaned : null;
}

export interface TransferOverrides {
  leg1PlatformOverride?: string | null;
  leg1PlatformVerifiedOverride?: boolean | null;
  leg2PlatformOverride?: string | null;
  leg2PlatformVerifiedOverride?: boolean | null;
  extraTransferMinutes?: number;
}

export function estimateTransferTime(
  journey: Journey,
  overrides: TransferOverrides = {}
): TransferEstimate {
  const p1 = normalizePlatform(
    overrides.leg1PlatformOverride !== undefined
      ? overrides.leg1PlatformOverride
      : journey.leg1.platform
  );
  const p2 = normalizePlatform(
    overrides.leg2PlatformOverride !== undefined
      ? overrides.leg2PlatformOverride
      : journey.leg2.platform
  );
  const v1 =
    overrides.leg1PlatformVerifiedOverride !== undefined &&
    overrides.leg1PlatformVerifiedOverride !== null
      ? overrides.leg1PlatformVerifiedOverride
      : journey.leg1.platform_verified;
  const v2 =
    overrides.leg2PlatformVerifiedOverride !== undefined &&
    overrides.leg2PlatformVerifiedOverride !== null
      ? overrides.leg2PlatformVerifiedOverride
      : journey.leg2.platform_verified;

  const platformsVerified = Boolean(v1 && v2 && p1 !== null && p2 !== null);
  const samePlatform = Boolean(platformsVerified && p1 === p2);

  const factors: string[] = [];
  let [tMin, tMode, tMax] = samePlatform
    ? [...SAME_PLATFORM_BASE]
    : [...(LAYOUT_BASE_RANGES[journey.station_layout] || LAYOUT_BASE_RANGES.major_junction_overbridge)];

  if (samePlatform) {
    factors.push(`Same verified platform (PF ${p1}) — minimal walk`);
  } else if (p1 && p2 && platformsVerified) {
    factors.push(
      `Platform transfer PF ${p1} → PF ${p2} (${journey.station_layout.replace(/_/g, ' ')})`
    );
  } else {
    tMode += 1.0;
    tMax += 2.5;
    factors.push('Platform assignment unverified — added overbridge contingency');
  }

  const traveller = journey.traveller;
  const hasLuggage = traveller.heavy_luggage || traveller.luggage_count > 0;

  if (traveller.elderly) {
    tMin += samePlatform ? 2.5 : 4.5;
    tMode += samePlatform ? 3.5 : 5.5;
    tMax += samePlatform ? 4.5 : 6.0;
    factors.push('Elderly passenger pace (+4–6 min)');
  }

  if (hasLuggage) {
    const bags = Math.max(1, traveller.luggage_count);
    const heavyBonus = traveller.heavy_luggage ? 1.0 : 0.0;
    if (samePlatform) {
      tMin += 1.0;
      tMode += 1.5 + 0.5 * heavyBonus;
      tMax += 2.0 + heavyBonus;
    } else {
      tMin += Math.min(3.5, 2.0 + 0.75 * bags);
      tMode += Math.min(4.5, 2.5 + 0.85 * bags) + heavyBonus;
      tMax += Math.min(5.5, 2.5 + 1.0 * bags) + heavyBonus;
    }
    factors.push(`Luggage handling (${bags} bag${bags > 1 ? 's' : ''})`);
  }

  if (traveller.wheelchair) {
    if (samePlatform) {
      tMin += 2.0;
      tMode += 3.0;
      tMax += 4.5;
      factors.push('Wheelchair boarding assistance (+2–4.5 min)');
    } else {
      tMin += 6.0;
      tMode += 8.5;
      tMax += 12.0;
      factors.push('Wheelchair ramp/lift & escort transfer (+6–12 min)');
    }
  }

  if (traveller.walking_speed === 'slow') {
    const [dMin, dMode, dMax] = samePlatform ? [1.0, 1.5, 2.0] : [2.0, 3.0, 4.0];
    tMin += dMin;
    tMode += dMode;
    tMax += dMax;
    factors.push(`Slow walking pace (+${Math.round(dMin)}–${Math.round(dMax)} min)`);
  } else if (traveller.walking_speed === 'brisk') {
    const [dMin, dMode, dMax] = samePlatform ? [0.5, 0.5, 1.0] : [1.0, 1.5, 2.0];
    tMin = Math.max(1.0, tMin - dMin);
    tMode = Math.max(tMin + 0.5, tMode - dMode);
    tMax = Math.max(tMode + 0.5, tMax - dMax);
    factors.push(`Brisk walking pace (-${Math.round(dMin)}–${Math.round(dMax)} min)`);
  }

  const extra = overrides.extraTransferMinutes ?? 0.0;
  if (extra !== 0.0) {
    tMin = Math.max(1.0, tMin + extra);
    tMode = Math.max(tMin + 0.5, tMode + extra);
    tMax = Math.max(tMode + 0.5, tMax + extra);
    const sign = extra > 0 ? '+' : '';
    factors.push(`Manual/What-If transfer adjustment (${sign}${Math.round(extra)} min)`);
  }

  return {
    min_minutes: roundTo(tMin, 1),
    mode_minutes: roundTo(tMode, 1),
    max_minutes: roundTo(tMax, 1),
    same_platform: samePlatform,
    platform_verified: platformsVerified,
    from_platform: v1 ? p1 : null,
    to_platform: v2 ? p2 : null,
    factors,
  };
}

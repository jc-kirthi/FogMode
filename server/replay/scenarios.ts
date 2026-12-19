import type { CandidateTrain, Journey, ReplayScenario, ReplayStep } from '../types.ts';

function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60000).toISOString();
}

export function buildAnanyaScenario(journeyId = 'replay-ananya-fog-01'): ReplayScenario {
  const base = '2026-12-18T21:00:00+05:30';

  const journey: Journey = {
    journey_id: journeyId,
    title: 'Home for winter (Replay)',
    leg1: {
      train_number: '12301',
      train_name: 'Howrah Rajdhani (Sim)',
      origin_station: 'NDLS',
      destination_station: 'CNB',
      scheduled_departure: addMinutes(base, -240),
      scheduled_arrival: addMinutes(base, 40), // 21:40
      platform: '2',
      platform_verified: true,
    },
    leg2: {
      train_number: '12419',
      train_name: 'Gomti Express (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 65), // 22:05
      scheduled_arrival: addMinutes(base, 150),
      platform: '4',
      platform_verified: true,
    },
    junction_station: 'CNB',
    station_layout: 'major_junction_overbridge',
    boarding_cutoff_minutes: 3,
    traveller: {
      elderly: true,
      luggage_count: 2,
      heavy_luggage: true,
      wheelchair: false,
      walking_speed: 'normal',
      alert_tone: 'standard',
      language: 'en',
      early_threshold_enabled: true,
      custom_act_threshold: null,
      sns_sms: null,
      sns_email: null,
      sns_push_enabled: true,
    },
    armed: true,
    status: 'ARMED',
    corridor_id: 'NDLS-CNB',
    created_at: addMinutes(base, -20),
  };

  const candidates: CandidateTrain[] = [
    {
      train_number: '12004',
      train_name: 'Lucknow Shatabdi Backup (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 110), // 22:50
      scheduled_arrival: addMinutes(base, 185),
      estimated_delay_minutes: 0.0,
      boarding_cutoff_minutes: 3,
      platform: '4',
      platform_verified: true,
      source: 'SIMULATION_REPLAY',
    },
    {
      train_number: '15012',
      train_name: 'Overnight Mail (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 175), // 23:55
      scheduled_arrival: addMinutes(base, 315),
      estimated_delay_minutes: 5.0,
      boarding_cutoff_minutes: 3,
      platform: '1',
      platform_verified: true,
      source: 'SIMULATION_REPLAY',
    },
    {
      train_number: '14123',
      train_name: 'Late Night Passenger (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 185), // 00:05
      scheduled_arrival: addMinutes(base, 310),
      estimated_delay_minutes: 5.0,
      boarding_cutoff_minutes: 3,
      platform: '7',
      platform_verified: false,
      source: 'SIMULATION_REPLAY',
    },
  ];

  const t2050 = addMinutes(base, -10);
  const t2105 = addMinutes(base, 5);
  const t2120 = addMinutes(base, 20);
  const t2130 = addMinutes(base, 30);
  const t2132 = addMinutes(base, 32);

  const steps: ReplayStep[] = [
    {
      step_index: 0,
      label: 'CALM baseline',
      clock_label: '20:50',
      evaluated_at: t2050,
      description: 'Initial check: Leg 1 is on time (2 min old), Leg 2 +3 min. 25-min buffer looks safe.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t2050,
        leg1_observation: {
          train_number: '12301',
          observed_at: addMinutes(t2050, -2),
          delay_minutes: 0.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '2',
          platform_verified: true,
        },
        leg2_observation: {
          train_number: '12419',
          observed_at: addMinutes(t2050, -2),
          delay_minutes: 3.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '4',
          platform_verified: true,
        },
      },
    },
    {
      step_index: 1,
      label: 'WATCH narrowing buffer',
      clock_label: '21:05',
      evaluated_at: t2105,
      description:
        'Leg 1 slows to +12 min (age 3 min) while Leg 2 slips +10 min. Elder + luggage walk narrows margin -> WATCH.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t2105,
        leg1_observation: {
          train_number: '12301',
          observed_at: addMinutes(t2105, -3),
          delay_minutes: 12.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '2',
          platform_verified: true,
        },
        leg2_observation: {
          train_number: '12419',
          observed_at: addMinutes(t2105, -2),
          delay_minutes: 10.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '4',
          platform_verified: true,
        },
      },
    },
    {
      step_index: 2,
      label: 'UNKNOWN stale feed',
      clock_label: '21:20',
      evaluated_at: t2120,
      description:
        'Train feed goes silent for 14 min (last update 21:06). Uncertainty widens; RailMist reports UNKNOWN rather than safe.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t2120,
        leg1_observation: {
          train_number: '12301',
          observed_at: addMinutes(t2105, 1),
          delay_minutes: 12.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '2',
          platform_verified: true,
        },
      },
    },
    {
      step_index: 3,
      label: 'ACT corridor escalation',
      clock_label: '21:30',
      evaluated_at: t2130,
      description:
        'Feed stays silent (24 min old) while Leg 2 is back near schedule and two upstream trains on NDLS–CNB corridor slip 40+ min late -> ACT with verified 22:50 backup.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t2130,
        leg2_observation: {
          train_number: '12419',
          observed_at: addMinutes(t2130, -2),
          delay_minutes: 4.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Fog Night Replay',
          platform: '4',
          platform_verified: true,
        },
        corridor_observations: [
          {
            train_number: '12305',
            train_name: 'Kolkata Rajdhani (Sim)',
            corridor_id: 'NDLS-CNB',
            delay_minutes: 46.0,
            observed_at: addMinutes(t2130, -4),
            source: 'SIMULATION_REPLAY',
            distance_ahead_km: 32.0,
          },
          {
            train_number: '12560',
            train_name: 'Shiv Ganga Express (Sim)',
            corridor_id: 'NDLS-CNB',
            delay_minutes: 52.0,
            observed_at: addMinutes(t2130, -3),
            source: 'SIMULATION_REPLAY',
            distance_ahead_km: 58.0,
          },
        ],
      },
    },
    {
      step_index: 4,
      label: 'Deduplicated retry check',
      clock_label: '21:32',
      evaluated_at: t2132,
      description:
        'Duplicate scheduler/retry tick arrives 2 min later; conditional write & hysteresis suppress repeat SNS alert.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t2132,
      },
    },
  ];

  return {
    scenario_id: 'ananya_winter_fog',
    title: "Ananya's Winter Fog Night (PPT Worked Example)",
    subtitle:
      'NDLS → CNB → LKO · Elder + 2 bags · CALM → WATCH → UNKNOWN (stale) → ACT + 22:50 backup',
    journey,
    candidates,
    steps,
  };
}

export function buildPlatformShiftScenario(
  journeyId = 'replay-platform-shift-01'
): ReplayScenario {
  const base = '2026-12-19T19:00:00+05:30';

  const journey: Journey = {
    journey_id: journeyId,
    title: 'Platform Shift & Corridor Fog (Replay)',
    leg1: {
      train_number: '12033',
      train_name: 'Kanpur Shatabdi (Sim)',
      origin_station: 'NDLS',
      destination_station: 'CNB',
      scheduled_departure: addMinutes(base, -180),
      scheduled_arrival: addMinutes(base, 30),
      platform: '4',
      platform_verified: true,
    },
    leg2: {
      train_number: '12179',
      train_name: 'Agra Intercity (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 52),
      scheduled_arrival: addMinutes(base, 120),
      platform: '4',
      platform_verified: true,
    },
    junction_station: 'CNB',
    station_layout: 'major_junction_overbridge',
    boarding_cutoff_minutes: 3,
    traveller: {
      elderly: false,
      luggage_count: 1,
      heavy_luggage: false,
      wheelchair: true,
      walking_speed: 'normal',
      alert_tone: 'standard',
      language: 'en',
      early_threshold_enabled: true,
      custom_act_threshold: null,
      sns_sms: null,
      sns_email: null,
      sns_push_enabled: true,
    },
    armed: true,
    status: 'ARMED',
    corridor_id: 'NDLS-CNB-EVENING',
    created_at: addMinutes(base, -15),
  };

  const candidates: CandidateTrain[] = [
    {
      train_number: '12593',
      train_name: 'LKO Garib Rath (Sim)',
      origin_station: 'CNB',
      destination_station: 'LKO',
      scheduled_departure: addMinutes(base, 105),
      scheduled_arrival: addMinutes(base, 165),
      estimated_delay_minutes: 0.0,
      boarding_cutoff_minutes: 3,
      platform: '6',
      platform_verified: true,
      source: 'SIMULATION_REPLAY',
    },
  ];

  const t0 = addMinutes(base, -5);
  const t1 = addMinutes(base, 5);

  const steps: ReplayStep[] = [
    {
      step_index: 0,
      label: 'Same-platform CALM',
      clock_label: '18:55',
      evaluated_at: t0,
      description:
        'Same verified platform (PF 4 → PF 4) keeps wheelchair transfer manageable despite +6 min delay.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t0,
        leg1_observation: {
          train_number: '12033',
          observed_at: addMinutes(t0, -2),
          delay_minutes: 6.0,
          source: 'SIMULATION_REPLAY',
          source_name: 'Platform Shift Replay',
          platform: '4',
          platform_verified: true,
        },
      },
    },
    {
      step_index: 1,
      label: 'Platform change -> ACT',
      clock_label: '19:05',
      evaluated_at: t1,
      description:
        'Leg 2 shifts from PF 4 to PF 9 requiring wheelchair ramp/lift overbridge -> transfer jumps and triggers alert.',
      ingest_payload: {
        journey_id: journeyId,
        evaluated_at: t1,
        platform_update: {
          leg: 'leg2',
          platform: '9',
          verified: true,
        },
      },
    },
  ];

  return {
    scenario_id: 'platform_shift_wheelchair',
    title: 'Platform Shift with Wheelchair Transfer (Replay)',
    subtitle: 'Same-platform PF 4 → PF 9 change triggers immediate transfer & risk recalculation',
    journey,
    candidates,
    steps,
  };
}

export const SCENARIOS: Record<string, (journeyId?: string) => ReplayScenario> = {
  ananya_winter_fog: buildAnanyaScenario,
  platform_shift_wheelchair: buildPlatformShiftScenario,
};

export function listScenariosMetadata() {
  return Object.entries(SCENARIOS).map(([sid, builder]) => {
    const sc = builder();
    return {
      scenario_id: sid,
      title: sc.title,
      subtitle: sc.subtitle,
      step_count: String(sc.steps.length),
      is_simulated: 'true',
    };
  });
}

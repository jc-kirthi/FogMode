import { useEffect, useState, type FormEvent } from 'react';
import { api, type CreateJourneyPayload } from '../api/client';
import type { JourneyDetailResponse, RankedAlternative } from '../api/types';

interface AlternativesViewProps {
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
  onCandidatesUpdated?: () => Promise<void>;
}

export function AlternativesView({
  detail,
  isOffline,
  onCandidatesUpdated,
}: AlternativesViewProps) {
  const [alternatives, setAlternatives] = useState<RankedAlternative[]>(
    detail?.latest_assessment?.alternatives || []
  );
  const [dataLabel, setDataLabel] = useState<string>(
    detail?.latest_assessment?.data_label || 'Cached'
  );
  const [isSimulated, setIsSimulated] = useState<boolean>(
    detail?.latest_assessment?.is_simulated ?? false
  );
  const [loading, setLoading] = useState(false);

  const [trainNo, setTrainNo] = useState('');
  const [trainName, setTrainName] = useState('');
  const [depTime, setDepTime] = useState('');
  const [arrTime, setArrTime] = useState('');
  const [platform, setPlatform] = useState('');
  const [platformVerified, setPlatformVerified] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!detail) return;
    setAlternatives(detail.latest_assessment?.alternatives || []);
    setDataLabel(detail.latest_assessment?.data_label || 'Simulation');
    setIsSimulated(detail.latest_assessment?.is_simulated ?? false);

    if (isOffline) return;
    setLoading(true);
    api
      .getAlternatives(detail.journey.journey_id)
      .then((res) => {
        setAlternatives(res.alternatives);
        setDataLabel(res.data_label);
        setIsSimulated(res.is_simulated);
      })
      .catch(() => {
        // Fallback to detail snapshot if offline
      })
      .finally(() => setLoading(false));
  }, [detail, isOffline]);

  if (!detail) {
    return (
      <div className="card">
        <h2 className="section-title">Alternative Connecting Trains</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or start a replay to view ranked connecting train backups.
        </p>
      </div>
    );
  }

  async function handleAddCandidate(e: FormEvent) {
    e.preventDefault();
    if (!detail || !trainNo.trim() || !depTime || !arrTime) return;
    setSaving(true);
    try {
      const existing: CreateJourneyPayload['candidates'] = detail.candidates.map((c) => ({
        train_number: c.train_number,
        train_name: c.train_name,
        origin_station: detail.journey.junction_station,
        destination_station: detail.journey.leg2.destination_station,
        scheduled_departure: c.scheduled_departure,
        scheduled_arrival: c.scheduled_arrival,
        estimated_delay_minutes: 0,
        boarding_cutoff_minutes: detail.journey.boarding_cutoff_minutes,
        platform: c.platform,
        platform_verified: c.platform_verified,
        source: c.source,
      }));
      existing.push({
        train_number: trainNo.trim(),
        train_name: trainName.trim() || 'Added Backup Train',
        origin_station: detail.journey.junction_station,
        destination_station: detail.journey.leg2.destination_station,
        scheduled_departure: new Date(depTime).toISOString(),
        scheduled_arrival: new Date(arrTime).toISOString(),
        estimated_delay_minutes: 0,
        boarding_cutoff_minutes: detail.journey.boarding_cutoff_minutes,
        platform: platform.trim() || null,
        platform_verified: platformVerified,
        source: 'USER_INPUT',
      });
      await api.setCandidates(detail.journey.journey_id, existing);
      if (onCandidatesUpdated) await onCandidatesUpdated();
      const updated = await api.getAlternatives(detail.journey.journey_id);
      setAlternatives(updated.alternatives);
      setTrainNo('');
      setTrainName('');
      setPlatform('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Smart Alternative Trains</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Ranked by Monte Carlo catch probability, junction wait time, and destination arrival. Unverified platforms are never presented as confirmed.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {isSimulated && <span className="pill pill-sim">{dataLabel}</span>}
            {loading && <span className="pill pill-neutral">Refreshing...</span>}
          </div>
        </div>

        {alternatives.length === 0 ? (
          <p className="muted" style={{ marginTop: 16 }}>
            No alternative candidate trains are attached to this journey yet. Add one below.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
            {alternatives.map((alt) => {
              const pct = Math.round(alt.catch_probability * 100);
              const barColor = pct >= 75 ? '#0f766e' : pct >= 45 ? '#b45309' : '#b91c1c';
              return (
                <div key={alt.train_number} className="kpi-box">
                  <div className="section-header">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="pill pill-neutral">Rank #{alt.rank}</span>
                        <strong style={{ fontSize: '1.05rem' }}>
                          {alt.train_number} · {alt.train_name}
                        </strong>
                        {alt.is_simulated && <span className="pill pill-sim">Simulated</span>}
                      </div>
                      <div className="muted" style={{ marginTop: 4 }}>
                        Expected dep:{' '}
                        <strong className="tabular">
                          {new Date(alt.expected_departure).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </strong>{' '}
                        · Expected arr:{' '}
                        <strong className="tabular">
                          {new Date(alt.expected_arrival).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </strong>{' '}
                        · Wait: <strong className="tabular">{Math.round(alt.wait_minutes)} min</strong>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', minWidth: 140 }}>
                      <div className="tabular" style={{ fontWeight: 800, fontSize: '1.15rem' }}>
                        {pct}% catch
                      </div>
                      <div className="bar-track" style={{ marginTop: 4 }}>
                        <div
                          className="bar-fill"
                          style={{ width: `${pct}%`, background: barColor }}
                        />
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span
                      className={`pill ${alt.platform_verified ? 'pill-live' : 'pill-estimated'}`}
                    >
                      {alt.platform_verified
                        ? `Verified · ${alt.platform_display}`
                        : alt.platform_display}
                    </span>
                    <span className="muted">{alt.explanation}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <form className="card" onSubmit={handleAddCandidate}>
        <h3 style={{ margin: 0 }}>Add Backup Candidate Train</h3>
        <div className="field-grid" style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor="cand-no">Train #</label>
            <input
              id="cand-no"
              value={trainNo}
              onChange={(e) => setTrainNo(e.target.value)}
              placeholder="e.g. 12225"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="cand-name">Train Name</label>
            <input
              id="cand-name"
              value={trainName}
              onChange={(e) => setTrainName(e.target.value)}
              placeholder="e.g. Kaifiyat Express"
            />
          </div>
          <div className="field">
            <label htmlFor="cand-dep">Departure ({detail.journey.junction_station})</label>
            <input
              id="cand-dep"
              type="datetime-local"
              value={depTime}
              onChange={(e) => setDepTime(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="cand-arr">Arrival ({detail.journey.leg2.destination_station})</label>
            <input
              id="cand-arr"
              type="datetime-local"
              value={arrTime}
              onChange={(e) => setArrTime(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="cand-pf">Platform (optional)</label>
            <input
              id="cand-pf"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              placeholder="e.g. 3"
            />
          </div>
        </div>
        <label style={{ display: 'flex', gap: 8, marginTop: 10, fontSize: '0.85rem' }}>
          <input
            type="checkbox"
            checked={platformVerified}
            onChange={(e) => setPlatformVerified(e.target.checked)}
          />
          Platform verified (uncheck if uncertain — Dhundh will hide unverified platform numbers)
        </label>
        <button
          type="submit"
          className="btn btn-secondary btn-sm"
          style={{ marginTop: 12 }}
          disabled={saving || isOffline}
        >
          {saving ? 'Saving Candidate...' : 'Save Candidate & Re-Rank'}
        </button>
      </form>
    </div>
  );
}

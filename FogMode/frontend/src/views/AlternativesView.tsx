import { useEffect, useState, type FormEvent } from 'react';
import { api, type CreateJourneyPayload } from '../api/client';
import type { JourneyDetailResponse, RankedAlternative } from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { UI_COPY, type Lang } from '../i18n/translations';

interface AlternativesViewProps {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
  onCandidatesUpdated?: () => Promise<void>;
}

export function AlternativesView({
  lang,
  detail,
  isOffline,
  onCandidatesUpdated,
}: AlternativesViewProps) {
  const copy = UI_COPY[lang];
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
  const [formErr, setFormErr] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  function toggleCompare(trainNoToToggle: string) {
    setCompareIds((prev) =>
      prev.includes(trainNoToToggle)
        ? prev.filter((id) => id !== trainNoToToggle)
        : prev.length >= 3
        ? [...prev.slice(1), trainNoToToggle]
        : [...prev, trainNoToToggle]
    );
  }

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
        <h2 className="section-title">{copy.alternativesTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or start a replay to view ranked connecting train backups.
        </p>
      </div>
    );
  }

  async function handleAddCandidate(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setFormErr(null);

    if (!trainNo.trim() || !depTime || !arrTime) {
      setFormErr('Train number, departure time, and arrival time are required.');
      return;
    }
    const depDt = new Date(depTime);
    const arrDt = new Date(arrTime);
    if (Number.isNaN(depDt.getTime()) || Number.isNaN(arrDt.getTime())) {
      setFormErr('Please enter valid departure and arrival dates.');
      return;
    }
    if (arrDt <= depDt) {
      setFormErr('Candidate arrival time must be after departure time.');
      return;
    }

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
        scheduled_departure: depDt.toISOString(),
        scheduled_arrival: arrDt.toISOString(),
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
      setDepTime('');
      setArrTime('');
      setPlatform('');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to save candidate train');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveCandidate(targetTrainNo: string) {
    if (!detail) return;
    setSaving(true);
    setFormErr(null);
    try {
      const remaining: CreateJourneyPayload['candidates'] = detail.candidates
        .filter((c) => c.train_number !== targetTrainNo)
        .map((c) => ({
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
      await api.setCandidates(detail.journey.journey_id, remaining);
      if (onCandidatesUpdated) await onCandidatesUpdated();
      const updated = await api.getAlternatives(detail.journey.journey_id);
      setAlternatives(updated.alternatives);
      setCompareIds((prev) => prev.filter((id) => id !== targetTrainNo));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to remove candidate');
    } finally {
      setSaving(false);
    }
  }

  const assessment = detail.latest_assessment;
  const topRescue = alternatives[0] || null;
  const comparedAlts = alternatives.filter((a) => compareIds.includes(a.train_number));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {assessment && assessment.state !== 'CALM' && (
        <section className={`card hero-card hero-${assessment.state}`}>
          <div className="section-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <StateBadge state={assessment.state} />
              <strong>Smart Connection Rescue</strong>
            </div>
            <span className="pill pill-neutral">Advisory Only · No Auto-Booking</span>
          </div>
          <p style={{ margin: '8px 0 0' }}>
            Current connection miss risk is{' '}
            <strong className="tabular">{Math.round(assessment.p_miss * 100)}%</strong>.{' '}
            {topRescue
              ? `Best backup option is ${topRescue.train_number} (${topRescue.train_name}) with ${Math.round(
                  topRescue.catch_probability * 100
                )}% catch probability and ~${Math.round(topRescue.wait_minutes)} min wait.`
              : 'Add backup candidates below so Dhundh can rank feasible connections.'}
          </p>
        </section>
      )}

      <div className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">{copy.alternativesTitle}</h2>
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

                  <div style={{ marginTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span
                        className={`pill ${alt.platform_verified ? 'pill-live' : 'pill-estimated'}`}
                      >
                        {alt.platform_verified
                          ? `Verified · ${alt.platform_display}`
                          : alt.platform_display}
                      </span>
                      <span className="muted">{alt.explanation}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <label style={{ display: 'flex', gap: 6, fontSize: '0.82rem', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={compareIds.includes(alt.train_number)}
                          onChange={() => toggleCompare(alt.train_number)}
                        />
                        Compare
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={saving || isOffline}
                        onClick={() => void handleRemoveCandidate(alt.train_number)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {comparedAlts.length >= 2 && (
        <section className="card">
          <h3 style={{ margin: 0 }}>Side-by-Side Alternative Comparison</h3>
          <div style={{ overflowX: 'auto', marginTop: 10 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  {comparedAlts.map((a) => (
                    <th key={a.train_number}>
                      {a.train_number} · {a.train_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Rank</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number}>#{a.rank}</td>
                  ))}
                </tr>
                <tr>
                  <td>Catch Probability</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number} className="tabular">
                      <strong>{Math.round(a.catch_probability * 100)}%</strong>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Expected Wait</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number} className="tabular">
                      {Math.round(a.wait_minutes)} min
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Expected Departure</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number} className="tabular">
                      {new Date(a.expected_departure).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Expected Arrival</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number} className="tabular">
                      {new Date(a.expected_arrival).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Platform</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number}>
                      {a.platform_verified ? `Verified · ${a.platform_display}` : a.platform_display}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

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
        {formErr && (
          <div className="banner banner-error" role="alert" style={{ marginTop: 10 }}>
            <span>{formErr}</span>
          </div>
        )}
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

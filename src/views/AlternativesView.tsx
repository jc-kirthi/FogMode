import { useEffect, useState, type FormEvent } from 'react';
import { api, type CreateJourneyPayload } from '../api/client';
import type { JourneyDetailResponse, RankedAlternative } from '../api/types';
import { StateBadge } from '../components/StateBadge';
import { AsyncState } from '../components/AsyncState';
import { UI_COPY, type Lang } from '../i18n/translations';

interface AlternativesViewProps {
  lang: Lang;
  detail: JourneyDetailResponse | null;
  isOffline: boolean;
  onCandidatesUpdated?: () => Promise<void>;
}

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
  const [loadError, setLoadError] = useState<string | null>(null);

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
    setLoadError(null);
    api
      .getAlternatives(detail.journey.journey_id)
      .then((res) => {
        setAlternatives(res.alternatives);
        setDataLabel(res.data_label);
        setIsSimulated(res.is_simulated);
      })
      .catch(() => setLoadError('Unable to refresh alternative journeys. Showing the last available assessment if present.'))
      .finally(() => setLoading(false));
  }, [detail, isOffline]);

  if (!detail) {
    return (
      <section className="panel">
        <h2 className="section-title">{copy.alternativesTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or start a replay to view the connecting train departure board.
        </p>
      </section>
    );
  }

  const refreshAlternatives = () => {
    if (!detail || isOffline) return;
    setLoading(true);
    setLoadError(null);
    api
      .getAlternatives(detail.journey.journey_id)
      .then((res) => {
        setAlternatives(res.alternatives);
        setDataLabel(res.data_label);
        setIsSimulated(res.is_simulated);
      })
      .catch(() => setLoadError('Unable to refresh alternative journeys.'))
      .finally(() => setLoading(false));
  };

  const asyncState = (
    <AsyncState
      loading={loading}
      loadingText="Refreshing alternative journeys…"
      error={loadError}
      onRetry={refreshAlternatives}
      offline={isOffline}
    />
  );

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {asyncState}
      {assessment && assessment.state !== 'CALM' && (
        <section className={`verdict-band verdict-${assessment.state}`}>
          <div className="verdict-header">
            <div>
              <div className="meta-line" style={{ marginBottom: 4 }}>
                <StateBadge state={assessment.state} />
                <span className="meta-sep" aria-hidden="true">·</span>
                <strong>Connection Rescue Advisory</strong>
              </div>
              <p style={{ margin: '6px 0 0' }}>
                Current connection miss risk is{' '}
                <strong className="tabular">{Math.round(assessment.p_miss * 100)}%</strong>.{' '}
                {topRescue
                  ? `Recommended backup is ${topRescue.train_number} (${topRescue.train_name}) with ${Math.round(
                      topRescue.catch_probability * 100
                    )}% catch probability and ~${Math.round(topRescue.wait_minutes)} min wait.`
                  : 'Add backup departures below so RailMist can rank feasible connections.'}
              </p>
            </div>
            <span className="quiet-meta">Advisory only · No auto-booking</span>
          </div>
        </section>
      )}

      {/* Professional Railway Departure Board */}
      <section className="panel">
        <div className="header-row">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
              {copy.alternativesTitle} · {detail.journey.junction_station} →{' '}
              {detail.journey.leg2.destination_station}
            </h1>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Ranked by Monte Carlo catch probability, junction wait time, and destination arrival. Unverified platform numbers are never shown as confirmed.
            </p>
          </div>
          <div className="meta-line">
            {isSimulated && <span className="meta-tag-sim">{dataLabel}</span>}
            {loading && <span className="quiet-meta">Refreshing board...</span>}
          </div>
        </div>

        {alternatives.length === 0 ? (
          <p className="muted" style={{ marginTop: 16 }}>
            No backup trains are attached to this journey yet. Add one below.
          </p>
        ) : (
          <>
            {/* Desktop Departure Board Table */}
            <div className="desktop-board-wrap board-table-wrap" style={{ marginTop: 16 }}>
              <table className="board-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Train</th>
                    <th>Departure</th>
                    <th>Arrival</th>
                    <th>Wait</th>
                    <th>Catch Prob</th>
                    <th>Platform</th>
                    <th>Recommendation Reason</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {alternatives.map((alt) => {
                    const pct = Math.round(alt.catch_probability * 100);
                    const barColor =
                      pct >= 75
                        ? 'var(--signal-calm)'
                        : pct >= 45
                        ? 'var(--signal-watch)'
                        : 'var(--signal-act)';
                    const isRecommended = alt.rank === 1;
                    return (
                      <tr
                        key={alt.train_number}
                        className={isRecommended ? 'board-row-recommended' : ''}
                      >
                        <td>
                          <span className="mono" style={{ fontWeight: 700 }}>
                            #{alt.rank}
                          </span>
                          {isRecommended && (
                            <div
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: 'var(--signal-calm)',
                              }}
                            >
                              RECOMMENDED
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mono" style={{ fontWeight: 700 }}>
                            {alt.train_number}
                          </div>
                          <div style={{ fontWeight: 600 }}>{alt.train_name}</div>
                        </td>
                        <td className="mono">{formatClock(alt.expected_departure)}</td>
                        <td className="mono">{formatClock(alt.expected_arrival)}</td>
                        <td className="tabular">{Math.round(alt.wait_minutes)}m</td>
                        <td style={{ minWidth: 110 }}>
                          <div className="tabular" style={{ fontWeight: 700 }}>
                            {pct}%
                          </div>
                          <div className="bar-track" style={{ marginTop: 4 }}>
                            <div
                              className="bar-fill"
                              style={{ width: `${pct}%`, background: barColor }}
                            />
                          </div>
                        </td>
                        <td>
                          <span
                            className={
                              alt.platform_verified ? 'meta-fresh-Live' : 'meta-fresh-Estimated'
                            }
                          >
                            {alt.platform_verified
                              ? `Verified · ${alt.platform_display}`
                              : alt.platform_display}
                          </span>
                        </td>
                        <td style={{ maxWidth: 260 }} className="muted">
                          {alt.explanation}
                        </td>
                        <td>
                          <div className="action-row" style={{ gap: 8 }}>
                            <label className="check-option" style={{ fontSize: '0.8rem' }}>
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
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Departure Cards */}
            <div className="mobile-board-list" style={{ marginTop: 16 }}>
              {alternatives.map((alt) => {
                const pct = Math.round(alt.catch_probability * 100);
                const barColor =
                  pct >= 75
                    ? 'var(--signal-calm)'
                    : pct >= 45
                    ? 'var(--signal-watch)'
                    : 'var(--signal-act)';
                return (
                  <div
                    key={alt.train_number}
                    className="panel-subtle"
                    style={
                      alt.rank === 1
                        ? {
                            background: 'var(--signal-calm-bg)',
                            borderColor: 'var(--signal-calm-border)',
                          }
                        : undefined
                    }
                  >
                    <div className="header-row" style={{ alignItems: 'center' }}>
                      <div>
                        <span className="quiet-meta mono">
                          #{alt.rank} {alt.rank === 1 ? '· RECOMMENDED' : ''}
                        </span>
                        <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                          <span className="mono">{alt.train_number}</span> · {alt.train_name}
                        </div>
                      </div>
                      <div className="tabular" style={{ fontWeight: 800, fontSize: '1.1rem' }}>
                        {pct}% catch
                      </div>
                    </div>

                    <div className="bar-track" style={{ margin: '8px 0' }}>
                      <div
                        className="bar-fill"
                        style={{ width: `${pct}%`, background: barColor }}
                      />
                    </div>

                    <div className="meta-line">
                      <span>Dep <strong className="mono">{formatClock(alt.expected_departure)}</strong></span>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span>Arr <strong className="mono">{formatClock(alt.expected_arrival)}</strong></span>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span>Wait <strong>{Math.round(alt.wait_minutes)}m</strong></span>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span>
                        {alt.platform_verified
                          ? `Verified · ${alt.platform_display}`
                          : alt.platform_display}
                      </span>
                    </div>

                    <p className="muted" style={{ margin: '8px 0' }}>
                      {alt.explanation}
                    </p>

                    <div className="action-row" style={{ justifyContent: 'space-between' }}>
                      <label className="check-option">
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
                );
              })}
            </div>
          </>
        )}
      </section>

      {comparedAlts.length >= 2 && (
        <section className="panel">
          <h2 className="section-title">Side-by-Side Comparison</h2>
          <div className="board-table-wrap" style={{ marginTop: 12 }}>
            <table className="board-table">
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
                    <td key={a.train_number} className="mono">
                      #{a.rank}
                    </td>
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
                    <td key={a.train_number} className="mono">
                      {formatClock(a.expected_departure)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Expected Arrival</td>
                  {comparedAlts.map((a) => (
                    <td key={a.train_number} className="mono">
                      {formatClock(a.expected_arrival)}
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

      {/* Add Backup Train Form */}
      <form className="panel" onSubmit={handleAddCandidate}>
        <h2 className="section-title">Add Backup Connecting Train</h2>
        <div className="field-grid" style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor="cand-no">Train Number</label>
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
        <label className="check-option" style={{ marginTop: 10 }}>
          <input
            type="checkbox"
            checked={platformVerified}
            onChange={(e) => setPlatformVerified(e.target.checked)}
          />
          Platform verified (uncheck if uncertain — RailMist hides unverified platform numbers)
        </label>
        {formErr && (
          <div className="notice-strip notice-error" role="alert" style={{ marginTop: 10 }}>
            <span>{formErr}</span>
          </div>
        )}
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          style={{ marginTop: 12 }}
          disabled={saving || isOffline}
        >
          {saving ? 'Saving Candidate...' : 'Save Candidate & Re-Rank'}
        </button>
      </form>
    </div>
  );
}

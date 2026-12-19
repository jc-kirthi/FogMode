import { useEffect, useState, type FormEvent } from 'react';
import type {
  JourneyDetailResponse,
  JourneySummaryItem,
  StationLayout,
} from '../api/types';
import type { CreateJourneyPayload, api } from '../api/client';
import { StateBadge } from '../components/StateBadge';
import { UI_COPY, type Lang } from '../i18n/translations';

interface MyJourneyViewProps {
  lang: Lang;
  journeys: JourneySummaryItem[];
  detail: JourneyDetailResponse | null;
  busy: boolean;
  onSelectJourney: (journeyId: string) => void;
  onPreviewDeparture: (departure: string) => void;
  onCreateJourney: (payload: CreateJourneyPayload, armNow?: boolean) => Promise<void>;
  onUpdateJourney: (
    journeyId: string,
    payload: Parameters<typeof api.updateJourney>[1]
  ) => Promise<void>;
  onArm: (journeyId: string) => Promise<void>;
  onDisarm: (
    journeyId: string,
    payload: {
      outcome: string;
      caught_original_leg2: boolean | null;
      took_backup_train: string | null;
      notes: string;
    }
  ) => Promise<void>;
}

function toLocalDateTimeInput(offsetMinutes: number): string {
  const dt = new Date(Date.now() + offsetMinutes * 60000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

function isoToLocalInput(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

function formatPreviewTime(val: string): string {
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '--:--';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function MyJourneyView({
  lang,
  journeys,
  detail,
  busy,
  onSelectJourney,
  onPreviewDeparture,
  onCreateJourney,
  onUpdateJourney,
  onArm,
  onDisarm,
}: MyJourneyViewProps) {
  const copy = UI_COPY[lang];
  const [title, setTitle] = useState('');
  const [corridorId, setCorridorId] = useState('');
  const [junction, setJunction] = useState('');
  const [layout, setLayout] = useState<StationLayout>('major_junction_overbridge');
  const [cutoff, setCutoff] = useState(3);

  const [leg1No, setLeg1No] = useState('');
  const [leg1Name, setLeg1Name] = useState('');
  const [leg1Orig, setLeg1Orig] = useState('');
  const [leg1Dep, setLeg1Dep] = useState(() => toLocalDateTimeInput(-180));
  const [leg1Arr, setLeg1Arr] = useState(() => toLocalDateTimeInput(40));
  const [leg1Pf, setLeg1Pf] = useState('');
  const [leg1PfVerified, setLeg1PfVerified] = useState(true);

  const [leg2No, setLeg2No] = useState('');
  const [leg2Name, setLeg2Name] = useState('');
  const [leg2Dest, setLeg2Dest] = useState('');
  const [leg2Dep, setLeg2Dep] = useState(() => toLocalDateTimeInput(65));
  const [leg2Arr, setLeg2Arr] = useState(() => toLocalDateTimeInput(165));
  const [leg2Pf, setLeg2Pf] = useState('');
  const [leg2PfVerified, setLeg2PfVerified] = useState(true);

  const [elderly, setElderly] = useState(false);
  const [luggageCount, setLuggageCount] = useState(0);
  const [wheelchair, setWheelchair] = useState(false);
  const [walkingSpeed, setWalkingSpeed] = useState<'slow' | 'normal' | 'brisk'>('normal');

  const [backupNo, setBackupNo] = useState('');
  const [backupName, setBackupName] = useState('');
  const [backupDep, setBackupDep] = useState(() => toLocalDateTimeInput(110));
  const [backupArr, setBackupArr] = useState(() => toLocalDateTimeInput(205));
  const [backupPf, setBackupPf] = useState('');
  const [backupPfVerified, setBackupPfVerified] = useState(true);

  const [disarmOutcome, setDisarmOutcome] = useState('TOOK_BACKUP');
  const [disarmBackup, setDisarmBackup] = useState('');
  const [disarmNotes, setDisarmNotes] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [armOnCreate, setArmOnCreate] = useState(true);

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCutoff, setEditCutoff] = useState(3);
  const [editLayout, setEditLayout] = useState<StationLayout>('major_junction_overbridge');
  const [editLeg1Arr, setEditLeg1Arr] = useState('');
  const [editLeg1Pf, setEditLeg1Pf] = useState('');
  const [editLeg1PfVer, setEditLeg1PfVer] = useState(true);
  const [editLeg2Dep, setEditLeg2Dep] = useState('');
  const [editLeg2Pf, setEditLeg2Pf] = useState('');
  const [editLeg2PfVer, setEditLeg2PfVer] = useState(true);
  const [editErr, setEditErr] = useState<string | null>(null);

  useEffect(() => {
    if (!detail) {
      setEditing(false);
      return;
    }
    if (editing) return;
    syncEditFields(detail);
  }, [detail, editing]);

  function syncEditFields(current: JourneyDetailResponse) {
    setEditTitle(current.journey.title);
    setEditCutoff(current.journey.boarding_cutoff_minutes);
    setEditLayout(current.journey.station_layout);
    setEditLeg1Arr(isoToLocalInput(current.journey.leg1.scheduled_arrival));
    setEditLeg1Pf(current.journey.leg1.platform || '');
    setEditLeg1PfVer(current.journey.leg1.platform_verified);
    setEditLeg2Dep(isoToLocalInput(current.journey.leg2.scheduled_departure));
    setEditLeg2Pf(current.journey.leg2.platform || '');
    setEditLeg2PfVer(current.journey.leg2.platform_verified);
    setEditErr(null);
  }

  useEffect(() => {
    onPreviewDeparture(leg1Dep);
  }, [leg1Dep, onPreviewDeparture]);

  const previewArr1 = new Date(leg1Arr);
  const previewDep2 = new Date(leg2Dep);
  const previewBufferMin =
    !Number.isNaN(previewArr1.getTime()) && !Number.isNaN(previewDep2.getTime())
      ? Math.round((previewDep2.getTime() - previewArr1.getTime()) / 60000)
      : null;

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setEditErr(null);
    const l1Arr = new Date(editLeg1Arr);
    const l2Dep = new Date(editLeg2Dep);
    if (Number.isNaN(l1Arr.getTime()) || Number.isNaN(l2Dep.getTime())) {
      setEditErr('Please enter valid dates for First Train arrival and Connecting Train departure.');
      return;
    }
    if (l2Dep <= l1Arr) {
      setEditErr('Connecting Train scheduled departure must be after First Train scheduled arrival.');
      return;
    }
    await onUpdateJourney(detail.journey.journey_id, {
      title: editTitle.trim(),
      boarding_cutoff_minutes: editCutoff,
      station_layout: editLayout,
      leg1: {
        ...detail.journey.leg1,
        scheduled_arrival: l1Arr.toISOString(),
        platform: editLeg1Pf.trim() || null,
        platform_verified: editLeg1PfVer,
      },
      leg2: {
        ...detail.journey.leg2,
        scheduled_departure: l2Dep.toISOString(),
        platform: editLeg2Pf.trim() || null,
        platform_verified: editLeg2PfVer,
      },
    });
    setEditing(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormErr(null);

    const d1Dep = new Date(leg1Dep);
    const d1Arr = new Date(leg1Arr);
    const d2Dep = new Date(leg2Dep);
    const d2Arr = new Date(leg2Arr);
    if ([d1Dep, d1Arr, d2Dep, d2Arr].some((d) => Number.isNaN(d.getTime()))) {
      setFormErr('Please enter valid departure and arrival dates/times for both trains.');
      return;
    }
    if (!title.trim() || !leg1No.trim() || !leg1Name.trim() || !leg2No.trim() || !leg2Name.trim() || !corridorId.trim()) {
      setFormErr('Enter a journey title, corridor, and both train numbers and names.');
      return;
    }
    if (d1Arr <= d1Dep) {
      setFormErr('First train arrival must be after its departure.');
      return;
    }
    if (d2Dep <= d1Arr) {
      setFormErr('Connecting train departure must be after first train arrival.');
      return;
    }
    if (d2Arr <= d2Dep) {
      setFormErr('Connecting train arrival must be after its departure.');
      return;
    }
    if (leg1Orig.trim().length < 2 || junction.trim().length < 2 || leg2Dest.trim().length < 2) {
      setFormErr('Station codes must be at least 2 characters.');
      return;
    }
    if (backupNo.trim()) {
      const bDep = new Date(backupDep);
      const bArr = new Date(backupArr);
      if (Number.isNaN(bDep.getTime()) || Number.isNaN(bArr.getTime())) {
        setFormErr('Please enter valid departure and arrival times for the backup train.');
        return;
      }
      if (bArr <= bDep) {
        setFormErr('Backup train arrival must be after its departure.');
        return;
      }
    }

    const toIso = (val: string) => new Date(val).toISOString();
    const candidates: CreateJourneyPayload['candidates'] = backupNo.trim()
      ? [
          {
            train_number: backupNo.trim(),
            train_name: backupName.trim() || 'Backup Express',
            origin_station: junction.trim().toUpperCase(),
            destination_station: leg2Dest.trim().toUpperCase(),
            scheduled_departure: toIso(backupDep),
            scheduled_arrival: toIso(backupArr),
            estimated_delay_minutes: 0,
            boarding_cutoff_minutes: cutoff,
            platform: backupPf.trim() || null,
            platform_verified: backupPfVerified,
            source: 'USER_INPUT',
          },
        ]
      : [];

    await onCreateJourney(
      {
        title: title.trim(),
        corridor_id: corridorId.trim().toUpperCase(),
        junction_station: junction.trim().toUpperCase(),
        station_layout: layout,
        boarding_cutoff_minutes: cutoff,
        leg1: {
          train_number: leg1No.trim(),
          train_name: leg1Name.trim(),
          origin_station: leg1Orig.trim().toUpperCase(),
          destination_station: junction.trim().toUpperCase(),
          scheduled_departure: toIso(leg1Dep),
          scheduled_arrival: toIso(leg1Arr),
          platform: leg1Pf.trim() || null,
          platform_verified: leg1PfVerified,
        },
        leg2: {
          train_number: leg2No.trim(),
          train_name: leg2Name.trim(),
          origin_station: junction.trim().toUpperCase(),
          destination_station: leg2Dest.trim().toUpperCase(),
          scheduled_departure: toIso(leg2Dep),
          scheduled_arrival: toIso(leg2Arr),
          platform: leg2Pf.trim() || null,
          platform_verified: leg2PfVerified,
        },
        traveller: {
          elderly,
          luggage_count: luggageCount,
          heavy_luggage: luggageCount >= 2,
          wheelchair,
          walking_speed: walkingSpeed,
          alert_tone: 'standard',
          language: lang,
          early_threshold_enabled: true,
          custom_act_threshold: null,
          sns_sms: null,
          sns_email: null,
          sns_push_enabled: true,
        },
        candidates,
      },
      armOnCreate
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Active Journey Status & Arm/Disarm */}
      {detail && (
        <section className="panel">
          <div className="header-row">
            <div>
              <h2 className="section-title">{detail.journey.title}</h2>
              <p className="muted" style={{ margin: '4px 0 0' }}>
                <span className="mono">{detail.journey.leg1.train_number}</span> (
                {detail.journey.leg1.origin_station} → {detail.journey.junction_station}) +{' '}
                <span className="mono">{detail.journey.leg2.train_number}</span> (
                {detail.journey.junction_station} → {detail.journey.leg2.destination_station})
              </p>
            </div>
            <div className="action-row">
              {detail.latest_assessment && <StateBadge state={detail.latest_assessment.state} />}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy || detail.journey.status === 'COMPLETED'}
                onClick={() => {
                  if (!editing) syncEditFields(detail);
                  setEditing(!editing);
                }}
              >
                {editing ? 'Cancel Edit' : 'Edit Itinerary'}
              </button>
              {!detail.journey.armed ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || detail.journey.status === 'COMPLETED'}
                  onClick={() => onArm(detail.journey.journey_id)}
                >
                  {copy.armMonitoring}
                </button>
              ) : (
                <span className="meta-line">
                  <span className="meta-fresh-Live">Monitoring Active</span>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span className="quiet-meta">{detail.schedule?.schedule_name}</span>
                </span>
              )}
            </div>
          </div>

          {editing && (
            <form onSubmit={handleEditSubmit}>
              <hr className="panel-divider" />
              <strong style={{ fontSize: '0.92rem' }}>Edit Active Journey Details</strong>
              <div className="field-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <label htmlFor="ed-title">Trip Title</label>
                  <input
                    id="ed-title"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-layout">Station Layout</label>
                  <select
                    id="ed-layout"
                    value={editLayout}
                    onChange={(e) => setEditLayout(e.target.value as StationLayout)}
                  >
                    <option value="major_junction_overbridge">Major Junction Overbridge</option>
                    <option value="small_overbridge">Small Single Overbridge</option>
                    <option value="subway_escalator">Subway / Escalator</option>
                    <option value="terminal_concourse">Terminal Concourse</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ed-cut">Boarding Cutoff (min)</label>
                  <input
                    id="ed-cut"
                    type="number"
                    min={1}
                    max={30}
                    value={editCutoff}
                    onChange={(e) => setEditCutoff(Number(e.target.value))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-l1-arr">Train 1 Junction Arrival</label>
                  <input
                    id="ed-l1-arr"
                    type="datetime-local"
                    value={editLeg1Arr}
                    onChange={(e) => setEditLeg1Arr(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-l1-pf">Train 1 Platform</label>
                  <input
                    id="ed-l1-pf"
                    value={editLeg1Pf}
                    onChange={(e) => setEditLeg1Pf(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-l2-dep">Train 2 Junction Departure</label>
                  <input
                    id="ed-l2-dep"
                    type="datetime-local"
                    value={editLeg2Dep}
                    onChange={(e) => setEditLeg2Dep(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-l2-pf">Train 2 Platform</label>
                  <input
                    id="ed-l2-pf"
                    value={editLeg2Pf}
                    onChange={(e) => setEditLeg2Pf(e.target.value)}
                  />
                </div>
              </div>
              <div className="action-row" style={{ marginTop: 10 }}>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={editLeg1PfVer}
                    onChange={(e) => setEditLeg1PfVer(e.target.checked)}
                  />
                  Train 1 platform verified
                </label>
                <label className="check-option">
                  <input
                    type="checkbox"
                    checked={editLeg2PfVer}
                    onChange={(e) => setEditLeg2PfVer(e.target.checked)}
                  />
                  Train 2 platform verified
                </label>
              </div>
              {editErr && (
                <div className="notice-strip notice-error" role="alert" style={{ marginTop: 10 }}>
                  <span>{editErr}</span>
                </div>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                style={{ marginTop: 12 }}
                disabled={busy}
              >
                Save Updates &amp; Recalculate
              </button>
            </form>
          )}

          {detail.journey.armed && (
            <div>
              <hr className="panel-divider" />
              <strong style={{ fontSize: '0.9rem' }}>Close &amp; Archive Journey</strong>
              <div className="field-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <label htmlFor="disarm-outcome">Trip Outcome</label>
                  <select
                    id="disarm-outcome"
                    value={disarmOutcome}
                    onChange={(e) => setDisarmOutcome(e.target.value)}
                  >
                    <option value="CAUGHT_ORIGINAL">Caught original connecting train</option>
                    <option value="TOOK_BACKUP">Took alternative train</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="disarm-backup">Backup train taken (optional)</label>
                  <input
                    id="disarm-backup"
                    value={disarmBackup}
                    placeholder="e.g. 12004"
                    onChange={(e) => setDisarmBackup(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="disarm-notes">Notes</label>
                  <input
                    id="disarm-notes"
                    value={disarmNotes}
                    placeholder="Optional outcome notes"
                    onChange={(e) => setDisarmNotes(e.target.value)}
                  />
                </div>
              </div>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ marginTop: 12 }}
                disabled={busy}
                onClick={() =>
                  onDisarm(detail.journey.journey_id, {
                    outcome: disarmOutcome,
                    caught_original_leg2: disarmOutcome === 'CAUGHT_ORIGINAL',
                    took_backup_train: disarmBackup.trim() || null,
                    notes: disarmNotes.trim(),
                  })
                }
              >
                {copy.disarmJourney}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Saved Journeys Table */}
      {journeys.length > 0 && (
        <section className="panel">
          <h2 className="section-title">Saved Journeys ({journeys.length})</h2>
          <div className="board-table-wrap" style={{ marginTop: 12 }}>
            <table className="board-table">
              <thead>
                <tr>
                  <th>Journey</th>
                  <th>Connection Route</th>
                  <th>Monitoring</th>
                  <th>Signal</th>
                  <th>Switch</th>
                </tr>
              </thead>
              <tbody>
                {journeys.map((item) => (
                  <tr key={item.journey.journey_id}>
                    <td>
                      <strong>{item.journey.title}</strong>
                    </td>
                    <td className="mono">
                      {item.journey.leg1.train_number} → {item.journey.junction_station} →{' '}
                      {item.journey.leg2.train_number}
                    </td>
                    <td>{item.journey.armed ? 'Armed' : item.journey.status}</td>
                    <td>
                      {item.latest_assessment ? (
                        <StateBadge state={item.latest_assessment.state} />
                      ) : (
                        <span className="quiet-meta">Not evaluated</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onSelectJourney(item.journey.journey_id)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Guided 5-Step Two-Train Journey Builder */}
      <form className="panel" onSubmit={handleSubmit}>
        <h2 className="section-title">Plan a Two-Train Connection</h2>
        <p className="muted" style={{ marginTop: 4 }}>
          Follow the five steps below to configure your trains, junction transfer requirements, and backup service.
        </p>
        <p className="planner-data-note">{copy.plannerDataNote}</p>

        {/* Visual Route Preview before saving */}
        <div className="journey-preview-band" style={{ marginTop: 14 }}>
          <div className="quiet-meta" style={{ fontWeight: 700, marginBottom: 8 }}>
            Live Route Preview
          </div>
          <div className="rail-timeline">
            <div className="rail-leg-block" style={{ background: 'var(--bg-surface)' }}>
              <div className="rail-leg-head">
                <span className="rail-train-no">
                  {leg1No || '-----'} · {leg1Name || 'First Train'}
                </span>
                <span className="quiet-meta mono">
                  {leg1PfVerified && leg1Pf ? `PF ${leg1Pf}` : 'PF unverified'}
                </span>
              </div>
              <div className="muted">
                {leg1Orig.toUpperCase() || 'ORIG'} → <strong>{junction.toUpperCase() || 'JUNC'}</strong>
              </div>
              <div className="mono quiet-meta">
                Dep {formatPreviewTime(leg1Dep)} → Arr {formatPreviewTime(leg1Arr)}
              </div>
            </div>

            <div className="rail-transfer-node">
              <div className="quiet-meta" style={{ fontWeight: 700 }}>
                Transfer at {junction.toUpperCase() || 'JUNC'}
              </div>
              <div className="mono" style={{ fontSize: '1.05rem', fontWeight: 700, marginTop: 2 }}>
                {previewBufferMin !== null ? `${previewBufferMin} min buffer` : 'Set times'}
              </div>
              <div className="quiet-meta">Cutoff {cutoff} min</div>
            </div>

            <div className="rail-leg-block" style={{ background: 'var(--bg-surface)' }}>
              <div className="rail-leg-head">
                <span className="rail-train-no">
                  {leg2No || '-----'} · {leg2Name || 'Connecting Train'}
                </span>
                <span className="quiet-meta mono">
                  {leg2PfVerified && leg2Pf ? `PF ${leg2Pf}` : 'PF unverified'}
                </span>
              </div>
              <div className="muted">
                <strong>{junction.toUpperCase() || 'JUNC'}</strong> → {leg2Dest.toUpperCase() || 'DEST'}
              </div>
              <div className="mono quiet-meta">
                Dep {formatPreviewTime(leg2Dep)} → Arr {formatPreviewTime(leg2Arr)}
              </div>
            </div>
          </div>
        </div>

        <hr className="panel-divider" />

        {/* Step 1: First Train Details */}
        <div className="step-heading">
          <span className="step-num">01</span>
          <h3 className="subsection-title">First Train (Inbound to Junction)</h3>
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="j-title">Trip Name</label>
            <input id="j-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l1-no">Train Number</label>
            <input id="l1-no" value={leg1No} onChange={(e) => setLeg1No(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l1-name">Train Name</label>
            <input id="l1-name" value={leg1Name} onChange={(e) => setLeg1Name(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l1-orig">Origin Station Code</label>
            <input id="l1-orig" value={leg1Orig} onChange={(e) => setLeg1Orig(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l1-dep">Scheduled Departure</label>
            <input
              id="l1-dep"
              type="datetime-local"
              value={leg1Dep}
              onChange={(e) => {
                setLeg1Dep(e.target.value);
                onPreviewDeparture(e.target.value);
              }}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="l1-arr">Scheduled Junction Arrival</label>
            <input
              id="l1-arr"
              type="datetime-local"
              value={leg1Arr}
              onChange={(e) => setLeg1Arr(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="l1-pf">Arrival Platform</label>
            <input id="l1-pf" value={leg1Pf} onChange={(e) => setLeg1Pf(e.target.value)} />
          </div>
        </div>
        <label className="check-option" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={leg1PfVerified}
            onChange={(e) => setLeg1PfVerified(e.target.checked)}
          />
          First train platform verified
        </label>

        <hr className="panel-divider" />

        {/* Step 2: Connecting Train Details */}
        <div className="step-heading">
          <span className="step-num">02</span>
          <h3 className="subsection-title">Connecting Train (Departing Junction)</h3>
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="l2-no">Train Number</label>
            <input id="l2-no" value={leg2No} onChange={(e) => setLeg2No(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l2-name">Train Name</label>
            <input id="l2-name" value={leg2Name} onChange={(e) => setLeg2Name(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l2-dest">Destination Station Code</label>
            <input id="l2-dest" value={leg2Dest} onChange={(e) => setLeg2Dest(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="l2-dep">Scheduled Junction Departure</label>
            <input
              id="l2-dep"
              type="datetime-local"
              value={leg2Dep}
              onChange={(e) => setLeg2Dep(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="l2-arr">Scheduled Destination Arrival</label>
            <input
              id="l2-arr"
              type="datetime-local"
              value={leg2Arr}
              onChange={(e) => setLeg2Arr(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="l2-pf">Departure Platform</label>
            <input id="l2-pf" value={leg2Pf} onChange={(e) => setLeg2Pf(e.target.value)} />
          </div>
        </div>
        <label className="check-option" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={leg2PfVerified}
            onChange={(e) => setLeg2PfVerified(e.target.checked)}
          />
          Connecting train platform verified
        </label>

        <hr className="panel-divider" />

        {/* Step 3: Connection Station */}
        <div className="step-heading">
          <span className="step-num">03</span>
          <h3 className="subsection-title">Connection Station &amp; Corridor</h3>
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="j-junc">Junction Station Code</label>
            <input id="j-junc" value={junction} onChange={(e) => setJunction(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="j-corr">Fog Corridor</label>
            <input id="j-corr" value={corridorId} onChange={(e) => setCorridorId(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="j-layout">Station Layout</label>
            <select
              id="j-layout"
              value={layout}
              onChange={(e) => setLayout(e.target.value as StationLayout)}
            >
              <option value="major_junction_overbridge">Major Junction Overbridge</option>
              <option value="small_overbridge">Small Single Overbridge</option>
              <option value="subway_escalator">Subway / Escalator</option>
              <option value="terminal_concourse">Terminal Concourse</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="j-cut">Boarding Cutoff (min)</label>
            <input
              id="j-cut"
              type="number"
              min={1}
              max={20}
              value={cutoff}
              onChange={(e) => setCutoff(Number(e.target.value))}
            />
          </div>
        </div>

        <hr className="panel-divider" />

        {/* Step 4: Passenger Requirements */}
        <div className="step-heading">
          <span className="step-num">04</span>
          <h3 className="subsection-title">Passenger Requirements</h3>
        </div>
        <div className="action-row" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className={`toggle-btn ${elderly ? 'active' : ''}`}
            onClick={() => setElderly(!elderly)}
          >
            Elderly Passenger
          </button>
          <button
            type="button"
            className={`toggle-btn ${wheelchair ? 'active' : ''}`}
            onClick={() => setWheelchair(!wheelchair)}
          >
            Wheelchair Assistance
          </button>
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="luggage-cnt">Luggage Bags</label>
            <input
              id="luggage-cnt"
              type="number"
              min={0}
              max={8}
              value={luggageCount}
              onChange={(e) => setLuggageCount(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="walk-speed">Walking Pace</label>
            <select
              id="walk-speed"
              value={walkingSpeed}
              onChange={(e) => setWalkingSpeed(e.target.value as 'slow' | 'normal' | 'brisk')}
            >
              <option value="slow">Slow (+2–4 min overbridge buffer)</option>
              <option value="normal">Normal</option>
              <option value="brisk">Brisk (-1–2 min)</option>
            </select>
          </div>
        </div>

        <hr className="panel-divider" />

        {/* Step 5: Backup Alternatives */}
        <div className="step-heading">
          <span className="step-num">05</span>
          <h3 className="subsection-title">Backup Alternative Train (Optional)</h3>
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="bk-no">Backup Train Number</label>
            <input id="bk-no" value={backupNo} onChange={(e) => setBackupNo(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="bk-name">Backup Train Name</label>
            <input id="bk-name" value={backupName} onChange={(e) => setBackupName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="bk-dep">Departure</label>
            <input
              id="bk-dep"
              type="datetime-local"
              value={backupDep}
              onChange={(e) => setBackupDep(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="bk-arr">Arrival</label>
            <input
              id="bk-arr"
              type="datetime-local"
              value={backupArr}
              onChange={(e) => setBackupArr(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="bk-pf">Platform</label>
            <input id="bk-pf" value={backupPf} onChange={(e) => setBackupPf(e.target.value)} />
          </div>
        </div>
        <label className="check-option" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={backupPfVerified}
            onChange={(e) => setBackupPfVerified(e.target.checked)}
          />
          Backup platform verified
        </label>

        {formErr && (
          <div className="notice-strip notice-error" role="alert" style={{ marginTop: 14 }}>
            <span>{formErr}</span>
          </div>
        )}

        <hr className="panel-divider" />

        <div className="header-row" style={{ alignItems: 'center' }}>
          <label className="check-option">
            <input
              type="checkbox"
              checked={armOnCreate}
              onChange={(e) => setArmOnCreate(e.target.checked)}
            />
            Start monitoring immediately after saving
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {armOnCreate ? copy.protectConnection : 'Save Journey Draft'}
          </button>
        </div>
      </form>
    </div>
  );
}

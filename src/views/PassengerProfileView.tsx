import { useEffect, useState, type FormEvent } from 'react';
import type { JourneyDetailResponse, TravellerProfile } from '../api/types';
import { UI_COPY, type Lang } from '../i18n/translations';

interface PassengerProfileViewProps {
  detail: JourneyDetailResponse | null;
  lang: Lang;
  busy: boolean;
  onSaveProfile: (profile: TravellerProfile) => Promise<void>;
}

export function PassengerProfileView({
  detail,
  lang,
  busy,
  onSaveProfile,
}: PassengerProfileViewProps) {
  const copy = UI_COPY[lang];
  const current = detail?.journey.traveller;
  const [elderly, setElderly] = useState(current?.elderly ?? false);
  const [wheelchair, setWheelchair] = useState(current?.wheelchair ?? false);
  const [luggageCount, setLuggageCount] = useState(current?.luggage_count ?? 0);
  const [heavyLuggage, setHeavyLuggage] = useState(current?.heavy_luggage ?? false);
  const [walkingSpeed, setWalkingSpeed] = useState<'slow' | 'normal' | 'brisk'>(
    current?.walking_speed ?? 'normal'
  );
  const [alertTone, setAlertTone] = useState<'gentle' | 'standard' | 'early'>(
    current?.alert_tone ?? 'standard'
  );
  const [earlyEnabled, setEarlyEnabled] = useState(current?.early_threshold_enabled ?? true);
  const [useCustomThresh, setUseCustomThresh] = useState(current?.custom_act_threshold !== null);
  const [customThreshPct, setCustomThreshPct] = useState(
    Math.round((current?.custom_act_threshold ?? 0.42) * 100)
  );
  const [profileLang, setProfileLang] = useState<'en' | 'hi'>(current?.language ?? lang);
  const [sms, setSms] = useState(current?.sns_sms ?? '');
  const [email, setEmail] = useState(current?.sns_email ?? '');
  const [pushEnabled, setPushEnabled] = useState(current?.sns_push_enabled ?? true);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!current) return;
    setElderly(current.elderly);
    setWheelchair(current.wheelchair);
    setLuggageCount(current.luggage_count);
    setHeavyLuggage(current.heavy_luggage);
    setWalkingSpeed(current.walking_speed ?? 'normal');
    setAlertTone(current.alert_tone);
    setEarlyEnabled(current.early_threshold_enabled);
    setUseCustomThresh(current.custom_act_threshold !== null);
    setCustomThreshPct(Math.round((current.custom_act_threshold ?? 0.42) * 100));
    setProfileLang(current.language);
    setSms(current.sns_sms ?? '');
    setEmail(current.sns_email ?? '');
    setPushEnabled(current.sns_push_enabled);
  }, [current]);

  if (!detail) {
    return (
      <section className="panel">
        <h2 className="section-title">{copy.profileTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Create or select a journey (or start a simulation) to adjust mobility assistance, alert thresholds, and delivery preferences.
        </p>
      </section>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSavedMsg(null);
    await onSaveProfile({
      elderly,
      luggage_count: luggageCount,
      heavy_luggage: heavyLuggage,
      wheelchair,
      walking_speed: walkingSpeed,
      alert_tone: alertTone,
      language: profileLang,
      early_threshold_enabled: earlyEnabled,
      custom_act_threshold: useCustomThresh ? customThreshPct / 100 : null,
      sns_sms: sms.trim() || null,
      sns_email: email.trim() || null,
      sns_push_enabled: pushEnabled,
    });
    setSavedMsg('Preferences saved and connection risk recalculated.');
  }

  return (
    <form className="panel" onSubmit={handleSubmit}>
      <h1 className="editorial-title" style={{ fontSize: '1.35rem' }}>
        {copy.profileTitle}
      </h1>
      <p className="muted" style={{ marginTop: 4 }}>
        Adjusts junction transfer walk duration and how early RailMist escalates connection alerts.
      </p>

      <hr className="panel-divider" />

      {/* Section 1: Mobility & Transfer Pace */}
      <div className="step-heading">
        <span className="step-num">01</span>
        <h2 className="subsection-title">Mobility &amp; Transfer Pace</h2>
      </div>
      <div className="action-row" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`toggle-btn ${elderly ? 'active' : ''}`}
          onClick={() => setElderly(!elderly)}
        >
          Elderly Traveller
        </button>
        <button
          type="button"
          className={`toggle-btn ${wheelchair ? 'active' : ''}`}
          onClick={() => setWheelchair(!wheelchair)}
        >
          Wheelchair Assistance
        </button>
        <button
          type="button"
          className={`toggle-btn ${heavyLuggage ? 'active' : ''}`}
          onClick={() => setHeavyLuggage(!heavyLuggage)}
        >
          Heavy Luggage
        </button>
      </div>

      <div className="field-grid">
        <div className="field">
          <label htmlFor="prof-bags">Luggage Count</label>
          <input
            id="prof-bags"
            type="number"
            min={0}
            max={10}
            value={luggageCount}
            onChange={(e) => setLuggageCount(Number(e.target.value))}
          />
        </div>
        <div className="field">
          <label htmlFor="prof-walk">Walking Pace</label>
          <select
            id="prof-walk"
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

      {/* Section 2: Alert Sensitivity & Language */}
      <div className="step-heading">
        <span className="step-num">02</span>
        <h2 className="subsection-title">Alert Sensitivity &amp; Language</h2>
      </div>
      <div className="field-grid">
        <div className="field">
          <label htmlFor="prof-tone">Alert Timing Preference</label>
          <select
            id="prof-tone"
            value={alertTone}
            onChange={(e) => setAlertTone(e.target.value as 'gentle' | 'standard' | 'early')}
          >
            <option value="standard">Standard (Balanced policy)</option>
            <option value="early">Early (Warn sooner on delays)</option>
            <option value="gentle">Gentle (Minimize alert noise)</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="prof-lang">App &amp; Alert Language</label>
          <select
            id="prof-lang"
            value={profileLang}
            onChange={(e) => setProfileLang(e.target.value as 'en' | 'hi')}
          >
            <option value="en">English</option>
            <option value="hi">Hindi (हिंदी)</option>
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
        <label className="check-option">
          <input
            type="checkbox"
            checked={earlyEnabled}
            onChange={(e) => setEarlyEnabled(e.target.checked)}
          />
          Enable earlier ACT escalation (42%) for elderly / wheelchair / early preference (default is 50%)
        </label>
        <label className="check-option">
          <input
            type="checkbox"
            checked={useCustomThresh}
            onChange={(e) => setUseCustomThresh(e.target.checked)}
          />
          Set custom ACT threshold: <strong className="tabular">{customThreshPct}%</strong>
        </label>
        {useCustomThresh && (
          <div className="field" style={{ maxWidth: 320 }}>
            <input
              type="range"
              min={25}
              max={70}
              value={customThreshPct}
              onChange={(e) => setCustomThreshPct(Number(e.target.value))}
            />
          </div>
        )}
      </div>

      <hr className="panel-divider" />

      {/* Section 3: Delivery Channels */}
      <div className="step-heading">
        <span className="step-num">03</span>
        <h2 className="subsection-title">Alert Delivery Channels (Local Emulator)</h2>
      </div>
      <div className="field-grid">
        <div className="field">
          <label htmlFor="prof-sms">Mobile Number for SMS (optional)</label>
          <input
            id="prof-sms"
            placeholder="+9198XXXXXXXX"
            value={sms}
            onChange={(e) => setSms(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="prof-email">Email Address (optional)</label>
          <input
            id="prof-email"
            type="email"
            placeholder="traveller@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label className="check-option">
            <input
              type="checkbox"
              checked={pushEnabled}
              onChange={(e) => setPushEnabled(e.target.checked)}
            />
            Enable Push Notifications
          </label>
        </div>
      </div>

      <hr className="panel-divider" />

      <div className="action-row">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Save Preferences &amp; Recalculate
        </button>
        {savedMsg && <span className="meta-fresh-Live">{savedMsg}</span>}
      </div>
    </form>
  );
}

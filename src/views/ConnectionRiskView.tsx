import type { JourneyDetailResponse } from '../api/types';
import { FreshnessPill } from '../components/FreshnessPill';
import { StateBadge } from '../components/StateBadge';
import { MarginPercentileChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';

export function ConnectionRiskView({
  lang,
  detail,
}: {
  lang: Lang;
  detail: JourneyDetailResponse | null;
}) {
  const copy = UI_COPY[lang];
  const assessment = detail?.latest_assessment;
  if (!detail || !assessment) {
    return (
      <div className="card">
        <h2 className="section-title">{copy.connectionRiskTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select and arm a journey or launch a replay to inspect the 2,000-sample Monte Carlo breakdown.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className={`card hero-card hero-${assessment.state}`}>
        <div className="section-header">
          <div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <StateBadge state={assessment.state} />
              <FreshnessPill
                freshness={assessment.leg1_freshness}
                dataLabel={assessment.data_label}
              />
            </div>
            <div className="hero-number tabular">
              {(assessment.p_miss * 100).toFixed(1)}% Probability of Missing
            </div>
            <p className="muted" style={{ margin: 0 }}>
              Computed from <strong>{assessment.sample_count.toLocaleString()}</strong> Monte Carlo trials evaluating{' '}
              <code>P(miss) = Pr[A1 + T &gt; D2 - c]</code>
            </p>
          </div>
        </div>

        <div style={{ marginTop: 16 }}>
          <MarginPercentileChart assessment={assessment} />
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="section-title">Arrival &amp; Transfer Estimates</h2>
          <div className="grid-2" style={{ marginTop: 12 }}>
            <div className="kpi-box">
              <div className="kpi-label">Leg 1 Expected Delay</div>
              <div className="kpi-value tabular">+{assessment.leg1_expected_delay_minutes} min</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Leg 2 Expected Delay</div>
              <div className="kpi-value tabular">+{assessment.leg2_expected_delay_minutes} min</div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Transfer Range (Min–Mode–Max)</div>
              <div className="kpi-value tabular">
                {assessment.transfer.min_minutes} / {assessment.transfer.mode_minutes} /{' '}
                {assessment.transfer.max_minutes} min
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Saved by Leg 2 Delay</div>
              <div className="kpi-value tabular">{assessment.saved_by_leg2_delay_pct}% trials</div>
            </div>
          </div>

          <ul className="why-list" style={{ marginTop: 14 }}>
            {assessment.transfer.factors.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 className="section-title">Alert Policy &amp; Uncertainty</h2>
          <div className="grid-2" style={{ marginTop: 12 }}>
            <div className="kpi-box">
              <div className="kpi-label">Expected Miss Cost vs False Alarm</div>
              <div className="kpi-value tabular">
                {assessment.alert_decision.expected_miss_cost} vs{' '}
                {assessment.alert_decision.false_alarm_cost}
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Action Lead Time</div>
              <div className="kpi-value tabular">
                {assessment.alert_decision.lead_time_minutes} min
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">Feed Spread (Sigma)</div>
              <div className="kpi-value tabular">
                ±{assessment.leg1_freshness.uncertainty_spread_minutes} min
              </div>
            </div>
            <div className="kpi-box">
              <div className="kpi-label">ACT Threshold Active</div>
              <div className="kpi-value tabular">
                &gt;{Math.round(assessment.alert_decision.act_threshold_used * 100)}%
              </div>
            </div>
          </div>
          <p style={{ marginTop: 12, fontSize: '0.88rem' }}>
            <strong>Threshold Rule:</strong> {assessment.alert_decision.threshold_explanation}
          </p>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            <strong>Policy Decision:</strong> {assessment.alert_decision.reason}
          </p>
        </section>
      </div>

      <section className="card">
        <div className="section-header">
          <h2 className="section-title">Decision Explanation Engine (Deterministic + Monte Carlo)</h2>
          <span className="pill pill-neutral">Transparent Rules · Not ML/AI</span>
        </div>
        {detail.decision_explanation ? (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="kpi-box" style={{ background: '#f8fafc' }}>
              <strong>Plain-Language Summary</strong>
              <p style={{ margin: '6px 0 0', lineHeight: 1.5 }}>{detail.decision_explanation.narrative}</p>
            </div>
            <div className="grid-2">
              <div className="kpi-box">
                <div className="kpi-label">Information Received</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.information_received}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Data Freshness</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.data_freshness}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Transfer Needed</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.transfer_needed}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Connection Margin</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.connection_margin}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Fog Influence</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.fog_influence}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Recommended Next Action</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem', fontWeight: 600 }}>
                  {detail.decision_explanation.next_action}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <ul className="why-list">
            {assessment.why_factors.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="section-title">Detailed Factor Trace</h2>
        <ul className="why-list">
          {assessment.why_factors.map((w, idx) => (
            <li key={idx}>{w}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

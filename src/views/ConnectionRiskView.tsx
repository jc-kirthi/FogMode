import type { JourneyDetailResponse } from '../api/types';
import { FreshnessPill } from '../components/FreshnessPill';
import { JourneyTimeline } from '../components/JourneyTimeline';
import { StateBadge } from '../components/StateBadge';
import { MarginPercentileChart } from '../components/SvgCharts';
import { UI_COPY, type Lang } from '../i18n/translations';

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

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
      <section className="panel">
        <h2 className="section-title">{copy.connectionRiskTitle}</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          Select a journey or start a fog-night simulation to inspect transfer feasibility and connection risk.
        </p>
      </section>
    );
  }

  const journey = detail.journey;
  const expArr1 = new Date(
    new Date(journey.leg1.scheduled_arrival).getTime() +
      assessment.leg1_expected_delay_minutes * 60000
  );
  const expDep2 = new Date(
    new Date(journey.leg2.scheduled_departure).getTime() +
      assessment.leg2_expected_delay_minutes * 60000
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Primary Missed-Connection Probability Hero */}
      <section className={`verdict-band verdict-${assessment.state}`}>
        <div className="verdict-header">
          <div>
            <h1 className="editorial-title" style={{ fontSize: '1.45rem' }}>
              {copy.connectionRiskTitle}
            </h1>
            <div className="verdict-route-line">
              <span className="mono">{journey.leg1.train_number}</span>
              <span>({journey.leg1.origin_station} → {journey.junction_station})</span>
              <span aria-hidden="true">·</span>
              <span className="mono">{journey.leg2.train_number}</span>
              <span>({journey.junction_station} → {journey.leg2.destination_station})</span>
            </div>
          </div>
          <StateBadge state={assessment.state} />
        </div>

        <div className="verdict-body">
          <div className="verdict-prob-block">
            <FreshnessPill
              freshness={assessment.leg1_freshness}
              dataLabel={assessment.data_label}
            />
            <div className={`verdict-big-num verdict-num-${assessment.state}`}>
              {(assessment.p_miss * 100).toFixed(1)}%
            </div>
            <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
              Missed-connection probability
            </div>
            <p className="quiet-meta tabular" style={{ margin: '8px 0 0' }}>
              {assessment.sample_count.toLocaleString()} Monte Carlo trials · Uncertainty ±
              {assessment.leg1_freshness.uncertainty_spread_minutes}m
            </p>
          </div>

          <div>
            <JourneyTimeline journey={journey} assessment={assessment} />
            <div style={{ marginTop: 14 }}>
              <MarginPercentileChart assessment={assessment} />
            </div>
          </div>
        </div>
      </section>

      {/* Timing, Transfer & Uncertainty Strips */}
      <div className="split-2">
        <section className="panel">
          <h2 className="section-title">Transfer Timing &amp; Margin</h2>
          <div className="stat-strip" style={{ marginTop: 8 }}>
            <div className="stat-cell">
              <div className="stat-label">Estimated Arrival (Train 1)</div>
              <div className="stat-value mono">
                {formatClock(expArr1.toISOString())}{' '}
                <span className="quiet-meta">(+{assessment.leg1_expected_delay_minutes}m)</span>
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Transfer Duration</div>
              <div className="stat-value tabular">
                {assessment.transfer.min_minutes}–{assessment.transfer.max_minutes} min
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Estimated Departure (Train 2)</div>
              <div className="stat-value mono">
                {formatClock(expDep2.toISOString())}{' '}
                <span className="quiet-meta">(+{assessment.leg2_expected_delay_minutes}m)</span>
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Connection Margin (p50)</div>
              <div className="stat-value tabular">
                {assessment.margin_p50_minutes} min
              </div>
            </div>
          </div>

          <ul className="editorial-list" style={{ marginTop: 14 }}>
            {assessment.transfer.factors.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2 className="section-title">Freshness, Uncertainty &amp; Alert Policy</h2>
          <div className="stat-strip" style={{ marginTop: 8 }}>
            <div className="stat-cell">
              <div className="stat-label">Feed Freshness</div>
              <div className="stat-value">
                {assessment.leg1_freshness.label}{' '}
                <span className="quiet-meta tabular">
                  ({Math.round(assessment.leg1_freshness.age_minutes)}m old)
                </span>
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Uncertainty Spread (Sigma)</div>
              <div className="stat-value tabular">
                ±{assessment.leg1_freshness.uncertainty_spread_minutes} min
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Saved by Train 2 Delay</div>
              <div className="stat-value tabular">
                {assessment.saved_by_leg2_delay_pct}% of trials
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Active ACT Threshold</div>
              <div className="stat-value tabular">
                &gt;{Math.round(assessment.alert_decision.act_threshold_used * 100)}% (Lead{' '}
                {assessment.alert_decision.lead_time_minutes}m)
              </div>
            </div>
          </div>

          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.88rem' }}>
            <div>
              <strong>Threshold Rule:</strong> {assessment.alert_decision.threshold_explanation}
            </div>
            <div className="muted">
              <strong>Policy Outcome:</strong> {assessment.alert_decision.reason}
            </div>
          </div>
        </section>
      </div>

      {/* Readable "Why this risk?" Explanation */}
      <section className="panel">
        <div className="header-row" style={{ alignItems: 'center' }}>
          <h2 className="section-title">Why this risk?</h2>
          <span className="quiet-meta">Deterministic rules + 2,000-trial Monte Carlo</span>
        </div>

        {detail.decision_explanation ? (
          <>
            <div className="panel-subtle" style={{ marginTop: 14 }}>
              <strong style={{ fontSize: '0.92rem' }}>Passenger Summary</strong>
              <p style={{ margin: '6px 0 0', lineHeight: 1.55 }}>
                {detail.decision_explanation.narrative}
              </p>
            </div>

            <div className="stat-strip" style={{ marginTop: 14 }}>
              <div className="stat-cell">
                <div className="stat-label">Information Received</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.information_received}
                </div>
              </div>
              <div className="stat-cell">
                <div className="stat-label">Data Freshness</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.data_freshness}
                </div>
              </div>
              <div className="stat-cell">
                <div className="stat-label">Transfer Needed</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.transfer_needed}
                </div>
              </div>
              <div className="stat-cell">
                <div className="stat-label">Connection Margin</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.connection_margin}
                </div>
              </div>
              <div className="stat-cell">
                <div className="stat-label">Fog Influence</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem' }}>
                  {detail.decision_explanation.fog_influence}
                </div>
              </div>
              <div className="stat-cell">
                <div className="stat-label">Recommended Next Action</div>
                <div style={{ marginTop: 4, fontSize: '0.88rem', fontWeight: 700 }}>
                  {detail.decision_explanation.next_action}
                </div>
              </div>
            </div>
          </>
        ) : (
          <ul className="editorial-list" style={{ marginTop: 12 }}>
            {assessment.why_factors.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        )}

        <hr className="panel-divider" />
        <h3 className="subsection-title">Factor Trace</h3>
        <ul className="editorial-list" style={{ marginTop: 10 }}>
          {assessment.why_factors.map((w, idx) => (
            <li key={idx}>{w}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

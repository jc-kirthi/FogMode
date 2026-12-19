import type { NavSection, Lang } from '../i18n/translations';
import { UI_COPY } from '../i18n/translations';
import type { AtmosphereTheme, FogIntensity } from '../lib/atmosphere';

interface HomeViewProps {
  lang: Lang;
  theme: AtmosphereTheme;
  intensity: FogIntensity;
  onNavigate: (section: NavSection) => void;
}

export function HomeView({ lang, theme, intensity, onNavigate }: HomeViewProps) {
  const copy = UI_COPY[lang];

  function scrollTo(id: string) {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto'
      : 'smooth';
    document.getElementById(id)?.scrollIntoView({ behavior, block: 'start' });
  }

  return (
    <div className="home-page">
      <section className="hero-cinematic" data-theme={theme} data-intensity={intensity}>
        <div className="hero-scene" aria-hidden="true">
          <div className="hero-sun" />
          <div className="hero-horizon" />
          <svg className="hero-rail-art" viewBox="0 0 900 520" preserveAspectRatio="xMidYMid slice">
            <defs>
              <linearGradient id="railmist-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0d1d2b" stopOpacity=".12" />
                <stop offset="1" stopColor="#142b3a" stopOpacity=".92" />
              </linearGradient>
              <linearGradient id="railmist-headlight" x1="0" y1=".5" x2="1" y2=".5">
                <stop offset="0" stopColor="#f4dba1" stopOpacity=".35" />
                <stop offset="1" stopColor="#f4dba1" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="railmist-train" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#dce8ed" />
                <stop offset="1" stopColor="#7f9bad" />
              </linearGradient>
              <pattern id="railmist-sleepers" width="38" height="38" patternTransform="rotate(-12)" patternUnits="userSpaceOnUse">
                <path d="M0 0h38" stroke="#a9b5b9" strokeOpacity=".36" strokeWidth="5" />
              </pattern>
            </defs>
            <rect width="900" height="520" fill="url(#railmist-sky)" />
            <path d="M0 307Q126 256 238 297q114-60 230-6 114-56 224 7 110-48 208-18v240H0Z" fill="#192d3a" fillOpacity=".75" />
            <path d="M431 299 493 299 820 403 96 403Z" fill="url(#railmist-headlight)" opacity=".55" />
            <path d="M434 278h41c13 0 23 10 23 23v28h-87v-28c0-13 10-23 23-23Z" fill="url(#railmist-train)" />
            <path d="M443 287h23v15h-23zM471 287h17v15h-17z" fill="#203744" />
            <path d="M411 323h108v12H411z" fill="#314c5b" />
            <path d="M418 335h94" stroke="#90a5af" strokeWidth="3" />
            <circle cx="424" cy="322" r="4" fill="#f7e5b7" />
            <circle cx="505" cy="322" r="4" fill="#f7e5b7" />
            <circle cx="430" cy="337" r="4" fill="#132631" />
            <circle cx="499" cy="337" r="4" fill="#132631" />
            <path d="M0 520 420 340h60L126 520Z" fill="#101d26" />
            <path d="M900 520 480 340h-60l354 180Z" fill="#101d26" />
            <path d="M20 520 448 340M880 520 452 340" stroke="#b6c3c6" strokeOpacity=".64" strokeWidth="5" />
            <path d="M110 520h680L475 355H425Z" fill="url(#railmist-sleepers)" opacity=".78" />
            <path d="M0 374h900M0 420h900M0 472h900" stroke="#d6e0e1" strokeOpacity=".08" />
            <path d="M80 287h4v72h-4zM812 266h4v82h-4z" fill="#263c48" />
            <circle cx="82" cy="285" r="7" fill="#f4cf83" />
            <circle cx="814" cy="264" r="7" fill="#f4cf83" />
          </svg>
          <span className="hero-fog hero-fog-one" />
          <span className="hero-fog hero-fog-two" />
          <span className="hero-fog hero-fog-three" />
          <span className="hero-vignette" />
        </div>

        <header className="hero-navigation">
          <div className="hero-wordmark">
            <span className="brand-mark" aria-hidden="true">R</span>
            <span>RAILMIST</span>
          </div>
          <nav aria-label="Home navigation">
            <button type="button" className="hero-nav-link active" onClick={() => scrollTo('home-top')}>
              {copy.homeNavHome}
            </button>
            <button type="button" className="hero-nav-link" onClick={() => onNavigate('dashboard')}>
              {copy.homeNavDashboard}
            </button>
            <button type="button" className="hero-nav-link" onClick={() => scrollTo('how-it-works')}>
              {copy.homeNavHow}
            </button>
            <button type="button" className="hero-nav-link" onClick={() => scrollTo('features')}>
              {copy.homeNavFeatures}
            </button>
            <button type="button" className="btn btn-hero-nav" onClick={() => onNavigate('my-journey')}>
              {copy.homePrimaryCta}
            </button>
            <button type="button" className="hero-nav-profile" onClick={() => onNavigate('profile')}>
              {copy.homeNavProfile}
            </button>
          </nav>
        </header>

        <div className="hero-content" id="home-top">
          <div className="hero-copy">
            <div className="hero-eyebrow"><span />{copy.homeEyebrow}</div>
            <p className="hero-product-name">RAILMIST</p>
            <h1>{copy.homeTitle}</h1>
            <p className="hero-description">{copy.homeBody}</p>
            <div className="hero-actions">
              <button type="button" className="btn btn-hero-primary" onClick={() => onNavigate('my-journey')}>
                {copy.homePrimaryCta}<span aria-hidden="true">↗</span>
              </button>
              <button type="button" className="btn btn-hero-secondary" onClick={() => scrollTo('how-it-works')}>
                {copy.homeSecondaryCta}<span aria-hidden="true">↓</span>
              </button>
            </div>
            <div className="hero-assurance">
              <span className="assurance-dot" />
              <span>{copy.visualOnly}</span>
            </div>
          </div>
          <div className="hero-scene-caption" aria-hidden="true">
            <span className="caption-line" />
            <span>YOUR CONNECTION, IN VIEW</span>
          </div>
        </div>

        <div className="hero-bottom">
          <span className="hero-scroll-hint"><span className="scroll-indicator" />SCROLL TO EXPLORE</span>
          <span className="hero-time-theme">{theme.toUpperCase()} ATMOSPHERE · {intensity.toUpperCase()} VISUAL FOG</span>
        </div>
      </section>

      <section className="home-intro" id="how-it-works">
        <div className="section-intro">
          <span className="section-kicker">{copy.homeTrustLabel}</span>
          <h2>{copy.homeHowTitle}</h2>
          <p>{copy.homeHowBody}</p>
        </div>
        <div className="home-steps">
          <article className="home-step-card">
            <span className="home-step-index">01 / PLAN</span>
            <span className="home-step-icon" aria-hidden="true">↗</span>
            <h3>{copy.homeStepPlan}</h3>
            <p>{copy.homeStepPlanBody}</p>
            <button type="button" className="text-link" onClick={() => onNavigate('my-journey')}>
              {copy.startPlanning} <span aria-hidden="true">→</span>
            </button>
          </article>
          <article className="home-step-card">
            <span className="home-step-index">02 / PROTECT</span>
            <span className="home-step-icon" aria-hidden="true">◎</span>
            <h3>{copy.homeStepProtect}</h3>
            <p>{copy.homeStepProtectBody}</p>
            <button type="button" className="text-link" onClick={() => onNavigate('connection-risk')}>
              {copy.viewConnectionRisk} <span aria-hidden="true">→</span>
            </button>
          </article>
          <article className="home-step-card">
            <span className="home-step-index">03 / RESPOND</span>
            <span className="home-step-icon" aria-hidden="true">↠</span>
            <h3>{copy.homeStepRespond}</h3>
            <p>{copy.homeStepRespondBody}</p>
            <button type="button" className="text-link" onClick={() => onNavigate('alternatives')}>
              {copy.exploreAlternatives} <span aria-hidden="true">→</span>
            </button>
          </article>
        </div>
      </section>

      <section className="home-features" id="features">
        <div className="feature-heading">
          <span className="section-kicker">{copy.homeEyebrow}</span>
          <h2>{copy.featuresTitle}</h2>
        </div>
        <div className="feature-list">
          <article>
            <span className="feature-number">01</span>
            <div><h3>{copy.homeRiskTitle}</h3><p>{copy.homeRiskBody}</p></div>
          </article>
          <article>
            <span className="feature-number">02</span>
            <div><h3>{copy.homeTransferTitle}</h3><p>{copy.homeTransferBody}</p></div>
          </article>
          <article>
            <span className="feature-number">03</span>
            <div><h3>{copy.homeFreshnessTitle}</h3><p>{copy.homeFreshnessBody}</p></div>
          </article>
        </div>
      </section>

      <footer className="home-footer">
        <div className="hero-wordmark"><span className="brand-mark" aria-hidden="true">R</span><span>RAILMIST</span></div>
        <span>{copy.tagline}</span>
        <button type="button" className="text-link" onClick={() => onNavigate('my-journey')}>
          {copy.homePrimaryCta} <span aria-hidden="true">→</span>
        </button>
      </footer>
    </div>
  );
}

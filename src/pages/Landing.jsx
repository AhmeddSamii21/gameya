import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { STRINGS } from "../i18n";
import { PeriodToggle } from "./Pricing";

function BellIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function ChartIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3v18h18" />
      <path d="M8 17v-5" />
      <path d="M13 17V8" />
      <path d="M18 17v-8" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function scrollToId(id) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

const BENEFITS = [
  { icon: <BellIcon />, titleKey: "benefitRemindTitle", textKey: "benefitRemindText" },
  { icon: <LinkIcon />, titleKey: "benefitLinkTitle", textKey: "benefitLinkText" },
  { icon: <ChartIcon />, titleKey: "benefitStatsTitle", textKey: "benefitStatsText" },
];

const STEPS = [
  { titleKey: "howStep1Title", textKey: "howStep1Text" },
  { titleKey: "howStep2Title", textKey: "howStep2Text" },
  { titleKey: "howStep3Title", textKey: "howStep3Text" },
];

const FREE_FEATURES = ["freeFeature1", "freeFeature2", "freeFeature3", "freeFeature4"];
const PRO_FEATURES = ["proFeature1", "proFeature2", "proFeature3"];

export function Landing({ lang, onLangChange, t }) {
  const [params] = useSearchParams();
  const showSignInPrompt = params.get("prompt") === "signin";
  const [period, setPeriod] = useState("annual");
  const annual = period === "annual";

  return (
    <div className="page landing-page">
      <header className="lp-header">
        <div className="lp-brand">
          <span className="lp-logo" aria-hidden="true">ج</span>
          <span className="lp-brand-name">{t.defaultLedgerName}</span>
        </div>
        <nav className="lp-nav" aria-label={t.mainNavAria}>
          <button type="button" className="lp-nav-link" onClick={() => scrollToId("lp-features")}>
            {t.featuresLink}
          </button>
          <button type="button" className="lp-nav-link" onClick={() => scrollToId("lp-pricing")}>
            {t.pricingLink}
          </button>
        </nav>
        <div className="lp-header-actions">
          <button
            type="button"
            className="icon-btn lang-btn"
            aria-label={lang === "ar" ? STRINGS.en.languageEnglish : STRINGS.ar.languageArabic}
            onClick={onLangChange}
          >
            {lang === "ar" ? STRINGS.en.toggleToEnglishLabel : STRINGS.ar.toggleToArabicLabel}
          </button>
          <Link to="/login" className="lp-signin-btn">
            {t.signIn}
          </Link>
        </div>
      </header>

      {showSignInPrompt && (
        <div className="error-banner" role="alert">
          <span>{t.signInPromptText}</span>
          <Link to="/login" className="manager-btn">
            {t.signIn}
          </Link>
        </div>
      )}

      <main className="lp-main">
        <section className="lp-hero">
          <h1 className="lp-hero-title">{t.landingHeroTitle}</h1>
          <p className="lp-hero-tagline">{t.landingHeroSubtitle}</p>
          <div className="lp-hero-actions">
            <Link to="/login?new=1" className="lp-cta-btn">
              {t.landingCta}
            </Link>
            <Link to="/pricing" className="lp-hero-secondary">
              {t.pricingLink}
            </Link>
          </div>
        </section>

        <section className="lp-section" id="lp-features">
          <div className="lp-features-grid">
            {BENEFITS.map((benefit) => (
              <article key={benefit.titleKey} className="lp-card">
                <span className="lp-icon" aria-hidden="true">{benefit.icon}</span>
                <h2 className="lp-card-title">{t[benefit.titleKey]}</h2>
                <p className="lp-card-text">{t[benefit.textKey]}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section">
          <h2 className="lp-section-title">{t.howItWorksTitle}</h2>
          <div className="lp-steps-grid">
            {STEPS.map((step, index) => (
              <article key={step.titleKey} className="lp-card">
                <span className="lp-step-num" aria-hidden="true">{index + 1}</span>
                <h3 className="lp-card-title">{t[step.titleKey]}</h3>
                <p className="lp-card-text">{t[step.textKey]}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section" id="lp-pricing">
          <h2 className="lp-section-title">{t.pricingTitle}</h2>
          <p className="lp-section-subtitle">{t.pricingSubtitle}</p>
          <div className="lp-period-toggle">
            <PeriodToggle period={period} onChange={setPeriod} t={t} />
          </div>
          <div className="lp-pricing-grid">
            <article className="lp-card lp-price-card">
              <h3 className="lp-plan-name">{t.freePlanName}</h3>
              <div className="lp-price">{t.freePrice}</div>
              <ul className="lp-feature-list">
                {FREE_FEATURES.map((key) => (
                  <li key={key}>
                    <CheckIcon />
                    <span>{t[key]}</span>
                  </li>
                ))}
              </ul>
              <Link to="/login?new=1" className="lp-plan-btn lp-plan-btn-outline">
                {t.pricingStartFree}
              </Link>
            </article>
            <article className="lp-card lp-price-card lp-price-pro">
              <span className="lp-pro-badge">{t.mostPopular}</span>
              <h3 className="lp-plan-name">{t.proPlanName}</h3>
              <div className="lp-price">{annual ? t.proPriceAnnual : t.proPriceMonthly}</div>
              {annual && <p className="lp-price-note">{t.proPriceAnnualPerMonth}</p>}
              <ul className="lp-feature-list">
                {PRO_FEATURES.map((key) => (
                  <li key={key}>
                    <CheckIcon />
                    <span>{t[key]}</span>
                  </li>
                ))}
              </ul>
              <Link to={`/pricing?period=${period}`} className="lp-plan-btn lp-plan-btn-white">
                {t.requestUpgrade}
              </Link>
            </article>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-final-cta">
            <h2 className="lp-final-title">{t.landingCta}</h2>
            <Link to="/login?new=1" className="lp-final-btn">
              {t.landingCta}
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <p>{t.footerRights}</p>
        <nav className="lp-footer-links" aria-label={t.footerRights}>
          <Link to="/pricing">{t.pricingLink}</Link>
          <Link to="/terms">{t.termsLink}</Link>
          <Link to="/privacy">{t.privacyLink}</Link>
        </nav>
      </footer>
    </div>
  );
}

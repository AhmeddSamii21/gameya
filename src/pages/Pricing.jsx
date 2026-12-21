import { useState } from "react";
import { Link } from "react-router-dom";
import { createUpgradeRequest } from "../data/store";

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

// Monthly/annual pill toggle shared by the pricing page and the landing
// pricing section. Annual is the default (2 months free).
export function PeriodToggle({ period, onChange, t }) {
  const annual = period === "annual";
  return (
    <div className="period-toggle" role="group" aria-label={t.periodToggleAria}>
      <button
        type="button"
        className={"period-toggle-btn" + (!annual ? " active" : "")}
        aria-pressed={!annual}
        onClick={() => onChange("monthly")}
      >
        {t.periodMonthly}
      </button>
      <button
        type="button"
        className={"period-toggle-btn" + (annual ? " active" : "")}
        aria-pressed={annual}
        onClick={() => onChange("annual")}
      >
        {t.periodAnnualBadge}
      </button>
    </div>
  );
}

const FREE_FEATURES = ["freeFeature1", "freeFeature2", "freeFeature3", "freeFeature4"];
const PRO_FEATURES = ["proFeature1", "proFeature2", "proFeature3"];

export function Pricing({ t, user }) {
  const signedIn = Boolean(user);
  // Arriving from the landing toggle (?period=monthly) keeps that choice;
  // the default selection is annual.
  const [period, setPeriod] = useState(() =>
    new URLSearchParams((window.location.hash.split("?")[1] || "")).get("period") === "monthly"
      ? "monthly"
      : "annual",
  );
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const annual = period === "annual";

  async function handleRequestUpgrade() {
    if (busy || sent) return;
    setBusy(true);
    setFailed(false);
    try {
      const params = new URLSearchParams((window.location.hash.split("?")[1] || ""));
      const ledgerId = params.get("l") || undefined;
      await createUpgradeRequest({ ledgerId, period });
      setSent(true);
    } catch (err) {
      if (err?.code === "auth-required") {
        window.location.hash = "#/login";
        return;
      }
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page pricing-page">
      <header className="pricing2-head">
        <Link to="/" className="back-link">
          {t.backLabel}
        </Link>
        {!signedIn && (
          <Link to="/login" className="manager-btn">
            {t.signIn}
          </Link>
        )}
      </header>

      <main className="pricing2-main">
        <h1 className="pricing2-title">{t.pricingTitle}</h1>
        <p className="pricing2-subtitle">{t.pricingSubtitle}</p>

        <PeriodToggle period={period} onChange={setPeriod} t={t} />

        <div className="pricing2-cards">
          <section className="pricing2-card pricing2-card-free">
            <h2 className="pricing2-plan-name">{t.freePlanName}</h2>
            <div className="pricing2-price">{t.freePrice}</div>
            <ul className="pricing2-features">
              {FREE_FEATURES.map((key) => (
                <li key={key}>
                  <CheckIcon />
                  <span>{t[key]}</span>
                </li>
              ))}
            </ul>
            <Link to={signedIn ? "/" : "/login?new=1"} className="pricing2-outline-btn">
              {t.pricingStartFree}
            </Link>
          </section>

          <section className="pricing2-card pricing2-card-pro">
            <span className="pricing2-pro-badge">{t.mostPopular}</span>
            <h2 className="pricing2-plan-name">{t.proPlanName}</h2>
            <div className="pricing2-price">
              {annual ? t.proPriceAnnual : t.proPriceMonthly}
            </div>
            {annual && <p className="pricing2-price-note">{t.proPriceAnnualPerMonth}</p>}
            <ul className="pricing2-features">
              {PRO_FEATURES.map((key) => (
                <li key={key}>
                  <CheckIcon />
                  <span>{t[key]}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="pricing2-white-btn"
              disabled={busy || sent}
              onClick={handleRequestUpgrade}
            >
              {t.requestUpgrade}
            </button>
            {sent && <p className="pricing2-request-note">{t.upgradeRequested}</p>}
            {failed && <p className="pricing2-request-note">{t.upgradeRequestFailed}</p>}
          </section>
        </div>

        <section className="pricing2-card pricing2-pay-card">
          <h2 className="pricing2-pay-title">{t.paymentHowTitle}</h2>
          <p className="pricing2-pay-text">{t.paymentHowText}</p>
        </section>

        <p className="pricing2-disclaimer">{t.noMoneyNote}</p>
      </main>
    </div>
  );
}

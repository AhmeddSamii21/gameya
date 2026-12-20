import { Link } from "react-router-dom";

export function Pricing({ t }) {
  return (
    <div className="page pricing-page">
      <header className="pricing-header">
        <h1 className="app-title">{t.pricingTitle}</h1>
        <p className="pricing-subtitle">{t.pricingSubtitle}</p>
        <Link to="/login" className="manager-btn">
          {t.signIn}
        </Link>
      </header>

      <main className="pricing-main">
        <div className="pricing-cards">
          <div className="pricing-card free-card">
            <h2 className="plan-name">{t.freePlanName}</h2>
            <div className="price">{t.freePrice}</div>
            <ul className="features">
              <li>{t.freeFeature1}</li>
              <li>{t.freeFeature2}</li>
              <li>{t.freeFeature3}</li>
              <li>{t.freeFeature4}</li>
            </ul>
            <Link to="/login?new=1" className="cta-button primary-btn">
              {t.pricingOpenCta}
            </Link>
          </div>

          <div className="pricing-card pro-card">
            <h2 className="plan-name">{t.proPlanName}</h2>
            <div className="price">{t.proPrice}</div>
            <ul className="features">
              <li>{t.proFeature1}</li>
              <li>{t.proFeature2}</li>
              <li>{t.proFeature3}</li>
            </ul>
            <div className="coming-so">{t.paymentComingSoon}</div>
            <button className="cta-button primary-btn" disabled>
              {t.upgradeTitle}
            </button>
          </div>
        </div>

        <div className="upgrade-info">
          <h2 className="upgrade-title">{t.upgradeTitle}</h2>
          <p className="upgrade-text">{t.upgradeText}</p>
          <div className="note">
            <strong>{t.noMoneyNote}</strong>
          </div>
        </div>
      </main>

      <footer className="pricing-footer">
        <Link to="/" className="back-link">
          {t.backLabel}
        </Link>
      </footer>
    </div>
  );
}
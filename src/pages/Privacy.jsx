import { Link } from "react-router-dom";

export function Privacy({ t }) {
  return (
    <div className="page legal-page">
      <header className="legal-header">
        <h1 className="app-title">{t.privacyTitle}</h1>
        <Link to="/login" className="manager-btn">
          {t.signIn}
        </Link>
      </header>

      <main className="legal-main">
        <section className="intro">
          <h2>{t.privacyIntro}</h2>
        </section>

        <section className="account">
          <h2>{t.privacyAccountTitle}</h2>
          <p>{t.privacyAccountText}</p>
        </section>

        <section className="ledger">
          <h2>{t.privacyLedgerTitle}</h2>
          <p>{t.privacyLedgerText}</p>
        </section>

        <section className="no-money">
          <h2>{t.privacyNoMoneyTitle}</h2>
          <p>{t.privacyNoMoneyText}</p>
        </section>

        <section className="share">
          <h2>{t.privacyShareTitle}</h2>
          <p>{t.privacyShareText}</p>
        </section>
      </main>

      <footer className="legal-footer">
        <a href="/" className="back-link">
          {t.backLabel}
        </a>
      </footer>
    </div>
  );
}
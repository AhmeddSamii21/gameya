import { Link } from "react-router-dom";

export function Terms({ t }) {
  return (
    <div className="page legal-page">
      <header className="legal-header">
        <h1 className="app-title">{t.termsTitle}</h1>
        <Link to="/login" className="manager-btn">
          {t.signIn}
        </Link>
      </header>

      <main className="legal-main">
        <section className="intro">
          <h2>{t.termsIntro}</h2>
          <p>{t.termsServiceText}</p>
        </section>

        <section className="service">
          <h2>{t.termsServiceTitle}</h2>
          <p>{t.termsServiceText}</p>
        </section>

        <section className="no-money">
          <h2>{t.termsNoMoneyTitle}</h2>
          <p>{t.termsNoMoneyText}</p>
        </section>

        <section className="account">
          <h2>{t.termsAccountTitle}</h2>
          <p>{t.termsAccountText}</p>
        </section>

        <section className="data">
          <h2>{t.termsDataTitle}</h2>
          <p>{t.termsDataText}</p>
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
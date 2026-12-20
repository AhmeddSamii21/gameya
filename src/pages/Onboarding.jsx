import { useState, useEffect } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { getLedgerById } from "../data/store";
import { fill } from "../i18n";

export function Onboarding({ lang: _lang, onLangChange: _onLangChange, t }) {
  const [params] = useSearchParams();
  const [step, setStep] = useState(() => (params.get("lid") ? 3 : 1));
  const [shareData, setShareData] = useState(null);
  const [error, setError] = useState(null);

  // Form state
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");

  useEffect(() => {
    const lid = params.get("lid");
    if (!lid) return;
    let cancelled = false;
    (async () => {
      try {
        const ledger = await getLedgerById(lid);
        if (!cancelled && ledger) {
          setShareData(ledger);
        }
      } catch {
        if (!cancelled) setError("Failed to load ledger");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params]);

  const renderStep1 = () => (
    <div className="onboarding-step">
      <h2 className="step-title">{t.onboardingStep1Title}</h2>
      <div className="form-group">
        <label htmlFor="ledger-name">{t.ledgerNameLabel}</label>
        <input
          id="ledger-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.ledgerNameLabel}
        />
      </div>
      <div className="form-group">
        <label htmlFor="monthly-amount">{t.monthlyAmountLabel}</label>
        <input
          id="monthly-amount"
          type="number"
          min="1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder={t.monthlyAmountLabel}
        />
      </div>
      <button className="next-btn primary-btn" onClick={() => setStep(2)}>
        {t.nextButton}
      </button>
    </div>
  );

  const renderStep2 = () => (
    <div className="onboarding-step">
      <h2 className="step-title">{t.onboardingStep2Title}</h2>
      <p className="step-hint">{t.onboardingStep2Hint}</p>
      <div className="step-controls">
        <button className="prev-btn ghost-btn" onClick={() => setStep(1)}>
          {t.backLabel}
        </button>
        <button className="next-btn primary-btn" onClick={() => setStep(3)}>
          {t.nextButton}
        </button>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className="onboarding-step share-step">
      <h2 className="step-title">{t.shareScreenTitle}</h2>
      <p className="step-text">{t.shareScreenText}</p>
      
      {shareData && (
        <div className="share-links">
          {shareData.members.map((member) => (
            <div key={member.id} className="member-card">
              <h3>{member.name}</h3>
              <p className="member-link">
                {window.location.origin}/#/view?m={member.id}&l={shareData.id}&k={shareData.memberToken}
              </p>
              <div className="share-buttons">
                <button
                  className="copy-btn ghost-btn"
                  onClick={() => navigator.clipboard.writeText(`${window.location.origin}/#/view?m=${member.id}&l=${shareData.id}&k=${shareData.memberToken}`)}
                >
                  {t.copyButton}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(fill(t.shareInviteText, { name: member.name, ledger: shareData.name, link: `${window.location.origin}/#/view?m=${member.id}&l=${shareData.id}&k=${shareData.memberToken}` }))}`}
                  className="whatsapp-btn primary-btn"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.whatsappShareButton}
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="step-controls">
        <Link to="/" className="prev-btn ghost-btn">
          {t.backLabel}
        </Link>
        <Link
          to={shareData ? `/?l=${shareData.id}` : "/"}
          className="open-btn primary-btn"
        >
          {t.openLedgerButton}
        </Link>
      </div>
    </div>
  );

  return (
    <div className="page onboarding-page">
      <div className="onboarding-header">
        <h1 className="app-title">{t.onboardingTitle}</h1>
        <p className="step-indicator">
          {fill(t.onboardingStepOf, { current: step, total: 3 })}
        </p>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
        </div>
      )}

      {step === 1 && renderStep1()}
      {step === 2 && renderStep2()}
      {step === 3 && renderStep3()}
    </div>
  );
}
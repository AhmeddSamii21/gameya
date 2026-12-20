import { Link } from "react-router-dom";

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59L2.55 13.22A24 24 0 0 0 0 24.55c0 3.94.95 7.68 2.56 10.96l7.97-6.92z" />
      <path fill="#34A853" d="M24 46.98c6.43 0 11.83-2.14 15.78-5.83l-7.73-6c-2.15 1.45-4.92 2.3-8.05 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 46.98 24 46.98z" />
    </svg>
  );
}

// Dedicated login page (Facebook-style split). Both buttons run the same
// Google sign-in; Root then routes by ownership (zero ledgers ->
// onboarding, otherwise home). Reached from the header دخول buttons
// (#/login) and the landing CTA (#/login?new=1).
export function Login({ onGoogle, authBusy, authError, t }) {
  return (
    <div className="page page-login page-enter">
      <div className="login-layout">
        <div className="login-brand">
          <div className="login-logo" aria-hidden="true">ج</div>
          <h1 className="login-brand-title">{t.defaultLedgerName}</h1>
          <p className="login-tagline">{t.loginTagline}</p>
        </div>

        <section className="card login-card" aria-label={t.loginTitle}>
          <h2 className="login-card-title">{t.loginTitle}</h2>

          {authError && (
            <div className="error-banner" role="alert">
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            className="login-google-btn"
            onClick={onGoogle}
            disabled={authBusy}
          >
            <GoogleIcon />
            <span>{t.loginGoogleButton}</span>
          </button>

          <div className="login-divider" aria-hidden="true">
            <span className="login-divider-line" />
            <span className="login-divider-text">{t.orText}</span>
            <span className="login-divider-line" />
          </div>

          <button
            type="button"
            className="login-create-btn"
            onClick={onGoogle}
            disabled={authBusy}
          >
            {t.createAccountButton}
          </button>

          <p className="login-note">
            {t.loginNoteBefore}{" "}
            <Link to="/terms">{t.termsLink}</Link>{" "}
            {t.loginNoteMiddle}{" "}
            <Link to="/privacy">{t.privacyLink}</Link>
          </p>
        </section>
      </div>
    </div>
  );
}

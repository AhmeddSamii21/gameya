import { Component } from "react";
import { STRINGS, readLang } from "./i18n";

// Catches any render error in the tree below and shows a plain Arabic
// fallback with a reload button, so the app can never go silently blank.
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const t = STRINGS[readLang()] || STRINGS.ar;
    return (
      <div className="page page-enter">
        <section className="card slip-card" role="alert">
          <h2 className="slip-turn">{t.crashTitle}</h2>
          <p>{t.crashText}</p>
          <button
            type="button"
            className="primary-btn"
            onClick={() => window.location.reload()}
          >
            {t.reloadPage}
          </button>
        </section>
      </div>
    );
  }
}

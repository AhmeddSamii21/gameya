import { HashRouter, Routes, Route, Navigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { subscribeAuth, signInManager, listMyLedgers, MANAGER_EMAIL } from "./data/store";
import { STRINGS, LANG_STORAGE_KEY, readLang } from "./i18n";
import { useTheme } from "./theme";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { Pricing } from "./pages/Pricing";
import { Terms } from "./pages/Terms";
import { Privacy } from "./pages/Privacy";
import { Admin } from "./pages/Admin";
import App from "./App";

function hashPathOf() {
  const raw = window.location.hash || "#/";
  const path = raw.slice(1).split("?")[0];
  return path.startsWith("/") ? path : "/";
}

// Auth gate: while Firebase resolves the session this renders a loading
// state (never blank/null). Signed-out visitors get the public pages
// with a real Google sign-in (header button + CTA). The CTA signs in
// first, then routes by ownership: zero ledgers -> onboarding, otherwise
// (including Ahmed / the family ledger) -> home. Root itself lives
// outside any Router, so it must not use router hooks.
function Root() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [lang, setLangState] = useState(readLang);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [ownedState, setOwnedState] = useState(null);
  const [hashPath, setHashPath] = useState(hashPathOf);
  const t = STRINGS[lang];

  // Applies the stored theme (meta tag + data-theme) on the public pages;
  // the signed-in App calls useTheme itself as well.
  useTheme();

  function setLang(next) {
    if (next !== "ar" && next !== "en") return;
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Storage unavailable; language still applies for this session.
    }
  }

  function toggleLang() {
    setLang(lang === "en" ? "ar" : "en");
  }

  useEffect(() => {
    const unsub = subscribeAuth((u) => {
      setUser(u || null);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Track the hash path so the signed-in onboarding gate can react to
  // in-app hash navigation (pushState does not fire hashchange, but our
  // navigations here assign location.hash, which does).
  useEffect(() => {
    function onHashChange() {
      setHashPath(hashPathOf());
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Ledgers owned by the signed-in user, for the onboarding gate.
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    (async () => {
      let list = [];
      try {
        list = await listMyLedgers(user.uid);
      } catch {
        list = [];
      }
      if (!cancelled) setOwnedState({ uid: user.uid, list });
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Keep <html lang/dir> in sync with the chosen language.
  useEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === "en" ? "ltr" : "rtl";
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Storage unavailable; language still applies for this session.
    }
  }, [lang]);

  const ownedList =
    user && ownedState && ownedState.uid === user.uid ? ownedState.list : null;
  const isManager = Boolean(user && user.email === MANAGER_EMAIL);
  const hasLedger = Boolean(isManager || (ownedList && ownedList.length > 0));

  // Owners (and Ahmed) never see the onboarding wizard: send them home.
  // Signed-in users visiting #/login are likewise sent home.
  useEffect(() => {
    if (!user) return;
    if (hashPath === "/login") {
      window.location.hash = "#/";
      return;
    }
    if (hashPath !== "/onboarding" || ownedList === null) return;
    if (hasLedger) window.location.hash = "#/";
  }, [user, hashPath, ownedList, hasLedger]);

  async function signInFlow() {
    if (authBusy) return null;
    setAuthBusy(true);
    setAuthError("");
    try {
      const credential = await signInManager();
      setAuthBusy(false);
      return credential?.user || null;
    } catch (err) {
      setAuthBusy(false);
      if (
        err?.code === "auth/popup-closed-by-user" ||
        err?.code === "auth/cancelled-popup-request"
      ) {
        return null;
      }
      setAuthError(t.authError);
      return null;
    }
  }

  // Login page buttons (and the entry CTAs that route there): sign in
  // first, then onboarding only when the user owns zero ledgers, else home.
  async function handleStart() {
    const signedInUser = await signInFlow();
    if (!signedInUser) return;
    if (signedInUser.email === MANAGER_EMAIL) {
      window.location.hash = "#/";
      return;
    }
    try {
      const owned = await listMyLedgers(signedInUser.uid);
      window.location.hash = owned.length === 0 ? "#/onboarding" : "#/";
    } catch {
      window.location.hash = "#/";
    }
  }

  const loadingPage = (
    <div className="page page-enter">
      <div className="loading-wrap" aria-busy="true">
        <div className="spinner" aria-hidden="true" />
        <p className="loading-text">{t.loadingLedger}</p>
      </div>
    </div>
  );

  if (!authReady) return loadingPage;

  if (user) {
    // Signed-in users never see the login page: the effect above has
    // already sent them home; show loading until the hash catches up.
    if (hashPath === "/login") return loadingPage;
    if (hashPath === "/onboarding") {
      // Zero-ledger signed-in users get the create wizard; everyone else
      // is redirected home by the effect above.
      if (ownedList !== null && ownedList.length === 0 && !isManager) {
        return (
          <HashRouter>
            <Routes>
              <Route
                path="/onboarding"
                element={<Onboarding lang={lang} onLangChange={toggleLang} t={t} />}
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </HashRouter>
        );
      }
      return loadingPage;
    }
    // Signed in: the existing app (its own router, ledger subscription).
    return <App />;
  }

  // Signed out: public pages. /onboarding never shows the create form;
  // it bounces to the landing with a sign-in prompt.
  return (
    <HashRouter>
      <Routes>
        <Route
          path="/"
          element={<Landing lang={lang} onLangChange={toggleLang} t={t} />}
        />
        <Route
          path="/login"
          element={
            <Login onGoogle={handleStart} authBusy={authBusy} authError={authError} t={t} />
          }
        />
        <Route path="/onboarding" element={<Navigate to="/?prompt=signin" replace />} />
        <Route path="/pricing" element={<Pricing t={t} user={null} />} />
        <Route
          path="/admin"
          element={<Admin user={null} lang={lang} t={t} />}
        />
        <Route path="/terms" element={<Terms t={t} />} />
        <Route path="/privacy" element={<Privacy t={t} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

export default Root;

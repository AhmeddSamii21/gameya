import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  MANAGER_EMAIL,
  listAllLedgersAdmin,
  setLedgerPlanAdmin,
  countPushSubscriptionsAdmin,
  listUpgradeRequestsAdmin,
  approveUpgradeRequestAdmin,
  rejectUpgradeRequestAdmin,
  signInManager,
  normalizeLedgerId,
  isPlanActive,
  isPlanExpired,
} from "../data/store";
import { fill, monthLabelForLang } from "../i18n";

function openLedgerHref(id) {
  const base = window.location.origin + window.location.pathname;
  const clean = normalizeLedgerId(id);
  return clean === "family" ? `${base}#/` : `${base}#/?l=${clean}`;
}

function formatDate(ms, lang) {
  if (ms === null || ms === undefined) return null;
  return new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : "ar-EG-u-nu-latn", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Small confirm dialog reusing the app modal styles (Modal lives in
// App.jsx, so the admin page carries its own lightweight version).
function AdminConfirmModal({ title, text, confirmLabel, danger, busy, onClose, onConfirm, t }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    if (cancelRef.current) cancelRef.current.focus();
  }, []);
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={title}>
        <h3 className="modal-title">{title}</h3>
        <p className="modal-text">{text}</p>
        <div className="modal-actions">
          <button
            type="button"
            ref={cancelRef}
            className="ghost-btn"
            disabled={busy}
            onClick={onClose}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            className={danger ? "danger-btn" : "primary-btn"}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }) {
  return (
    <div className="admin-stat-card">
      <span className="admin-stat-value">{value}</span>
      <span className="admin-stat-label">{label}</span>
    </div>
  );
}

export function Admin({ user, lang, t, showToast }) {
  const isAdmin = Boolean(user && user.email === MANAGER_EMAIL);
  const [ledgers, setLedgers] = useState(null);
  const [requests, setRequests] = useState(null);
  const [pushCount, setPushCount] = useState(null);
  const [pushReadable, setPushReadable] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState("all");
  const [planTarget, setPlanTarget] = useState(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [requestBusyId, setRequestBusyId] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  const notify = useCallback(
    (msg) => {
      if (showToast) showToast(msg);
    },
    [showToast],
  );

  const [statsNow, setStatsNow] = useState(0);

  const fetchAdminData = useCallback(async () => {
    const [all, reqs, subs] = await Promise.all([
      listAllLedgersAdmin(),
      listUpgradeRequestsAdmin().catch(() => []),
      countPushSubscriptionsAdmin(),
    ]);
    return { all, reqs, subs };
  }, []);

  const applyAdminData = useCallback(({ all, reqs, subs }) => {
    setLedgers(all);
    setRequests(reqs);
    setPushCount(subs);
    setPushReadable(subs !== null);
    setStatsNow(Date.now());
    setLoadFailed(false);
  }, []);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    try {
      applyAdminData(await fetchAdminData());
    } catch {
      setLedgers([]);
      setRequests([]);
      setLoadFailed(true);
    }
  }, [isAdmin, fetchAdminData, applyAdminData]);

  useEffect(() => {
    if (!isAdmin) return undefined;
    let cancelled = false;
    fetchAdminData()
      .then((data) => {
        if (!cancelled) applyAdminData(data);
      })
      .catch(() => {
        if (cancelled) return;
        setLedgers([]);
        setRequests([]);
        setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, fetchAdminData, applyAdminData]);

  const stats = useMemo(() => {
    const list = ledgers || [];
    const now = statsNow;
    const dayMs = 24 * 60 * 60 * 1000;
    return {
      totalLedgers: list.length,
      totalMembers: list.reduce((sum, e) => sum + e.membersCount, 0),
      proLedgers: list.filter((e) => isPlanActive(e)).length,
      freeLedgers: list.filter((e) => !isPlanActive(e)).length,
      last7: list.filter((e) => e.createdAt !== null && e.createdAt >= now - 7 * dayMs).length,
      last30: list.filter((e) => e.createdAt !== null && e.createdAt >= now - 30 * dayMs).length,
      missingCreatedAt: list.filter((e) => e.createdAt === null).length,
    };
  }, [ledgers, statsNow]);

  const visibleLedgers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (ledgers || []).filter((entry) => {
      if (planFilter === "free" && isPlanActive(entry)) return false;
      if (planFilter === "pro" && !isPlanActive(entry)) return false;
      if (!term) return true;
      return (
        entry.name.toLowerCase().includes(term) ||
        entry.ownerEmail.toLowerCase().includes(term)
      );
    });
  }, [ledgers, search, planFilter]);

  const pendingRequests = useMemo(
    () => (requests || []).filter((r) => r.status === "pending"),
    [requests],
  );

  async function handleSignIn() {
    if (signingIn) return;
    setSigningIn(true);
    try {
      await signInManager();
    } catch {
      notify(t.authError);
    } finally {
      setSigningIn(false);
    }
  }

  async function confirmPlanChange() {
    if (!planTarget || planBusy) return;
    setPlanBusy(true);
    try {
      await setLedgerPlanAdmin(planTarget.id, isPlanActive(planTarget) ? "free" : "pro");
      notify(t.adminPlanUpdated);
      setPlanTarget(null);
      await load();
    } catch {
      notify(t.writeError);
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleApprove(request) {
    if (requestBusyId) return;
    setRequestBusyId(request.id);
    try {
      await approveUpgradeRequestAdmin(request);
      notify(t.adminApprovedToast);
      await load();
    } catch {
      notify(t.writeError);
    } finally {
      setRequestBusyId("");
    }
  }

  async function handleReject(request) {
    if (requestBusyId) return;
    setRequestBusyId(request.id);
    try {
      await rejectUpgradeRequestAdmin(request);
      notify(t.adminRejectedToast);
      await load();
    } catch {
      notify(t.writeError);
    } finally {
      setRequestBusyId("");
    }
  }

  if (!isAdmin) {
    return (
      <div className="page page-enter admin-page">
        <section className="card settings-gate admin-gate">
          <h1 className="settings-title">{t.adminTitle}</h1>
          <p className="settings-gate-text">
            {user ? t.adminGateText : t.adminGateSignedOut}
          </p>
          {!user && (
            <button
              type="button"
              className="primary-btn settings-gate-btn"
              disabled={signingIn}
              onClick={handleSignIn}
            >
              {t.signIn}
            </button>
          )}
          <Link className="settings-home-link" to="/">
            {t.backToHome}
          </Link>
        </section>
      </div>
    );
  }

  const loading = ledgers === null;

  return (
    <div className="page page-enter admin-page">
      <header className="admin-head">
        <h1 className="app-title">{t.adminTitle}</h1>
        <Link className="settings-home-link" to="/">
          {t.backToHome}
        </Link>
      </header>

      {loading ? (
        <div className="loading-wrap" aria-busy="true">
          <div className="spinner" aria-hidden="true" />
          <p className="loading-text">{t.adminLoading}</p>
        </div>
      ) : loadFailed ? (
        <section className="card">
          <p className="empty-text">{t.adminLoadError}</p>
          <button type="button" className="ghost-btn" onClick={load}>
            {t.tryAgain}
          </button>
        </section>
      ) : (
        <>
          <section className="admin-stats" aria-label={t.adminTitle}>
            <StatCard label={t.adminTotalLedgers} value={stats.totalLedgers} />
            <StatCard label={t.adminTotalMembers} value={stats.totalMembers} />
            <StatCard label={t.adminFreeLedgers} value={stats.freeLedgers} />
            <StatCard label={t.adminProLedgers} value={stats.proLedgers} />
            <StatCard label={t.adminLast7Days} value={stats.last7} />
            <StatCard label={t.adminLast30Days} value={stats.last30} />
            <StatCard label={t.adminMissingCreatedAt} value={stats.missingCreatedAt} />
            <StatCard
              label={t.adminPushSubs}
              value={pushReadable ? pushCount : t.notAvailable}
            />
          </section>

          <section className="card admin-section">
            <h2 className="section-title">{t.adminRequestsTitle}</h2>
            {pendingRequests.length === 0 ? (
              <p className="empty-text">{t.adminNoRequests}</p>
            ) : (
              <div className="admin-requests">
                {pendingRequests.map((request) => {
                  const date = formatDate(request.createdAt, lang);
                  return (
                    <div key={request.id} className="admin-request-row">
                      <div className="admin-request-info">
                        <span dir="ltr">{request.email || "—"}</span>
                        <span className="small-muted">
                          {t.adminRequestDate}: {date || t.adminNoDate}
                          {request.ledgerId ? ` · ${request.ledgerId}` : ""}
                          {` · ${t.adminRequestPeriod}: ${
                            request.period === "annual" ? t.periodAnnual : t.periodMonthly
                          } · ${request.amount} ${t.currencyUnit}`}
                        </span>
                      </div>
                      <span className="admin-request-actions">
                        <button
                          type="button"
                          className="primary-btn admin-action-btn"
                          disabled={Boolean(requestBusyId)}
                          onClick={() => handleApprove(request)}
                        >
                          {t.adminApprove}
                        </button>
                        <button
                          type="button"
                          className="danger-outline-btn admin-action-btn"
                          disabled={Boolean(requestBusyId)}
                          onClick={() => handleReject(request)}
                        >
                          {t.adminReject}
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="card admin-section">
            <div className="admin-controls">
              <input
                type="search"
                className="search-input admin-search"
                placeholder={t.adminSearchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t.adminSearchPlaceholder}
              />
              <div className="theme-options" role="group" aria-label={t.colPlan}>
                {[
                  { value: "all", label: t.adminFilterAll },
                  { value: "free", label: t.planFree },
                  { value: "pro", label: t.planPro },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={"theme-pill" + (planFilter === option.value ? " active" : "")}
                    aria-pressed={planFilter === option.value}
                    onClick={() => setPlanFilter(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleLedgers.length === 0 ? (
              <p className="empty-text">{t.adminNoLedgers}</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>{t.ledgerNameLabel}</th>
                      <th>{t.colOwnerEmail}</th>
                      <th>{t.colPlan}</th>
                      <th>{t.colMembers}</th>
                      <th>{t.colCurrentMonth}</th>
                      <th>{t.colCreatedAt}</th>
                      <th>{t.colActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleLedgers.map((entry) => {
                      const isPro = isPlanActive(entry);
                      const expired = isPlanExpired(entry);
                      const expires = formatDate(entry.planExpiresAt, lang);
                      const created = formatDate(entry.createdAt, lang);
                      const monthText = entry.currentMonthLabel
                        ? fill(t.monthAndLabel, {
                            month: entry.currentMonth,
                            label: monthLabelForLang(entry.currentMonthLabel, lang),
                          })
                        : fill(t.monthOf, { n: entry.currentMonth });
                      return (
                        <tr key={entry.id}>
                          <td className="admin-ledger-name">{entry.name}</td>
                          <td dir="ltr">{entry.ownerEmail || "—"}</td>
                          <td>
                            <span className={"chip plan-badge " + (isPro ? "chip-paid" : "chip-unpaid")}>
                              {isPro ? t.planPro : t.planFree}
                            </span>{" "}
                            {expired && <span className="small-muted">{t.planExpiredShort}</span>}
                            {isPro && expires && (
                              <span className="small-muted">
                                {" "}
                                {fill(t.planExpiresOn, { date: expires })}
                              </span>
                            )}
                          </td>
                          <td>{entry.membersCount}</td>
                          <td>{monthText}</td>
                          <td>{created || t.adminNoDate}</td>
                          <td>
                            <span className="admin-row-actions">
                              <button
                                type="button"
                                className="ghost-btn admin-action-btn"
                                onClick={() => setPlanTarget(entry)}
                              >
                                {isPro ? t.adminDowngradeToFree : t.adminUpgradeToPro}
                              </button>
                              <a
                                className="ghost-btn admin-open-link"
                                href={openLedgerHref(entry.id)}
                              >
                                {t.adminOpenLedger}
                              </a>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {planTarget && (
        <AdminConfirmModal
          title={
            isPlanActive(planTarget)
              ? fill(t.adminPlanConfirmDowngradeTitle, { name: planTarget.name })
              : fill(t.adminPlanConfirmUpgradeTitle, { name: planTarget.name })
          }
          text={
            isPlanActive(planTarget)
              ? t.adminPlanConfirmDowngradeText
              : t.adminPlanConfirmUpgradeText
          }
          confirmLabel={
            isPlanActive(planTarget)
              ? t.adminPlanConfirmDowngradeButton
              : t.adminPlanConfirmUpgradeButton
          }
          danger={isPlanActive(planTarget)}
          busy={planBusy}
          onClose={() => setPlanTarget(null)}
          onConfirm={confirmPlanChange}
          t={t}
        />
      )}
    </div>
  );
}

export default Admin;

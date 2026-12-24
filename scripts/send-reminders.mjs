// Daily instalment reminder sender (GitHub Actions, no server).
// Zero dependencies: mints a Google OAuth token from the service account
// in FIREBASE_SERVICE_ACCOUNT via a JWT (RS256), reads ledgers and
// subscriptions through the Firestore REST API, sends FCM HTTP v1 web
// push messages, updates lastSent, and drops unregistered tokens.
// DRY_RUN=1 prints the decision per subscription without sending or
// writing anything. Tokens are never printed — only summary counts.
import { createSign } from "node:crypto";

const DRY_RUN = process.env.DRY_RUN === "1";
const SITE = "https://ahmeddsamii21.github.io/gameya/";

const ARABIC_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];
const ENGLISH_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function mintAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: serviceAccount.client_email,
    scope:
      "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = b64url(signer.sign(serviceAccount.private_key));
  const assertion = `${unsigned}.${signature}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`OAuth token request failed (HTTP ${res.status})`);
  }
  return body.access_token;
}

// --- Firestore REST helpers ------------------------------------------------

function firestoreBase(projectId) {
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
}

function decodeValue(value) {
  if (!value || typeof value !== "object") return undefined;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) {
    return (value.arrayValue.values || []).map(decodeValue);
  }
  if ("mapValue" in value) {
    const out = {};
    for (const [k, v] of Object.entries(value.mapValue.fields || {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  if ("timestampValue" in value) return value.timestampValue;
  return undefined;
}

function decodeDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = decodeValue(v);
  return { id: decodeURIComponent((doc.name || "").split("/").pop() || ""), data: out };
}

async function listCollection(projectId, token, collection) {
  const docs = [];
  let pageToken = "";
  do {
    const url = new URL(`${firestoreBase(projectId)}/${collection}`);
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Firestore list ${collection} failed (HTTP ${res.status})`);
    const body = await res.json();
    for (const doc of body.documents || []) docs.push(decodeDoc(doc));
    pageToken = body.nextPageToken || "";
  } while (pageToken);
  return docs;
}

async function patchLastSent(projectId, token, subId, iso) {
  const url = new URL(`${firestoreBase(projectId)}/subscriptions/${encodeURIComponent(subId)}`);
  url.searchParams.set("updateMask.fieldPaths", "lastSent");
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields: { lastSent: { stringValue: iso } } }),
  });
  if (!res.ok) throw new Error(`Firestore update lastSent failed (HTTP ${res.status})`);
}

async function deleteSubscription(projectId, token, subId) {
  const res = await fetch(
    `${firestoreBase(projectId)}/subscriptions/${encodeURIComponent(subId)}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Firestore delete subscription failed (HTTP ${res.status})`);
}

// --- Due logic (replicates src/due.js + paidAmount from src/data/store.js) -

function cairoToday() {
  // "YYYY-MM-DD" in Africa/Cairo, then treated as a plain calendar date.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function cairoDateOf(iso) {
  if (typeof iso !== "string") return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function parsePlainDate(str) {
  // Returns a UTC-midnight Date for a "YYYY-MM-DD" plain date, or null.
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return date;
}

// due.js: fixed day clamped to the current month end, or a specific date;
// mode "none" (or invalid) means no due date at all.
function daysUntilDue(ledger, todayStr) {
  const today = parsePlainDate(todayStr);
  if (!today) return null;
  let due = null;
  if (ledger.dueMode === "fixed") {
    const day = Number(ledger.dueDay);
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth();
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    due = new Date(Date.UTC(y, m, Math.min(day, lastDay)));
  } else if (ledger.dueMode === "date") {
    due = parsePlainDate(ledger.dueDate);
    if (!due) return null;
  } else {
    return null;
  }
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

function paidAmount(value, monthlyAmount) {
  const monthly = Number(monthlyAmount) || 0;
  if (value === true) return monthly;
  if (value && typeof value === "object") {
    const amount = Number(value.amount);
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    return monthly > 0 ? Math.min(amount, monthly) : amount;
  }
  return 0;
}

// --- Message text ----------------------------------------------------------

function monthLabelForLang(arabicLabel, lang) {
  if (lang !== "en") return arabicLabel;
  const idx = ARABIC_MONTHS.indexOf(arabicLabel);
  return idx === -1 ? arabicLabel : ENGLISH_MONTHS[idx];
}

function dueText(diff, lang) {
  if (lang === "en") {
    if (diff > 0) return diff === 1 ? "Due tomorrow" : `Due in ${diff} days`;
    if (diff === 0) return "Due today";
    const n = -diff;
    return n === 1 ? "Overdue by 1 day" : `Overdue by ${n} days`;
  }
  if (diff > 0) return diff === 1 ? "باقي يوم واحد" : `باقي ${diff} أيام`;
  if (diff === 0) return "آخر ميعاد النهارده";
  const n = -diff;
  return n === 1 ? "متأخر يوم واحد" : `متأخر ${n} أيام`;
}

function buildMessage(ledger, member, sub, diff) {
  const lang = sub.lang === "en" ? "en" : "ar";
  const monthly = Number(ledger.monthlyAmount) || 0;
  const paid = paidAmount(ledger.payments?.[ledger.currentMonth]?.[member.id], monthly);
  const remaining = Math.max(0, monthly - paid);
  const amount = remaining.toLocaleString("en-US");
  const label = monthLabelForLang(ledger.currentMonthLabel || "", lang);
  const receiver = ledger.members?.[ledger.currentMonth - 1]?.name || "";
  const monthNum = ledger.currentMonth;
  const due = dueText(diff, lang);
  const title = ledger.name || "";
  // Stage 27: foreign ledgers also carry the EGP equivalent at the
  // owner's stored rate; EGP ledgers keep the exact old wording.
  const mode = ledger.currencyMode === "USD" || ledger.currencyMode === "GOLD_GRAM" ? ledger.currencyMode : "EGP";
  const rate = Number(ledger.currencyRate);
  const rateDate = typeof ledger.currencyRateUpdatedAt === "string" ? ledger.currencyRateUpdatedAt : "";
  const hasRate = mode !== "EGP" && Number.isFinite(rate) && rate > 0;
  const egp = hasRate ? Math.round(remaining * rate * 100) / 100 : 0;
  const egpText = hasRate ? egp.toLocaleString("en-US") : "";
  const unit =
    lang === "en"
      ? mode === "USD" ? "USD" : mode === "GOLD_GRAM" ? "gram of gold" : "EGP"
      : mode === "USD" ? "دولار" : mode === "GOLD_GRAM" ? "جرام دهب" : "ج";
  const egpPart = !hasRate
    ? ""
    : lang === "en"
      ? ` ≈ ${egpText} EGP at rate ${rate.toLocaleString("en-US")}${rateDate ? ` on ${rateDate}` : ""}`
      : ` ≈ ${egpText} ج بسعر ${rate.toLocaleString("en-US")}${rateDate ? ` بتاريخ ${rateDate}` : ""}`;
  const body =
    lang === "en"
      ? `Instalment reminder: ${amount} ${unit}${egpPart} remaining for month ${monthNum} · ${label}` +
        (receiver ? `, receiver ${receiver}` : "") +
        `. ${due}.`
      : `تذكير بقسط الجمعية: باقي ${amount} ${unit}${egpPart} عن شهر ${monthNum} · ${label}` +
        (receiver ? `، والمستلم ${receiver}` : "") +
        `. ${due}.`;
  void member;
  return { title, body, lang };
}

function memberSlipLink(ledgerId, memberId, memberToken) {
  const token = typeof memberToken === "string" ? memberToken : "";
  if (token) {
    return `${SITE}#/view?m=${encodeURIComponent(memberId)}&l=${encodeURIComponent(ledgerId)}&k=${encodeURIComponent(token)}`;
  }
  return ledgerId === "family"
    ? `${SITE}#/view?m=${encodeURIComponent(memberId)}`
    : `${SITE}#/view?m=${encodeURIComponent(memberId)}&l=${encodeURIComponent(ledgerId)}`;
}

// --- FCM HTTP v1 -----------------------------------------------------------

async function sendFcm(projectId, token, subToken, message, link) {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: subToken,
          notification: { title: message.title, body: message.body },
          webpush: { fcm_options: { link } },
          data: { link },
        },
      }),
    },
  );
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => ({}));
  const err = body?.error || {};
  const details = Array.isArray(err.details) ? err.details : [];
  const unregistered =
    res.status === 404 ||
    err.status === "NOT_FOUND" ||
    details.some((d) => d?.errorCode === "UNREGISTERED");
  return { ok: false, unregistered, status: res.status };
}

// --- Main ------------------------------------------------------------------

async function main() {
  const counts = {
    subscriptions: 0,
    sent: 0,
    wouldSend: 0,
    skippedNoDueWindow: 0,
    skippedNoDueDate: 0,
    skippedPaid: 0,
    skippedAlreadySentToday: 0,
    skippedMissingLedgerOrMember: 0,
    deletedUnregistered: 0,
    errors: 0,
  };

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    console.error("FIREBASE_SERVICE_ACCOUNT is not set");
    process.exit(1);
  }
  let serviceAccount;
  try {
    serviceAccount = JSON.parse(raw);
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON");
    process.exit(1);
  }
  const projectId = serviceAccount.project_id;
  if (!projectId || !serviceAccount.client_email || !serviceAccount.private_key) {
    console.error("Service account JSON is missing project_id, client_email, or private_key");
    process.exit(1);
  }

  const token = await mintAccessToken(serviceAccount);
  const ledgers = await listCollection(projectId, token, "ledgers");
  const subscriptions = await listCollection(projectId, token, "subscriptions");
  counts.subscriptions = subscriptions.length;

  const ledgerById = new Map(ledgers.map((l) => [l.id, l.data]));
  const todayStr = cairoToday();

  for (const sub of subscriptions) {
    const data = sub.data;
    const ledgerId = typeof data.ledgerId === "string" ? data.ledgerId : "";
    const memberId = typeof data.memberId === "string" ? data.memberId : "";
    const subToken = typeof data.token === "string" ? data.token : "";
    const ledger = ledgerById.get(ledgerId);
    const member = ledger ? (ledger.members || []).find((m) => m.id === memberId) : null;

    if (!ledger || !member || !subToken) {
      counts.skippedMissingLedgerOrMember += 1;
      continue;
    }

    const diff = daysUntilDue(ledger, todayStr);
    if (diff === null) {
      counts.skippedNoDueDate += 1;
      continue;
    }

    const monthly = Number(ledger.monthlyAmount) || 0;
    const paid = paidAmount(ledger.payments?.[ledger.currentMonth]?.[memberId], monthly);
    if (monthly > 0 && paid >= monthly) {
      counts.skippedPaid += 1;
      continue;
    }

    if (![3, 1, 0, -1, -7].includes(diff)) {
      counts.skippedNoDueWindow += 1;
      continue;
    }

    if (cairoDateOf(data.lastSent) === todayStr) {
      counts.skippedAlreadySentToday += 1;
      continue;
    }

    const message = buildMessage(ledger, member, data, diff);
    const link = memberSlipLink(ledgerId, memberId, ledger.memberToken);

    if (DRY_RUN) {
      counts.wouldSend += 1;
      console.log(
        `would-send ledger=${ledgerId} member=${memberId} diffDays=${diff} lang=${message.lang}`,
      );
      continue;
    }

    try {
      const result = await sendFcm(projectId, token, subToken, message, link);
      if (result.ok) {
        counts.sent += 1;
        await patchLastSent(projectId, token, sub.id, new Date().toISOString());
      } else if (result.unregistered) {
        counts.deletedUnregistered += 1;
        await deleteSubscription(projectId, token, sub.id);
      } else {
        counts.errors += 1;
        console.error(`FCM send failed ledger=${ledgerId} member=${memberId} HTTP ${result.status}`);
      }
    } catch (err) {
      counts.errors += 1;
      console.error(`Send failed ledger=${ledgerId} member=${memberId}: ${err.message}`);
    }
  }

  console.log(
    `summary dryRun=${DRY_RUN ? 1 : 0} subscriptions=${counts.subscriptions} sent=${counts.sent}` +
      ` wouldSend=${counts.wouldSend} skippedNoDueWindow=${counts.skippedNoDueWindow}` +
      ` skippedNoDueDate=${counts.skippedNoDueDate} skippedPaid=${counts.skippedPaid}` +
      ` skippedAlreadySentToday=${counts.skippedAlreadySentToday}` +
      ` skippedMissingLedgerOrMember=${counts.skippedMissingLedgerOrMember}` +
      ` deletedUnregistered=${counts.deletedUnregistered} errors=${counts.errors}`,
  );
  if (counts.errors > 0 && !DRY_RUN) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`send-reminders failed: ${err.message}`);
  process.exit(1);
});

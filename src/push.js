// Web push (FCM) subscription helpers. Everything here is defensive:
// without a VAPID key, without Notification/ServiceWorker support, or
// before the updated firestore.rules are published, enabling reminders
// fails gracefully with a reason the UI turns into a toast — it never
// crashes and never blocks the rest of the app.
import { getMessaging, getToken, onMessage, isSupported } from "firebase/messaging";
import { app } from "./data/firebase";
import { savePushSubscription, deletePushSubscription, normalizeLedgerId } from "./data/store";

const VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY || "";

export function isPushConfigured() {
  return Boolean(VAPID_KEY);
}

export function pushStorageKey(ledgerId, memberId) {
  return `gameya-push-${normalizeLedgerId(ledgerId)}-${memberId}`;
}

// The stored value is the device token itself (local only), so disabling
// can find and delete the subscription doc (keyed by sha256(token)).
export function readPushToken(ledgerId, memberId) {
  try {
    return window.localStorage.getItem(pushStorageKey(ledgerId, memberId)) || null;
  } catch {
    return null;
  }
}

export function isPushSubscribedLocally(ledgerId, memberId) {
  return Boolean(readPushToken(ledgerId, memberId));
}

async function sha256Hex(text) {
  const digest = await window.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function messagingServiceWorkerUrl() {
  // BASE_URL is "/gameya/" in production and "/" in dev, so both the
  // script path and its dedicated scope follow the deployment base and
  // never collide with the app service worker (sw.js).
  const base = import.meta.env.BASE_URL || "/";
  return {
    url: `${base}firebase-messaging-sw.js`,
    scope: `${base}firebase-cloud-messaging-push-scope`,
  };
}

async function getPushMessaging() {
  if (!isPushConfigured()) return null;
  if (!("serviceWorker" in navigator) || !("Notification" in window)) return null;
  try {
    if (!(await isSupported())) return null;
  } catch {
    return null;
  }
  return getMessaging(app);
}

// Ask for permission, mint an FCM token and save the subscription doc.
// Returns { ok: true } or { ok: false, reason } where reason is one of
// "unsupported" | "no-vapid" | "denied" | "error" (the UI maps it to a toast).
export async function subscribeToPushReminders({ ledgerId, memberId, lang }) {
  const id = normalizeLedgerId(ledgerId);
  if (!isPushConfigured()) return { ok: false, reason: "no-vapid" };
  const messaging = await getPushMessaging();
  if (!messaging) return { ok: false, reason: "unsupported" };

  let permission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return { ok: false, reason: "error" };
  }
  if (permission !== "granted") return { ok: false, reason: "denied" };

  try {
    const { url, scope } = messagingServiceWorkerUrl();
    const serviceWorkerRegistration = await navigator.serviceWorker.register(url, { scope });
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration,
    });
    if (!token) return { ok: false, reason: "error" };

    const subId = await sha256Hex(token);
    await savePushSubscription(subId, {
      ledgerId: id,
      memberId,
      token,
      lang: lang === "en" ? "en" : "ar",
      createdAt: new Date().toISOString(),
      lastSent: null,
    });
    try {
      window.localStorage.setItem(pushStorageKey(id, memberId), token);
    } catch {
      // The doc is saved; a missing local flag only affects the toggle UI.
    }
    return { ok: true };
  } catch {
    // Includes Firestore permission-denied before the updated rules are
    // published by the owner — the UI shows a gentle error toast.
    return { ok: false, reason: "error" };
  }
}

// Delete the subscription doc (best effort: the rules only allow the
// manager to delete, so a member's delete may be denied until then) and
// always clear the local flag so the toggle reflects this device.
export async function unsubscribeFromPushReminders({ ledgerId, memberId }) {
  const id = normalizeLedgerId(ledgerId);
  const token = readPushToken(id, memberId);
  if (token) {
    try {
      const subId = await sha256Hex(token);
      await deletePushSubscription(subId);
    } catch {
      // Best effort — the daily sender also drops unregistered tokens.
    }
  }
  try {
    window.localStorage.removeItem(pushStorageKey(id, memberId));
  } catch {
    // Storage unavailable; nothing else to clear.
  }
  return { ok: true };
}

// Foreground messages (app open): hand the notification text to the
// caller, which shows it as an in-app toast. Returns an unsubscribe fn.
export async function onForegroundPushMessage(onText) {
  const messaging = await getPushMessaging();
  if (!messaging) return () => {};
  try {
    return onMessage(messaging, (payload) => {
      const notification = payload?.notification || {};
      const data = payload?.data || {};
      const title = notification.title || data.title || "";
      const body = notification.body || data.body || "";
      const text = [title, body].filter(Boolean).join(": ");
      if (text) onText(text);
    });
  } catch {
    return () => {};
  }
}

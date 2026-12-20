// Firebase Cloud Messaging background handler for Gameya.
// Registered with its own scope (firebase-cloud-messaging-push-scope) so
// it never conflicts with the app service worker (sw.js). These config
// values are public app identifiers, not secrets (same as in the app).
importScripts(
  "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js",
);

firebase.initializeApp({
  apiKey: "AIzaSyBpZ7TV_0nETVoliwBRjrBaPmT2JLHk7lg",
  authDomain: "gameya-cc066.firebaseapp.com",
  projectId: "gameya-cc066",
  storageBucket: "gameya-cc066.firebasestorage.app",
  messagingSenderId: "304971188665",
  appId: "1:304971188665:web:fd678cec84da2c75d90e68",
});

const messaging = firebase.messaging();

function linkFrom(payload) {
  return (
    payload?.fcmOptions?.link ||
    payload?.data?.link ||
    payload?.notification?.click_action ||
    ""
  );
}

messaging.onBackgroundMessage((payload) => {
  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = notification.title || data.title || "Gameya";
  const body = notification.body || data.body || "";
  const link = linkFrom(payload);
  return self.registration.showNotification(title, {
    body,
    icon: new URL("icon-192.png", self.location.href).href,
    data: { link },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data?.link || "";
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if ("focus" in client) {
          if (link && "navigate" in client) {
            try {
              await client.navigate(link);
            } catch {
              // Fall through to opening a new window below.
              continue;
            }
          }
          return client.focus();
        }
      }
      if (link) return self.clients.openWindow(link);
      return undefined;
    })(),
  );
});

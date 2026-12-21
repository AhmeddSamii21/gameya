# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Push notifications (instalment reminders) — owner setup

Members opt in from their slip (`/view?m=<id>`) or profile; a GitHub
Actions cron (`reminders.yml`, daily 07:00 UTC) sends due reminders.
The following steps are done once by the project owner — **never commit
real keys**:

1. **Web Push (VAPID) key pair** — Firebase console → project
   `gameya-cc066` → Cloud Messaging → Web Push certificates → generate a
   key pair. Copy the public key into the `VITE_FCM_VAPID_KEY` variable:
   - GitHub repo → Settings → Secrets and variables → Actions → Variables:
     add `VITE_FCM_VAPID_KEY`, and in `.github/workflows/deploy.yml` add
     it to the `npm run build` step env
     (`VITE_FCM_VAPID_KEY: ${{ vars.VITE_FCM_VAPID_KEY }}`) so the Pages
     build embeds it. (It is a public key, not a secret.)
   - Locally, put the same value in a local `.env` file
     (`VITE_FCM_VAPID_KEY=...`) — do not commit that file.
   Without it the app shows "الإشعارات لسه مش مفعلة" and nothing breaks.
2. **Service account key for the daily sender** — Firebase console →
   Project settings → Service accounts → Generate new private key.
   GitHub repo → Settings → Secrets and variables → Actions → Secrets:
   add `FIREBASE_SERVICE_ACCOUNT` with the full JSON as its value. The
   scheduled workflow passes it to `scripts/send-reminders.mjs`; it is
   never stored in the repo.
3. **Publish the updated rules** — publish the `subscriptions` match in
   `firestore.rules` (Firebase console → Firestore Database → Rules, or
   `firebase deploy --only firestore:rules`). Until then, subscribing
   fails gracefully with an error toast.
4. **Verify safely** — run the `Daily instalment reminders` workflow
   manually with the `dry_run` input checked and read the summary line
   (counts only, never tokens) before relying on the daily schedule.

## Multi-user ownership (Stage 20) — owner must publish the rules

Any Google user can sign in and own ledgers (`ownerUid == uid`); only
the owner sees edit controls. The family ledger `ledgers/family` is
claimed once by `ahmedsamiiv@gmail.com` in a transaction (sets
`ownerUid`/`ownerEmail`/`plan: "pro"` and a `memberToken` if missing;
an existing `ownerUid` is never overwritten), so its data and id are
unchanged. Member links are `#/view?m=<id>&l=<ledgerId>&k=<memberToken>`;
once a ledger has a token, a missing/wrong `k` shows "اللينك ده مش صالح"
with no member data. Old token-less family links work only until the
claim adds a token. Free plan allows one owned ledger (client-enforced;
a `pro` ledger lifts the limit) — no payment yet.

**Publish `firestore.rules` after deploy** (Firebase console →
Firestore Database → Rules, or `firebase deploy --only firestore:rules`).
Until then the old published rules still allow only Ahmed to write, so
other users' creates/edits fail gracefully. Token privacy is soft until
Cloud Functions validate it server-side: ledger reads remain public in
the rules and the token is checked client-side on the view page.

## Owner admin + manual plan activation (Stage 22) — owner must publish the rules

`#/admin` is visible only when the signed-in email is
`ahmedsamiiv@gmail.com` (everyone else sees a gate card). The owner sees
all ledgers, flips a ledger between `free`/`pro` (writes only `plan` +
an audit-log note + `lastUpdated`), and approves/rejects upgrade
requests. A signed-in user creates their own request at
`upgradeRequests/{uid}` (`{email, ledgerId?, createdAt, status:
"pending", period, amount}`) from the pricing page / settings; approving sets every
ledger owned by that user to `pro` and marks the request `approved`.

Stage 22 pricing addition: «العيلة بلس» is 49 EGP/month or 490 EGP/year
(2 months free, 41 EGP/month equivalent). The chosen period is stored on
the request (`monthly` 49 / `annual` 490); approving stamps each ledger
with `planPeriod` and `planExpiresAt` (now + 30 or + 365 days). An
expired pro behaves as free for limits and shows a renewal banner in
settings. The rules now also allow the admin to write
`planPeriod`/`planExpiresAt` and require the period/amount pair on
request creation — publish them together with the rest.

**Do not publish yet — the owner publishes `firestore.rules` after
deploy** (Firebase console → Firestore Database → Rules, or
`firebase deploy --only firestore:rules`). The new rules add the
`upgradeRequests` match (create own; read/update admin only) and the
admin-only `plan`/`log`/`lastUpdated` update on ledgers. Until they are
published, admin plan flips and request creation fail gracefully
(write-error / "غير متاح" for the push count).

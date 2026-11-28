# Dëshmia — technical spec (v2)

Source of truth for **what** to build. CLAUDE.md holds the rules for how. `docs/PLAN.md` holds the per-milestone plans. Where this spec and the upstream TLSNotary source disagree, the source wins: stop and report.

**Terms.** _Caseworker_: ASTRA staff with an account, role `admin` or `caseworker` (§12.4). _Client_: the person whose abuse is documented, never named. _Case_: one client's captures, identified by a code like `PR-7Q4K`. _Capture_: one attempt to record one post or one client file (§5.3). _Seal_: a capture turned into a signed, timestamped, chained record. _Bundle_: the `.deshmia` file a seal produces (§13). _Capture token_: a one-time secret that authorises one mpc-tls capture.

## 1. Architecture

```text
[1] NGO CAPTURE LAPTOP   (Chrome profile "ASTRA capture" with TLSNotary's Web Store extension, §20.5)
    Console https://app.<domain> (React)
      POST /cases/:id/captures -> { captureId, token, verifierUrl, proxyUrl }
      templates the plugin source, calls window.tlsn.execCode()
    TLSN extension + deshmia-x plugin  (Cookie / authorization / x-csrf-token never revealed)
          | wss://notary.<domain>/t/<token>/session
          | wss://notary.<domain>/t/<token>/verifier          (MPC-TLS)
          | wss://notary.<domain>/t/<token>/proxy?token=<X_API_HOST>
          v
[2] ASTRA SERVER   (one EC2 host, docker compose, bridge network "deshmia")
    caddy :80/:443  (only service with published ports)
      /t/<token>/* : forward_auth -> api /auth/capture-token, strip prefix -> verifier:7047
      verifier :7047 ------------------------------------------------> X_API_HOST:443
         | webhook http://api:3000/internal/webhook
      api :3000
         policy -> manifest (RFC 8785) -> SHA-256 -> ECDSA P-256 -> RFC 3161 --> FreeTSA / DigiCert
         -> global chain + SQLite (AES-256-GCM per case) -> bundle + PDF
         witness fetch (undici + cheerio, allowlist) --------------------> t.me/s/<channel>/<post>
      static frontend build (console + verifier)
          | caseworker downloads .deshmia + PDF
          v
[3] PUBLIC VERIFIER  https://verify.<domain>  (runs only in the browser, sends nothing)
```

X cookies exist only in the capture profile. Revealed content exists only in the DB (encrypted per case) and in bundles. Client names exist nowhere. Media bytes are never downloaded.

## 2. Hosts and origins

| Variable        | Production                                              | Local                     | Serves                                           |
| --------------- | ------------------------------------------------------- | ------------------------- | ------------------------------------------------ |
| `APP_ORIGIN`    | `https://app.deshmia.org`                               | `http://app.localhost`    | Console                                          |
| `API_ORIGIN`    | `https://api.deshmia.org`                               | `http://api.localhost`    | API (the console uses `<APP_ORIGIN>/api`, §17.1) |
| `NOTARY_ORIGIN` | `https://notary.deshmia.org`                            | `http://notary.localhost` | Verifier behind the token gate                   |
| `VERIFY_ORIGIN` | `https://verify.deshmia.org`                            | `http://verify.localhost` | Public verifier (same frontend build)            |
| `SAFE_HOST`     | a neutral domain naming neither ASTRA nor Dëshmia (§23) | `http://info.localhost`   | The sticker maker (§17.4)                        |

`NOTARY_ORIGIN` must be `http(s)://`: the extension turns `https:` into `wss` and anything else into `ws`. Chrome resolves `*.localhost` to 127.0.0.1. Local Caddy serves plain HTTP on port 80.

## 3. Tech stack

Node 22 LTS, TypeScript 5 strict, React 19, Express 5. Every other package: latest stable at M0, locked by `package-lock.json`. Images pinned by tag (`node:22-bookworm-slim`, `caddy:2`).

- **shared:** `zod` (schemas), `canonicalize` (RFC 8785), `pkijs` + `asn1js` (RFC 3161 parsing).
- **api:** `express`, `better-sqlite3`, `node:crypto`, `argon2` (Argon2id), `openssl` CLI (RFC 3161), `undici` (witness fetch), `cheerio` (Telegram HTML), `pdf-lib` + `@pdf-lib/fontkit`, `qrcode`, `helmet`, `express-rate-limit`, `cookie-parser`, `pino` + `pino-http`, `tsx` (dev and container), `vitest`.
- **web:** `react`, `react-dom`, `react-router`, `vite`, CSS Modules + `tokens.css`, `motion` (stamp), `@phosphor-icons/react` (Light only), `@fontsource/source-serif-4`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, `i18next` + `react-i18next`, `react-dropzone`, `vitest` + `@testing-library/react` + `jsdom`.
- **proof layer:** tlsn-extension at commit `661a733`: the verifier server, which Docker builds straight from `vendor/` (§20.4), and the matching extension from the Chrome Web Store (§20.5).
- **infra:** Docker Compose, Caddy 2.
- **root tooling:** `typescript`, `prettier`. Scripts `typecheck`, `test`, `format` over all workspaces. No ESLint.

## 4. Repo structure

```
CLAUDE.md  docs/SPEC.md  docs/PLAN.md
.gitignore                      # .env, *.db, data/
.env.example
docker-compose.yml
package.json                    # npm workspaces: shared, backend, frontend
vendor/tlsn-extension/          # submodule at 661a733. Read-only: Docker only reads it (§20.4)

shared/src/
  bundle.ts                     # Bundle and Manifest types + zod schemas
  api-types.ts                  # request/response types for every endpoint (§8)
  canonical.ts                  # canonicalBytes(manifest), sha256Hex(bytes)
  tsa.ts                        # parseTsaResponse(der) -> { genTime, imprintHex, tsaName }
  jwk.ts                        # rfc7638Thumbprint(jwk)
  x-post.ts                     # the X post field paths, for the policy and the verifier
  telegram-post.ts              # the Telegram post field paths, for the policy and the verifier
  i18n/en.json sq.json mk.json bcms.json

backend/
  Dockerfile
  src/
    server.ts  config.ts        # app wiring; zod env parsing, fails fast
    db/schema.sql  db/index.ts
    auth/sessions.ts  auth/routes.ts  auth/staff.ts   # staff.ts: first admin, invites, staff list
    cases/routes.ts
    captures/routes.ts  captures/tokens.ts  captures/status.ts
    webhook/routes.ts  webhook/transcript.ts
    policy/x-post.ts  policy/witness.ts  policy/forbidden.ts
    seal/manifest.ts  seal/sign.ts  seal/tsa.ts  seal/chain.ts  seal/index.ts
    crypto/case-keys.ts
    witness/fetch.ts  witness/extract.ts
    pdf/certificate.ts  pdf/fonts/
    bundles/routes.ts  keys/routes.ts
    errors.ts                   # AppError + codes (§9)
  scripts/create-caseworker.ts  keygen.ts  make-samples.ts
  test/fixtures/                # manifest.json (Claude Code); webhook.json, x-post-response.json,
                                # x-post-notes.md, telegram-post.html (humans, §23)

frontend/
  Dockerfile                    # frontend-build service (§20.1)
  src/
    main.tsx  App.tsx  api.ts
    routes/Login.tsx Register.tsx NewCase.tsx CaseDetail.tsx Capture.tsx Seal.tsx Verify.tsx
    routes/Password.tsx Invite.tsx Staff.tsx Guide.tsx
    safe/Stickers.tsx  safe/sticker-art.ts  safe/Help.tsx  safe/stickers.css  # the sticker maker on the neutral address (§17.4)
    capture/runPlugin.ts        # templating + execCode (§6.2)
    verify/verifyBundle.ts      # the five checks (§15), pure function
    stamp/Stamp.tsx  stamp/Stamp.module.css
    components/                 # Sheet, MarginColumn, Ledger, DividerTabs, HashText, QuickExit, Menu, Fields
    i18n/index.ts               # loads shared/src/i18n/*.json
    styles/tokens.css  styles/global.css
  public/keys.json  public/plugin/deshmia-x.template.js  public/samples/
  safe.html                     # second Vite entry: the sticker maker's title and icon (§17.4)

infra/
  Caddyfile
  tsa/                          # TSA CA certificates (§23)
```

## 5. Flows

### 5.1 mpc-tls (X post)

1. Caseworker opens a case, chooses "Logged-in post (X)" and answers the under-18 question (§17.3). Yes → stop.
2. If the case's `recommendedMode` is `defer`, show the caution text and continue only after "I understand the risk" is ticked.
3. Validate the post URL against `^https://(x|twitter)\.com/[A-Za-z0-9_]{1,15}/status/[0-9]{1,25}$`.
4. `POST /cases/:id/captures { mode: "mpc-tls", targetUrl }` creates a `pending` capture and a token.
5. The console runs the plugin (§6.2). The client logs into X in the capture window if needed.
6. The extension opens `/t/<token>/session`, `/verifier` and `/proxy`; the token gate (§7) lets them through.
7. On success the verifier POSTs the webhook. The API matches `session.captureToken` to the capture, consumes the token, runs the policy (§11) and seals (§12) or rejects.
8. The console polls `GET /captures/:id` every 1.5 s for at most 12 minutes. If `execCode` rejects, it shows the error and calls `POST /captures/:id/abandon`.
9. On `sealed`, go to `/seals/:id`.

### 5.2 witness (public Telegram post)

Under-18 question, then `POST /cases/:id/captures { mode: "witness", targetUrl }`. The API fetches (§14), applies the policy and seals in the same request, and returns the final status. No token reaches the browser.

### 5.3 Capture states

```
pending ──webhook ok──▶ sealed
   ├─webhook fails policy──▶ rejected
   ├─token expired, no webhook──▶ expired      (set lazily on GET, or by a 1-minute sweep)
   └─console reports plugin error──▶ abandoned
```

Witness and intake captures go straight to `sealed` or `rejected`, unless the TSA retry (§12.5) holds them `pending`.

### 5.4 intake (a file the client brought)

For screenshots, chat exports and PDFs, e.g. from Viber, WhatsApp or private chats. **The file's bytes never leave the caseworker's browser** (CLAUDE.md invariant 14); ASTRA keeps the original in its own case storage, next to the bundle.

1. Under-18 question (§17.3). Yes → stop; the file is not even hashed.
2. Tab "File from the client": a file input and a platform select. The browser checks type and size, then computes SHA-256 with WebCrypto. The file name is never read.
3. `POST /cases/:id/captures { mode: "intake", fileSha256, sizeBytes, mediaType, platform }`. The API seals in the same request and returns the status.

Limits: `mediaType` is `image/png`, `image/jpeg`, `image/webp`, `application/pdf`, `text/plain` or `application/zip`; size 1 B–50 MB (WebCrypto hashes in memory); `platform` is `whatsapp`, `viber`, `instagram`, `facebook`, `tiktok`, `telegram` or `other`. No file name and no free text: both often carry names (invariant 11). Offered on `defer` cases without the risk tick: it touches no client account.

**Trust ladder**, shown on the seal sheet and the verifier: `mpc-tls` "Proven at source", `witness` "Fetched from a public page", `intake` "Received by ASTRA".

### 5.5 Her sticker pack (M11)

She reaches ASTRA without asking for anything first: the sticker maker on the neutral address (§17.4) has a secret mode, and what she adds there goes to her **pack**. **She has no account and no code from ASTRA**: no username, email, phone or recovery (CLAUDE.md invariant 15).

1. **Pack number.** Her browser names it at page load: two groups of 4 from the case-code alphabet, e.g. `7Q4K-92PD` (`PACK_CODE`). It is shown in every mode, so the secret mode looks no different. It lives only in the page: a reload, "New pack" or Esc twice gives a new one.
2. **Headers, not a session.** Each send carries `X-Pack`; a pack her browser named also carries `X-Pack-New: 1`. Unknown + new → a new case "from the sticker page" (`cases.from_pack`, created by the disabled `sticker-page` account, recommended mode `defer`) and a `packs` row (SHA-256 of the number). Unknown without `X-Pack-New` (she typed an earlier number) → `PACK_NOT_FOUND`. No cookie, nothing in her browser's storage.
3. **Add only.** A pack number can add files, links and alerts to its case and nothing else: no route reads a case with it.
4. **Finding her.** When she gets in touch she reads the number out; the case register's "Find case" (`POST /packs/find`) opens her case.
5. **Limits.** New packs: 5 a day per IP. Files and links: 30 a day per pack (§5.6).

### 5.6 What she sends, under-18 cases, the danger button (M10b)

Speed over detail: she taps, sends and leaves. The caseworker sorts everything later.

1. **Her file.** Screenshots (PNG, JPEG, WebP), several at once. Before the first is sent, the secret mode asks one question: "Does it show anyone under 18 in a sexual or intimate way?" Yes → nothing is sent, and she's told to report it to the police or the hotline (invariant 12). No → they are sent one after another.
   - `POST /client/uploads/file`: the raw body, with `Content-Type` one of the §5.4 types, 1 B–20 MB.
   - The API seals its fingerprint as `intake` (platform `other`, "Received by ASTRA") in the same request, and stores the bytes in `client_uploads`, AES-256-GCM with the case key (aad = upload id). They are never logged; this is the one exception in invariant 14.
2. **Her link.** "Paste a link" in the secret mode. `POST /client/uploads/link { url }` accepts http(s) only. It's stored encrypted, with a platform guessed from the host (`guessPlatform`: x, telegram, instagram, facebook, tiktok, other). Links aren't sealed on arrival: the caseworker checks them first (item 4).
3. **Budget.** Files and links together: 30 a day per pack, so several screenshots at once fit.
4. **"From her"** on the case page (M10c): the caseworker **checks, seals and organizes**. Each row shows the date, the type with "where it comes from", the status _new → checked → done_, and sealed or not. **Check** opens a panel:
   - **Content in place:** a photo as an image (`data:` URL, since the console's CSP allows no `blob:`), a `.txt` as text, a PDF or ZIP as a download (never opened in the app). A link shows the hostname alone and plainly, then the full address.
   - **Seal check:** the staff browser computes the SHA-256 of what it shows (the file bytes, or the link text) and compares it with the seal's `fields.file_sha256` (`GET /seals/:id`): "✓ Matches the seal" or "✕ Does not match", plus the protocol no. and time.
   - **Seal a link:** "Capture now" (X, Telegram) opens Capture with `?url=`. "Seal this link" (`POST /cases/:id/uploads/:uid/seal`) seals the exact address and the time as an `intake` record whose file is the link text (`text/plain`). It works once per link; its content still needs Capture or a screenshot sealed as a file.
   - **Organize:** "Where it comes from" (`SOURCES`: whatsapp, viber, instagram, facebook, tiktok, telegram, x, other), mark checked, mark done, delete.
5. **Under 18.** A case can be marked `client_under18`. It shows a child-protection note to the caseworker (guardian or child-protection service, per ASTRA's policy and the law). Nothing else changes.
6. **Her country.** `cases.country` (AL, XK, MK, RS, BA, ME, HR) is set by the caseworker; `EMERGENCY_NUMBERS` are filled only from §23 verified numbers, until then the case page shows "to be confirmed". The sticker page has no country, so its call button dials 112.
7. **Call button.** In the secret mode's hidden panel (§17.4). It is a `tel:` link, so one tap opens the dialer with the number; she taps call. **A web page cannot call or send a location to the police itself.** The phone may share her location with the emergency service during the call (Advanced Mobile Location, where supported). The same tap also does `POST /client/alert` with her pack, an urgent alert for ASTRA's 24/7 duty line. Her location (`POST /client/alert/:id/location { lat, lng, accuracy }`) follows if the browser gets her permission, within 10 minutes of the alert.
   - Alerts are stored in `danger_alerts`, the location encrypted with the case key, and deleted after 7 days.
   - Every staff screen checks `GET /alerts` every 15 s and shows unseen ones as a red band: case code, time, and coordinates as text plus a `geo:` link. The location is never sent to a map website. "Seen" is logged with who.
   - On the neutral address, `Permissions-Policy` allows `geolocation=(self)`.

## 6. The deshmia-x plugin

### 6.1 Behaviour

Start from the upstream X profile demo (`packages/plugins/src/twitter.plugin.ts`, which proves `GET /1.1/account/settings.json`). Keep its structure (config block, `openWindow`, `useHeaders`, `prove`) and change what it proves:

1. `openWindow` on the post.
2. With `useHeaders()`, catch the GraphQL request X's web app makes to load it (`TweetDetail` when logged in). Take its auth headers and its `features` and `fieldToggles`.
3. `prove()` `GET https://x.com/i/api/graphql/<queryId>/TweetResultByRestId` for that one post, with `Accept-Encoding: identity`. `TweetDetail` also returns dozens of strangers' replies (~200 KB), so it is not proved. `x-post-notes.md` holds the query ID and sizes.
4. Handlers:
   - SENT: reveal the start line and the `Host` header. **No handler at all for `Cookie`, `authorization`, `x-csrf-token`**, so they reach the verifier zeroed.
   - RECV: reveal the status code; the `date`, `content-type`, `content-length` and `transfer-encoding` headers; and the entire body. No other response headers (they can carry `set-cookie`).
   - No `HASH` commitments.
5. `maxRecvData` 16384 (the response is ~6 KB). `maxSentData` 4096: above it the MPC fails ("maximum number of streams"). So only the `auth_token` and `ct0` cookies are sent, and no `fieldToggles`.

### 6.2 Templating (how the console runs it)

The extension has no plugin input API: `window.tlsn.execCode(code, { requestId?, sessionData? })` is the whole interface. `verifierUrl` and `proxyUrl` must exactly match the plugin's `config.requests[]`. So the console fetches `/plugin/deshmia-x.template.js` and replaces each placeholder with `JSON.stringify(value)`:

| Placeholder        | Value                                                         |
| ------------------ | ------------------------------------------------------------- |
| `__POST_URL__`     | The validated post URL                                        |
| `__VERIFIER_URL__` | `<NOTARY_ORIGIN>/t/<token>`                                   |
| `__PROXY_URL__`    | `<ws(s) of NOTARY_ORIGIN>/t/<token>/proxy?token=<X_API_HOST>` |
| `__X_HOST__`       | `X_API_HOST`                                                  |

The API builds both URLs and returns them. The plugin sets `proxyUrl` explicitly in `config.requests[]`, because the extension's derived default drops the path. Then call `window.tlsn.execCode(code, { requestId: captureId, sessionData: { captureToken: token } })`. Mode defaults to MPC. If `window.tlsn` is missing, show the `capture.noBrowser` sentence, which points to the "ASTRA capture" profile (§20.5)

## 7. Token gate (verifier access control)

The extension drops the query string from `verifierUrl` but keeps the path, and uses `proxyUrl` exactly as given. So the token lives in the path.

```caddy
{$NOTARY_HOST} {
  @gated path_regexp gated ^/t/([A-Za-z0-9_-]{43})/(session|verifier|proxy)$
  route @gated {
    forward_auth api:3000 {
      uri /auth/capture-token
    }
    rewrite * /{re.gated.2}?{query}
    reverse_proxy verifier:7047
  }
  respond 404
}
```

M3 must test that `{query}` survives the rewrite (`/verifier?sessionId=…`, `/proxy?token=…`).

`GET /auth/capture-token` reads `X-Forwarded-Uri` and returns 200 or 401:

| Endpoint   | Allowed when                                                                                  |
| ---------- | --------------------------------------------------------------------------------------------- |
| `session`  | Token exists, not expired, not consumed, `session_started_at` null. Sets `session_started_at` |
| `verifier` | Token exists, not expired, not consumed, `session_started_at` set                             |
| `proxy`    | As `verifier`, and the query `token` equals `X_API_HOST` (no open relay)                      |

**Tokens:** 32 random bytes, base64url (43 chars), stored as SHA-256, expire 10 minutes after issue. They are consumed when the webhook is processed, whatever the policy result. A consumed or expired token never opens anything again.

## 8. API

JSON in and out. Bodies are validated by the zod schemas in `shared/src/api-types.ts`. Session auth uses the `deshmia_sid` cookie (§12.4). Errors use the §9 envelope. CORS allows only `APP_ORIGIN`, with credentials. Timestamps are ISO 8601 UTC.

| Method + path                          | Auth                       | Request                                                                                      | Response                                                                                                                                             |
| -------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                          | none                       | —                                                                                            | `ok` (text)                                                                                                                                          |
| `POST /auth/login`                     | none                       | `{ username, password }`                                                                     | `204` + cookie                                                                                                                                       |
| `POST /auth/logout`                    | session                    | —                                                                                            | `204`                                                                                                                                                |
| `GET /auth/me`                         | session                    | —                                                                                            | `{ username, role, createdAt }`                                                                                                                      |
| `POST /auth/password`                  | session                    | `{ current, next }` (next ≥ 12 chars)                                                        | `204`; ends the user's other sessions                                                                                                                |
| `POST /invites`                        | admin                      | `{ role }`                                                                                   | `{ token, expiresAt }`                                                                                                                               |
| `POST /invites/accept`                 | none                       | `{ token, username, password }`                                                              | `204` + cookie                                                                                                                                       |
| `GET /staff`                           | admin                      | —                                                                                            | `{ staff: [{ id, username, role, active, createdAt }] }`                                                                                             |
| `POST /staff/:id/deactivate`           | admin                      | —                                                                                            | `204`; ends their sessions and unused invites                                                                                                        |
| `GET /auth/capture-token`              | Caddy only                 | headers                                                                                      | `200` / `401`, empty                                                                                                                                 |
| `GET /cases`                           | session                    | —                                                                                            | `{ cases: [{ id, code, createdAt, sealCount, lastSealAt, lastProtocolNo, fromPack }] }`                                                              |
| `POST /cases`                          | session                    | `{ consent: true, safety: { sharedPassword, hisEmailOrPhone, safeNow } }` (booleans)         | `{ id, code, recommendedMode: "mpc-tls" \| "defer" }`                                                                                                |
| `GET /cases/:id`                       | session                    | —                                                                                            | `{ id, code, recommendedMode, captures: [{ id, mode, status, targetUrl, createdAt, rejectReason?, sealId? }], fromPack, under18, country, fromHer }` |
| `POST /cases/:id/captures`             | session                    | `{ mode, targetUrl }`; intake: `{ mode, fileSha256, sizeBytes, mediaType, platform }` (§5.4) | mpc-tls: `{ captureId, token, verifierUrl, proxyUrl, expiresAt }`. witness and intake: `{ captureId, status, sealId?, rejectReason? }`               |
| `GET /captures/:id`                    | session                    | —                                                                                            | `{ status, rejectReason?, sealId? }`                                                                                                                 |
| `POST /captures/:id/abandon`           | session                    | `{ reason }` (≤ 200 chars)                                                                   | `204`                                                                                                                                                |
| `GET /seals/:id`                       | session                    | —                                                                                            | `{ id, protocolNo, caseCode, mode, manifest, tsaGenTime, keyId }`                                                                                    |
| `GET /seals/:id/bundle`                | session                    | —                                                                                            | `.deshmia` attachment, filename = protocol_no with `/` → `-`                                                                                         |
| `GET /seals/:id/certificate.pdf?lang=` | session                    | —                                                                                            | PDF                                                                                                                                                  |
| `POST /packs/find`                     | session                    | `{ pack }`                                                                                   | `{ caseId }`, or `PACK_NOT_FOUND` (§5.5)                                                                                                             |
| `POST /client/uploads/file`            | pack (`X-Pack`)            | raw file, `Content-Type` §5.4 type, ≤ 20 MB                                                  | `204`; sealed as intake (§5.6)                                                                                                                       |
| `POST /client/uploads/link`            | pack (`X-Pack`)            | `{ url }` (http/https)                                                                       | `204`                                                                                                                                                |
| `POST /client/alert`                   | pack (`X-Pack`)            | `{}` or `{ lat, lng, accuracy }`                                                             | `{ id }`                                                                                                                                             |
| `POST /client/alert/:id/location`      | pack (`X-Pack`)            | `{ lat, lng, accuracy }`                                                                     | `204`, within 10 min                                                                                                                                 |
| `GET /alerts`                          | session                    | —                                                                                            | `{ alerts: [{ id, caseId, caseCode, createdAt, seenAt, location }] }`, last 7 days                                                                   |
| `POST /alerts/:id/seen`                | session                    | —                                                                                            | `204`                                                                                                                                                |
| `POST /cases/:id/settings`             | session                    | `{ under18, country }`                                                                       | `204`                                                                                                                                                |
| `GET /cases/:id/uploads/:uid/file`     | session                    | —                                                                                            | her file, decrypted                                                                                                                                  |
| `POST /cases/:id/uploads/:uid`         | session                    | `{ action: "opened" \| "checked" \| "done" \| "delete" }` or `{ action: "source", source }`  | `204`                                                                                                                                                |
| `POST /cases/:id/uploads/:uid/seal`    | session                    | — (links only, once)                                                                         | `{ sealId, status }`                                                                                                                                 |
| `GET /keys`                            | none                       | —                                                                                            | Same JSON as `keys.json` (§13.2)                                                                                                                     |
| `POST /internal/webhook`               | `X-Deshmia-Webhook-Secret` | verifier payload                                                                             | `204`                                                                                                                                                |

`recommendedMode` is `defer` if `sharedPassword` or `hisEmailOrPhone` is true, otherwise `mpc-tls`. Witness mode is offered for public posts either way.

## 9. Errors

Envelope: `{ "error": { "code": "POLICY_MISSING_FIELD", "messageKey": "errors.policyMissingField", "details": {} } }`. `details` never contains revealed content. Every code has an i18n key in each locale.

| Code                       | HTTP          | When                                                   |
| -------------------------- | ------------- | ------------------------------------------------------ |
| `VALIDATION`               | 400           | Body fails its schema                                  |
| `UNAUTHENTICATED`          | 401           | No or expired session                                  |
| `FORBIDDEN`                | 403           | Admin-only endpoint called by a caseworker             |
| `PASSWORD_CHANGE_REQUIRED` | 403           | The first admin hasn't changed the `.env` password yet |
| `INVITE_INVALID`           | 404           | Invite unknown, used or expired                        |
| `PACK_NOT_FOUND`           | 404           | A typed pack number that doesn't exist (§5.5)          |
| `USERNAME_TAKEN`           | 409           | Invite accepted with an existing username              |
| `LAST_ADMIN`               | 409           | Deactivating the only active admin                     |
| `BAD_CREDENTIALS`          | 401           | Login failed                                           |
| `NOT_FOUND`                | 404           | Unknown ID                                             |
| `RATE_LIMITED`             | 429           | §18 limits                                             |
| `TARGET_URL_INVALID`       | 400           | URL doesn't match the mode's pattern                   |
| `WITNESS_HOST_BLOCKED`     | 400           | Host off the allowlist or resolves to a blocked IP     |
| `WITNESS_FETCH_FAILED`     | 502           | Timeout, non-200, or body over 2 MB                    |
| `POLICY_STATUS`            | reject reason | Status is not 200                                      |
| `POLICY_MISSING_FIELD`     | reject reason | A required field is missing                            |
| `POLICY_FORBIDDEN_CONTENT` | reject reason | A forbidden substring was found                        |
| `POLICY_ID_MISMATCH`       | reject reason | `post_id` differs from the ID in the request target    |
| `POLICY_BODY_NOT_JSON`     | reject reason | Body can't be parsed (compressed or truncated)         |
| `TSA_UNAVAILABLE`          | reject reason | Both TSAs failed 10 times (§12.5)                      |
| `INTERNAL`                 | 500           | Anything else, logged with a request ID                |

## 10. Data model (SQLite)

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE caseworkers (
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'caseworker' CHECK (role IN ('admin','caseworker')),
  must_change_password INTEGER NOT NULL DEFAULT 0, deactivated_at TEXT
);
CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,         -- SHA-256 of the link token
  role TEXT NOT NULL CHECK (role IN ('admin','caseworker')),
  created_by TEXT NOT NULL REFERENCES caseworkers(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,            -- SHA-256 of the cookie value
  caseworker_id TEXT NOT NULL REFERENCES caseworkers(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE cases (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL,
  created_by TEXT NOT NULL REFERENCES caseworkers(id),
  consent_at TEXT NOT NULL,
  safety_flags TEXT NOT NULL,          -- JSON {sharedPassword, hisEmailOrPhone, safeNow}
  recommended_mode TEXT NOT NULL CHECK (recommended_mode IN ('mpc-tls','defer')),
  wrapped_key BLOB NOT NULL,           -- §12.3
  created_at TEXT NOT NULL
);
CREATE TABLE captures (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
  mode TEXT NOT NULL CHECK (mode IN ('mpc-tls','witness','intake')),
  target_url TEXT NOT NULL,            -- intake: urn:sha256:<hex>
  status TEXT NOT NULL CHECK (status IN ('pending','sealed','rejected','expired','abandoned')),
  server_name TEXT, verifier_session_id TEXT,
  revealed_enc BLOB,                   -- §12.3
  reject_reason TEXT, tsa_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, received_at TEXT
);
CREATE TABLE capture_tokens (
  token_hash TEXT PRIMARY KEY,
  capture_id TEXT UNIQUE NOT NULL REFERENCES captures(id),
  expires_at TEXT NOT NULL, session_started_at TEXT, consumed_at TEXT
);
CREATE TABLE signing_keys (
  key_id TEXT PRIMARY KEY, public_jwk TEXT NOT NULL, thumbprint TEXT NOT NULL,
  created_at TEXT NOT NULL, retired_at TEXT
);
CREATE TABLE seals (
  id TEXT PRIMARY KEY, capture_id TEXT UNIQUE NOT NULL REFERENCES captures(id),
  protocol_no TEXT UNIQUE NOT NULL,
  manifest_jcs TEXT NOT NULL,          -- encrypted, §12.3
  manifest_sha256 TEXT NOT NULL,
  signature_b64 TEXT NOT NULL, key_id TEXT NOT NULL REFERENCES signing_keys(key_id),
  tsa_name TEXT NOT NULL, tsa_response_b64 TEXT NOT NULL, tsa_gen_time TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL,
  action TEXT NOT NULL, object_id TEXT, at TEXT NOT NULL
);
```

`audit_log` records logins, password changes, invites, deactivations, case and capture creation, seals, rejections and bundle/PDF downloads. It never records content.

## 11. Policy

### 11.1 Webhook transcript (mpc-tls)

The verifier's payload is `{ server_name, results, config, session: { id, ...sessionData }, transcript: { sent, recv, sent_length, recv_length } }`. `sent` and `recv` are **UTF-8 strings (lossy-decoded), not base64**, with unrevealed bytes as `\u0000`. So body bytes are exact only for valid UTF-8, which X's JSON is. `webhook/transcript.ts` parses:

- SENT: the start line (method, target) and `Host`.
- RECV: the status line, the four revealed headers and the body. De-chunk if `transfer-encoding: chunked`. Skip zero runs where unrevealed headers were.

Build the parser and its tests from `webhook.json`.

### 11.2 mpc-tls rules

Reject with the first failing §9 code unless all of these hold:

1. `server_name` equals `X_API_HOST`.
2. Status 200, and the body parses as JSON.
3. These fields can be extracted from the body: `post_id`, `author_id`, `author_handle`, `created_at`, `full_text`, `in_reply_to_id` (may be null), `media_urls` (may be empty). The paths are defined once in `policy/x-post.ts`, from `x-post-response.json`.
4. `post_id` equals the ID in the revealed request target and in the capture's `target_url`.
5. No forbidden substring in the revealed sent or received bytes (CLAUDE.md invariant 3).

### 11.3 Witness rules

1. HTTP 200, and the HTML has an element with `data-post="<channel>/<id>"` matching the URL.
2. Its `.tgme_widget_message_text` gives non-empty `post_text`.

## 12. Crypto, sealing and numbering

### 12.1 IDs

Row IDs: 16 random bytes, lowercase hex. Case codes: `PR-` + 4 chars from `23456789ABCDEFGHJKMNPQRSTVWXYZ`, regenerated on collision. Protocol numbers: `YYYY/MM/NNNN` UTC, with NNNN restarting at `0001` each month and assigned inside the sealing transaction.

### 12.2 Signing key

`npm run keygen -w backend` creates an ECDSA P-256 key. It writes PKCS#8 PEM to `SIGNING_KEY_PATH` (mode 0400), inserts the JWK and its RFC 7638 thumbprint into `signing_keys` as `astra-YYYY-MM`, and prints `keys.json` (§13.2). The API refuses to start if the key is missing or doesn't match an active row (enforced from M1).

### 12.3 Encryption at rest

`DESHMIA_MASTER_KEY` is 32 bytes, base64. Each case gets a random 32-byte key.

- `wrapped_key` = `iv(12) || AES-256-GCM(master, caseKey, aad=caseId) || tag(16)`.
- `revealed_enc` = `iv(12) || AES-256-GCM(caseKey, JSON, aad=captureId) || tag(16)`.
- `manifest_jcs` = base64 of `iv(12) || AES-256-GCM(caseKey, canonical manifest, aad=sealId) || tag(16)`.

### 12.4 Sessions

Cookie `deshmia_sid` = 32 random bytes base64url: HttpOnly, SameSite=Strict, Secure in production, Path=/, 8-hour absolute expiry. Only its SHA-256 is stored, and logout deletes the row.

**Accounts.** Roles: `admin` (everything, plus the Staff page) and `caseworker`. No public registration.

- **First admin:** at API start, if no admin exists, `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env` create one with `must_change_password`; until it's changed, every endpoint except `/auth/me`, `/auth/password` and `/auth/logout` answers `PASSWORD_CHANGE_REQUIRED`. `npm run create-caseworker` remains for local use.
- **Invites:** an admin picks a role and gets a link `<APP_ORIGIN>/invite#<token>` (32 random bytes base64url, in the fragment so it never reaches a server log). Only its SHA-256 is stored; single use, 24 hours. The new colleague chooses a username and password and is signed in.
- **Deactivate:** ends the person's sessions and unused invites; they can't sign in again. The last active admin can't be deactivated. A forgotten password is solved with a new invite.

### 12.5 Sealing (`seal/index.ts`)

Steps 1–6 run under one in-process mutex.

1. Build the manifest (§13.1). `prev_seal_hash` = `manifest_sha256` of the latest seal globally, or 64 zeros for the first.
2. `canonicalBytes(manifest)` → `manifest_sha256` (hex).
3. Sign the canonical bytes: ECDSA P-256 / SHA-256, `dsaEncoding: 'ieee-p1363'`, base64.
4. RFC 3161:
   - Create the query: `openssl ts -query -data <file> -sha256 -cert -out q.tsq` (includes a nonce).
   - POST it to `TSA_PRIMARY_URL` (`Content-Type: application/timestamp-query`, 10 s timeout). On failure, try `TSA_FALLBACK_URL`.
   - Verify the reply: `openssl ts -verify -queryfile q.tsq -in r.tsr -CAfile <ca> [-untrusted <tsa cert>]`, using that TSA's files in `TSA_CA_DIR`.
   - Parse `genTime` with `shared/src/tsa.ts`.
5. In one transaction: assign `protocol_no`, insert the seal, set the capture to `sealed`.
6. Delete the temp files.

If both TSAs fail: stay `pending`, increment `tsa_attempts`, retry each minute. After 10 attempts, reject with `TSA_UNAVAILABLE`. The retry (`webhook/routes.ts`, run by the 1-minute sweep) covers every mode: it picks `pending` captures with `tsa_attempts > 0` and `revealed_enc` set. `revealed_enc` holds the manifest content without the chain fields, so the retry decrypts it and seals again. Every mode stores that same shape.

## 13. Formats

### 13.1 Bundle (`deshmia/1`, frozen once the first real bundle exists)

```json
{
  "format": "deshmia/1",
  "manifest": {
    "protocol_no": "2026/11/0042",
    "mode": "mpc-tls",
    "server_name": "x.com",
    "request": {
      "method": "GET",
      "target": "/i/api/graphql/.../TweetResultByRestId?variables=..."
    },
    "response": {
      "status": 200,
      "headers": {
        "date": "Sat, 28 Nov 2026 14:03:19 GMT",
        "content-type": "application/json; charset=utf-8"
      },
      "body_b64": "...",
      "body_sha256": "..."
    },
    "fields": {
      "post_id": "...",
      "author_id": "...",
      "author_handle": "...",
      "created_at": "...",
      "full_text": "...",
      "in_reply_to_id": null,
      "media_urls": []
    },
    "not_revealed": [
      { "dir": "sent", "what": "header", "name": "Cookie" },
      { "dir": "sent", "what": "header", "name": "authorization" },
      { "dir": "sent", "what": "header", "name": "x-csrf-token" },
      { "dir": "recv", "what": "headers", "name": "all others" }
    ],
    "captured_at": "2026-11-28T14:03:21Z",
    "prev_seal_hash": "...",
    "key_id": "astra-2026-11"
  },
  "manifest_sha256": "...",
  "signature": { "alg": "ES256", "encoding": "ieee-p1363", "value_b64": "..." },
  "timestamp": { "tsa": "freetsa.org", "response_b64": "...", "gen_time": "2026-11-28T14:03:22Z" },
  "public_key_jwk": { "kty": "EC", "crv": "P-256", "x": "...", "y": "..." }
}
```

`fields` must always re-derive from `response.body_b64` with the `shared/src/x-post.ts` paths; the verifier checks this in step 2.

**Witness:** `mode: "witness"`, `server_name: "t.me"`, `request: { method: "GET", url }`. `response` holds `status`, `body_b64` (HTML ≤ 2 MB) and `body_sha256`. `fields` holds `channel`, `post_id`, `author_name`, `posted_at`, `post_text` and `media_urls`. `not_revealed: []`.

**Intake:** `mode: "intake"`, no `server_name`, `request` or `response`. `fields` holds `file_sha256`, `size_bytes`, `media_type` and `platform` (§5.4). `not_revealed: []`. `captured_at` is when ASTRA received the hash.

### 13.2 keys.json

```json
{
  "keys": [
    {
      "key_id": "astra-2026-11",
      "thumbprint": "<RFC 7638, base64url>",
      "jwk": { "kty": "EC", "crv": "P-256", "x": "...", "y": "..." },
      "valid_from": "2026-11-26T00:00:00Z",
      "valid_to": null
    }
  ]
}
```

Keygen output is committed to `frontend/public/keys.json` (§23). `GET /keys` serves the same data from `signing_keys`.

## 14. Witness fetch (`witness/fetch.ts`)

- Only `https://t.me/s/<channel>/<id>`, with channel matching `^[A-Za-z0-9_]{5,32}$` and a numeric id.
- `undici` with a custom `Agent` whose `connect.lookup` rejects `0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.168/16`, `::1`, `fc00::/7` and `fe80::/10`. Checking inside `lookup` stops DNS rebinding.
- `redirect: 'manual'`, at most 3 redirects, only to `ALLOWED_WITNESS_HOSTS`. 10 s total timeout, abort over 2 MB. Plain browser User-Agent, no cookies.
- Extract with `cheerio` (§11.3): post text, `.tgme_widget_message_owner_name`, `time[datetime]`, and media URLs from the photo and video wrappers. **Never download media.**

## 15. Public verifier (`verifyBundle.ts`)

A pure function returning one result per step. The page shows every step's line.

1. **Format:** parse and validate against the bundle schema.
2. **Integrity:** recomputed `canonicalBytes(manifest)` SHA-256 equals `manifest_sha256`. From M4: `fields` re-derive from `body_b64`, and any differing field is listed.
3. **Signer:** the RFC 7638 thumbprint of `public_key_jwk` matches a `/keys.json` entry whose validity window contains `gen_time`.
4. **Signature:** WebCrypto ECDSA P-256 / SHA-256 over the canonical bytes.
5. **Time:** the TSA token's message imprint equals `manifest_sha256`. Show `genTime` and the TSA name.

`INTACT` only if all five pass, otherwise `BROKEN` with the first failing step.

**File (intake only, optional):** the person drops the original file next to the bundle. The page hashes it locally and shows `✓ MATCH` or `✕ NO MATCH` ("This is not the file that was sealed") against `fields.file_sha256`. It never changes `INTACT`/`BROKEN`, which is about the record. The page also shows `not_revealed`, the protocol number and `openssl ts -verify -digest <manifest_sha256> -in timestamp.tsr -CAfile <tsa ca>`, plus an "Export files for OpenSSL" button (TSA response + canonical manifest).

## 16. PDF certificate (`pdf/certificate.ts`)

A4, pdf-lib + fontkit, with IBM Plex Sans (400, 600) and Mono (400) embedded as subsets from IBM's full TTFs in `backend/src/pdf/fonts/` (Latin, Latin Extended and Cyrillic; OFL). `lang` is any of `LANGS` (default `en`), with strings from `shared/src/i18n`.

Contents: title, protocol number, case code, mode, server name, every `fields` value, `manifest_sha256` in groups of 4, TSA name and time, key ID and thumbprint, a QR code to `VERIFY_ORIGIN`, the OpenSSL command, and the proves / does-not-prove text (§17.3). Long text continues on page 2.

## 17. Frontend

### 17.1 Routes

`/login` and `/invite` (no auth), `/password`, `/guide`, `/staff` (admins), `/` case register, `/cases/new`, `/cases/:id` case detail, `/cases/:id/capture`, `/seals/:id`, and `/verify` (no auth). If `location.origin === VERIFY_ORIGIN`, render only `/verify`; console routes are lazy-imported so that host never loads them. The console calls the API on its own host under `/api` (Caddy strips the prefix; Vite's dev server proxies it), so the `SameSite=Strict` session cookie is first-party everywhere, including `*.localhost`. Build-time env: `VITE_API_ORIGIN` (`/api`), `VITE_VERIFY_ORIGIN`, `VITE_NOTARY_ORIGIN`, `VITE_SHOW_SAMPLES`.

`api.ts` is a typed fetch wrapper: credentials included, and the error envelope becomes an `ApiError`. Use component state and router loaders, no state library. A 401 redirects to `/login`.

### 17.2 Design system ("Protokoll": registry book + blue stamp)

- **Tokens:** `--paper #F4F1EA`, `--paper-deep #ECE7DC`, `--sheet #FBFAF6`, `--field #FFFFFF` (inputs), `--rule #D9D3C7` (decorative), `--edge #8A8478` (input borders), `--ink #1B1F24`, `--ink-muted #5B6169`, `--stamp #1E4BA8` (only accent; `--stamp-dark #173B84` for hover), `--intact #1E6B3A`, `--broken #A3261B`, `--caution #7A5A00`.
- **Rules:** no gradients, no shadows, radius ≤ 2 px. States always pair a word with a glyph (`✓ INTACT`, `✕ BROKEN`).
- **Type:**
  - Headings: Source Serif 4 600 at 32/24/18 px.
  - Body: IBM Plex Sans 16/1.6. Labels: 13 px 600, above their field.
  - Hashes and times: IBM Plex Mono 13 px; `HashText` groups hashes in 4s.
- **Layout:**
  - Header bar: the name, the nav (case register; Staff for admins), then the language menu, the account menu (profile icon: "Signed in as", change password) and Sign out.
  - One centered `Sheet` (max 840 px, 480 px for sign-in and account pages, a 4 px `--stamp` top edge) with a 120 px `MarginColumn` for the protocol no., date and stamp slot.
  - A record's fields are ruled label/value rows; actions sit in one row.
  - 8 px grid (8/16/24/40/64). 1 px rules between sections, no cards.
  - `DividerTabs` sit on the sheet's top edge.
  - Phosphor Light 20 px icons, for actions only.
- **Stamp:** `state: 'idle'|'sealing'|'sealed'|'intact'|'broken'`, `protocolNo`, `time`, `hash`. A round SVG with `DËSHMIA · ASTRA` in the center and a ring reading `protocolNo · time (UTC) · first 16 hex`.
  - Sealing: scale 1.15 → 1.0 over 160 ms with 4° rotation, then a 300 ms ink settle (`feTurbulence` → `feDisplacementMap`).
  - Broken: a 400 ms crack stroke, halves shift 3 px apart, color switches to `--broken`.
  - Reduced motion: final states only.
- **Quick exit:** on the console it is the "Sign out" button: it, or Esc twice within 1 s, clears sessionStorage, logs out and replaces the page with `/login`, which shows no case data. Auto-lock does the same after 5 minutes idle. On the sticker maker, Esc twice resets it to an empty page (§17.4).
- **Language menu** at top right on the console and verify pages (the sticker maker has a plain select): a globe with the current code, opening a list of codes and native names with a tick (no flags: Albanian and BCMS span several countries). Stored in localStorage (inside try/catch), except on the safe page. `LANGS` in `shared/src/api-types.ts` is the one list. `mk` is Macedonian (Cyrillic); `bcms` is one Bosnian/Croatian/Montenegrin/Serbian locale in Latin script, ijekavian. `<html lang>` and the PDF use `HTML_LANG`, which tags `bcms` as `hbs` (BCP 47). Staff are addressed formally; the safe page speaks to the woman informally, in feminine forms.

### 17.3 Screens and copy

Calm, short, procedural. Never "victim"; use "client" or "person".

1. **Login:** username, password, one button. **Invite:** username, password twice. **Account** (`/password`): username, role and member since, then change password (current, new twice). **Staff** (admins): role + "Create invite link", the link to copy, and a ledger of colleagues with a two-step Deactivate.
2. **Case register:** a ledger (last protocol no., case code, records, last seal date) and "New case". Empty state: "No cases yet. Each case gets a random code. No names are stored."
3. **New case:**
   - Consent: "The client agreed to this capture and knows what will be stored."
   - Questions: "Does anyone else know the password to her account?", "Does the other person control her email or phone number?", "Is she somewhere safe right now?"
   - On `defer`, show in `--caution`: "Capturing now may alert the other person. If the post is public, use the public link option, or seal a screenshot she brings as a file. Otherwise, consider capturing later from a safer setup."
4. **Case detail:** capture rows with status words, and "New capture".
5. **Capture:**
   - First "Does this content show anyone under 18 in a sexual or intimate way?". On yes: "Do not capture this. Report it to the police cybercrime unit and the national hotline. Dëshmia will not store it." Under-18 clients are allowed (§5.6); only this content is refused.
   - Then the tabs "Logged-in post (X)" and "Public link (Telegram channel)": URL field, Start, and a live mono log (`waiting for capture browser … proving … received … sealed`). A third tab, "File from the client", per §5.4.
   - While `window.tlsn` is missing, the X tab shows one line linking to the Guide's "Before you start".
   - Rejections show the error's sentence.
6. **Seal:** the record sheet with the stamp, fields, hash and TSA time; "Download certificate (PDF)" with a language picker; "Download bundle (.deshmia)". Then:
   - **What this record proves.** The named server sent this content to the capture session. The content has not changed since sealing. It existed no later than the timestamp time. ASTRA's verifier took part as a witness.
   - **What it does not prove.** Who physically typed the post. That the account belongs to a specific person. Anything inside Viber, WhatsApp or private Telegram chats. That the post broke a specific law.
   - **Intake records instead:** _proves_ ASTRA received a file with exactly this content no later than the timestamp time, and it has not changed since. _Does not prove_ where the file came from, that the chat or screenshot is genuine, or who wrote it.
   - The trust label (§5.4) sits under the mode.
   - On a `defer` case, in `--caution`: "Don't send this record to her phone or email. Keep it at ASTRA."
7. **Verify:** an in-tray drop zone ("Drop a .deshmia file here"), then the stamp (`intact`/`broken`), the five step lines, the fields (changed ones highlighted), `not_revealed`, the protocol no. and the OpenSSL commands. Sample links when `VITE_SHOW_SAMPLES=true`.
8. **Guide** (`/guide`, in the account menu): short numbered steps for caseworkers, text only, in all four languages: before you start (§20.5, with the Web Store link), open a case, capture X, Telegram and a file, after sealing, giving it to the police or a court, staying safe at the screen.

### 17.4 The sticker maker (hackathon cases 1 and 2)

For a woman whose partner checks her phone, history and call log (case 1), and a teen being groomed online (case 2). To anyone looking, it is an ordinary sticker maker; nothing on its main screen mentions ASTRA.

- **Host:** `SAFE_HOST` serves only `safe.html`, a separate Vite entry, so console and verifier code never load there. Tab title "Vibe Stickers" and its own playful look (`--sk-*` tokens), unlike the Protokoll pages: a web layout on wide screens (hero, preview beside the controls, live style previews) and one column on phones. Screenshots can also be dropped onto the preview or pasted.
- **Normal use sends nothing:** a photo or screenshot (several at once) becomes a sticker: the picture cut into a shape (blob, circle, heart, star) with a white edge, and the style as a filter and decorations, on a 512 × 512 canvas. A link has no picture, so it gets a face in its colours. Styles, shapes, a caption, "Download sticker" (WebP, PNG where WebP can't be encoded), the pack with its number (§5.5).
- **The code word:** "Make sticker" with the caption **lavender** (also _livando_, _лаванда_, _lavanda_; any capitals). ASTRA gives her the word with the address. The word never stays on the sticker; any other caption sends nothing.
- **Her help page** opens at once: the under-18 question for screenshots, then everything in her pack is sent (§5.6) with a clear "Sent to ASTRA ✓". It shows her pack number as her case number, the call button (§5.6), "Send more" (screenshots and links go straight to ASTRA), and advice: contacts (§23), signs of control, signs of grooming for teens, reaching ASTRA without a trace, evidence, safety steps. "Back to stickers" or Esc twice resets the page.
- **Leaves nothing:** no cookies, no local or session storage. Esc twice or "New pack" reloads an empty sticker maker. The language switch is in-page (`?lang=`, `history.replaceState`). Caddy sends `Cache-Control: no-store`.
- **Contacts:** phone numbers and ASTRA's contact text come only from §23. Until then they render as "to be confirmed"; none are invented.
- **Separate layer:** the pack API knows nothing about stickers, so another disguise can be added later.

## 18. Security settings

The never-break rules are in CLAUDE.md. Concrete settings:

- **Headers:** HSTS in production, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` all off.
- **CSP** (production frontend build): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' <API_ORIGIN>; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`.
- **Safe host:** the same headers, `Cache-Control: no-store`, and the CSP above with `connect-src 'none'` and `form-action 'none'`.
- **CORS:** only `APP_ORIGIN`, with credentials.
- **Rate limits:** login, password change, invite acceptance 5/min/IP; new sticker packs 5/day/IP and 30 sends a day per pack (§5.5); capture creation 20/h per caseworker; witness 10/h per caseworker; intake 30/h per caseworker; `/auth/capture-token` 60/min/IP.
- **Logs:** redact `X-Forwarded-Uri` (it contains tokens).

## 19. Configuration (`.env.example`)

| Name                                                          | Example                                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `NODE_ENV`                                                    | `production`                                                               |
| `APP_ORIGIN` `API_ORIGIN` `NOTARY_ORIGIN` `VERIFY_ORIGIN`     | §2                                                                         |
| `APP_HOST` `API_HOST` `NOTARY_HOST` `VERIFY_HOST` `SAFE_HOST` | Caddy site addresses: `app.deshmia.org`, or `http://app.localhost` locally |
| `DB_PATH`                                                     | `/data/deshmia.db`                                                         |
| `DESHMIA_MASTER_KEY`                                          | base64 of 32 bytes                                                         |
| `WEBHOOK_SECRET`                                              | random hex                                                                 |
| `SIGNING_KEY_PATH`                                            | `/data/keys/signing.pem`                                                   |
| `TSA_PRIMARY_URL` / `TSA_FALLBACK_URL`                        | `https://freetsa.org/tsr` / `http://timestamp.digicert.com`                |
| `TSA_CA_DIR`                                                  | `/app/infra/tsa`                                                           |
| `X_API_HOST`                                                  | from `x-post-notes.md`                                                     |
| `ALLOWED_WITNESS_HOSTS`                                       | `t.me`                                                                     |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD`                           | the first admin (§12.4); password ≥ 12 chars, changed at first sign-in     |
| `VITE_*`                                                      | §17.1, baked into the frontend build                                       |

## 20. Deployment and local runs

### 20.1 Compose (`docker-compose.yml`)

| Service          | Build / image                                                             | Notes                                                                                    |
| ---------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `caddy`          | `caddy:2`                                                                 | Publishes 80/443. Mounts the Caddyfile, the frontend build volume, `/data` and `/config` |
| `verifier`       | context `vendor/tlsn-extension/servers`, dockerfile `verifier/Dockerfile` | Port 7047, internal. Entrypoint writes `/app/config.yaml` (§20.2)                        |
| `api`            | `backend/Dockerfile` (`node:22-bookworm-slim` + `openssl`)                | Port 3000, internal. Volume `/data` for the DB and key                                   |
| `frontend-build` | `frontend/Dockerfile`                                                     | One-shot: builds `frontend/` into a volume Caddy serves                                  |

All services are on one plain bridge network, `deshmia`. It is not `internal: true`, because the verifier and api need outbound access.

### 20.2 Verifier config

The verifier reads `config.yaml` from its working directory (`/app`) and does not expand env vars. The upstream image bakes in `config-prod.yaml`, so the entrypoint overwrites it before `exec /app/tlsn-verifier-server`:

```yaml
webhooks:
  '*':
    url: 'http://api:3000/internal/webhook'
    headers:
      X-Deshmia-Webhook-Secret: '<WEBHOOK_SECRET>'
```

### 20.3 Caddyfile

- `{$APP_HOST}`, `{$VERIFY_HOST}`: the frontend build with SPA fallback, plus the CSP and headers. `{$APP_HOST}` also proxies `/api/*` to `api:3000` with the prefix stripped, and answers `/api/internal/*` with 404.
- `{$API_HOST}`: `reverse_proxy api:3000`, except `/internal/*` → 404.
- `{$NOTARY_HOST}`: the token gate (§7).
- `{$SAFE_HOST}`: `safe.html` for every path except `/assets/*`, with the headers, `Cache-Control: no-store`, a CSP with `connect-src 'self'` and `geolocation=(self)` (§17.4). `/api/client/*` goes to the API with the prefix stripped; every other `/api/*` is 404.

### 20.4 Verifier build

Docker builds the verifier straight from `vendor/tlsn-extension/servers`. A build only reads its context, so nothing is written into `vendor/`. Nothing else from `vendor/` is built.

### 20.5 Capture extension

Staff use TLSNotary's own Chrome Web Store listing (`gnoglgpcamodhflknhmafmjdahcejcgg`). Its version must match the pinned commit: `0.1.0.1501` ↔ `661a733`. When the store moves ahead, bump the submodule to that release and rebuild the verifier. Setup, once per computer:

1. In Chrome, create a profile "ASTRA capture" (no Google account needed).
2. In that profile, add the extension from the store.
3. Capture only from that profile: sign in to the console and to X there, nowhere else.

### 20.6 Production

EC2 `t3.medium`, Ubuntu 24.04, `eu-central-1`. Port 22 open to team IPs only; 80 and 443 open. Deploy: `git pull`, then `docker compose up --build -d`.

## 21. Required tests

| Module                                    | Tests                                                                                                                                                                                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/canonical`                        | RFC 8785 key order and number examples                                                                                                                                                                                                                              |
| `shared/tsa`                              | Real FreeTSA response: imprint and genTime                                                                                                                                                                                                                          |
| `shared/jwk`                              | RFC 7638 example thumbprint                                                                                                                                                                                                                                         |
| `webhook/transcript`                      | Parses `webhook.json`; chunked bodies; zeroed header runs                                                                                                                                                                                                           |
| `policy/*`                                | One test per rule and error code (fixtures + targeted mutations)                                                                                                                                                                                                    |
| `seal/*`                                  | Sign/verify round-trip; chain links; monthly protocol reset; TSA fallback (mock HTTP)                                                                                                                                                                               |
| `crypto/case-keys`                        | Wrap/unwrap round-trip; wrong AAD fails                                                                                                                                                                                                                             |
| `captures/tokens` + `/auth/capture-token` | Each §7 row, plus expiry and consumption                                                                                                                                                                                                                            |
| `witness/fetch`                           | Blocks `127.0.0.1`, `169.254.169.254`, `10.0.0.1` and off-list redirects; size and timeout limits                                                                                                                                                                   |
| `verifyBundle`                            | Intact passes; one changed byte in `full_text` fails step 2; foreign key fails 3; bad signature fails 4; wrong TSA token fails 5; an intake manifest passes step 1 and one with a file name fails it; the File check matches the original and not a one-byte change |
| intake captures                           | Validation (hash, type, size, unknown keys such as a file name); `revealed_enc` holds only the four fields; the sweep retry seals a `pending` capture                                                                                                               |
| Stamp                                     | Each state renders; reduced motion has no animation                                                                                                                                                                                                                 |

## 22. Milestones

**Done** means `npm run typecheck` and `npm test` pass, the check passes, and the CLAUDE.md commands are current.

- **M0 Scaffold (full skeleton).** Every folder and file in §4 exists with a one-line purpose comment. Every §8 endpoint is registered and returns 501, except `/health` and the deny-all `/auth/capture-token` stub. Every route renders as an empty page. Also: Compose, Caddyfile with all four hosts, `.env.example`, `tokens.css`, fonts. _Check:_ compose up locally; `http://api.localhost/health` is ok; a stubbed endpoint returns 501; every route renders.
- **M1 Seal core.** `shared/` (bundle, canonical, tsa, jwk), keygen and create-caseworker, case keys, `seal/*`, bundle endpoint, driven from a `manifest.json` fixture written from §13.1. _Check:_ the §21 tests for these modules pass, including the tamper test.
- **M2 Verifier page v0 and safe first step (Case 1).** `verifyBundle` (steps 1–5, without field re-derivation) and a plain `/verify`; §17.4 and `QuickExit` (without auto-lock). _Check:_ an M1 bundle is INTACT; an edited one is BROKEN at step 2; on `info.localhost` the title is neutral, nothing is stored or requested after load, Esc twice leaves and Back does not return, both languages render, and Caddy sends `Cache-Control: no-store`.
- **M3 Auth, cases, captures, token gate, webhook, policy, sealed intake.** Needs `webhook.json`. Includes §5.4, the intake manifest, the third capture tab, the trust label, the verifier's File check and the TSA retry (§12.5, every mode). _Check:_ the §21 tests pass; with a local verifier, each §7 row behaves as specified; a PNG seals in the browser, the request carries only the four fields, and the downloaded bundle is INTACT with ✓ MATCH for the original.
- **M4 Plugin.** Needs `x-post-response.json` + notes. Adds field re-derivation to step 2. _Check:_ a real X post seals end to end locally.
- **M5 Witness mode.** Needs `telegram-post.html`. _Check:_ a real public `t.me/s/...` post seals; the blocked-IP tests pass.
- **M6 Console UI.** Screens 1–6, stamp, i18n (`en` and `sq` complete), quick exit, auto-lock. _Check:_ the full mpc-tls flow in the browser with the stamp animation.
- **M7 PDF, verifier polish, Macedonian and BCMS.** The certificate; verify screen with stamp states and the field diff; `mk` and `bcms` everywhere `sq` and `en` are: console, verify page, safe page, PDF. One `LANGS` list; the full Plex TTFs in the PDF. _Check:_ the PDF renders ë, ç and Cyrillic; the QR opens the verifier; all four locale files have the same keys; every screen and the PDF render in all four with no missing glyphs.
- **M8 Demo assets.** `make-samples.ts` writes three bundles to `frontend/public/samples/`: one intact, one with "I know where you work" changed to "I know you work hard" in `full_text`, and one signed with a throwaway key. Plus `intake.deshmia` with its original `intake.txt`. _Check:_ INTACT, BROKEN at step 2, BROKEN at step 3; the intake sample is INTACT and ✓ MATCH with `intake.txt`.
- **M10 What she sends, under-18 cases, the call button.** §5.6. _Check:_ a file sealed at once and stored encrypted, a link with its platform guess, both on the case page; the intimate-content question stops a file; alerts reach every staff screen and are deleted after 7 days.
- **M11 The sticker maker.** §5.5, §17.4. _Check:_ used normally it sends nothing; Esc twice resets.
- **M12 The code word.** §17.4. _Check:_ any other caption sends nothing; "lavender" opens her help page and, after the under-18 question, her screenshots and links reach a new case "from the sticker page".

Polish, only on request: a public chain-head page, a Discord DM plugin.

## 23. Human tasks (Claude Code asks, never does)

| Task                                       | Needed by    | How                                                                                                                                                                                                                              |
| ------------------------------------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pin the submodule                          | M0           | `git submodule add https://github.com/tlsnotary/tlsn-extension vendor/tlsn-extension`, then `git -C vendor/tlsn-extension checkout 661a733`, then commit                                                                         |
| TSA certificates                           | M1           | FreeTSA `cacert.pem` + `tsa.crt` → `infra/tsa/freetsa/`; the DigiCert timestamp root → `infra/tsa/digicert/`. Check each with one `openssl ts -verify`                                                                           |
| `webhook.json`                             | M3           | Point the local verifier's webhook at a logging server, run the upstream X profile demo once, save the raw body                                                                                                                  |
| `x-post-response.json` + `x-post-notes.md` | M4           | In DevTools → Network on a post page, find the GraphQL request that loads it. Save the response. In the notes, record the operation name, full URL, host, and uncompressed request and response sizes                            |
| `telegram-post.html`                       | M5           | Save the HTML of `https://t.me/s/<test channel>/<id>`                                                                                                                                                                            |
| Production signing key                     | Deploy       | `docker compose run --rm api npm run keygen`; commit the output to `frontend/public/keys.json`; rebuild the frontend                                                                                                             |
| First admin                                | Demo         | Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` before the first start (§12.4)                                                                                                                                               |
| DNS                                        | Deploy       | A records for `app.`, `api.`, `notary.`, `verify.` → the EC2 IP                                                                                                                                                                  |
| Neutral domain                             | Deploy       | Register a domain for `SAFE_HOST` that names neither ASTRA nor Dëshmia; point it at the EC2 IP                                                                                                                                   |
| Safe-page contacts                         | M2 demo      | Verified emergency, police and helpline numbers per country (incl. North Macedonia, Serbia, Bosnia and Herzegovina, Croatia, Montenegro), and ASTRA's SOS line and contact text → `CONTACTS` in `frontend/src/safe/SafeStep.tsx` |
| Language review                            | M2 demo / M7 | Native speakers check the `sq`, `mk` and `bcms` strings, first the safe page and the proves / does-not-prove text                                                                                                                |

# Milestone plans

One section per milestone (SPEC §22): goal, what it does, decisions, done when. The technical detail lives in the code and git history.

---

# M0 Project skeleton

Status: done (2026-11-24).

**Goal:** a skeleton of the whole app that both developers can build on.

**What it does:**
1. Every folder and file from SPEC exists, each with a one-line note on its purpose.
2. Every API endpoint exists and answers "not built yet". Every page exists and is empty.
3. `docker compose up --build -d` starts everything: the web server (Caddy), the API, the TLSNotary server and the frontend.
4. One script builds the TLSNotary browser extension.

**Done when:** the app starts in Docker, every page opens, and only the web server is reachable from outside.

---

# M1 Seal core

Status: done (2026-11-25).

**Goal:** turn a captured post into a sealed record that can't be changed without it showing.

**What it does:**
1. Signs the record with ASTRA's key.
2. Gets a timestamp from an independent service (FreeTSA, with DigiCert as the backup).
3. Gives each seal a protocol number (e.g. `2026/11/0001`, restarting each month) and links it to the previous seal, so no seal can be removed unnoticed.
4. Stores each case's content encrypted with its own key.
5. Has commands to create ASTRA's signing key and a staff account.

**Decisions:**
- Stored content is encrypted, not plain text.
- The API refuses to start without the signing key and never creates one itself.

**Done when:** a sample post was sealed with both timestamp services, and changing one letter breaks the seal.

---

# M2 Verifier page

Status: done (2026-11-25).

**Goal:** anyone (a court, the police) can check a sealed file in the browser.

**What it does:**
1. Opens a `.deshmia` file locally. Nothing is uploaded.
2. Runs five checks: the file format, the content unchanged, signed by ASTRA's key, the signature valid, the timestamp matching.
3. Shows ✓ INTACT or ✕ BROKEN, and which check failed.

**Decisions:** the plain page now. The stamp and the step-by-step comparison come in M7.

**Done when:** an untouched file shows INTACT, and the same file with one letter changed shows BROKEN.

---

# M2b Safe first step (Case 1)

Status: done (2026-11-25).

**Goal:** a woman whose partner checks her phone can find out how to get help without leaving traces.

**What it does:**
1. One calm page on a neutral address that names neither ASTRA nor Dëshmia, readable in about a minute.
2. It covers signs of control, emergency numbers, ASTRA's help, how to keep evidence and small safety steps.
3. Nothing stays behind: no cookies, no storage, no requests after the page loads.
4. Pressing Esc twice (or "Close") jumps to a harmless site, and Back doesn't return.

**Decisions:**
- A separate neutral address, so the browser history doesn't give her away.
- No contact form: collecting her phone number or email would create the trace she must avoid.
- Albanian and English only (Serbian was removed).

**Still needed (people, not code):** the real phone numbers and contact text, and a native speaker's review of the Albanian.

---

# M3a Login, cases, captures

Status: done (2026-11-26).

**Goal:** the staff tool has a real backend to work with.

**What it does:**
1. Staff log in. The session lasts 8 hours, and the login cookie can't be read by scripts.
2. Staff open a case with consent and a few safety questions. If the partner may know her passwords, the app recommends waiting.
3. Staff start a capture of an X post and get a one-time ticket that lets the capture through to TLSNotary for 10 minutes.
4. A capture that never finishes expires on its own.

**Decisions:**
- M3 is split, because the second half needed a real TLSNotary sample.
- No X captures until X's API address is configured (M4), so the connection can't be misused.

**Done when:** login, cases and the one-time tickets pass their tests, and the audit log holds IDs only.

---

# M3b Receive and judge a capture

Status: built (2026-11-26). Awaiting review and commit.

**Goal:** when a capture finishes, ASTRA's server receives the result from TLSNotary and decides whether to seal it or reject it, with a reason the caseworker sees.

**What it does:**
1. Accepts results only from our own TLSNotary server (shared secret).
2. Matches the result to its capture and uses up that capture's one-time ticket, so it can never be reused.
3. Checks the result: it came from X, the post loaded fine, and no password or login cookie slipped in.
4. Rejects with a reason. Sealing comes in M4.

**Sample used:** a real result from the TLSNotary X demo, run with a team member's account. The username is replaced with a fake one, and the file holds no login data.

**Decisions:**
- Every capture is rejected until M4, because reading the post itself (author, text, date) needs the X post sample.
- Sealing and the "timestamp service down, retry every minute" step move to M4, since nothing can be sealed before then.
- A result from a site other than X is rejected as "not the requested post".

**Done when:** each check and rejection reason has a test, replaying the sample rejects the capture, a second replay is refused, and the logs hold no content. *Open:* the check through Caddy (needs Docker with Apache stopped).

---

# M6 Staff app screens

Status: done (2026-11-26), apart from the full capture flow, which needs M4.

**Goal:** the staff tool, in the "registry book + blue stamp" design.

**What it does:**
1. Six screens: login, case register, new case, case detail, capture and seal.
2. The capture screen asks about under-18s first. A yes stops everything, and nothing is stored.
3. The seal screen shows the stamp, the post's fields, the hash, and what the seal proves and doesn't prove.
4. Quick exit (Esc twice) and an automatic lock after 5 minutes without activity.
5. Albanian and English.

**Decisions:**
- The app talks to the API on its own address (`/api`), so the login works locally too.
- Albanian is the default language.

**Done when:** every screen works against the real backend, and a seeded seal downloads and verifies as INTACT. *Open:* a real X capture end to end (needs M4).

---

# M8 Demo samples

Status: built (2026-11-26); details in "Plan: M8 Demo assets" below.

**Goal:** three ready-made files for the pitch that show the verifier catching fakes.

**What it does:**
1. An **untouched** sealed post → ✓ INTACT.
2. The same post with "I know where you work" changed to "I know you work hard" → ✕ BROKEN (content changed).
3. The same post signed by someone other than ASTRA → ✕ BROKEN (wrong signer).
4. Three buttons on the verify page load them, in the demo version only.

**Decisions:**
- **D1** The samples use a one-time demo key, not ASTRA's real key, so they never enter the real register. The verifier labels them "sample".
- **D2** The sample buttons appear only in the demo build.

**Done when:** the three files show INTACT, BROKEN at content and BROKEN at signer.

---

# M4 Seal a real X post

Status: done (2026-11-26). A real X post was captured through the app and verifies as INTACT.

**Goal:** a caseworker captures a real X post in the app, and it ends as a sealed record that verifies as INTACT.

**What it does:**
1. **The capture plugin:** opens the post in the capture browser, waits for X to load it, and proves that exact response with TLSNotary. The login cookies are never revealed, and only safe response headers are.
2. **Reading the post:** the server takes the author, handle, text, date, reply-to and media links from the response. Media stays as links and is never downloaded.
3. **Same post check:** the post in the response must be the one the caseworker asked for.
4. **Sealing:** a capture that passes is sealed (the step M3b left out). If the timestamp service is down, it retries every minute for 10 minutes.
5. **Verifier:** it also re-reads the post's text from the sealed response, so the shown text can't be edited separately from the proof.

**Decisions:**
- **D1** The sample is a harmless public post, never a real abuse case.
- **D2** Only X, and only single posts: no threads, no private messages.

**Done when:**
- A real public X post captured through the app ends as a sealed record, and its file shows INTACT on the verify page.
- Changing one letter of the post's text in the file shows BROKEN.
- The sealed file contains no login data.

**Build notes:**
- X loads a post with a big request that includes ~40 strangers' reply threads (~200 KB). The plugin instead proves X's single-post request (~6 KB), reusing the page's own login and settings. Sealed files hold only the one post.
- If X renames that request (it changes with X's updates), captures get rejected and one line in the plugin needs updating. `x-post-notes.md` says how.
- Checked without X: the sample post went through the real backend, got a real timestamp, and the file shows INTACT. Changing one word shows BROKEN, even when the hash is recomputed.
- Real test: the public post @viewsoff "Snowfall" was captured in Chrome through Docker and sealed as `2026/11/0001` with a FreeTSA timestamp. The file holds no login data, verifies as INTACT, and shows BROKEN with one word changed. The Caddy check left open in M3b also passed.
- The first try failed inside TLSNotary: requests over 4 KB break its MPC. The plugin now sends only the two login cookies X needs and stays under 4 KB (the request was 3.2 KB).

---

# Plan: M8 Demo assets

Status: proposed (2026-11-26). Awaiting approval.

SPEC §22: `make-samples.ts` writes three bundles to `frontend/public/samples/`:
- one intact;
- one with "I know where you work" changed to "I know you work hard" in `full_text`;
- one signed with a throwaway key.

*Check:* INTACT, BROKEN at step 2, BROKEN at step 3. The verify page links them when `VITE_SHOW_SAMPLES=true` (§17.3 screen 7).

## Files

- **`backend/scripts/make-samples.ts`** (`npm run make-samples -w backend`), with no `.env` and no real DB:
  1. Opens an in-memory DB, so samples never take a real protocol number or enter ASTRA's chain.
  2. Generates a one-time **demo signing key** (`demo-YYYY-MM`), seals `backend/test/fixtures/manifest.json` with the real M1 sealer against the real TSAs (FreeTSA, then DigiCert; CA files from `infra/tsa/`), and writes **`intact.deshmia`**.
  3. **`edited.deshmia`:** the intact bundle with `full_text` changed as SPEC §22 says.
  4. **`foreign-key.deshmia`:** the intact manifest re-signed with a second throwaway key, whose public key replaces `public_key_jwk`.
  5. Adds the demo key to `frontend/public/keys.json`, keeping existing keys. `valid_from` is the moment before sealing, `valid_to` one minute after. The private keys stay in memory and are never written, so nobody, including us, can sign anything else that passes step 3.
  6. Rerunning replaces the three files and the earlier `demo-*` entry.
- **`frontend/src/routes/Verify.tsx`:** when `VITE_SHOW_SAMPLES=true`, three buttons ("Intact sample", "Edited sample", "Sample with a foreign key") load `/samples/<name>.deshmia` from the page's own origin and verify it exactly like a chosen file.
- **`frontend/src/verify/verifyBundle.ts`:** the result also returns the matched `key_id`. On a `demo-*` key, the Signer line reads "…sealed with ASTRA's demo key (sample)", so a sample can never pass as a real record.
- **`shared/src/i18n/en.json`, `sq.json`:** the sample button labels and the demo-key wording.
- **`frontend/public/samples/`:** the three generated bundles, committed (§4). **`frontend/public/keys.json`:** gains the demo key entry, committed.

## Decisions to confirm

- **D1 A one-time demo key in `keys.json`** instead of ASTRA's production key. Samples made with the real key would sit in the real chain and consume protocol numbers. The demo key's private half is never saved, its window closes a minute after sealing, and the verify page labels it as a sample.
- **D2 Show samples in the demo build only** (`VITE_SHOW_SAMPLES=true` for the hackathon; `false` stays the production default).

## Check

1. `npm run make-samples -w backend` writes the three files and updates `keys.json`. `npm run typecheck` and `npm test` pass; the existing `verifyBundle` tests cover the logic.
2. In the browser on `/verify` with `VITE_SHOW_SAMPLES=true`:
   - Intact → ✓ INTACT, Signer marked as the demo key;
   - Edited → ✕ BROKEN at Integrity;
   - Foreign key → ✕ BROKEN at Signer.
3. `openssl ts -verify -digest <manifest_sha256> -in <token> -CAfile infra/tsa/freetsa/cacert.pem` passes for the intact sample.

## M8 build notes (2026-11-26)

Status: built, all three checks pass. Awaiting review and commit. D1 (one-time demo key) and D2 (samples only when `VITE_SHOW_SAMPLES=true`) approved.

- `make-samples.ts`: an in-memory DB and the real M1 sealer. The demo key's private half and the stranger key exist only in memory. `keys.json` gets `demo-YYYY-MM` with a window of TSA time ± 1 minute, and older `demo-*` entries are replaced on rerun. TSA URLs default to FreeTSA → DigiCert (env can override); with no TSA answering, nothing is written.
- `verifyBundle` returns `keyId` (the matched `keys.json` entry), and the test asserts it. `Verify.tsx` shows "This is a sample sealed with ASTRA's demo key, not a real record." for `demo-*` keys, plus the three sample buttons when `VITE_SHOW_SAMPLES=true`.
- Wording fix found by the foreign-key sample: step 4 now reads "the signature over the content matches the key in the file". It used to say "ASTRA's signature…", which wrongly passed for a stranger's key.
- Check 1: `make-samples` wrote the three bundles (2026/11/0001, FreeTSA). `typecheck` is clean and `npm test` passes (3 / 7 / 2).
- Check 2, in the browser on `/verify` with `VITE_SHOW_SAMPLES=true`:
  - Intact → ✓ INTACT, with the demo-key line;
  - Edited → ✕ BROKEN at Integrity;
  - Foreign key → ✕ BROKEN at Signer, with no demo line.
- Check 3: `openssl ts -verify -digest <manifest_sha256>` on the intact sample's token → Verification: OK.
- Production note: before launch, rerun keygen and replace `frontend/public/keys.json` with the real key (SPEC §23). Decide then whether the demo entry stays; its window has already closed, so it can validate nothing new.

---

# Plan: M3c Sealed intake (PROPOSAL P1)

Status: approved (2026-11-27); see the build notes below.

A caseworker seals a file the client brought (a screenshot, chat export or PDF). The browser hashes the file, and only the hash, size, type and platform reach the API. It runs on M3a, needs no §23 fixture, and must land before the first real seal freezes `deshmia/1`. This is also the first route that seals live, so the sealer gets wired into the app here.

## Files

**Docs**
- **`docs/SPEC.md`:** merge PROPOSAL §1 into §5.4 (new), §8, §10, §13.1, §15 (step 6), §17.3, §18, §21 and §22 (M3c, plus the M8 sample).
- **`CLAUDE.md`:**
  - new invariant 14: the file's bytes never leave the browser;
  - the out-of-scope line becomes "Other platforms as capture sources".
- **`docs/PROPOSAL.md`:** mark P1 as merged.

**Shared**
- **`shared/src/bundle.ts`:**
  - `intakeManifest` joins the `mode` union: `fields { file_sha256, size_bytes, media_type, platform }`, `not_revealed: []`, and no `server_name`, `request` or `response`;
  - exports `INTAKE_MEDIA_TYPES`, `PLATFORMS` and `INTAKE_MAX_BYTES` (50 MB), used by both sides.
- **`shared/src/api-types.ts`:**
  - `CaptureMode` adds `intake`;
  - `createCaptureRequest` becomes a union on `mode`, with the intake branch `{ fileSha256, sizeBytes, mediaType, platform }`;
  - new `CreateIntakeCaptureResponse = { captureId } & CaptureStatusResponse`.
- **`shared/src/i18n/en.json`, `sq.json`:**
  - the tab, drop field and platform names;
  - `caseDetail.modes.intake`;
  - `trust.*` (the three ladder labels);
  - the four `seal.fields.*`;
  - intake variants of `seal.proves` / `seal.notProves`;
  - `verify.file.*`.

**Backend**
- **`backend/src/db/schema.sql`:** the `captures.mode` CHECK adds `'intake'` (see D2).
- **`backend/src/app.ts` + `server.ts`:** `AppDeps` gains `seal`. `server.ts` builds it with `createSealer`, from the key that `loadSigningKey` already returns and the TSA env vars `config.ts` already has. Tests pass a fake.
- **`backend/src/captures/routes.ts`:** the intake branch of `POST /cases/:id/captures`, in one transaction:
  1. checks the case exists;
  2. inserts the capture: `mode 'intake'`, `target_url urn:sha256:<hex>`, `received_at` now;
  3. stores the manifest content in `revealed_enc`, encrypted with the case key (§12.3), so a TSA retry can rebuild it;
  4. audits `capture.create`.

  Then it seals in the same request and returns `{ captureId, status, sealId, rejectReason }`. Rate limit 30/h per caseworker, separate from the mpc-tls limit of 20/h. The insert takes `mode` as a parameter instead of the hard-coded `'mpc-tls'`.
- **`backend/src/captures/status.ts`:** the sweep retries the TSA for `pending` captures that have `received_at` and `revealed_enc` set: it decrypts, then seals. M3b's webhook stores the same shape, so one retry serves every mode (D3).

**Frontend**
- **`frontend/src/routes/Capture.tsx`:**
  - a third tab "File from the client" behind the same under-18 gate;
  - a plain `<input type="file">` like `Verify.tsx`, not `react-dropzone` (D4), plus a platform select;
  - the browser checks type and size, then hashes with WebCrypto. The file name is never read;
  - polling is factored into one function shared with mpc-tls, used when the TSA leaves an intake `pending`;
  - no "I understand the risk" tick on `defer`: intake touches no client account.
- **`frontend/src/routes/CaseDetail.tsx`:** intake rows show "File" plus the first 16 hex of the hash instead of a URL.
- **`frontend/src/routes/Seal.tsx`:** the trust label; `server_name` only when present; the proves / does-not-prove text for the record's mode.
- **`frontend/src/routes/Verify.tsx`:** the trust label. For intake bundles, a second file input, "Check the original file", shows ✓ MATCH or ✕ NO MATCH. It never changes INTACT / BROKEN.
- **`frontend/src/verify/verifyBundle.ts`:** exports `fileMatches(bundle, bytes)`, a pure function.

**Tests (only where breakage harms someone)**
- **`backend/test/api.test.ts`:**
  - intake validation (bad hash, type, size; extra fields such as a file name are refused);
  - a sealed intake, with `revealed_enc` holding only the four fields;
  - the sweep retry turning `pending` into `sealed`.
- **`frontend/src/verify/verifyBundle.test.ts`:** an intake bundle is INTACT; `fileMatches` is true for the original and false for one changed byte.

## Decisions to confirm

- **D1 Order:** M3c now, before M3b and M4.
- **D2 Dev DBs:** no real data exists, so edit `schema.sql` and delete local DBs (`backend/data/deshmia.db`), with no migration. SQLite can't alter a CHECK in place; rebuilding the table for dev data isn't worth it.
- **D3 TSA retry:** build the §12.5 retry in the sweep now, for every mode, instead of in M3b. The alternative, rejecting intake at once when both TSAs fail, departs from §12.5.
- **D4 File input:** a plain `<input type="file">`, as on the verify page. `react-dropzone` (§3) isn't installed, and drag-and-drop isn't needed for one file.
- **D5 Sample:** add `intake.deshmia` and its `intake.txt` to the M8 samples, plus an "Intake" sample button on `/verify`.
- **D6 `sq` strings:** I write them, then a native speaker reviews them (§23).

## Check

Needs Node 22: `node` isn't on PATH on this machine, so the checks run where M8's did.

1. `npm run typecheck` and `npm test` pass.
2. By hand, with `npm run dev -w backend` and `-w frontend`:
   - new case → under 18 "No" → File tab → a PNG → sealed;
   - the seal sheet shows "Received by ASTRA" and the four fields;
   - in DevTools → Network, the request body holds only the four fields, with no file bytes and no name;
   - download the bundle → `/verify` → ✓ INTACT; the original file → ✓ MATCH; an edited copy → ✕ NO MATCH;
   - under 18 "Yes" → no request is sent.
3. With the TSA URLs pointed at a dead host: the capture stays `pending`; restore them → the next sweep seals it.

## M3c build notes (2026-11-27)

Status: code written; **not yet run** (no Node or WSL on this machine). Awaiting a run of the checks, then review and commit. D1–D6 approved as proposed.

- **Docs:** SPEC §1, §5.3, §5.4 (new), §8, §10, §12.5, §13.1, §15, §17.3, §18, §21 and §22 now cover intake. CLAUDE.md has invariant 14 and the reworded out-of-scope line. PROPOSAL.md marks P1 as merged.
- **Shared:** `intakeManifest` joins the union. `INTAKE_MEDIA_TYPES`, `PLATFORMS`, `INTAKE_MAX_BYTES` and `intakeFields` live in `bundle.ts`; the intake request in `api-types.ts` reuses `intakeFields`, so both sides share one set of limits. The intake request is strict: any extra key, such as a file name, is `VALIDATION`.
- **Backend:**
  - `server.ts` builds the sealer and passes it to `createApp`; `AppDeps.seal` lets tests pass a fake.
  - The intake route keeps the mpc-tls insert as it was and adds its own insert, rather than taking `mode` as a parameter.
  - The rate limit is picked by `mode`: 30/h for intake, 20/h otherwise.
  - The sweep's TSA retry only picks captures with `tsa_attempts > 0`, so a seal still in flight in the request is never started twice. A `retrying` flag keeps a slow TSA from overlapping two sweeps.
- **Frontend:**
  - `Capture.tsx`: polling and final status are now `poll()` and `settle()`, shared by mpc-tls and intake. The log moved below all tabs.
  - Windows reports `.zip` as `application/x-zip-compressed`; that is mapped to `application/zip` before checking.
  - The verify page labels the mode by its trust level, and offers the File check for intake bundles (plus the sample file when `VITE_SHOW_SAMPLES=true`).
- **Tests:**
  - `api.test.ts`: one new test, covering validation, the stored content and the sweep retry.
  - `verifyBundle.test.ts`: one new test. There is no real intake bundle fixture yet, so it checks that the intake format passes step 1 (then fails integrity, never sealed), that a file name fails step 1, and `fileMatches`. A real INTACT intake bundle is covered by Check 2 and by M8's `make-samples`.
- **Samples:** `make-samples.ts` also writes `intake.deshmia` and `intake.txt`, and widens the demo key window to cover both seals. Rerun it, or the "File sample" button on `/verify` loads a missing file.
- **Before the checks:** delete local dev DBs (`backend/data/deshmia.db`, D2), then `npm run format`, `typecheck` and `test`, then Checks 2–3.
- **Not changed:** the safe page still says private chats "cannot be sealed this way". That stays true for the person on her own phone; whether to mention intake there is a copy decision for ASTRA.
- **Check 1 (2026-11-27, Windows, Node 22):** `format` reformatted `captures/routes.ts` only. `typecheck` is clean. `npm test` passes: shared 3, backend 8 (api 4, seal 4), frontend 3. `seal.test.ts` (and `seal/tsa.ts` at runtime) needs the `openssl` CLI on PATH. On Windows that is Git's `C:\Program Files\Git\ucrt64\bin`, which a default Git install doesn't add. Checks 2–3 are still to run.
- **Local setup (2026-11-27):** root `.env` created from `.env.example` with generated secrets. Local dev key `astra-2026-11` made by keygen and added to `frontend/public/keys.json` for local verification only. **Do not commit that keys.json entry**: the real key comes at deploy (SPEC §23).
- **Check 2 (2026-11-28):** the user reports the File-tab flow works in the browser. Check 3 (TSA down, then the sweep seals) has not been reported.

---

# Plan: M7 PDF certificate + verifier polish

Status: approved (2026-11-28); see the build notes below.

SPEC §16, §17.3 screens 6–7 and §22 M7. M3b, M4 and M5 each wait on a §23 fixture; M7 needs none. **The field diff on the verify page needs M4's field re-derivation (§15 step 2), so it moves to M4 (D1).** Everything else in M7 is built now, for all three modes including intake.

## Files

**Backend**
- **`backend/package.json`:** adds `pdf-lib`, `@pdf-lib/fontkit` and `qrcode` (all §3), plus `@types/qrcode` (dev).
- **`backend/src/pdf/fonts/`:** IBM Plex Sans 400 and 600 and IBM Plex Mono 400, `latin` subset, as `.woff` files copied from the `@fontsource` packages already installed, plus their `OFL.txt` licence. The `latin` subset covers ë and ç. The files are copied, not read from `node_modules`, so the backend image doesn't depend on frontend packages.
- **`backend/src/pdf/certificate.ts`:** `certificatePdf({ bundle, caseCode, recommendedMode, lang, verifyOrigin })` → PDF bytes. A4, pdf-lib + fontkit, with the fonts subset on embed. Contents per §16:
  - title, protocol no., case code, mode and trust label, `server_name` when present;
  - every `fields` value (intake: fingerprint, size, type, platform);
  - `manifest_sha256` in groups of 4;
  - TSA name and time, key ID and RFC 7638 thumbprint;
  - a QR code to `<VERIFY_ORIGIN>/verify`, drawn as vector squares from `qrcode`'s module matrix (no PNG step);
  - the OpenSSL command;
  - the proves / does-not-prove text for the record's mode, and the §17.3 `defer` caution.

  Long text wraps by measured width and continues on further pages. Strings come from `shared/src/i18n/*.json`.
- **`backend/src/config.ts`:** adds `VERIFY_ORIGIN` (already in `.env.example`).
- **`backend/src/bundles/routes.ts`:** `GET /seals/:id/certificate.pdf?lang=sq|en` (default `en`, anything else is `VALIDATION`) replaces the 501. It reuses `bundleBuilder`, audits `certificate.download`, and names the file after the protocol no., like the bundle.

**Frontend**
- **`frontend/src/routes/Seal.tsx`:** "Download certificate (PDF)" with an `SQ | EN` picker next to it (§17.3 screen 6). It defaults to the console language.
- **`frontend/src/routes/Verify.tsx`** (§17.3 screen 7, §15):
  - the `Stamp` in the margin: `intact` or `broken`, with the protocol no., TSA time and hash;
  - the bundle's `fields` (same labels and rendering as the seal sheet) and `not_revealed`;
  - the OpenSSL command, and an "Export files for OpenSSL" button that saves `timestamp.tsr` and `manifest.json` (the canonical bytes) from memory. Nothing is sent (invariant 8);
  - the file input also accepts a dropped file, using native drag and drop (D3).
- **`shared/src/i18n/en.json`, `sq.json`:** `certificate.*`, `seal.downloadCertificate`, `seal.language` and the new `verify.*` keys.

**Tests:** none. §21 lists no PDF or verify-page tests, and nothing here is crypto or policy. The checks cover it.

## Decisions to confirm

- **D1 Field diff → M4.** Highlighting changed fields needs `fields` re-derived from `body_b64` with the X paths that M4 defines. Until then, the verify page shows the fields without highlighting.
- **D2 Fonts:** the `.woff` files from the installed `@fontsource` packages, copied into `pdf/fonts/`, instead of downloading TTFs. If `@pdf-lib/fontkit` refuses WOFF, I stop and report; the fallback is the TTFs from IBM's Plex release, which a human would add (§23 style).
- **D3 Drop zone:** native drag and drop on the existing file input, not `react-dropzone`, which isn't installed.
- **D4 PROPOSAL P3 (case dossier PDF):** not in this milestone. P3 isn't approved, and it builds on this certificate renderer, so it fits better as its own milestone afterwards.

## Check

1. `npm run typecheck`, `npm test`, `npm run format`.
2. Seal an intake file in the console (this is also M3c's Check 2), then download the PDF in `sq` and in `en`:
   - ë and ç render (title, labels, the proves text);
   - the hash is in groups of 4, and the TSA time, key ID and thumbprint match the seal sheet;
   - the QR code opens `<VERIFY_ORIGIN>/verify`;
   - long text continues on page 2: there's no live X seal before M4, so a scratch script renders `frontend/public/samples/intact.deshmia` with its `full_text` repeated.
3. On `/verify`:
   - an intact bundle shows the blue stamp, the fields and `not_revealed`; an edited one shows the cracked red stamp;
   - "Export files for OpenSSL", then `openssl ts -verify -digest <manifest_sha256> -in timestamp.tsr -CAfile infra/tsa/freetsa/cacert.pem` → Verification: OK;
   - DevTools → Network shows no request apart from `/keys.json`.

## M7 build notes (2026-11-28)

Status: built. Check 1 passes; Check 2 is partly done by rendering (below); Check 3 and the in-console part of Check 2 need the browser. Awaiting review and commit. D1–D4 approved.

- **Correction to M3c Check 2:** the dev backend log shows a login, a new case and case views, but no `POST /cases/:id/captures`, and the dev DB holds no seal. So no intake file has been sealed in the browser yet. That check is folded into Check 2 above.
- **Fonts (D2), deviation from SPEC §16:** Plex Sans 400/600 `latin` WOFF embed and subset fine. Rendering every en and sq i18n string (407) works in both weights, ë and ç included. **Every `@fontsource` Plex Mono file breaks `@pdf-lib/fontkit`**: the WOFF won't parse, and the WOFF2 crashes while subsetting. So hashes, times, IDs, the URL and the OpenSSL command (all ASCII) use the PDF's built-in Courier. To get Plex Mono, a human adds `IBMPlexMono-Regular.ttf` from IBM's Plex release to `backend/src/pdf/fonts/`; then the `mono` line in `certificate.ts` embeds it instead. `OFL.txt` is the Plex licence.
- **Backend:** `pdf-lib`, `@pdf-lib/fontkit` and `qrcode` (+ `@types/qrcode`) added; `package-lock.json` updated. `VERIFY_ORIGIN` is now required by `config.ts` (it's already in `.env.example`). The route validates `lang` with `certificateQuery` in `api-types.ts` and audits `certificate.download`.
- **Layout:** a stamp drawn top right (the console's stamp without the ring text). Section rules never open a page. "How to check" is kept on one page with its QR code. Footer: protocol no. and "Page n of N".
- **Shared:** `opensslVerifyCommand()` in `bundle.ts`, used by the PDF and the verify page.
- **Frontend:**
  - New `components/Fields.tsx` (`FieldRows`), used by `Seal.tsx` and `Verify.tsx`.
  - Seal sheet: the PDF link plus an `SQ | EN` select.
  - Verify page: stamp in the margin (keyed, so each result replays its animation), fields, `not_revealed`, the OpenSSL command, the export button (`timestamp.tsr` + canonical `manifest.json` from memory) and a drop zone. `fromB64` is now exported from `verifyBundle.ts`.
- **Check 1:** `format`, `typecheck` clean. `npm test`: shared 3, backend 8, frontend 3.
- **Check 2 by rendering:** `certificatePdf` rendered the M8 intact sample, with `full_text` repeated 14×, in `sq` (3 pages, `defer` caution), and an intake variant in `en` (2 pages). Both were checked visually: ë/ç, hash in groups of 4, intake trust label and proves text, page breaks, QR with its text. Still to do in the browser: the download link itself, and scanning the QR with a phone.

---

# Plan: M7b Macedonian and BCMS

Status: approved (2026-11-28); see the build notes below.

Adds Macedonian (`mk`, Cyrillic) and BCMS (`bcms`, Bosnian/Croatian/Montenegrin/Serbian in one Latin-script locale) next to `sq` and `en`. This covers every place that has a language today: the console, the verify page, the safe first-step page and the PDF certificate. `sq` stays the default.

## What I checked first

- **Browser:** the `@fontsource` CSS already loads every subset on demand (Plex Sans, Plex Mono and Source Serif 4 all ship `cyrillic` and `latin-ext`). So the console, verify and safe pages render Cyrillic and č ć đ š ž with no font change.
- **PDF:** Plex Sans's `cyrillic` and `latin-ext` WOFF files break `@pdf-lib/fontkit`, as Plex Mono did in M7, and the `latin` file has no č ć đ š ž. So the PDF can't print `mk` or `bcms` with the files we have (D2).

## Files

**Shared**
- **`shared/src/i18n/mk.json`, `bcms.json` (new):** every key of `en.json`, translated. That's about 200 strings each, including the safe page and the PDF.
- **`shared/src/api-types.ts`:** one `LANGS = ['sq', 'en', 'mk', 'bcms']` plus `Lang`, used by the console, the safe page, the PDF route and the PDF. That replaces the three separate lists in `frontend/src/i18n/index.ts`, `SafeStep.tsx` and `certificateQuery`. Also `HTML_LANG`, which maps `bcms` → `hbs`, the valid BCP 47 code for the BCMS macrolanguage, for `<html lang>` and the PDF's language tag (D3).

**Frontend**
- **`frontend/src/i18n/index.ts`:** loads the four locales and sets `<html lang>` through `HTML_LANG`.
- **`App.tsx`:** the switch reads `SQ | EN | MK | BCMS`.
- **`safe/SafeStep.tsx`:** the same four, via `?lang=`.
- **`routes/Seal.tsx`:** the PDF select offers the four.

**Backend**
- **`backend/src/pdf/certificate.ts`:** loads all four locales. The fonts become the full IBM Plex TTFs (D2), one file per weight covering Latin, Latin-Extended and Cyrillic. Plex Mono replaces the Courier stopgap from M7, so the SPEC §16 deviation goes away.
- **`backend/src/pdf/fonts/`:** `IBMPlexSans-Regular.ttf`, `IBMPlexSans-SemiBold.ttf` and `IBMPlexMono-Regular.ttf` replace the two `.woff` files; `OFL.txt` stays.

**Docs**
- **SPEC:** §16 (`lang` is any of the four), §17.2 (the switch), §17.4 (the safe page's languages).
- **SPEC §23:** language review for `mk` and `bcms`, and safe-page contacts per country (North Macedonia, Serbia, Bosnia and Herzegovina, Croatia, Montenegro). Those stay visible "to be confirmed" placeholders, as today.

**Tests:** none (rule 3: no locale tests). Once at the end, a script checks that all four files have exactly the same keys, and the PDF renders in all four.

## Decisions to confirm

- **D1 BCMS form:** one locale in Latin script, **ijekavian** (*vrijeme*, *mlijeko*). That's the standard form in Bosnian, Croatian and Montenegrin, and an official form in Serbian too, so one text reads naturally across the region. The alternative is ekavian (*vreme*), which is more usual in Serbia itself. Macedonian is standard Cyrillic; there's no choice there.
- **D2 PDF fonts: download IBM Plex TTFs.** These are IBM's official OFL-licensed font files, the same family the console already uses. I'd fetch them from the IBM Plex release on GitHub (`github.com/IBM/plex`) and copy only the three TTFs into `pdf/fonts/`. I'll name the exact file and size before downloading. Without them, the PDF stays `sq`/`en` only, and its language picker offers just those two.
- **D3 Language codes:** the app uses `bcms` internally and in `?lang=`, and `hbs` in `<html lang>` and the PDF. The alternatives are `sr-Latn`/`hr`, which name one national standard over the others.
- **D4 Translation quality:** I write both translations, using the client-facing feminine forms the `sq` text uses (the safe page addresses the woman directly). **Native speakers must review both before real use** (§23), above all the safe page and the "what this proves / does not prove" text, where a wrong word can mislead someone in danger or in court.

## Check

1. `npm run format`, `typecheck`, `test`; the key-parity script reports no differences.
2. Console: switch to MK and BCMS; every screen is translated, with no raw keys; Cyrillic and č ć đ š ž render in all three font families.
3. Safe page `?lang=mk` and `?lang=bcms`: complete; `<html lang>` is `mk` / `hbs`; still no storage and no requests after load.
4. PDF in all four languages (rendered and inspected as in M7): no missing glyphs, hashes in Plex Mono.

## M7b build notes (2026-11-28)

Status: built. Checks 1 and 4 pass; Checks 2–3 (console and safe page in the browser) are for the user. Awaiting review and commit. D1–D4 approved; the user also approved the specific download.

- **Fonts (D2):** downloaded `ibm-plex-sans.zip` (9.7 MB, release `@ibm/plex-sans@1.3.6`) and `ibm-plex-mono.zip` (6.6 MB, `@ibm/plex-mono@2.5.0`) from `github.com/IBM/plex`. Only `IBMPlexSans-Regular.ttf`, `IBMPlexSans-SemiBold.ttf` and `IBMPlexMono-Regular.ttf` went into `backend/src/pdf/fonts/`, plus IBM's `LICENSE.txt` as `OFL.txt` (identical for both families). The zips were deleted. The two `.woff` files from M7 are gone. fontkit embeds all three TTFs with Latin, ë ç, č ć đ š ž and Macedonian Cyrillic. **Plex Mono replaces Courier, so M7's SPEC §16 deviation is closed.**
- **One list:** `LANGS`, `Lang` and `HTML_LANG` live in `shared/src/api-types.ts`. The console switch, the safe page, the PDF route and the PDF all use them. `frontend/src/i18n/index.ts` gains `applyLang()`, which sets the strings and `<html lang>` together; the console and the safe page call it.
- **Translations:** `mk.json` (standard Macedonian, Cyrillic) and `bcms.json` (Latin, ijekavian). Like `sq`, staff are addressed formally and the safe page speaks informally to the woman, in feminine forms.
  - BCMS vocabulary was picked to read across the region; reviewers may prefer national forms: *snimak ekrana* (HR *snimka zaslona*), *preglednik*, *računar* (HR *računalo*), *historija* (SR *istorija*, HR *povijest*), *ko/šta* (HR *tko/što*), *bit će*, *svako* (HR *svatko*).
  - Macedonian uses *зачувување* for "capture", *отпечаток* for "fingerprint" and *временски печат* for "timestamp".
- **Mechanical check (Check 1):** a script compared all four files: same keys, same list lengths, same `{{placeholders}}`, and no words mixing Latin and Cyrillic letters. Result: zero differences.
- **Check 1:** `format` and `typecheck` clean; `npm test` passes (3 / 8 / 3). `vite build` bundles both entries with the new locales.
- **Check 4:** rendered and inspected `mk` (X sample, `defer`, 2 pages) and `bcms` (intake, 2 pages); `sq` and `en` render too.
- **Before real use (SPEC §23):** native-speaker review of `mk` and `bcms`, first the safe page and the proves / does-not-prove text; and verified contacts for North Macedonia, Serbia, Bosnia and Herzegovina, Croatia and Montenegro. The safe page still shows "to be confirmed" placeholders.

## Integration with main (2026-11-28)

M8, M3c, M7 and M7b were built on top of M6. Meanwhile main gained M3b and M4, so the work moved to a branch from main (`feat/m3c-m7-intake-pdf-languages`), and the overlaps were resolved:
- **TSA retry:** M3b's `webhook.retry()` already retries every pending capture that has `tsa_attempts > 0` and `revealed_enc`, so it covers intake. M3c's separate retry in `captures/status.ts` was dropped, and `status.ts` is main's again. `createApp`'s `sweep` now returns the retry promise, so tests can await it.
- **Sealer wiring:** main's `server.ts` sealer is kept; M7 adds `verifyOrigin`.
- **Verifier:** M4's step-2 re-derivation is kept. It skips intake bundles, which have no response body, and step 3 keeps `keyId` for the demo-key notice.
- **Tests:** one fake sealer now serves both M3b's webhook test (it records calls) and the intake test (it seals, or fails the TSA).
- **Samples:** `make-samples` was rerun on the merged code: intact → INTACT, edited → BROKEN at integrity, foreign key → BROKEN at signer, intake → INTACT with the file matching.
- **Checks:** `typecheck` clean; `npm test` 3 / 10 / 3.
- **Known, not changed here:** in M3b's `retry()`, an error while decrypting a row would leave `retrying` set until restart (no `try/finally`).

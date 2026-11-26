# Plan: M0 Scaffold (full skeleton)

Status: built, all checks pass (2026-11-24). Awaiting review and commit.

## Decisions

- **Stubs:**
  - Every file in SPEC §4 exists with a one-line purpose comment.
  - Signatures that SPEC gives (`canonicalBytes`, `sha256Hex`, `parseTsaResponse`, `rfc7638Thumbprint`) are typed and throw `not implemented`.
  - Every other module is `export {}`.
- **Backend:**
  - `server.ts` mounts every route module. Each §8 endpoint returns a bare 501.
  - Real in M0: `GET /health` → `ok`, and `GET /auth/capture-token` → always 401.
  - `db/schema.sql` is §10 verbatim. `config.ts` parses only `NODE_ENV` until M1.
- **Frontend:** the real router with all seven routes, each an empty page with an i18n title (`en`, `sq`). Components are minimal placeholders: `Sheet` does the layout, the others render their children.
- **Scripts:** `keygen`, `create-caseworker` and `make-samples` print "not implemented". The plugin template and `capture.sh` are placeholders.
- `shared` is consumed as TS source (no build).
- No tests; the scripts use `vitest run --passWithNoTests`.
- **Compose:**
  - The verifier entrypoint is inline in compose: it writes `/app/config.yaml`, then `exec`s the server.
  - `frontend-build` builds into a volume that Caddy serves.

## Check

1. `infra/build-extension.sh` produces `.build/tlsn-extension/packages/extension/build/manifest.json`.
2. Through Caddy:
   - `http://api.localhost/health` returns `ok`.
   - Every §8 endpoint returns 501 (or 200/401 for the two real ones).
   - `/internal/webhook` returns 404.
   - `notary.localhost/t/<43 chars>/session` returns 401.
3. All seven routes render on `app.localhost`, and `/verify` renders on `verify.localhost`.
4. Only `caddy` publishes ports. The verifier log shows 1 webhook endpoint loaded.
5. `npm run typecheck` and `npm test` pass.

## Risks

- The first Rust build of the verifier is slow, and memory is tight on a 4 GB host.
- The extension's `npm ci` also installs its Expo mobile workspace, which may fail.

---

# Plan: M1 Seal core

Status: proposed (2026-11-25). Awaiting approval.

## Files

**shared/**
- `src/canonical.ts`: `canonicalBytes` (`canonicalize` → UTF-8), `sha256Hex` (WebCrypto, so it also runs in the browser for M2).
- `src/jwk.ts`: `rfc7638Thumbprint` (`{crv,kty,x,y}` → SHA-256 → base64url).
- `src/tsa.ts`: `parseTsaResponse` with `pkijs` + `asn1js` → `genTime` (ISO UTC), `imprintHex`, `tsaName` (TSTInfo `tsa`, else the signer CN).
- `src/bundle.ts`: zod schemas + types for `Manifest` (mpc-tls and witness variants, §13.1) and `Bundle`.
- `src/canonical.test.ts`, `src/jwk.test.ts`, `src/tsa.test.ts`: §21. `tsa.test.ts` reads `test/freetsa.tsr`.
- `test/freetsa.tsr`: one real FreeTSA response (see blocker B2).
- `package.json`: add `zod`, `canonicalize`, `pkijs`, `asn1js`. `tsconfig.json`: add `DOM` to `lib` for `crypto.subtle`.

**backend/**
- `src/config.ts`: adds `DB_PATH`, `DESHMIA_MASTER_KEY` (must decode to 32 bytes), `SIGNING_KEY_PATH`, `TSA_PRIMARY_URL`, `TSA_FALLBACK_URL`, `TSA_CA_DIR`.
- `src/db/index.ts`: `openDb(path)` applies `schema.sql` once (guarded by `PRAGMA user_version`), returns the handle. Statements are prepared once, next to their callers.
- `src/crypto/case-keys.ts`: `newCaseKey`, `wrapCaseKey`/`unwrapCaseKey`, `encrypt`/`decrypt` (iv‖ct‖tag, AAD as in §12.3).
- `src/seal/sign.ts`: `loadSigningKey(path, db)` (throws if the file is missing or its thumbprint matches no row with `retired_at IS NULL`, §12.2), `sign(bytes)` with P1363.
- `src/seal/tsa.ts`: `timestamp(bytes)`: `openssl ts -query`, POST primary then fallback (10 s each), `openssl ts -verify`, parse. Temp files go in `os.tmpdir()` and are always deleted.
- `src/seal/chain.ts`: `chainHead(db)` (latest seal by rowid, or 64 zeros) and `nextProtocolNo(db, now)` (range query on the unique `protocol_no` index, so no new index).
- `src/seal/manifest.ts`: `buildManifest(content, { protocol_no, prev_seal_hash, key_id })`. In M1 `content` comes from the fixture; M3 feeds it from the transcript.
- `src/seal/index.ts`: `seal(captureId, content)` runs §12.5 steps 1–6 under a promise-chain mutex. On TSA failure it increments `tsa_attempts`, and on the 10th failure it rejects with `TSA_UNAVAILABLE`.
- `src/bundles/routes.ts`: `GET /seals/:id/bundle` builds the §13.1 bundle from `seals` + `signing_keys`. The filename is `protocol_no` with `/` → `-` (see decision D1 for auth).
- `src/server.ts`: opens the DB, calls `loadSigningKey` before `listen`, and exits on failure.
- `scripts/keygen.ts`: refuses if the key file or this month's `key_id` already exists. It writes the PEM (0400), inserts the row and prints `keys.json`.
- `scripts/create-caseworker.ts`: reads the password from stdin with no echo, hashes it with Argon2id and inserts the row.
- `test/fixtures/manifest.json`: a full §13.1 mpc-tls manifest with a synthetic post (no real accounts). `body_b64` and `body_sha256` are consistent and `fields` match the body.
- `test/seal.test.ts`: sign/verify round-trip, plus a one-byte change in `full_text` failing both the hash and the signature (the tamper test), chain links, monthly reset, and TSA fallback. For the TSA tests, a throwaway CA and TSA are made with `openssl` in `beforeAll`; primary returns 500 from a local HTTP server, fallback answers with `openssl ts -reply`.
- `test/case-keys.test.ts`: round-trip; wrong AAD and wrong master key fail.
- `package.json`: add `better-sqlite3`, `argon2`; dev `@types/better-sqlite3`. The `dev` script uses `--env-file=../.env`.

**Docs:** `README.md` (keygen + create-caseworker before the first start; local dev needs `DB_PATH`/`SIGNING_KEY_PATH` pointing at `./data/`). `.env.example` gets a comment on that.

**Untouched in M1:** sessions/login, cases, captures, webhook, policy, witness, PDF, `GET /seals/:id`, `GET /keys`, the 1-minute TSA retry sweep (lands in M3 with the expiry sweep, since no captures exist before then).

## Decisions to confirm

- **D1 Bundle endpoint auth.** Sessions are M3. Proposal: mount the real handler behind a `requireSession` that always returns 401 until M3, and test the bundle builder directly. The alternative is to pull session middleware and login into M1.
- **D2 Plaintext content in `seals.manifest_jcs`.** §1 says revealed content exists only encrypted, but §10 stores the full manifest (body, `full_text`) as plain TEXT. Proposal: store it as base64 of `iv‖AES-GCM(caseKey, jcs, aad=sealId)‖tag`. `manifest_sha256` stays plain for the chain. This needs a one-line SPEC §10/§12.3 change.
- **D3 Protocol number timing.** It is inside the signed manifest, so it must exist at step 1 and not only step 5. It is computed at step 1 under the mutex and inserted at step 5; the mutex rules out races, and a TSA failure inserts nothing, so there are no gaps.
- **D4 TSA name and files.** `timestamp.tsa` in the bundle is the URL host (`freetsa.org`). The CA directory is the host's second-level label (`infra/tsa/freetsa/`, `infra/tsa/digicert/`), each holding `cacert.pem` and an optional `tsa.crt` (passed as `-untrusted`).
- **D5 Getting an M1 bundle for M2.** It is made once by a throwaway script in the scratchpad (seal the fixture against real FreeTSA, write `.deshmia`). There is no repo file for it until M8's `make-samples`.

## Blockers

- **B1 No Node and no Docker on this machine** (`node`, `npm`, `docker` not on PATH; `openssl` 3.5 is present in Git Bash). Nothing can be installed or tested until Node 22 is installed.
- **B2 TSA certificates (§23, a human task).** `infra/tsa/` is empty. The FreeTSA `cacert.pem` + `tsa.crt` and the DigiCert root are needed for the real-TSA check (not for unit tests, which use the throwaway TSA).
- **B3 Real FreeTSA response for the `shared/tsa` test.** It is not listed in §23. With your OK, I POST one query to `https://freetsa.org/tsr` (hash of a fixed test string, no project data) and save the reply.

## Check

1. `npm install`, then `npm run typecheck` and `npm test` at the root: the §21 rows for `shared/canonical`, `shared/tsa`, `shared/jwk`, `seal/*` (including the tamper test) and `crypto/case-keys` pass.
2. Against a temp `.env` in the scratchpad: `npm run keygen -w backend` writes the key and prints `keys.json`; a second run refuses. `npm run create-caseworker -w backend -- test` inserts a row.
3. The API refuses to start with no key file, or with a key that doesn't match a row, and starts with a matching one.
4. The D5 script seals `manifest.json` against real FreeTSA. Then `openssl ts -verify -digest <manifest_sha256> -in timestamp.tsr -CAfile infra/tsa/freetsa/cacert.pem` succeeds.
5. Perf rules re-checked: prepared statements, no DB calls in loops, list/poll responses don't exist yet.

## Risks

- `argon2` and `better-sqlite3` are native modules. Prebuilt binaries exist for Node 22 on win32/linux, but a source fallback needs build tools.
- Making the throwaway TSA needs an `openssl.cnf` with a `[tsa]` section written by the test. If that proves fragile, the fallback test stubs only the verify step.

## Build notes (2026-11-25)

Status: code written; **not yet run** (no Node on the build machine). Pending: `npm install` (updates `package-lock.json`), `npm run format`, `typecheck`, `test`, then Check 2–4.

- D1 and D2 approved as proposed. D2 is in SPEC §10 and §12.3 and in `schema.sql`.
- Changes from the plan:
  - The shared tests are in one file, `shared/test/shared.test.ts`, next to `freetsa.tsr`.
  - The case-key tests are folded into `backend/test/seal.test.ts`.
  - `case-keys.ts` is just `encrypt`/`decrypt`, used for both wrapping and content.
  - `seal/index.ts` exports `createSealer(deps)` and `bundles/routes.ts` exports `bundlesRouter(db, masterKey)`, so statements are prepared once and tests need no env.
  - `jwk.ts` also accepts RSA, only so the RFC 7638 §3.1 example can be tested.
  - `.env.example` holds local paths, and `docker-compose.yml` sets the container ones.
  - `create-caseworker` requires at least 12 characters and asks twice on a terminal.
- `freetsa.tsr` is a real FreeTSA reply for SHA-256("deshmia tsa test fixture"), with genTime 2026-11-24T22:54:35Z.
- The tests call `openssl`, which must be on PATH: Git Bash has it, plain PowerShell may not.

## Run results (2026-11-25)

Node 22.23.5 (via fnm). Ran `npm install`, `npm run format`, `npm run typecheck` (clean) and `npm test`: shared 3/3, backend 4/4.

- One fix was needed: `bundles/routes.ts` passes `String(req.params.id)`, because Express 5 widens the param type after middleware.
- Check 2: keygen prints `keys.json` and a second run refuses. `create-caseworker` stores an `$argon2id$` hash and refuses passwords under 12 characters.
- Check 3: the API refuses to start with no key file and with a key that matches no row. With the matching key it starts: `/health` returns ok and `/seals/:id/bundle` returns 401 (D1).
- Check 4 is open until the TSA certificates are in `infra/tsa/` (SPEC §23).

## Check 4 (2026-11-25): passed. M1 done.

A scratch script sealed `backend/test/fixtures/manifest.json` with the real M1 code (`createSealer` + `bundleBuilder`, throwaway key and DB):

- **FreeTSA first:** `2026/11/0001`, tsa `freetsa.org`.
- **DigiCert only:** `2026/11/0002`, tsa `timestamp.digicert.com`. Its `prev_seal_hash` equals the first seal's `manifest_sha256`.

Both pass `openssl ts -verify -digest <manifest_sha256> -in timestamp.tsr -CAfile infra/tsa/<tsa>/cacert.pem` (plus `-untrusted tsa.crt` for FreeTSA). One changed byte in the canonical manifest fails with "message imprint mismatch".

---

# Plan: M2 Verifier page v0

Status: proposed (2026-11-25). Awaiting approval.

## Files

- `shared/src/bundle.ts`: adds `keysJsonSchema` (SPEC §13.2). The verifier uses it now; `GET /keys` and `keygen` will reuse it in M3.
- `frontend/src/verify/verifyBundle.ts`: `verifyBundle(text, keys) → { verdict: 'INTACT' | 'BROKEN', failedStep?, steps: [{ step, ok, detail? }×5], bundle? }`. It is a pure function with no fetch or DOM, using only WebCrypto, `shared/canonical`, `shared/jwk` and `shared/tsa`. The steps:
  1. **Format:** `JSON.parse` + `bundleSchema` (strict).
  2. **Integrity:** `sha256Hex(canonicalBytes(manifest)) === manifest_sha256`. No field re-derivation yet (M4).
  3. **Signer:** the thumbprint of `public_key_jwk` matches a `keys.json` entry, and `valid_from ≤ gen_time ≤ valid_to` (`null` means open).
  4. **Signature:** WebCrypto ECDSA P-256 / SHA-256 over the canonical bytes. P1363 is WebCrypto's native format.
  5. **Time:** `parseTsaResponse(response_b64).imprintHex === manifest_sha256`. The result also returns `genTime` and the TSA name.

  If step 1 fails, steps 2–5 show as "not run". Otherwise steps 2–5 all run, so every line has a result, and the verdict names the first failure.
- `frontend/src/verify/verifyBundle.test.ts`: the §21 cases in one test:
  - intact passes;
  - one changed byte in `full_text` fails step 2;
  - a foreign `public_key_jwk` fails step 3;
  - a flipped signature byte fails step 4;
  - the DigiCert bundle's token swapped in fails step 5.
- `frontend/src/verify/fixtures/`: `freetsa.deshmia` and `digicert.deshmia` from the M1 check-4 run (real TSA tokens), plus `keys.json` with that run's throwaway public key.
- `frontend/src/routes/Verify.tsx`, a plain page:
  - a file input; the file is read locally and nothing is uploaded;
  - fetches `/keys.json` from its own origin (SPEC §15 step 3);
  - the verdict as a word with a glyph (`✓ INTACT` / `✕ BROKEN`);
  - the five step lines, the protocol no., and `manifest_sha256` via `HashText`.

  Colors use only `var(--intact)` / `var(--broken)`, with no new CSS file.
- `shared/src/i18n/en.json`, `sq.json`: new `verify.*` keys for the page, the step names, the verdicts and the failure details.
- `frontend/package.json`: no new packages. `vitest` is already at the root.

## Decisions to confirm

- **D1 Scope of "plain".** M2 shows the verdict, the step lines, the protocol no. and the hash. Deferred to M7 polish: the drop zone (`react-dropzone`), the stamp, `not_revealed`, the OpenSSL command and the "Export files for OpenSSL" button.
- **D2 Serbian strings.** Only `en` and `sq` get the new keys now. `sr-Latn` and `sr-Cyrl` fall back to `en` until M6, which requires their keys. The Albanian wording is mine and needs a native speaker's review.
- **D3 Step 5 checks the imprint only,** as §15 says. The TSA's own signature is checked by the OpenSSL command the page will show in M7, not in the browser.

## Check

1. `npm run typecheck` and `npm test` (the §21 `verifyBundle` row).
2. `npm run dev -w frontend` with the fixture `keys.json` served as `/keys.json`:
   - `freetsa.deshmia` shows INTACT;
   - the same file with one byte of `full_text` edited shows BROKEN at step 2.
3. While a bundle is verified, the network panel shows only `/keys.json`.

## Not in M2

- The VERIFY_ORIGIN-only routing and lazy-loading the console routes (§17.1) belong to the M6 console work. Today `App.tsx` imports every route up front.
- `frontend/public/keys.json` stays `{ "keys": [] }` until the production key exists (a §23 human task).

## M2 build notes (2026-11-25)

Status: built, all checks pass. Awaiting review and commit. D1–D3 were approved as proposed.

- The `verifyBundle` test covers the five §21 cases plus two more failures:
  - a signing key used outside its validity window fails step 3;
  - an edited `gen_time` fails step 5.

  The second exists because step 3 uses the TSA-signed time, not the bundle's editable `gen_time` field. Otherwise an attacker could move `gen_time` into a valid key window.
- Fixtures: the two check-4 bundles and that run's public key. Tests read them with Vite `?raw` and JSON imports, so no node types are needed in the frontend.
- `HashText` now groups hashes in 4s. It used to be a placeholder; its prop is now `string`.
- Check 1: `typecheck` is clean. `npm test` passes: shared 3, backend 4, frontend 1.
- Check 2, in the browser pane on `npm run dev -w frontend`, with the fixture `keys.json` copied over `public/keys.json` and restored afterwards:
  - `freetsa.deshmia` shows ✓ INTACT, all five steps passing, protocol no. 2026/11/0001, time 2026-11-25T09:40:36Z by www.freetsa.org;
  - the same file with "where" → "wheRe" shows ✕ BROKEN at Integrity. Signature also fails, as it should.
- Check 3: after page load the only request is `GET /keys.json`, once per check, to the page's own origin.

---

# Plan: M2b Safe first step (hackathon Case 1)

Status: proposed (2026-11-25). Awaiting approval.

## Why

Case 1 asks how J.J. can seek information and help without her partner finding out. He checks her phone and its search history, sees her call log, and may walk in on her at the shared computer. Dëshmia already protects the *later* steps: the safety questions → `defer`, the quick exit, and evidence captured on ASTRA's laptop and never on her phone. M2b adds the missing *first* step. Each Case 1 obstacle gets a direct answer:

| Case 1 obstacle | Answer in M2b |
|---|---|
| He checks her search history | She never searches. The address is short and passed on offline (ASTRA cards and posters, pharmacies, GPs, friends), so no search term is ever typed |
| No private device or email | Nothing to install, no account, no email. One page on any browser |
| He may walk in on her at the computer | Neutral tab title and icon. Esc twice or "Close" replaces the page with a harmless site, and Back does not return to it |
| An SOS call stays in the call log | The page says how to reach ASTRA without a log: a trusted person's phone, a public phone, an in-person visit, and what to say |
| She doesn't know her options before the first step | One calm page, readable in about a minute, in sq / sr / СР / en: signs of escalating control, emergency numbers, ASTRA's help, evidence, small safety steps |
| "Timely" | A static page with no login, no tracking and nothing to wait for. Emergency numbers come first |
| Loss of evidence (ASTRA's challenge #1) | "Your evidence can live with ASTRA, not on your phone." ASTRA seals abusive posts as tamper-proof records, so she can delete them from her phone safely. For private chats (Viber, WhatsApp), which can't be sealed, she writes down dates and tells the caseworker |

## SPEC changes (applied on approval)

- **§2:** a fifth host, `SAFE_ORIGIN` / `SAFE_HOST`.
  - Production: a neutral domain that names neither ASTRA nor Dëshmia (§23).
  - Local: `http://info.localhost`.
- **§4:** `frontend/safe.html` and `frontend/src/safe/SafeStep.tsx`.
- **New §17.4, Safe first step:**
  - **A separate Vite entry,** so console and verifier code never load on that host.
  - **Leaves nothing behind:** no cookies, no local or session storage. The language comes from `?lang=` only, default `sq`, with links to switch. No requests after load. `Cache-Control: no-store`.
  - **Honesty line:** the page says no website can fully hide a visit on a monitored device, and suggests a private window.
  - **Sections:** the five content rows above. Numbers and contacts come only from §23; none are made up.
- **§17.3 Seal screen (M6):** when the case is `defer`, one line in `--caution`: "Don't send this record to her phone or email. Keep it at ASTRA."
- **§18:** the safe host gets the same CSP and headers as the app, plus `Cache-Control: no-store`.
- **§22:** M2b, between M2 and M3.
- **§23:** new human tasks:
  - the neutral production domain;
  - the verified emergency and helpline numbers per country, and ASTRA's contact text;
  - a native-speaker review of the sq / sr wording.

## Files

- `frontend/safe.html`: neutral `<title>` and inline neutral favicon, and its own script entry.
- `frontend/src/safe/SafeStep.tsx`: the page, mounted by `safe.html`. It reuses `Sheet` and `QuickExit` and reads `?lang=`.
- `frontend/src/components/QuickExit.tsx`: built now, per §17.2: Esc twice within 1 s or "Close" clears sessionStorage and calls `location.replace(VITE_QUICK_EXIT_URL)`. The console reuses it in M6. Idle auto-lock stays in M6.
- `frontend/vite.config.ts`: two build inputs, `index.html` and `safe.html`.
- `shared/src/i18n/*.json`: `safe.*` keys in all four locales. This page is public, so Serbian can't wait for M6. Contacts appear as clearly marked placeholders until §23 provides them.
- `infra/Caddyfile`:
  - `{$SAFE_HOST}` serves `safe.html` for every path, with CSP, the headers and `Cache-Control: no-store`;
  - `{$APP_HOST}` and `{$VERIFY_HOST}` keep `index.html`.
- `docker-compose.yml`, `.env.example`, `frontend/Dockerfile`: `SAFE_HOST`, `SAFE_ORIGIN` and `VITE_QUICK_EXIT_URL` are passed through.

## Check

1. `npm run typecheck`, `npm test`, `npm run build -w frontend`: the safe entry's bundle contains no route, `verifyBundle` or console code.
2. In the browser on the safe page:
   - the tab title and icon are neutral;
   - after load, the network shows no requests, and no cookies or storage are written;
   - Esc Esc goes to the exit URL, and Back does not return;
   - `?lang=sq|sr-Latn|sr-Cyrl|en` all render.
3. Through Caddy, `http://info.localhost` returns the page with `Cache-Control: no-store` and the CSP. `app.localhost` and `verify.localhost` are unchanged.

## Decisions to confirm

- **D1 Separate neutral host (recommended) vs. a path on the verify host.** A path is simpler, but the browser history would then show the `deshmia` / verify domain, which defeats the point.
- **D2 Default language.** `sq` matches the console's language order, but ASTRA works from Belgrade and its material is in Serbian, so `sr-Latn` may suit its clients better. Either way, each card carries the `?lang=` link for its language.
- **D3 Static content only.** No callback form or contact field. Collecting her phone number or email would create exactly the trace she must avoid, and would break the "no client data" rules.

## M2b build notes (2026-11-25)

Status: built. Checks 1–2 pass. Check 3 (through Caddy) is not run: there is no Docker on the build machine. Awaiting review and commit.

- Approved: a separate neutral host, `sq` as the default with all four languages complete, and no form.
- The SPEC is updated: §2, §4, §17.3 Seal (the defer line), new §17.4, §18, §20.3, §22 (M2b) and §23 (neutral domain, contacts, language review).
- The safe host's CSP is stricter than the app's: `connect-src 'none'`, `form-action 'none'`.
- `sr-Cyrl` is generated from `sr-Latn` by a one-off script; Esc, X, Viber, WhatsApp, Telegram and SOS stay in Latin. All the `safe.*` wording needs the §23 native-speaker review.
- Check 1: `typecheck` is clean and `npm test` passes (3 / 4 / 1). `vite build` emits `safe.html`, which loads only `safe-*.js` (2.5 KB) and the shared chunk (React, i18n, `Sheet`). No router, verifier or pkijs code.
- Check 2, in the browser pane on `vite dev`:
  - the title is "Notes", the icon is a neutral grey dot, and the page opens in `sq`;
  - over five language switches: no requests, no growth in `history.length`, no cookies, no storage;
  - Esc twice goes to the exit URL, and Back returns to the page before, not the safe page;
  - the four contacts show "to be confirmed".
- Fix found by check 2: the fonts fetched their Latin Extended and Cyrillic subsets on the first Serbian switch. The page now loads them at startup (`document.fonts.load`).

## Languages: Albanian and English only (2026-11-25)

Serbian is removed project-wide at the user's request.

- Deleted: `shared/src/i18n/sr-Latn.json` and `sr-Cyrl.json`.
- `frontend/src/i18n/index.ts` loads only `en` and `sq`; the safe page offers `SQ | EN`, defaulting to `sq`.
- The startup font preload is gone: it existed only for Cyrillic and Latin Extended, and `sq`/`en` fit in the Latin subset. The browser re-check shows no requests and no history growth over four switches, and no storage or cookies.
- SPEC changes: §4 (i18n files), §16 (PDF `sq`/`en`, Latin subset), §17.2 (`SQ | EN`), §17.4, §22 (M2b, M6, M7) and §23 (language review `sq` only).
- `typecheck` is clean and `npm test` passes (3 / 4 / 1).

---

# Plan: M3a API core (auth, cases, captures, token gate)

Status: proposed (2026-11-26). Awaiting approval.

M3 (SPEC §22) needs `webhook.json` (§23) only for its webhook, transcript parser and policy. This plan builds everything else now, so M6 (the console) has a real API. **M3b** (webhook + `webhook/transcript.ts` + `policy/*`) follows as soon as `webhook.json` exists.

## Files

- **`shared/src/api-types.ts`:** zod schemas and types for every §8 request and response built here:
  - login, me;
  - cases list / create / detail;
  - capture create (mpc-tls) / status / abandon;
  - seal detail and keys.
- **`shared/src/i18n/en.json`, `sq.json`:** `errors.*`, one key per §9 code, in both locales.
- **`backend/src/errors.ts`:**
  - `AppError(code, details?)` and the §9 code → HTTP / `messageKey` table;
  - an error middleware that writes the envelope;
  - anything unknown becomes `INTERNAL`, logged with the request ID only;
  - `notImplemented` stays for the M3b / M5 / M7 routes.
- **`backend/src/app.ts` (new file: `server.ts` and the tests both call it):** `createApp(deps)`. It holds today's `server.ts` wiring, plus:
  - CORS for `APP_ORIGIN` only, with credentials. About 10 lines; there is no CORS package in §3.
  - `cookie-parser` and the error middleware.
  - `server.ts` keeps only the env, the DB, the key check, the sweep and `listen`.
- **`backend/src/auth/sessions.ts`:** create, verify and delete sessions, per §12.4: 32-byte cookie, SHA-256 stored, HttpOnly, SameSite=Strict, Secure in production, 8 h absolute expiry. `requireSession` replaces the always-401 stub (M2 D1).
- **`backend/src/auth/routes.ts`:**
  - **login:** Argon2id verify, 5/min/IP. An unknown username still runs one verify against a dummy hash, so the response time doesn't reveal which usernames exist.
  - **logout, me.**
  - **`GET /auth/capture-token`:** the real §7 check on `X-Forwarded-Uri`, 60/min/IP.
- **`backend/src/cases/routes.ts`:**
  - **list:** `sealCount`, `lastSealAt` and `lastProtocolNo` in one grouped query.
  - **create:** consent must be `true`. A `PR-XXXX` code, retried on collision. A fresh case key wrapped with the master key (§12.3). `recommendedMode` per §8.
  - **detail.**
- **`backend/src/captures/tokens.ts`:**
  - `issue()`: 32 bytes, base64url, SHA-256 stored, 10-minute expiry.
  - `check(token, endpoint, query)`: one function for the three §7 rows; `session` also sets `session_started_at`.
  - `consume()`: M3b calls it from the webhook.
- **`backend/src/captures/status.ts`:**
  - lazy expiry on GET: `pending`, token expired and no webhook received → `expired`;
  - a 1-minute sweep doing the same in one `UPDATE`, started by `server.ts`. The TSA retry joins this sweep in M3b, because it needs stored webhook content.
- **`backend/src/captures/routes.ts`:**
  - **`POST /cases/:id/captures`:** for mpc-tls, validate the §5.1 URL and return `{ captureId, token, verifierUrl, proxyUrl, expiresAt }`, with the URLs built per §6.2. Witness returns 501 until M5. 20/h per caseworker.
  - **`GET /captures/:id`:** small columns only, never `revealed_enc`.
  - **`POST /captures/:id/abandon`.**
- **`backend/src/bundles/routes.ts`:**
  - `GET /seals/:id`: the manifest is decrypted per §12.3;
  - the bundle download, now behind the real session;
  - the PDF stays 501 (M7).
- **`backend/src/keys/routes.ts`:** `GET /keys` from `signing_keys`, the same shape as keygen's output. The shared builder moves into `keys/routes.ts` and keygen imports it.
- **`backend/src/audit.ts`?** No: `audit_log` inserts are one prepared statement in each route module: login, case and capture creation, abandon, downloads.
- **`backend/src/db/schema.sql` + `db/index.ts`:** indexes on `captures(case_id)`, `cases(created_at)`, `sessions(expires_at)` and `capture_tokens(expires_at)`, applied as `user_version` 2, so existing dev DBs get them too.
- **`backend/src/config.ts`:** adds `APP_ORIGIN`, `NOTARY_ORIGIN`, `WEBHOOK_SECRET` (M3b) and `X_API_HOST`, which is optional until M4 (see D2).
- **`backend/package.json`:** adds `cookie-parser` and `express-rate-limit` (both §3), plus `@types/cookie-parser`.
- **`backend/test/api.test.ts`:**
  - each §7 row, plus expiry and consumption (§21);
  - login and session expiry;
  - case creation wrapping a key that unwraps;
  - capture URL validation.

  Through `createApp` on an ephemeral port, using `fetch`, with no new test packages.

## Decisions to confirm

- **D1 Split M3** into M3a (now) and M3b (when `webhook.json` arrives).
- **D2 `X_API_HOST` stays optional until M4** (it comes from `x-post-notes.md`). While it's unset, `POST /captures` (mpc-tls) and the `proxy` row are refused, so there's never an open relay. Tests set it.
- **D3 CSRF:** SameSite=Strict cookies, CORS limited to `APP_ORIGIN`, and JSON-only bodies. No token, which is the usual pattern for a same-site SPA.

## Check

1. `npm run typecheck`, `npm test`: the §21 rows for `captures/tokens` and `/auth/capture-token` pass.
2. By hand against `npm run dev -w backend`:
   - create-caseworker, login (cookie flags), me, create case (both `recommendedMode` values), list, detail;
   - create an mpc-tls capture: token, URLs, `expiresAt`;
   - wait out the expiry → `expired`;
   - abandon; logout → 401.
3. Not possible on this machine (no Docker): the Caddy `{query}`-survives-rewrite test (§7) and the local-verifier run. They go to M3b, on a machine with Docker.

## M3a build notes (2026-11-26)

Status: built, all checks that can run on this machine pass. Awaiting review and commit. D1–D3 approved: split M3; `X_API_HOST` optional until M4; no CSRF token.

- New file `backend/src/app.ts` (`createApp`), called by `server.ts` and the tests. `server.ts` now only loads env, the DB and the key, runs the 1-minute sweep and listens.
- Routers are factories that take the DB and `requireSession`, so statements are prepared once per app.
- `errors.ts` also holds `parse()` (zod → `VALIDATION` with field paths only) and `limit()` (SPEC §18 rate limits).
  - The error handler logs only the request ID and the error name: body-parser messages can quote the request body.
  - Malformed or oversized JSON maps to `VALIDATION`.
- `db/index.ts`: indexes as `user_version` 2, plus `auditor()` for `audit_log`. That table gets login, `case.create`, `capture.create`, `capture.abandon` and `bundle.download`.
- Capture tokens: `session` is atomic: only the first call sets `session_started_at`. Abandon also consumes the token. Abandon reasons are validated but never stored, since plugin errors can quote page content.
- Contract: `api-types.ts` uses `rejectReason: ErrorCode | null` and `sealId: string | null`, where §8 wrote them as optional fields.
- `keysQuery()` in `keys/routes.ts` builds `keys.json` for both `GET /keys` and keygen.
- Check 1: `typecheck` is clean. `npm test` passes: shared 3, backend 7 (seal 4 + api 3), frontend 1. `api.test.ts` covers:
  - each §7 row, plus consumption, expiry, abandon, and no proxy without `X_API_HOST`;
  - login, bad credentials, the session cookie stored only as a hash, session expiry, logout;
  - cases (validation, `defer`, a wrapped key that unwraps only with its own case ID, list, detail);
  - capture URL validation and the §6.2 URLs.
- Check 2, against `src/server.ts` with a throwaway DB and key:
  - a CORS preflight is answered for `APP_ORIGIN` only;
  - the login cookie is `HttpOnly; SameSite=Strict; Max-Age=28800`;
  - me, the `defer` case, the capture URLs, detail and `/keys` all work;
  - witness and the webhook return 501;
  - after logout, me returns 401 with the envelope;
  - `audit_log` holds IDs only.
- Check 3 (Caddy `{query}` rewrite, local verifier) moves to M3b, which needs Docker.

---

# Plan: M6 Console UI

Status: proposed (2026-11-26). Awaiting approval.

Screens 1–6 of SPEC §17.3 on the M3a API, plus the stamp, `en`/`sq` i18n, quick exit and auto-lock, in the §17.2 "Protokoll" design. The live X capture still needs M3b (webhook) and M4 (plugin), so this milestone's check stops at starting a capture and shows the seal screen on a seeded seal (see Check).

## Files

**Wiring**
- **`frontend/src/api.ts`:**
  - a typed `fetch` wrapper sending credentials;
  - the §9 envelope becomes `ApiError(code, messageKey)`;
  - a 401 redirects to `/login`;
  - every request and response uses the `api-types.ts` types.
- **`frontend/src/App.tsx`:**
  - on `VERIFY_ORIGIN` only `/verify` renders;
  - console routes are `lazy()`, so the verify host never loads them (§17.1 and the perf rule);
  - router loaders fetch each screen's data;
  - a console layout holds `QuickExit`, the auto-lock and the `SQ | EN` switch.
- **`frontend/src/components/QuickExit.tsx`:** adds the 5-minute idle auto-lock (logout → `/login`), on console routes only. The safe page keeps quick exit without the lock.
- **`frontend/src/i18n/index.ts`:** the language comes from localStorage (inside try/catch), default `sq`.

**Design system (§17.2), replacing today's placeholders**
- **`Sheet` + `MarginColumn`:** the 760 px sheet with a 120 px margin holding the protocol no., the date and the stamp slot.
- **`Ledger`:** a table with 1 px rules and no cards.
- **`DividerTabs`:** file-divider tabs on the sheet's top edge.
- **`HashText`:** done in M2.
- Phosphor Light 20 px icons on actions only. Colors only through `tokens.css`, with ✓ / ✕ always next to the status word.
- **`frontend/src/stamp/Stamp.tsx` + `.module.css`:**
  - a round SVG reading "DËSHMIA · ASTRA", with a ring reading `protocolNo · time (UTC) · first 16 hex`;
  - states `idle | sealing | sealed | intact | broken`;
  - sealing scales 1.15 → 1.0 over 160 ms with a 4° turn, then a 300 ms ink settle (`feTurbulence` → `feDisplacementMap`);
  - broken draws a 400 ms crack, the halves part by 3 px and the color turns `--broken`;
  - reduced motion shows final states only. Uses `motion`.

**Screens (§17.3)**
1. **`Login.tsx`:** username, password, one button; errors through `messageKey`.
2. **`Register.tsx`:**
   - a `Ledger` with last protocol no., case code, records and last seal date;
   - "New case";
   - the empty state "No cases yet. Each case gets a random code. No names are stored."
3. **`NewCase.tsx`:**
   - the consent checkbox and the three yes/no safety questions;
   - on `defer`, the caution text in `--caution`, then the case detail.
4. **`CaseDetail.tsx`:** capture rows with status words (✓ sealed, ✕ rejected plus the reason's sentence, expired, abandoned) and "New capture".
5. **`Capture.tsx`:**
   - the under-18 question first. Yes shows the refusal text, and nothing is sent or stored (invariant 12);
   - on a `defer` case, the caution plus a required "I understand the risk" tick (§5.1 step 2);
   - `DividerTabs` "Logged-in post (X)" / "Public link (Telegram channel)". Telegram is disabled until M5;
   - the URL field validated with `X_POST_URL`, Start, and a live mono log (`waiting for capture browser … proving … received … sealed`);
   - polls every 1.5 s for at most 12 minutes and stops on a final status;
   - if `execCode` rejects or `window.tlsn` is missing, it shows the error and calls abandon.
6. **`Seal.tsx`:**
   - the record sheet: the stamp (sealing → sealed on first view), fields, `HashText` hash and TSA time;
   - "Download bundle (.deshmia)". The PDF link stays hidden until M7;
   - "What this record proves" / "What it does not prove";
   - on `defer`, "Don't send this record to her phone or email. Keep it at ASTRA."
- **`frontend/src/capture/runPlugin.ts`:** fetches `/plugin/deshmia-x.template.js`, fills the four placeholders with `JSON.stringify`, and calls `window.tlsn.execCode(code, { requestId, sessionData: { captureToken } })` (§6.2). The plugin itself is M4.
- **`shared/src/i18n/en.json`, `sq.json`:** every console string. The `sq` wording needs the native-speaker review.

**Tests:** `frontend/src/stamp/Stamp.test.tsx` covers the §21 row: each state renders, and reduced motion has no animation.

**Packages (all SPEC §3):** `motion`, `@phosphor-icons/react`; dev: `@testing-library/react`, `jsdom`.

## Decisions to confirm

- **D1 Serve the API on the app's own address, under `/api`.** In production `app.deshmia.org` and `api.deshmia.org` count as the same site, so the `SameSite=Strict` cookie works. Locally, `app.localhost` and `api.localhost` very likely count as *different* sites, and Chrome would drop the login cookie.
  - Proposal: Caddy also serves `{$APP_HOST}/api/*` → `api:3000`, with the prefix stripped and `/api/internal/*` → 404 (invariant 6). The console calls the API on its own address, and the Vite dev server proxies `/api` the same way.
  - `API_HOST`, the CORS code and the §8 paths stay unchanged.
  - The SPEC changes are §2, §17.1 (`VITE_API_ORIGIN` → `/api`) and §20.3.
- **D2 A demo seal for the check.** A seal only exists after a webhook (M3b), so the check seeds one into the dev database with a scratch script (real M1 sealing and a real FreeTSA timestamp). It is not a repo file: M8's `make-samples` covers demo data.
- **D3 Language order and default:** `SQ | EN`, default `sq`, as on the safe page.

## Check

1. `npm run typecheck`, `npm test` (adds the Stamp test), `npm run build -w frontend`: the verify host's first load contains no console route code.
2. In the browser (Vite dev, proxy to `npm run dev -w backend`):
   - login → empty register → new case (the `defer` path shows the caution) → case detail;
   - capture: under-18 "yes" stops, and nothing reaches the network;
   - Start creates a capture, shows "The capture browser is not running…" and abandons it;
   - the seeded seal's screen shows the sealing stamp animation, then the downloaded bundle verifies INTACT on `/verify`;
   - quick exit (Esc Esc), the 5-minute auto-lock (shortened in a test build), and `SQ | EN` remembered after a reload.
3. Not yet possible: the full mpc-tls flow from §22 (needs M3b + M4).

## M6 build notes (2026-11-26)

Status: built, checks 1–2 pass (except what needs M3b + M4). Awaiting review and commit. D1–D3 approved.

- **D1:** the console calls `/api` on its own host. Caddy has an `{$APP_HOST}` `handle_path /api/*` → `api:3000` plus `/api/internal/*` → 404, and Vite's dev server proxies the same way. `VITE_API_ORIGIN=/api`. SPEC §2, §17.1 and §20.3 are updated.
- Contract additions on both sides: `SealResponse.recommendedMode` (for the defer line) and `SealResponse.manifestSha256` (the hash shown and on the stamp).
- The Capture screen checks `window.tlsn` *before* creating a capture, so no token is issued when the capture browser is missing. The plugin's error text is never sent: abandon sends `"plugin error"`.
- `Stamp`:
  - reads reduced motion per mount and renders final states without `motion` transitions or SMIL;
  - SVG colors and fonts go through `style`, since presentation attributes don't resolve CSS variables;
  - the Seal screen plays `sealing` on mount and switches to `sealed` after 600 ms.
- `HashText.tsx` also exports `UtcTime` (used by the register, case detail and seal screens).
- Check 1: `typecheck` is clean. `npm test` passes: shared 3, backend 7, frontend 2 (adds `Stamp.test.tsx`, jsdom: every state; reduced motion → no animation). `vite build`: the eager `index` + `Sheet` chunks hold no console route code; each screen is its own lazy chunk. en/sq have the same 142 keys.
- Check 2, in the browser pane (Vite dev → `/api` → `src/server.ts`, throwaway env, one real FreeTSA seal seeded by a scratch script):
  - **Auth and language:** unauthenticated `/` → `/login` (sq); login → register ledger. The language switch to EN persisted across navigation.
  - **New case:** "password known" → defer caution (PR-3M7V).
  - **Capture gates:**
    - under-18 "yes" → refusal text, no URL field, no requests;
    - "no" → defer caution, and Start stays disabled until "I understand the risk";
    - a bad URL → `errors.targetUrlInvalid`;
    - no `window.tlsn` → "capture browser is not running", with zero requests.
  - **Capture run:** with a stand-in `window.tlsn`, `POST` capture → template fetch (missing until M4) → error shown, `abandon` sent, polling stopped. The case detail lists it as "– stopped".
  - **Seal screen:** stamp with ring text, defer line, fields, hash, proves / does-not-prove. The downloaded bundle (`2026-11-0001.deshmia`) is ✓ INTACT on `/verify` with that run's `keys.json` (restored afterwards).
  - **Quick exit** (Esc twice → exit URL) fired in the pane.
- Not checked in the browser:
  - the 5-minute auto-lock (code path only);
  - the stamp's live press-in: the pane was hidden, so the browser paused animation frames. The state sequence was correct, and the unit test covers both motion paths;
  - the full mpc-tls flow (needs M3b + M4).
- For M4: in production Caddy's SPA fallback serves `index.html` for a missing `/plugin/deshmia-x.template.js` with status 200. M4 must ship the file into `public/plugin/`.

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

---

# Plan: M3b Receive and judge a capture

Status: built (2026-11-26). Awaiting review and commit.

**Goal:** when a capture finishes, ASTRA's server receives the result from TLSNotary and decides whether to seal it or reject it, with a reason the caseworker sees.

**What it does:**
1. Accepts results only from our own TLSNotary server (shared secret).
2. Matches the result to its capture and uses up that capture's one-time ticket, so it can never be reused.
3. Checks the result: it came from X, the post loaded fine, and no password or login cookie slipped in.
4. Seals it, or rejects it with a reason. If the timestamp service is down, it retries every minute for 10 minutes.

**Sample used:** a real result from the TLSNotary X demo, run with a team member's account. The username is replaced with a fake one, and the file holds no login data.

## Decisions

- **D1 Reject everything until M4.** Reading the post itself (author, text, date) needs the X post sample from M4. Until then every capture is rejected as "missing field", so nothing is ever sealed half-checked. The alternative is to wait and build M3b and M4 together.

## Done when

- Tests pass for each check above and each rejection reason.
- Replaying the sample result rejects the capture with "missing field", and the console shows it as rejected.
- A second replay of the same result is refused.
- The server logs hold no post content or login data.

## Build notes

- All checks pass. Replaying the sample rejects the capture as "body not JSON", not "missing field": the X demo only reveals the username, not the whole response. The same result sent twice is refused, and the logs show only IDs and paths.
- Sealing and the "timestamp service down, retry every minute" step move to M4. No capture can be sealed before then, so they would be untested code.
- A result from a site other than X is rejected as "not the requested post". SPEC has no separate reason for it.
- The leaked-login check runs first, so that reason always wins.
- The Caddy check is still open. It needs Docker, so Apache must be stopped.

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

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

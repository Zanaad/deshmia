# Dëshmia

Seals abusive X and Telegram posts into tamper-evident `.deshmia` bundles for the NGO ASTRA. `docs/SPEC.md` is the source of truth for what to build. `docs/PLAN.md` holds the current milestone's plan.

## How to work

- Load the `code-rules` skill before the first Edit/Write of any task, and run its checklist before reporting done.
- One milestone at a time (SPEC §22). Write its plan in `docs/PLAN.md`, wait for approval, build, then stop and report.
- `docs/PLAN.md`: one section per milestone (goal, what it does, decisions, done when), in plain language. No build notes, file lists or test counts: put those in the commit message. The gaps table stays last.
- SPEC vs. `vendor/tlsn-extension/` conflict: the source wins. Stop and report; don't redesign.
- Need a SPEC §23 human output (fixture, key, certificate)? Stop and ask.
- **Never commit, push, stage, branch, stash or otherwise change git state.** The devs commit and push themselves.
- Never edit or build inside `vendor/` (Docker only reads it). Never print or expose secrets.
- Packages only from SPEC §3 unless a human agrees.

## Commands

```
npm install
npm run typecheck | npm test | npm run format       # all workspaces
npm run dev -w backend                              # :3000
npm run dev -w frontend                             # :5173
npm run keygen -w backend
npm run create-caseworker -w backend -- <username>
docker compose up --build -d
```

## Security invariants (never break)

1. The plugin has no handler for `Cookie`, `authorization`, `x-csrf-token` and uses no HASH commitments.
2. It reveals only the response headers in SPEC §6.1 (others can carry `set-cookie`).
3. The backend rejects transcripts containing `auth_token=`, `ct0=`, `cookie:`, `authorization:`, `x-csrf-token:` (case-insensitive).
4. Logs hold IDs only: no content, cookies, tokens or token URLs.
5. Media is recorded as URLs only, never downloaded.
6. `/internal/*` is unreachable through Caddy; the webhook requires `X-Deshmia-Webhook-Secret`.
7. The verifier is reachable only through the token gate (SPEC §7).
8. The verify page sends nothing to any server. No public search over cases or seals.
9. Witness fetch follows SPEC §14 exactly.
10. No third-party origins at runtime; CSP per SPEC §18.
11. No client names anywhere.
12. Content showing anyone under 18 in a sexual or intimate way is never captured, uploaded or stored; the app points to the police or the hotline. Under-18 clients are allowed (SPEC §17.3, §5.6).
13. The backend never generates a signing key itself and won't start without one (SPEC §12.2).
14. Intake: the file's bytes never leave the browser. The API receives only its hash, size, type and platform (SPEC §5.4). One exception: a file she sends herself is stored, encrypted with the case key, never logged (SPEC §5.6).
15. Her pack only adds: no account, no code from ASTRA, no contact data, nothing kept in her browser, and no route reads a case with a pack number. The sticker maker sends nothing until she makes a sticker with the code word, and its main screen never names ASTRA (SPEC §5.5, §17.4).

## Out of scope

Other platforms as capture sources (Instagram, Facebook, TikTok, Viber, WhatsApp, private Telegram; a client's file from any of them can be sealed with intake), mobile apps, media downloads, blockchain/IPFS, multiple NGOs, roles beyond admin and caseworker (her per-case access code, SPEC §5.5, is not an account), public registration, SSO, AI features, takedown requests, anything not in SPEC.

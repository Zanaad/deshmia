# Proposal: SPEC v3 additions

Status: draft for team review (2026-11-26). **P1 is approved and merged into SPEC.md as part of M3 (§5.4) on 2026-11-27.** P2–P4 are not approved. On approval, each part merges into `SPEC.md` at the sections named, and CLAUDE.md gets the changes in §7.

**Why.** Safe Trace (the SheSafe Online winner) keeps screenshots in an "Evidence Vault". Dëshmia's edge is evidence that holds up. These four changes close the gaps a judge or lawyer would raise first.

| # | Change | Gap it closes | When | Size |
| --- | --- | --- | --- | --- |
| P1 | Sealed intake | Private chats (WhatsApp, Viber, DMs) aren't covered | Right after M3, before M4 | M |
| P2 | Qualified timestamp | FreeTSA carries no legal presumption | Before deploy | S (config) |
| P3 | Case dossier PDF | Police get one file per seal, not one per case | With M7 | M |
| P4 | Published chain head | "Who checks that ASTRA didn't delete a seal?" | After M8 | S |

## 1. P1 Sealed intake (mode `intake`)

A caseworker seals a file the client brought: a screenshot, a chat export, a PDF. **The file never leaves the caseworker's browser.** The browser hashes it and the API seals the hash. The original stays in ASTRA's own case storage, next to its bundle.

**Trust ladder.** Shown on the seal sheet, the PDF and the verifier, one i18n key per mode:

| Mode | Label | Proves where the content came from |
| --- | --- | --- |
| `mpc-tls` | Proven at source | Yes: X's server sent it |
| `witness` | Fetched from a public page | Yes: the public `t.me` page as ASTRA fetched it |
| `intake` | Received by ASTRA | No |

**Flow (new §5.4).**
1. The under-18 question (§17.3). Yes → stop; the file is not even hashed.
2. Tab "File from the client": a drop zone (`react-dropzone`) and a platform select.
3. The browser checks type and size, then computes SHA-256 with WebCrypto.
4. `POST /cases/:id/captures { mode: "intake", fileSha256, sizeBytes, mediaType, platform }`. The API seals in the same request, as for witness, and returns `{ captureId, status, sealId? }`.

Intake is offered on `defer` cases and is the safe option there: nothing touches the client's accounts. The §17.3 `defer` caution text points to it.

**Limits.**
- `mediaType`: `image/png`, `image/jpeg`, `image/webp`, `application/pdf`, `text/plain`, `application/zip`.
- Size ≤ 50 MB, because WebCrypto hashes in memory.
- `platform`: `whatsapp`, `viber`, `instagram`, `facebook`, `tiktok`, `telegram`, `other`.
- No file name and no free text: both often carry names (invariant 11).
- Rate limit (§18): 30/h per caseworker.
- Bad input is `VALIDATION`; no new error codes.

**Bundle (§13.1).** This is additive, and it lands before the first real seal, so the format stays `deshmia/1`. The manifest schema becomes a union on `mode`:

```json
"manifest": {
  "protocol_no": "2026/12/0007",
  "mode": "intake",
  "fields": { "file_sha256": "...", "size_bytes": 284113, "media_type": "image/png", "platform": "whatsapp" },
  "not_revealed": [],
  "captured_at": "2026-12-03T10:14:02Z",
  "prev_seal_hash": "...",
  "key_id": "astra-2026-11"
}
```

There is no `server_name`, `request` or `response`. `captured_at` is the time ASTRA received the hash.

**Data (§10).** `captures.mode` CHECK adds `'intake'`. `target_url` stores `urn:sha256:<hex>`, which keeps NOT NULL without a new column.

**Verifier (§15).**
- Steps 1–5 are unchanged; step 2 has no field re-derivation for intake.
- New optional step 6, **File:** drop the original file next to the bundle. The page hashes it locally and shows `MATCH` or `NO MATCH`, the latter as "This is not the file that was sealed."
- Step 6 never changes `INTACT`/`BROKEN`: that verdict is about the record.

**Copy (§17.3).**
- *Proves:* ASTRA received a file with exactly this content no later than the timestamp time. The file has not changed since.
- *Does not prove:* where the file came from, that the chat or screenshot is genuine, or who wrote it.

**Tests (§21).** In `verifyBundle`: an intake bundle is INTACT; step 6 matches the original file and fails on a file with one byte changed.

**Samples (M8).** `intake.deshmia` and its `intake.png`.

**Rejected alternative:** upload the file and store it encrypted per case. That breaks the spirit of invariant 5, puts possibly illegal images on ASTRA's server, and adds storage and backups. Revisit only if ASTRA has no safe case storage of its own.

## 2. P2 Qualified timestamp

FreeTSA is fine for the demo, but a court owes it nothing. Under eIDAS (Regulation 910/2014, Art. 41), a *qualified* electronic time stamp is presumed accurate in date, time and integrity.

- **Config only:** `TSA_PRIMARY_URL` becomes a qualified provider on the EU Trusted List. DigiCert stays as the fallback. FreeTSA is for local development only. The provider's CA files go in `infra/tsa/<name>/`.
- **PDF (§16):** one line naming the TSA. When it is the qualified one, the line adds "qualified electronic time stamp (eIDAS Art. 41)". This is decided by TSA name, with no manifest change.
- **Human tasks (§23):**
  - Choose the provider and plan. Most charge per stamp or monthly.
  - Ask a lawyer whether courts in the countries ASTRA works in accept a qualified stamp, and the bundle plus PDF, as evidence. Get the answer in writing.

## 3. P3 Case dossier PDF

One PDF per case for the police or a lawyer, instead of one file per seal.

- `GET /cases/:id/dossier.pdf?lang=` (session). New audit action: `dossier_download`.
- **Contents:**
  1. **Cover:** case code, generation time (UTC), number of records, the trust-ladder legend. On `defer` cases, the §17.3 caution.
  2. **Timeline:** one row per seal, oldest first. Each row shows the protocol no., `captured_at`, trust label, source (`author_handle`, `channel` or `platform`) and the first 140 characters of text (none for intake).
  3. **Each record:** the §16 certificate block, from the same renderer (not a second implementation).
  4. **Chain of custody:** this case's `audit_log` rows as action, time and caseworker code. A caseworker code is `CW-` plus the first 6 hex characters of the caseworker ID. It replaces the username because the other side may read court files, and staff names in them are a safety risk.
  5. **How to check:** the verifier URL and QR code, and the OpenSSL command.
  6. **Bundles:** every `.deshmia` file is attached inside the PDF (pdf-lib `attach`), so one file carries everything.
- **Performance:** one query joining `captures` and `seals` for the case, with only the needed columns. One `audit_log` query with `object_id IN (…)`. New index on `audit_log(object_id)`.
- **Tests:** one test: the bundles attached to the dossier verify INTACT. There is no PDF test today.

## 4. P4 Published chain head

This answers "who checks ASTRA". The TSA already stops backdating. This also stops quiet deletion or reordering.

- **Daily job:** at 00:05 UTC, if the head changed, the api timestamps `head` (the latest `manifest_sha256`) with the TSA. It writes `chain/<YYYY-MM-DD>.json { head, gen_time, tsa, response_b64 }` to a `chain` volume that Caddy serves at `<VERIFY_ORIGIN>/chain/`. The file has no counts and no protocol numbers.
- **Audit script:** `npm run audit-chain -w backend` recomputes the chain from the DB. It checks that each published head was the latest seal at its date and that the heads appear in date order. It is for an external auditor with DB access.
- **Limit:** someone holding a single bundle can't prove it is in the chain without other cases' manifests. Public inclusion proofs would need a Merkle tree and `deshmia/2`; this proposal does not include them.
- The verifier page is unchanged (invariant 8).

## 5. Copy only

Add to the §17.3 "proves" list for `mpc-tls` and `witness`: "It stays valid if the post is later edited or deleted."

## 6. Milestone order

Finish M3 → **P1** → M4 → M5 → M7 with **P3** → M8 (with the intake sample) → **P4**. **P2** can happen any time before deploy.

P1 goes early because it needs no human fixture, so it can be built while you wait for `x-post-response.json`. It also has to land before the first real seal freezes the format.

## 7. CLAUDE.md changes on approval

- New invariant 14: "Intake: the file's bytes never leave the browser. The API receives only its hash, size, type and platform."
- Out of scope: "Other platforms (…)" becomes "Other platforms as capture sources (a client's file from any platform can be sealed with intake)".

## 8. Decisions needed

1. Intake: hash only (proposed) or stored files?
2. Which qualified TSA, and what budget?
3. Caseworker codes instead of usernames in the dossier (proposed)?
4. Build P4 now, or after the hackathon?

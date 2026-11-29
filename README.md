# Dëshmia

**Dëshmia** (Albanian for _testimony_) turns online abuse into evidence that holds up. It seals abusive X and Telegram posts, and files a client brings in, into tamper-evident records for the NGO ASTRA. Anyone can later check a record on a public page that runs entirely in the browser.

Built for the SheSafe hackathon (November 2026).

## The problem

Screenshots of abuse are easy to fake, so police and courts often dismiss them. Posts get deleted, and victims are pressured not to keep evidence on their phones. Dëshmia gives ASTRA's caseworkers a way to record a post exactly as the platform served it, with a trusted time, so nobody can edit it unnoticed afterwards.

## What it does

- **Capture an X post** through TLSNotary (MPC-TLS): proof that X itself sent this text, without revealing the caseworker's login.
- **Capture a public Telegram post** with a witness fetch from `t.me`.
- **Seal a client's file** (a screenshot or a document). Only its fingerprint leaves the computer.
- **Every seal** is signed (ECDSA P-256), timestamped by an independent authority (RFC 3161), linked into one chain, and saved as a `.deshmia` file plus a printable PDF certificate with a QR code.
- **Public verifier** (`verify.<domain>`): drop in a `.deshmia` file and see INTACT or BROKEN, with the changed field marked. Nothing is uploaded.
- **A disguised sticker maker** on a neutral address. It works like a normal sticker app. A woman ASTRA works with can send screenshots and links to ASTRA from it, call for help, and read safety advice, with no account and nothing left in her browser.
- **Case management for staff:** cases with codes instead of names, "From her" items to check and seal, alerts, invites, and a caseworker guide.
- **Four languages:** English (default), Albanian, Macedonian and BCMS.

## Project flow

### Caseworker

ASTRA staff. Opens a case, seals the evidence and hands the record to the police or a court. Admins also invite colleagues.

```mermaid
flowchart LR
    A["Sign in"] --> B["New case<br/>(a code, never a name)"]
    B --> C["Three safety questions<br/>(suggest capture now or later)"]
    C --> D["X post<br/>(TLSNotary extension)"]
    C --> E["Public Telegram link<br/>(witness fetch)"]
    C --> F["Her file<br/>(only its fingerprint is sent)"]
    D --> G["Seal: signature + trusted time<br/>+ chain"]
    E --> G
    F --> G
    G --> H[".deshmia file<br/>+ PDF certificate"]
    H --> I["Police, prosecutor<br/>or court"]
    A --> J["From her: check, seal<br/>and organise what she sent"]
    J --> G
    A --> K["Find case<br/>by her pack number"]
    A --> L["Danger alerts<br/>on every staff screen"]
```

### Woman

A woman ASTRA helps. She uses what looks like a normal sticker app: no account, and nothing is kept in her browser.

```mermaid
flowchart LR
    A["Opens the sticker maker"] --> B["Adds screenshots<br/>or a link"]
    B --> C{"Caption"}
    C -->|"any other text"| D["Just a sticker<br/>(nothing is sent)"]
    C -->|"the code word"| E["Help page opens"]
    E --> F{"Does any picture show<br/>anyone under 18?"}
    F -->|"Yes"| G["Nothing is sent<br/>→ police or hotline"]
    F -->|"No"| H["Sealed and sent to ASTRA<br/>+ her case number"]
    E --> I["Call for help<br/>(112 + alert to ASTRA)"]
    H --> J["Send more"]
    E --> K["Esc twice or Back:<br/>an empty sticker maker"]
```

### Verifier

Police, a prosecutor, a judge or anyone holding a record. No account; the check runs only in the browser.

```mermaid
flowchart LR
    A["Opens the verify page<br/>(or scans the PDF's QR code)"] --> B["Drops in the .deshmia file<br/>(nothing is uploaded)"]
    B --> C["Five checks: format, integrity,<br/>signer, signature, time"]
    C --> D["INTACT"]
    C --> E["BROKEN<br/>(the changed field is marked)"]
    B --> F["Optional: the original file"]
    F --> G["MATCH or NO MATCH"]
    C --> H["Export for OpenSSL<br/>(check the timestamp alone)"]
```

The full design is in [`docs/SPEC.md`](docs/SPEC.md), and the milestone history is in [`docs/PLAN.md`](docs/PLAN.md).

## Tech stack

- **Frontend:** React 19, Vite, React Router, i18next
- **Backend:** Node 22, Express 5, better-sqlite3, pdf-lib, zod
- **Proof layer:** [TLSNotary tlsn-extension](https://github.com/tlsnotary/tlsn-extension), pinned as a git submodule; Docker builds its verifier server
- **Infrastructure:** Docker Compose, Caddy 2
- **Tooling:** TypeScript (strict), Vitest, Prettier

## Repository layout

```text
shared/     types, schemas, canonicalization and translations used by both sides
backend/    the API: auth, cases, captures, sealing, PDF, witness fetch
frontend/   the staff console, the public verifier and the sticker maker
infra/      Caddyfile and the timestamp authorities' certificates
vendor/     tlsn-extension submodule (read-only)
docs/       SPEC.md and PLAN.md
```

## Getting started

Needs Node 22 and Docker.

```
git submodule update --init
cp .env.example .env                          # fill in all variables
npm install
docker compose run --rm api npm run keygen    # once: save the printed keys.json as frontend/public/keys.json
docker compose up --build -d
```

Then open:

- http://app.localhost (staff console)
- http://verify.localhost/verify (verifier)
- http://stickers.localhost (sticker maker)

## Development

```
npm run dev -w backend    # without Docker, :3000
npm run dev -w frontend   # without Docker, :5173
npm run typecheck
npm test
npm run format
```

## Security and privacy

- Clients are never named: cases have codes like `PR-7Q4K`.
- X login cookies and tokens never leave the capture browser, and the backend rejects any record that contains them.
- Case content is encrypted per case (AES-256-GCM), and logs hold IDs only.
- Media is recorded as links, never downloaded. Content showing anyone under 18 in a sexual or intimate way is never captured or stored; the app points to the police and the hotline instead.
- The verifier and the sticker maker load nothing from third parties and keep nothing in the browser.

The full list of rules is in [`CLAUDE.md`](CLAUDE.md#security-invariants-never-break).

## Collaborators

- **Zana Ademi** ([@Zanaad](https://github.com/Zanaad))
- **Dafina Peci** ([@dafinapeci](https://github.com/dafinapeci))

## Acknowledgments

- ASTRA, the NGO this was built for
- [TLSNotary](https://tlsnotary.org), for the MPC-TLS proofs
- [FreeTSA](https://freetsa.org) and DigiCert, for the timestamps

## License

[MIT](LICENSE)

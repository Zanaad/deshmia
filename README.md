# deshmia

## How to start

**Needs:** Node 22, Docker Engine with the compose plugin (`docker compose version` should work), and port 80 free (stop Apache/nginx if they run).

**First time:**

```
git submodule update --init                          # fetches vendor/tlsn-extension
cp .env.example .env                                 # then fill in the two secrets:
#   DESHMIA_MASTER_KEY=$(openssl rand -base64 32)
#   WEBHOOK_SECRET=$(openssl rand -hex 32)
npm install
```

**Start the whole app** (from the repo root; the first run takes several minutes because the verifier compiles Rust). The API refuses to start without a signing key, so create one once. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` first: that account is created at start and must change its password at first sign-in. Admins add colleagues with invite links on the Staff page.

```
docker compose run --rm api npm run keygen              # prints keys.json: commit it to frontend/public/keys.json
docker compose up --build -d
```

Sealing needs the TSA certificates in `infra/tsa/<freetsa|digicert>/cacert.pem` (plus `tsa.crt` where the TSA's reply lacks its certificate).

Then open:

- http://app.localhost (console; for X captures install the extension as the Capture page shows)
- http://verify.localhost/verify (public verifier)
- http://info.localhost (safe first step page; add `SAFE_HOST` to an older `.env`)
- http://api.localhost/health (should print `ok`)


**Without Docker** (quicker while coding):

The backend reads the root `.env`; its paths point at `backend/data/`. Run `npm run keygen -w backend` once first.

```
npm run dev -w backend      # http://localhost:3000
npm run dev -w frontend     # http://localhost:5173
```

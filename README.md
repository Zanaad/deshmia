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
infra/build-extension.sh                             # builds the TLSN extension into .build/ (rerun if npm times out)
```

**Start the whole app** (from the repo root; the first run takes several minutes because the verifier compiles Rust):

```
docker compose up --build -d
```

Then open:

- http://app.localhost (console)
- http://verify.localhost/verify (public verifier)
- http://api.localhost/health (should print `ok`)


**Without Docker** (quicker while coding):

```
npm run dev -w backend      # http://localhost:3000
npm run dev -w frontend     # http://localhost:5173
```

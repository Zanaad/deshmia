// Starts the API: env, DB, signing key check, the sealer, the 1-minute sweep, port 3000
import { createApp } from './app.ts';
import { seedAdmin } from './auth/staff.ts';
import { config } from './config.ts';
import { openDb } from './db/index.ts';
import { createSealer } from './seal/index.ts';
import { loadSigningKey } from './seal/sign.ts';
import { witnessFetcher } from './witness/fetch.ts';

const db = openDb(config.DB_PATH);
if (await seedAdmin(db, config.ADMIN_USERNAME, config.ADMIN_PASSWORD)) {
  console.log('created the first admin from ADMIN_USERNAME'); // the name and password are never logged
}
// Refuses to start without the signing key (SPEC §12.2)
const signingKey = await loadSigningKey(db, config.SIGNING_KEY_PATH);
const seal = createSealer({
  db,
  masterKey: config.DESHMIA_MASTER_KEY,
  signingKey,
  tsa: { urls: [config.TSA_PRIMARY_URL, config.TSA_FALLBACK_URL], caDir: config.TSA_CA_DIR },
});

const { app, sweep } = createApp({
  db,
  masterKey: config.DESHMIA_MASTER_KEY,
  appOrigin: config.APP_ORIGIN,
  notaryOrigin: config.NOTARY_ORIGIN,
  verifyOrigin: config.VERIFY_ORIGIN,
  xApiHost: config.X_API_HOST,
  webhookSecret: config.WEBHOOK_SECRET,
  seal,
  fetchWitness: witnessFetcher(config.ALLOWED_WITNESS_HOSTS),
  production: config.NODE_ENV === 'production',
  logLevel: config.NODE_ENV === 'test' ? 'silent' : 'info',
});
setInterval(() => void sweep(), 60_000);
app.listen(3000);

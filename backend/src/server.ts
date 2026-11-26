// Starts the API: env, DB, signing key check, the 1-minute sweep, port 3000
import { createApp } from './app.ts';
import { config } from './config.ts';
import { openDb } from './db/index.ts';
import { loadSigningKey } from './seal/sign.ts';

const db = openDb(config.DB_PATH);
// Refuses to start without the signing key (SPEC §12.2)
await loadSigningKey(db, config.SIGNING_KEY_PATH);

const { app, sweep } = createApp({
  db,
  masterKey: config.DESHMIA_MASTER_KEY,
  appOrigin: config.APP_ORIGIN,
  notaryOrigin: config.NOTARY_ORIGIN,
  xApiHost: config.X_API_HOST,
  webhookSecret: config.WEBHOOK_SECRET,
  production: config.NODE_ENV === 'production',
  logLevel: config.NODE_ENV === 'test' ? 'silent' : 'info',
});
setInterval(() => sweep(), 60_000);
app.listen(3000);

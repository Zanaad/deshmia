// Express app: security headers, CORS, logging, sessions, every route module (SPEC §8, §18)
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { authRouter } from './auth/routes.ts';
import { sessions } from './auth/sessions.ts';
import { staffRouter } from './auth/staff.ts';
import { bundlesRouter } from './bundles/routes.ts';
import { capturesRouter } from './captures/routes.ts';
import { captureStatus } from './captures/status.ts';
import { captureTokens } from './captures/tokens.ts';
import { casesRouter } from './cases/routes.ts';
import { clientAccess } from './client/routes.ts';
import type { Db } from './db/index.ts';
import { errorHandler } from './errors.ts';
import { keysRouter } from './keys/routes.ts';
import type { Sealer } from './seal/index.ts';
import type { FetchWitness } from './witness/fetch.ts';
import { webhook } from './webhook/routes.ts';

export interface AppDeps {
  db: Db;
  masterKey: Buffer;
  appOrigin: string;
  notaryOrigin: string;
  verifyOrigin: string;
  xApiHost: string | undefined;
  webhookSecret: string;
  seal: Sealer;
  fetchWitness: FetchWitness;
  production: boolean;
  logLevel: string;
}

export function createApp(deps: AppDeps) {
  const { db, masterKey, seal, appOrigin, notaryOrigin, xApiHost } = deps;
  const app = express();
  app.set('trust proxy', 1); // only Caddy reaches the api (SPEC §20.1); rate limits need the client IP

  app.use(helmet());
  // Logs IDs, method, path and status only (CLAUDE.md invariant 4); headers such as X-Forwarded-Uri never
  app.use(
    pinoHttp({
      level: deps.logLevel,
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split('?')[0],
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  // CORS: only APP_ORIGIN, with credentials (SPEC §18)
  app.use((req, res, next) => {
    if (req.get('Origin') !== appOrigin) return next();
    res.set({
      'Access-Control-Allow-Origin': appOrigin,
      'Access-Control-Allow-Credentials': 'true',
      Vary: 'Origin',
    });
    if (req.method !== 'OPTIONS') return next();
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
    });
    res.sendStatus(204);
  });
  app.use(express.json({ limit: '2mb' }), cookieParser());

  app.get('/health', (_req, res) => {
    res.type('text').send('ok');
  });

  const auth = sessions(db, deps.production);
  const tokens = captureTokens(db, xApiHost);
  const status = captureStatus(db);
  const hook = webhook({
    db,
    masterKey,
    tokens,
    seal,
    secret: deps.webhookSecret,
    xApiHost,
  });
  const client = clientAccess({
    db,
    masterKey,
    seal,
    requireSession: auth.require,
    verifyOrigin: deps.verifyOrigin,
    secure: deps.production,
  });
  app.use(
    authRouter(db, auth, tokens),
    staffRouter(db, auth),
    casesRouter(db, masterKey, auth.require),
    capturesRouter({
      db,
      masterKey,
      seal,
      requireSession: auth.require,
      tokens,
      status,
      notaryOrigin,
      xApiHost,
      fetchWitness: deps.fetchWitness,
    }),
    bundlesRouter(db, masterKey, auth.require, deps.verifyOrigin),
    keysRouter(db),
    client.router,
    hook.router,
  );
  app.use(errorHandler);
  // The 1-minute sweep: expiry, old sessions, and the TSA retry for every mode (SPEC §5.3, §12.5).
  // It returns the retry, so tests can await it
  const sweep = () => {
    status.sweep();
    client.sweep();
    return hook.retry();
  };
  return { app, sweep };
}

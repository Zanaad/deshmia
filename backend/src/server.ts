// Express app wiring: security headers, logging, every route module (SPEC §8)
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { config } from './config.ts';
import { authRouter } from './auth/routes.ts';
import { casesRouter } from './cases/routes.ts';
import { capturesRouter } from './captures/routes.ts';
import { bundlesRouter } from './bundles/routes.ts';
import { keysRouter } from './keys/routes.ts';
import { webhookRouter } from './webhook/routes.ts';

const app = express();

app.use(helmet());
// Logs IDs, method, path and status only (CLAUDE.md invariant 4)
app.use(
  pinoHttp({
    level: config.NODE_ENV === 'test' ? 'silent' : 'info',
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
app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => {
  res.type('text').send('ok');
});
app.use(authRouter, casesRouter, capturesRouter, bundlesRouter, keysRouter, webhookRouter);

app.listen(3000);

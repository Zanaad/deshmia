// Public signing keys, same JSON as keys.json (SPEC §13.2)
import { Router } from 'express';
import type { KeysResponse } from '@deshmia/shared/api-types';
import type { Db } from '../db/index.ts';

// Every key, retired ones too, so old bundles keep verifying; keygen prints the same JSON
export function keysQuery(db: Db) {
  const select = db.prepare(
    'SELECT key_id, public_jwk, thumbprint, created_at, retired_at FROM signing_keys ORDER BY created_at',
  );
  return (): KeysResponse => ({
    keys: (
      select.all() as {
        key_id: string;
        public_jwk: string;
        thumbprint: string;
        created_at: string;
        retired_at: string | null;
      }[]
    ).map((r) => ({
      key_id: r.key_id,
      thumbprint: r.thumbprint,
      jwk: JSON.parse(r.public_jwk),
      valid_from: r.created_at,
      valid_to: r.retired_at,
    })),
  });
}

export function keysRouter(db: Db): Router {
  const keys = keysQuery(db);
  const router = Router();
  router.get('/keys', (_req, res) => {
    res.json(keys());
  });
  return router;
}

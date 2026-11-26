// Sealing steps 1-6 under one mutex (SPEC §12.5)
import { randomBytes } from 'node:crypto';
import { canonicalBytes, sha256Hex } from '@deshmia/shared/canonical';
import { decrypt, encrypt } from '../crypto/case-keys.ts';
import type { Db } from '../db/index.ts';
import { chain } from './chain.ts';
import { buildManifest, type ManifestContent } from './manifest.ts';
import { signP1363, type SigningKey } from './sign.ts';
import { timestamp, type TsaConfig } from './tsa.ts';

export interface SealDeps {
  db: Db;
  masterKey: Buffer;
  signingKey: SigningKey;
  tsa: TsaConfig;
}

export type SealResult =
  | { status: 'sealed'; sealId: string }
  | { status: 'pending' }
  | { status: 'rejected'; rejectReason: 'TSA_UNAVAILABLE' };

const MAX_TSA_ATTEMPTS = 10;

export function createSealer({ db, masterKey, signingKey, tsa }: SealDeps) {
  const { head, nextProtocolNo } = chain(db);
  const caseOf = db.prepare(
    'SELECT c.id, c.wrapped_key FROM captures p JOIN cases c ON c.id = p.case_id WHERE p.id = ?',
  );
  const insertSeal = db.prepare(
    `INSERT INTO seals (id, capture_id, protocol_no, manifest_jcs, manifest_sha256, signature_b64,
       key_id, tsa_name, tsa_response_b64, tsa_gen_time, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const markSealed = db.prepare("UPDATE captures SET status = 'sealed' WHERE id = ?");
  const countTsaFailure = db.prepare(
    'UPDATE captures SET tsa_attempts = tsa_attempts + 1 WHERE id = ? RETURNING tsa_attempts',
  );
  const reject = db.prepare(
    "UPDATE captures SET status = 'rejected', reject_reason = ? WHERE id = ?",
  );
  const commit = db.transaction((row: unknown[], captureId: string) => {
    insertSeal.run(...row);
    markSealed.run(captureId);
  });

  async function sealNow(
    captureId: string,
    content: ManifestContent,
    now: Date,
  ): Promise<SealResult> {
    // Step 1: the protocol no. is signed, so it is fixed here; the mutex keeps it unique until step 5
    const manifest = buildManifest(content, {
      protocol_no: nextProtocolNo(now),
      prev_seal_hash: head(),
      key_id: signingKey.keyId,
    });
    const bytes = canonicalBytes(manifest);
    const manifestSha256 = await sha256Hex(bytes);
    const signature = signP1363(signingKey.privateKey, bytes);
    let ts;
    try {
      ts = await timestamp(tsa, bytes);
    } catch {
      const { tsa_attempts } = countTsaFailure.get(captureId) as { tsa_attempts: number };
      if (tsa_attempts < MAX_TSA_ATTEMPTS) return { status: 'pending' };
      reject.run('TSA_UNAVAILABLE', captureId);
      return { status: 'rejected', rejectReason: 'TSA_UNAVAILABLE' };
    }
    const sealId = randomBytes(16).toString('hex');
    const owner = caseOf.get(captureId) as { id: string; wrapped_key: Buffer };
    const caseKey = decrypt(masterKey, owner.wrapped_key, owner.id);
    // Stored content is encrypted per case (SPEC §12.3)
    const jcsEnc = encrypt(caseKey, Buffer.from(bytes), sealId).toString('base64');
    commit(
      [
        sealId,
        captureId,
        manifest.protocol_no,
        jcsEnc,
        manifestSha256,
        signature,
        signingKey.keyId,
        ts.tsa,
        ts.responseB64,
        ts.genTime,
        now.toISOString(),
      ],
      captureId,
    );
    return { status: 'sealed', sealId };
  }

  let queue: Promise<unknown> = Promise.resolve();
  return function seal(captureId: string, content: ManifestContent, now = new Date()) {
    const result = queue.then(() => sealNow(captureId, content, now));
    queue = result.catch(() => undefined);
    return result;
  };
}
export type Sealer = ReturnType<typeof createSealer>;

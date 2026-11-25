// Chain head and monthly protocol numbers (SPEC §12.1, §12.5)
import type { Db } from '../db/index.ts';

export function chain(db: Db) {
  const latest = db.prepare('SELECT manifest_sha256 FROM seals ORDER BY rowid DESC LIMIT 1');
  // Range on the unique protocol_no index: only this month's rows are read
  const monthMax = db.prepare(
    'SELECT MAX(CAST(substr(protocol_no, 9) AS INTEGER)) AS n FROM seals WHERE protocol_no >= ? AND protocol_no < ?',
  );
  return {
    head(): string {
      const row = latest.get() as { manifest_sha256: string } | undefined;
      return row?.manifest_sha256 ?? '0'.repeat(64);
    },
    nextProtocolNo(now: Date): string {
      const prefix = `${now.toISOString().slice(0, 7).replace('-', '/')}/`;
      const { n } = monthMax.get(prefix, `${prefix}~`) as { n: number | null };
      return prefix + String((n ?? 0) + 1).padStart(4, '0');
    },
  };
}

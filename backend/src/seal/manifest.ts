// Builds the manifest from captured content plus the chain fields (SPEC §13.1)
import type { Manifest } from '@deshmia/shared/bundle';

type ChainFields = Pick<Manifest, 'protocol_no' | 'prev_seal_hash' | 'key_id'>;
export type ManifestContent = Manifest extends infer M
  ? M extends Manifest
    ? Omit<M, keyof ChainFields>
    : never
  : never;

export function buildManifest(content: ManifestContent, chainFields: ChainFields): Manifest {
  return { ...content, ...chainFields } as Manifest;
}

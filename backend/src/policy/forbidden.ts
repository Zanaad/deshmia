// Forbidden-substring check (SPEC §11.2 rule 5, CLAUDE.md invariant 3)
const FORBIDDEN = ['auth_token=', 'ct0=', 'cookie:', 'authorization:', 'x-csrf-token:'];

export const hasForbidden = (text: string) => {
  const lower = text.toLowerCase();
  return FORBIDDEN.some((s) => lower.includes(s));
};

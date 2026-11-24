// Env parsing with zod; fails fast on missing values (SPEC §19). Grows from M1
import { z } from 'zod';

export const config = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  })
  .parse(process.env);

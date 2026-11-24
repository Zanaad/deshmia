---
name: code-rules
description: Mandatory working rules for writing or changing code in the Dëshmia repo (shared, backend, frontend, plugin, infra) — scope, tests, comments, new files, performance, design-system components, contracts, answer format. Load BEFORE the first Edit/Write of any task that touches code, including one-line fixes, review follow-ups and refactors, and re-read the checklist before reporting the task done.
---
# Code rules (Dëshmia)

These rules override default habits. The CLAUDE.md invariants override these.

0. **Compact above all.** Write the fewest lines and files that do the job: no wrappers, layers, flags, config or abstractions without a concrete need today. Prefer the tool's default (e.g. plain `docker compose up`) over custom setup. Docs follow the same rule: say each thing once, in one place.
1. **Edit only when asked.** For "can you check / why / what if", investigate, propose, then stop.
2. **Stay in scope.** Build only the current milestone or instruction. Mention anything else in 1–2 sentences; don't fix it.
3. **Minimal tests.** The SPEC §21 tests are required. Beyond those, test only things whose breakage harms someone: crypto, canonicalization, policy, the token gate, witness IP checks, verification, encryption, chain and numbering. Don't test defaults, locales, validation twins, cosmetics or unreachable branches. Prefer an extra `expect` over a new test, and a new test over a new file. Run the suites once, at the end.
4. **Comments:** one line, saying why or what. A pointer like `// SPEC §7` is fine. No JSDoc, no banners, no narration.
5. **New files:** a file named in SPEC §4 is fine. Any other file needs ≥2 real callers today. Code used by both backend and frontend goes in `shared/`; everything else stays next to its caller.
6. **Performance, every change:**
   - Call frequency.
   - Select only the columns the caller needs.
   - Keep `revealed_enc`, `manifest_jcs`, `tsa_response_b64` and bundle bodies out of list and poll responses.
   - No DB calls in loops.
   - Prepare statements once.
   - Index every column used in a `WHERE`/`ORDER BY` on a growing table.
   - Keep console code lazy-loaded.
   - Polling runs at the SPEC interval and stops on a final status.
   - Say in the summary that you did this check.
7. **TypeScript:** strict, ESM, no `any`. Validate every external input with the `shared/` zod schemas. Errors use the SPEC §9 envelope.
8. **Frontend:** reuse `Sheet`, `MarginColumn`, `Ledger`, `DividerTabs`, `HashText`, `Stamp`, `QuickExit`, and extend them rather than forking. Colors only via `tokens.css`. Fonts and icons per SPEC §17.2. Every string goes through an i18n key.
9. **Contracts:** the error codes, i18n keys, `api-types.ts` and the bundle schema change on both sides together or not at all. All stored times are ISO 8601 UTC.
10. **Frozen format:** after the first real seal, the bundle format, canonicalization, signature encoding and `fields` paths are frozen. To change one, bump to `deshmia/2`, keep `deshmia/1` verifying, and add one test on a saved v1 bundle. Once real data exists, schema changes go through migrations.
11. **Tooling:** no ESLint, Prettier only. A change spanning workspaces runs root `typecheck` and `test`.
12. **Answers:** verdict first, then only blockers and decisions needed. Decide small details yourself and state them.

## Checklist before reporting done

0. As compact as it can be? Could any line, file or option go?
1. Only edited what was asked, within scope?
2. No CLAUDE.md invariant broken?
3. Extra tests deleted or folded into existing ones?
4. Comments one line and accurate?
5. No unlisted file with fewer than 2 callers?
6. Perf check done and stated?
7. Frontend uses components, tokens and i18n?
8. Contracts changed on both sides, or formats versioned?
9. Git and `vendor/` untouched?
10. Summary short, verdict first?

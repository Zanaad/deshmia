# Milestone plans

One section per milestone (SPEC §22): goal, what it does, decisions, done when. The technical detail lives in the code and git history.

---

# M0 Project skeleton

Status: done (2026-11-24).

**Goal:** a skeleton of the whole app that both developers can build on.

**What it does:**
1. Every folder and file from SPEC exists, each with a one-line note on its purpose.
2. Every API endpoint exists and answers "not built yet". Every page exists and is empty.
3. `docker compose up --build -d` starts everything: the web server (Caddy), the API, the TLSNotary server and the frontend.
4. One script builds the TLSNotary browser extension.

**Done when:** the app starts in Docker, every page opens, and only the web server is reachable from outside.

---

# M1 Seal core

Status: done (2026-11-25).

**Goal:** turn a captured post into a sealed record that can't be changed without it showing.

**What it does:**
1. Signs the record with ASTRA's key.
2. Gets a timestamp from an independent service (FreeTSA, with DigiCert as the backup).
3. Gives each seal a protocol number (e.g. `2026/11/0001`, restarting each month) and links it to the previous seal, so no seal can be removed unnoticed.
4. Stores each case's content encrypted with its own key.
5. Has commands to create ASTRA's signing key and a staff account.

**Decisions:**
- Stored content is encrypted, not plain text.
- The API refuses to start without the signing key and never creates one itself.

**Done when:** a sample post was sealed with both timestamp services, and changing one letter breaks the seal.

---

# M2 Verifier page

Status: done (2026-11-25).

**Goal:** anyone (a court, the police) can check a sealed file in the browser.

**What it does:**
1. Opens a `.deshmia` file locally. Nothing is uploaded.
2. Runs five checks: the file format, the content unchanged, signed by ASTRA's key, the signature valid, the timestamp matching.
3. Shows ✓ INTACT or ✕ BROKEN, and which check failed.

**Decisions:** the plain page now. The stamp and the step-by-step comparison come in M7.

**Done when:** an untouched file shows INTACT, and the same file with one letter changed shows BROKEN.

---

# M2b Safe first step (Case 1)

Status: done (2026-11-25).

**Goal:** a woman whose partner checks her phone can find out how to get help without leaving traces.

**What it does:**
1. One calm page on a neutral address that names neither ASTRA nor Dëshmia, readable in about a minute.
2. It covers signs of control, emergency numbers, ASTRA's help, how to keep evidence and small safety steps.
3. Nothing stays behind: no cookies, no storage, no requests after the page loads.
4. Pressing Esc twice (or "Close") jumps to a harmless site, and Back doesn't return.

**Decisions:**
- A separate neutral address, so the browser history doesn't give her away.
- No contact form: collecting her phone number or email would create the trace she must avoid.
- Albanian and English only (Serbian was removed).

**Still needed (people, not code):** the real phone numbers and contact text, and a native speaker's review of the Albanian.

---

# M3a Login, cases, captures

Status: done (2026-11-26).

**Goal:** the staff tool has a real backend to work with.

**What it does:**
1. Staff log in. The session lasts 8 hours, and the login cookie can't be read by scripts.
2. Staff open a case with consent and a few safety questions. If the partner may know her passwords, the app recommends waiting.
3. Staff start a capture of an X post and get a one-time ticket that lets the capture through to TLSNotary for 10 minutes.
4. A capture that never finishes expires on its own.

**Decisions:**
- M3 is split, because the second half needed a real TLSNotary sample.
- No X captures until X's API address is configured (M4), so the connection can't be misused.

**Done when:** login, cases and the one-time tickets pass their tests, and the audit log holds IDs only.

---

# M3b Receive and judge a capture

Status: built (2026-11-26). Awaiting review and commit.

**Goal:** when a capture finishes, ASTRA's server receives the result from TLSNotary and decides whether to seal it or reject it, with a reason the caseworker sees.

**What it does:**
1. Accepts results only from our own TLSNotary server (shared secret).
2. Matches the result to its capture and uses up that capture's one-time ticket, so it can never be reused.
3. Checks the result: it came from X, the post loaded fine, and no password or login cookie slipped in.
4. Rejects with a reason. Sealing comes in M4.

**Sample used:** a real result from the TLSNotary X demo, run with a team member's account. The username is replaced with a fake one, and the file holds no login data.

**Decisions:**
- Every capture is rejected until M4, because reading the post itself (author, text, date) needs the X post sample.
- Sealing and the "timestamp service down, retry every minute" step move to M4, since nothing can be sealed before then.
- A result from a site other than X is rejected as "not the requested post".

**Done when:** each check and rejection reason has a test, replaying the sample rejects the capture, a second replay is refused, and the logs hold no content. *Open:* the check through Caddy (needs Docker with Apache stopped).

---

# M6 Staff app screens

Status: done (2026-11-26), apart from the full capture flow, which needs M4.

**Goal:** the staff tool, in the "registry book + blue stamp" design.

**What it does:**
1. Six screens: login, case register, new case, case detail, capture and seal.
2. The capture screen asks about under-18s first. A yes stops everything, and nothing is stored.
3. The seal screen shows the stamp, the post's fields, the hash, and what the seal proves and doesn't prove.
4. Quick exit (Esc twice) and an automatic lock after 5 minutes without activity.
5. Albanian and English.

**Decisions:**
- The app talks to the API on its own address (`/api`), so the login works locally too.
- Albanian is the default language.

**Done when:** every screen works against the real backend, and a seeded seal downloads and verifies as INTACT. *Open:* a real X capture end to end (needs M4).

---

# M8 Demo samples

Status: proposed (2026-11-26). Awaiting approval.

**Goal:** three ready-made files for the pitch that show the verifier catching fakes.

**What it does:**
1. An **untouched** sealed post → ✓ INTACT.
2. The same post with "I know where you work" changed to "I know you work hard" → ✕ BROKEN (content changed).
3. The same post signed by someone other than ASTRA → ✕ BROKEN (wrong signer).
4. Three buttons on the verify page load them, in the demo version only.

**Decisions:**
- **D1** The samples use a one-time demo key, not ASTRA's real key, so they never enter the real register. The verifier labels them "sample".
- **D2** The sample buttons appear only in the demo build.

**Done when:** the three files show INTACT, BROKEN at content and BROKEN at signer.

---

# M4 Seal a real X post

Status: done (2026-11-26). A real X post was captured through the app and verifies as INTACT.

**Goal:** a caseworker captures a real X post in the app, and it ends as a sealed record that verifies as INTACT.

**What it does:**
1. **The capture plugin:** opens the post in the capture browser, waits for X to load it, and proves that exact response with TLSNotary. The login cookies are never revealed, and only safe response headers are.
2. **Reading the post:** the server takes the author, handle, text, date, reply-to and media links from the response. Media stays as links and is never downloaded.
3. **Same post check:** the post in the response must be the one the caseworker asked for.
4. **Sealing:** a capture that passes is sealed (the step M3b left out). If the timestamp service is down, it retries every minute for 10 minutes.
5. **Verifier:** it also re-reads the post's text from the sealed response, so the shown text can't be edited separately from the proof.

**Decisions:**
- **D1** The sample is a harmless public post, never a real abuse case.
- **D2** Only X, and only single posts: no threads, no private messages.

**Done when:**
- A real public X post captured through the app ends as a sealed record, and its file shows INTACT on the verify page.
- Changing one letter of the post's text in the file shows BROKEN.
- The sealed file contains no login data.

**Build notes:**
- X loads a post with a big request that includes ~40 strangers' reply threads (~200 KB). The plugin instead proves X's single-post request (~6 KB), reusing the page's own login and settings. Sealed files hold only the one post.
- If X renames that request (it changes with X's updates), captures get rejected and one line in the plugin needs updating. `x-post-notes.md` says how.
- Checked without X: the sample post went through the real backend, got a real timestamp, and the file shows INTACT. Changing one word shows BROKEN, even when the hash is recomputed.
- Real test: the public post @viewsoff "Snowfall" was captured in Chrome through Docker and sealed as `2026/11/0001` with a FreeTSA timestamp. The file holds no login data, verifies as INTACT, and shows BROKEN with one word changed. The Caddy check left open in M3b also passed.
- The first try failed inside TLSNotary: requests over 4 KB break its MPC. The plugin now sends only the two login cookies X needs and stays under 4 KB (the request was 3.2 KB).

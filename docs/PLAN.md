# Milestone plans

One section per milestone (SPEC §22): goal, what it does, decisions, done when. The technical detail lives in the code and git history.

---

# M0 Project skeleton

Status: done.

**Goal:** a skeleton of the whole app that both developers can build on.

**What it does:**
1. Every folder and file from SPEC exists, each with a one-line note on its purpose.
2. Every API endpoint exists and answers "not built yet". Every page exists and is empty.
3. `docker compose up --build -d` starts everything: the web server (Caddy), the API, the TLSNotary server and the frontend.
4. One script builds the TLSNotary browser extension.

**Done when:** the app starts in Docker, every page opens, and only the web server is reachable from outside.

---

# M1 Seal core

Status: done.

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

# M2 Verifier page and safe first step

Status: done.

**Goal:** anyone (a court, the police) can check a sealed file in the browser, and a woman whose partner checks her phone can find out how to get help without leaving traces (Case 1).

**What it does:**
1. **Verifier:** opens a `.deshmia` file locally, with nothing uploaded. It runs five checks (the file format, the content unchanged, signed by ASTRA's key, the signature valid, the timestamp matching) and shows ✓ INTACT or ✕ BROKEN, and which check failed.
2. **Safe page:** one calm page on a neutral address that names neither ASTRA nor Dëshmia, readable in about a minute. It covers signs of control, emergency numbers, ASTRA's help, how to keep evidence and small safety steps.
3. The safe page leaves nothing behind: no cookies, no storage, no requests after it loads.
4. Pressing Esc twice (or "Close") jumps to a harmless site, and Back doesn't return.

**Decisions:**
- The safe page has its own neutral address, so the browser history doesn't give her away.
- No contact form: collecting her phone number or email would create the trace she must avoid.

**Still needed (people, not code):** the real phone numbers and contact text per country.

**Done when:** an untouched file shows INTACT and the same file with one letter changed shows BROKEN; the safe page stores and sends nothing.

---

# M3 Login, cases and captures

Status: done.

**Goal:** the staff tool has a real backend: staff log in, open cases, start captures, and the server judges each result before sealing it. Staff can also seal a file the client brings.

**What it does:**
1. Staff log in. The session lasts 8 hours, and the login cookie can't be read by scripts.
2. Staff open a case with consent and a few safety questions. If the partner may know her passwords, the app recommends waiting.
3. Staff start a capture of an X post and get a one-time ticket that lets the capture through to TLSNotary for 10 minutes. A capture that never finishes expires on its own.
4. When a capture finishes, the server accepts the result only from our own TLSNotary server and uses up the ticket, so it can't be reused.
5. It checks the result: it came from X, the post loaded fine, and no password or login cookie slipped in. Otherwise it rejects it, with a reason the caseworker sees.
6. **Sealing a client's file:** a screenshot, chat export or PDF (e.g. from WhatsApp or Viber). The browser computes the file's fingerprint; only the fingerprint, size, type and platform reach the server. The file itself never leaves the caseworker's browser.
7. If the timestamp service is down, the server retries every minute, up to 10 times.

**Decisions:**
- No X captures until X's address is configured, so the connection can't be misused.
- A result from any site other than X is rejected as "not the requested post".
- Every record shows how strong its proof is: "Proven at source" (X), "Fetched from a public page" (Telegram), "Received by ASTRA" (a client's file, which doesn't prove where it came from).
- A client's file is never stored with its name and has no free-text note, since both often carry names.
- The test sample is a real TLSNotary result from a team member's account, with the username replaced and no login data in it.

**Done when:** login, cases and tickets pass their tests; each rejection reason has a test; a replayed result is refused; a client's file seals and the request holds no file bytes; the logs hold IDs only.

---

# M4 Seal a real X post

Status: done.

**Goal:** a caseworker captures a real X post in the app, and it ends as a sealed record that verifies as INTACT.

**What it does:**
1. **The capture plugin:** opens the post in the capture browser, waits for X to load it, and proves that exact response with TLSNotary. The login cookies are never revealed, and only safe response headers are.
2. **Reading the post:** the server takes the author, handle, text, date, reply-to and media links from the response. Media stays as links and is never downloaded.
3. **Same post check:** the post in the response must be the one the caseworker asked for.
4. **Sealing:** a capture that passes is sealed.
5. **Verifier:** it also re-reads the post's text from the sealed response, so the shown text can't be edited separately from the proof.

**Decisions:**
- The sample is a harmless public post, never a real abuse case.
- Only X, and only single posts: no threads, no private messages.
- The plugin proves X's small single-post request (about 6 KB) instead of the page's big one, which includes strangers' replies. Sealed files hold only the one post.
- The plugin sends only the two login cookies X needs, because TLSNotary breaks on requests over 4 KB.

**Done when:** a real public X post captured through the app shows INTACT on the verify page, shows BROKEN with one letter changed, and its file contains no login data.

---

# M5 Public Telegram posts

Status: done.

**Goal:** a caseworker seals a post from a public Telegram channel. Nobody logs in to anything and no extension is needed.

**What it does:**
1. The caseworker pastes a link like `https://t.me/s/durov/575` in the "Public link (Telegram channel)" tab, after the under-18 question.
2. ASTRA's server opens that public page itself, the way any visitor would: no account, no cookies.
3. It reads the post: channel, post number, author name, date, text and media links. Media stays as links and is never downloaded.
4. It checks that the page loaded fine and really contains that post with some text. Otherwise it rejects it, with a reason the caseworker sees.
5. It seals the post at once, in the same step, and the caseworker sees the seal sheet.
6. **Verifier:** it re-reads the post from the sealed page, as it does for X, so the shown text can't be edited separately from the proof.

**Safety (SPEC §14):**
- The server only opens `t.me` links in that exact form. It follows at most 3 redirects, and only to `t.me`.
- It refuses any address that points inside our own network, even if a DNS answer changes on the way. This stops someone using our server to reach internal machines.
- It gives up after 10 seconds or 2 MB.

**Decisions:**
- **D1 Sample:** a harmless public post from Pavel Durov's channel, never a real abuse case.
- **D2 Neighbouring posts:** Telegram's page shows about 10 posts around the requested one. The server reads only the post whose number matches the link. The sealed record keeps the whole page as Telegram sent it, because that's what the proof is about. These are the same channel's own public posts.
- **D3 Posts without text** (a photo only) are rejected, as SPEC requires. The caseworker can seal a screenshot of it as a client file instead.
- **D4 Deleted posts:** if Telegram shows the channel without the requested post (a deleted or wrong number), the capture is rejected as "not the requested post".
- **D5 Reading the page:** the server uses `cheerio` (listed in SPEC). The verify page uses the browser's own HTML reader, so no new package reaches the browser. A test checks that both read the sample the same way.
- **D6 Limit:** 10 Telegram captures per hour per caseworker (SPEC §18).

**Done when:**
- A real public Telegram post seals in the app, and its file shows INTACT on the verify page.
- Changing one word of the post's text in the file shows BROKEN.
- The tests for blocked addresses, wrong links, redirects and the wrong post pass.

---

# M6 Staff app screens

Status: done.

**Goal:** the staff tool, in the "registry book + blue stamp" design.

**What it does:**
1. Six screens: login, case register, new case, case detail, capture and seal.
2. The capture screen asks about under-18s first. A yes stops everything, and nothing is stored.
3. The seal screen shows the stamp, the post's fields, the fingerprint, and what the seal proves and doesn't prove.
4. Quick exit (Esc twice) and an automatic lock after 5 minutes without activity.

**Decisions:**
- The app talks to the API on its own address (`/api`), so the login works locally too.
- Albanian is the default language.

**Done when:** every screen works against the real backend, and a real capture runs from start to seal in the browser.

---

# M7 PDF certificate, verifier polish and languages

Status: done.

**Goal:** police and courts get a printable certificate, the verify page explains what it checked, and the app works in the region's languages.

**What it does:**
1. **PDF certificate** for each seal: the stamp, the post's fields, the fingerprint, the timestamp, the key, what the seal proves and doesn't prove, a QR code to the verify page, and the command to check it independently.
2. **Verify page:** the stamp (blue when intact, red when broken), the fields, what was hidden, a button to export the files for an independent check, and drag-and-drop.
3. For a client's file, the verify page can check that a dropped original is exactly the sealed file.
4. **Four languages** everywhere (staff app, verify page, safe page, PDF): Albanian, English, Macedonian and BCMS.

**Decisions:**
- BCMS is one Latin-script text in the ijekavian form, which reads naturally across Bosnia, Croatia, Montenegro and Serbia.
- The PDF uses IBM's official Plex fonts, so it prints ë, ç, č, ć, đ, š, ž and Cyrillic.
- One PDF per seal for now. One PDF per case is a separate proposal (PROPOSAL P3).

**Still needed (people, not code):** native speakers review the Macedonian, BCMS and Albanian texts, first the safe page and the "proves / doesn't prove" text.

**Done when:** the PDF prints correctly in all four languages, the QR code opens the verify page, and every screen is fully translated.

---

# M8 Demo samples

Status: done.

**Goal:** ready-made files for the pitch that show the verifier catching fakes.

**What it does:**
1. An **untouched** sealed post → ✓ INTACT.
2. The same post with "I know where you work" changed to "I know you work hard" → ✕ BROKEN (content changed).
3. The same post signed by someone other than ASTRA → ✕ BROKEN (wrong signer).
4. A sealed client file → ✓ INTACT, and its original file matches.
5. Buttons on the verify page load them, in the demo version only.

**Decisions:**
- The samples use a one-time demo key, not ASTRA's real key, so they never enter the real register. The verify page labels them "sample".
- The sample buttons appear only in the demo version.
- Before launch, the real key replaces the local one in the verify page's key list.

**Done when:** the four files show the expected result on the verify page.

---

# M9 Show what was changed, and a safer retry

Status: built (2026-11-28). Awaiting review and commit.

**Goal:** when someone edits a sealed record, the verify page shows *which* detail they changed, as SPEC §15 step 2 and §17.3 screen 7 ask ("any differing field is listed", "changed ones highlighted"). This is the field-diff part of M7 that was never built. Also, one bad record can no longer stop the timestamp retry for every other record.

**What it does:**
1. **The verifier names the changed fields.** It already re-reads an X or Telegram post's details from the sealed response (M4, M5); it will now return which ones differ, not just pass or fail. If the sealed response itself was altered, it says that instead.
2. **The verify page highlights them.** Each changed field shows in red, labelled "changed after sealing". For example, in the "Edited sample" the Text field is marked, showing "I know you work hard" where the sealed response says "I know where you work". The verdict and the five checks stay as they are.
3. **The retry survives a bad record.** Today, if one waiting record can't be decrypted, the 1-minute retry stops for every record until the server restarts. After M9 it skips that record and carries on.

**Decisions:**
- **D1** The highlighting is shown only for X and Telegram records. Client files (intake) have no sealed response to compare against; their check is the File match from M3.
- **D2** The page shows what the sealed response says next to each changed field, so the reader sees both versions. This is safe: the sealed response is already inside the file being checked, so nothing new is revealed.
- **D3** The new texts ("changed after sealing", "the sealed response itself was changed") are added in all four languages. As before, a native speaker checks them later.

**Done when:**
- The "Edited sample" shows BROKEN at Integrity, with the Text field marked as changed, showing both versions.
- An edited Telegram record is marked the same way.
- A test shows that one unreadable waiting record doesn't stop another record from being sealed by the retry.
- Typecheck and all tests pass.

**Build notes:**
- **Verifier:** step 2 now returns which fields differ from the sealed response (`changed`), and whether the sealed response itself was altered (`bodyAltered`). The verdict logic is unchanged: integrity fails exactly when it did before.
- **Verify page:** a changed field turns red with "✕ changed after sealing", plus what the sealed response says. An altered response gets one red line instead, since there's nothing trustworthy to compare against. The seal sheet uses the same `FieldRows` without changes.
- **Retry:** each waiting record is retried on its own, and `retrying` is always reset (`try/finally`). An unreadable record stays pending and no longer blocks the others or later sweeps.
- **Texts:** three new strings in all four languages, for the native-speaker review.
- **Checks:**
  - `typecheck` clean; `npm test` 3 / 13 / 4.
  - New assertions: the edited X post names `full_text` with the sealed text; an edited Telegram post names `post_text`; an edited response is reported as altered; an unreadable record doesn't stop another from being sealed.
  - The "Edited sample" names `full_text` with "I know where you work…"; the other samples have no changes.
- **Not done here:** Prettier can't parse `backend/test/fixtures/telegram-post.html` (a captured Telegram page with a stray quote). `npm run format` reports it as an error but formats everything else. Adding the fixture to a `.prettierignore` would quiet it.

---

# Gaps for real users

Status: in progress (see the last column). Items marked *outside SPEC* need the team to agree and SPEC to change first.

**Who uses what:** victims never use the app (only the safe page). Police, courts and lawyers only use the verify page and the PDF. ASTRA caseworkers use the staff app and the capture browser.

| # | Who | Gap | Why it matters | Recommendation | When | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Everyone | The app runs only on a developer's laptop | Nobody at ASTRA can reach it | Deploy as SPEC §20 says: one server, real domains with HTTPS, the neutral domain for the safe page, ASTRA's real signing key | Before real use | Open |
| 2 | Caseworkers | New staff accounts need a command on the server | ASTRA has several staff and they change; nobody there runs commands | **Built:** two roles, admin and caseworker. The first admin is created at start from `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env` and must change the password at first sign-in. Admins create one-time invite links (24 h) with a role; the new colleague sets their own password. No public registration. _Outside SPEC_: SPEC still to be updated | Before real use | Done |
| 3 | Caseworkers | No way to change a password, or to block someone who left | A former employee could still open victims' cases | **Built:** "Change password" in the account menu (signs out other sessions); admins deactivate a colleague on the Staff page, which ends their sessions. The last admin can't be deactivated. A forgotten password is solved by a new invite | Before real use | Done |
| 4 | Caseworkers | The extension must be built from the code | Staff can't get it | **Built:** staff install TLSNotary's own Chrome Web Store extension (same version as our verifier) once, in a Chrome profile "ASTRA capture". The Capture page shows the three steps and the link. The build script and launcher are gone | Before the pitch | Done |
| 5 | Caseworkers | Normal Chrome won't load an extension from a launcher | The launcher needed Chromium | Solved by #4: the Web Store extension works in normal Chrome. If TLSNotary's store version moves ahead of ours, update our copy of TLSNotary | With #4 | Done |
| 6 | Caseworkers | No written rule on which X account captures | Using the client's own account can alert the abuser | ASTRA uses its own X account, logged in only inside the throwaway capture browser. The Capture page now says to sign in to X only in the "ASTRA capture" profile; still to agree which account and put it in the guide (#7) | Before real use | Open |
| 7 | Caseworkers | No step-by-step guide | Staff aren't technical | A one-page guide in all four languages: install, open a case, capture X / Telegram / a file, download, give to police | Before real use | Open |
| 8 | Caseworkers | If X changes its site, X captures stop with a vague error | Staff don't know it's not their fault | A clear message ("X changed something, tell your tech contact") and a short fix note for the developer (`x-post-notes.md` already explains the fix) | Before real use | Open |
| 9 | Clients | A client can't withdraw and have her data removed | Privacy law (GDPR) and trust | **Close case**, *outside SPEC*: deletes the stored content and keys of that case, keeps only the seal numbers so the register has no gaps. Needs a lawyer's view on how long ASTRA must keep evidence | Before real use | Open |
| 10 | ASTRA | No backups | A broken server loses every case for good | A daily encrypted backup of the database to a second place; the master key and signing key kept offline by two people | Before real use | Open |
| 11 | Police, courts | One PDF per seal, not per case | A case with 20 posts means 20 files | Case dossier PDF (PROPOSAL P3) | After the pitch | Open |
| 12 | Police, courts | FreeTSA timestamps carry no legal presumption | A defence lawyer can question the time | Qualified timestamp service (PROPOSAL P2) | Before real use | Open |
| 13 | Police, courts | For Telegram posts, "what this proves" uses the X wording | Slightly inaccurate in court | A Telegram version of the text, like client files have | Small, any time | Open |
| 14 | Victims | The safe page shows "to be confirmed" phone numbers | She can't call anyone | Verified numbers per country and ASTRA's contact text (SPEC §23) | Before the pitch | Open |
| 15 | Everyone | Macedonian, BCMS and Albanian are machine-checked only | A wrong word misleads a victim or a court | Native-speaker review, first the safe page and the proves text (SPEC §23) | Before real use | Open |
| 16 | Caseworkers | The design looked dated and the header was crowded | Staff use it every day; it should feel trustworthy | **Built:** language and account menus in the header (no flags), one Sign out button that also hides the case, ruled record rows, cleaner forms and tables on every page, the verify page translated | Before the pitch | Done |
| 17 | Victims | The safe page loads the Cyrillic font only when she switches to Macedonian | Strictly breaks "sends nothing after load" (the request goes only to our own server and carries nothing about her) | Load all font files up front on the safe page | Small, any time | Open |

**Recommended order:** for the pitch #14. Before ASTRA uses it for real: #1, #6, #7, #9, #10, then the rest.

---

# M10 Access for the women ASTRA helps

Status: M10a built (2026-11-28), awaiting review and commit; M10b to be re-planned (below). **Outside SPEC:** this reverses "victims never use the app" above, so the team must agree, and SPEC and CLAUDE.md change first. ASTRA's caseworkers should review the design before real use.

**Goal:** a woman ASTRA helps can see her records, get her certificates, send new evidence, and write to her caseworker herself, **without an account that could betray her**. The danger is a partner who checks her phone, browser history and email, or forces her to open things (SPEC §17.4).

**How she gets in:**
1. **A private access code, not an account.** In person, her caseworker creates a code on the case page: three random words plus four digits (for example *river-lamp-orbit-4821*), written on paper or remembered. There's no username, email or phone number, and no "forgot password". A lost code means the caseworker makes a new one.
2. **She signs in on the neutral domain**, the same address as the safe page (which says neither ASTRA nor Dëshmia), under a plain path such as `/k`. A browser history entry looks ordinary. The safe page itself is unchanged and still sends nothing.
3. **Nothing stays on her device.** The session ends when the browser closes, and after 15 minutes idle. Quick exit (Esc twice) also signs her out. The code field doesn't offer to save the password.
4. **Her caseworker can cancel the code at any time**, for example if she says he found it. After 5 wrong tries the code locks, and the case page shows the caseworker why.

**What she can do:**
1. **See her records:** date, type and ✓ intact for each sealed post or file. The content opens only on tap, so a glance over her shoulder shows little.
2. **Get her certificates**, the PDF and `.deshmia` file, **only if her caseworker allows downloads for her case.** Downloads are off by default on `defer` cases, which already say "Don't send this record to her phone or email". Before each download she's warned that it saves a file on the device.
3. **Send new evidence:** a screenshot, chat export or PDF, with the same under-18 question first. It's sealed at once, so the time is proven, and the caseworker sees it in the case (D3).
4. **Write to her caseworker:** short messages in the case, stored encrypted with the case key. There are no notifications to her (no email, SMS or push); she sees replies only when she signs in.

**Decisions:**
- **D1 Codes, not accounts:** no names, contact data or recovery. "No client names anywhere" (invariant 11) holds; a new invariant 15 says client access is per case, issued in person, with no recovery and no contact data.
- **D2 Split into two:** **M10a** covers the code, records and certificates; **M10b** covers sending evidence and messages. Each is reviewed on its own.
- **D3 Her files are stored, encrypted.** When a caseworker seals a file, only its fingerprint leaves the browser (invariant 14). For her own submissions that's useless: the original would have to stay on her phone, where it endangers her. So her file goes to ASTRA encrypted with the case key: at most 20 MB, never logged, readable only by caseworkers, deleted when the case is closed (gap #9). Invariant 14 gets this one exception. *The alternative*, fingerprint only, means she must keep the file on her phone.
- **D4 No decoy code for now.** A second "safe" code that shows an empty case if she's forced to open it could protect her, but it is complex and could backfire if discovered. Recommended for ASTRA to decide later.
- **D5 Four languages** as everywhere. Her pages use the informal "you" in feminine forms, like the safe page.
- **D6 Abuse limits:** 5 sign-in tries per minute per IP, the code lock after 5 wrong tries, 10 evidence uploads per day per case, and messages of at most 2,000 characters.

**Done when (M10a):** a caseworker creates and cancels a code; with it she sees her records, downloads only when allowed, and is signed out by quick exit, a closed browser or 15 idle minutes; 5 wrong tries lock the code; nothing names her.
**Done when (M10b):** her file is sealed at once and the caseworker can open it; her messages and the replies reach each other encrypted; the limits hold.

**M10a build notes (2026-11-28):**
- **Changed from the plan:**
  - **The code** is her case number plus two random groups from the case-code alphabet, e.g. `PR-7Q4K-H3XM-92PD`, instead of three words. Words would need a list per language. The case number also lets "5 wrong tries lock it" work per case; the groups have about 39 bits of randomness, enough with the lock and the 5/min limit.
  - **Her list** says ✓ sealed, not "intact": only the verify page can confirm a record is intact.
- **Backend:** `backend/src/client/routes.ts`; migration `user_version` 4 (`client_codes`, `client_sessions`, `cases.client_downloads`).
  - The code is stored as Argon2id. A wrong, locked or unknown code gets the same answer and takes the same time.
  - Her cookie `deshmia_cid` has no Max-Age. Server-side, a session ends after 15 min idle or 2 h at most; idle sessions are cleared in the sweep.
  - Her routes check that a record belongs to her case *before* decrypting it. Her cookie opens no staff route, and the staff cookie opens none of hers.
- **Frontend:**
  - `access.html` plus `src/access/Access.tsx`: the neutral title, the language from `?lang=` only, nothing in storage.
  - `QuickExit client`: signs her out (keepalive), then leaves; 15 idle minutes do the same.
  - The case page gets a "Her access" panel.
  - `api.ts` doesn't redirect `/client/*` 401s to the staff login.
- **Caddy:** the safe host serves `/k` → `access.html` (`connect-src 'self'`) and proxies only `/api/client/*`; every other `/api/*` is 404. `VITE_SAFE_ORIGIN` added for the panel's hint.
- **Also fixed:** `seal.test.ts` and `make-samples.ts` inserted cases by column position, which breaks with any new column; they now name the columns.
- **Checks:**
  - `typecheck` clean; `npm test` 3 / 15 / 4. The new test covers the code format, the lock, the browser-only cookie, idle expiry, cancel ending her session, her own case only, the downloads gate, staff and her cookies kept apart, and no code in the audit log.
  - `vite build` makes `access.html`.
  - In the browser (dev server): the page renders in English, a wrong code shows the error without leaving the page, and storage stays empty.
- **Not checked:** the Caddy routes (needs `docker compose up`), and the case-page panel by eye (needs a staff sign-in).

---

# M10b Her uploads, under-18 cases and the danger button

Status: built (2026-11-28). Awaiting review and commit. **Outside SPEC** (like M10a); SPEC §5.6 now describes it. Replaces the M10b line above; messages move to a later M10c.

**Goal:** from her access page she can, **in under a minute**, send ASTRA a file or a link, and in danger reach emergency help with one tap. ASTRA's caseworkers do the slow work later (which platform, checking the screenshot, capturing the post), because every minute she spends in the app can put her at risk. Girls under 18 can be clients too.

**What it does:**
1. **Two big buttons on her page: "Send a photo or file" and "Send a link".**
   - **File:** she picks a screenshot or photo (the phone's camera roll or camera), a chat export or a PDF, and taps Send. The file is **sealed at once** (fingerprint plus independent timestamp, mode "Received by ASTRA"), so the time is proven even if she never comes back. It is stored **encrypted with her case's key** for the caseworker. Up to 20 MB, the same types as now.
   - **Link:** she pastes a link and taps Send. Nothing else to fill in. The app guesses the platform from the address (X, Telegram, Instagram, Facebook, TikTok, other) just to help the caseworker sort it. The link is stored encrypted.
   - She sees "✓ Sent to ASTRA" and can leave. No forms, no descriptions to write.
2. **"From her" on the case page:** new files and links, marked new until opened.
   - A caseworker opens a file in their own browser; it's decrypted there for viewing.
   - For a link, "Capture now" opens the Capture page with the link filled in. X and public Telegram links are sealed with proof from the source; other platforms stay as noted links.
   - The caseworker can mark an item done or delete it.
3. **Under-18 cases are allowed** (D1). A case can be marked "client is under 18". That shows the caseworker a child-protection note: involve a guardian or the child-protection service as ASTRA's policy and the law require. Everything else works the same.
4. **"I'm in danger" button:** large, always visible on her page, before and after she enters her code (D2).
   - One tap **opens the phone's dialer with the emergency number already filled in**; she taps call. On most phones an emergency call sends her location to the emergency service automatically, where the country supports it.
   - If ASTRA chooses (D3), the same tap **also sends her location to ASTRA** (after the browser asks her once). It appears as an urgent alert on every staff screen, so the on-duty caseworker can call the police with her exact location.

**Decisions:**
- **D1 Under 18: what stays forbidden.** Today the rule is "content showing anyone under 18: nothing is stored" (invariant 12). It exists so ASTRA never holds **child sexual abuse material**, which is a crime to possess almost everywhere, even for an NGO collecting evidence. Proposed new rule: **girls under 18 can be clients, and abusive posts and messages about them can be sealed. But any content showing a person under 18 in a sexual or intimate way is never captured, uploaded or stored.** The app says to report it to the police cybercrime unit or the national hotline, which can lawfully handle it. Her upload asks this one yes/no question first. *ASTRA (and ideally a lawyer) should confirm the rule for each country.*
- **D2 What the danger button can honestly do.** A web page **cannot call the police by itself or send them her location**: browsers only let her tap a number, and no police service in the region offers a way for an app to send them a location. So the button does what is possible: it puts the emergency number in her dialer (one tap away), and the phone itself can share her location with the emergency service during the call (Advanced Mobile Location, where the country supports it). The page will **not** claim more than that.
- **D3 Location to ASTRA: only with a 24/7 duty line.** Sending her location to ASTRA helps only if someone at ASTRA sees it at once, at any hour. If ASTRA has a duty line, the alert goes to every staff screen with her location. It's stored encrypted, deleted after 7 days, and logged. **If not, the button only opens the dialer**, so she never thinks help is coming when no one is watching. *ASTRA decides.*
- **D4 Emergency numbers.** These are the verified numbers per country from SPEC §23, which are still "to be confirmed". The caseworker sets her country on the case, and the button uses that country's number. Until a number is verified, the button falls back to 112 with a visible "number to be confirmed" note in the staff app.
- **D5 Speed over detail.** She never types a description or picks a platform. Everything she sends is "Received by ASTRA" until a caseworker captures it properly. Upload limits: 10 a day per case.
- **D6 Her files are stored** (the exception to invariant 14 agreed in M10 D3). They're encrypted with the case key, never logged, readable only by staff, and deleted when the case is closed (gap #9).

**Done when:**
- She sends a screenshot and a link in under a minute each. The file is sealed at once, and both appear on the case page as new.
- A caseworker views the file, and turns the link into a capture with one click.
- An under-18 case works end to end, and the intimate-content question stops an upload with the hotline advice.
- The danger button opens the dialer with the case's country number. If D3 is on, the location alert appears on staff screens and is deleted after 7 days.
- Typecheck and tests pass; four languages.

**Decided (2026-11-28, by the user):**
- **D1:** girls under 18 can be clients; content showing anyone under 18 in a sexual or intimate way is never captured, uploaded or stored, and goes to the police or the hotline instead.
- **D3:** yes. ASTRA has a 24/7 duty line, so the danger button also sends her location to ASTRA as an urgent alert (encrypted, deleted after 7 days), besides opening the dialer.
- D2, D4, D5 and D6 as proposed.

**M10b build notes (2026-11-28):**
- **Backend:**
  - Migration `user_version` 5 adds `client_uploads`, `danger_alerts`, `cases.client_under18` and `cases.country`.
  - Her routes live in `client/routes.ts`. The "store, then seal" step that witness and intake already used moved into `receiver()` in `captures/routes.ts`; her files use the same one.
  - `limit()` can now count per case. Files and links share one budget of 10 a day.
  - Case settings, and the "From her" list in the case detail, are in `cases/routes.ts`. File bodies stay out of the list; only links are decrypted there.
- **Her page:**
  - The red danger button sits at the top, before and after the code. It's a real `tel:` link, so the dialer opens even if the alert request fails. Signed in, the same tap alerts ASTRA, and her location follows once the browser has her permission.
  - "Send a photo or file" asks the intimate-content question first; "No" opens her photos or files, and picking one sends it at once. "Send a link" is one field and Send. She sees "Sent to ASTRA. You can close this page now."
- **Staff:**
  - A red alert band on every screen, checked every 15 s, with the location as text and a `geo:` link (never a map website).
  - The case page gets "From her" (view the file, Capture now for X and Telegram links, mark done, delete) and "Case settings" (under 18 with the child-protection note; country, with "number to be confirmed").
  - The Capture page fills in `?url=` and picks the tab.
- **Under-18 rule** (invariant 12): the staff question is now "Does this content show anyone under 18 in a sexual or intimate way?"; her uploads ask the same.
- **Caddy:** `Permissions-Policy: geolocation=(self)` on `/k` only.
- **Emergency numbers** are all `null` in `EMERGENCY_NUMBERS` (shared). They're filled only from SPEC §23 verified numbers; until then the button calls 112.
- **Checks:**
  - `typecheck` clean; `npm test` 3 / 16 / 4. The new test covers settings, the 112 fallback, the file type check, the file reaching the sealer and being stored encrypted, the staff view with a `sandbox` CSP (not with her cookie), the link platform guess, `javascript:` refused, done/delete, the alert and its location, that her cookie can't read alerts, "seen", and deletion after 7 days.
  - `vite build` passes. In the browser (dev, signed out): the danger button is red, links to `tel:112` with the right note, the send buttons are hidden, and storage is empty.
- **Not checked:** her signed-in screens and the staff "From her" / alert band by eye (they need a code and a staff sign-in), the Caddy routes (need `docker compose up`), and the geolocation prompt and the dialer on a real phone.

---

# M10c See, check and seal what she sends

Status: proposed (2026-11-28). Awaiting approval. Extends M10b (PR #11).

**Goal:** for everything she sends, the caseworker sees the actual content on the case page, sees that it is sealed, and sees the app confirm that what they're looking at is exactly what was sealed. Not just "mark done".

**What it does:**
1. **Links are sealed on arrival too**, like her files. The exact text of the link and the time ASTRA received it are sealed as "Received by ASTRA" (an intake record of the link text), so it's provable that she sent exactly this link at that time. The link's *content* is a separate step: X and public Telegram links get "Capture now" (sealed with proof from the source). Other platforms can't be captured with proof (outside SPEC), so the caseworker takes a screenshot and seals it as a file.
2. **Open a row in "From her" to see it in place:**
   - **Photo or screenshot:** shown on the page.
   - **Text or chat export (.txt):** shown as plain text on the page.
   - **PDF or ZIP:** a download button. They aren't opened inside the app, because a PDF or ZIP from outside can carry harmful content.
   - **Link:** the full address, with the website name shown separately and plainly, so a look-alike address stands out. Plus "Capture now" for X and Telegram.
3. **"✓ Matches the seal":** the caseworker's browser computes the fingerprint of what's on screen (the file, or the link text) and compares it with the fingerprint in the seal. It shows ✓ Matches the seal or ✕ Does not match, plus the protocol number and timestamp, with a link to the record.
4. "Mark done" and "Delete" stay as they are.

**Decisions:**
- **D1** A link is sealed as an intake record whose "file" is the link text (`text/plain`). No new record type, so the verify page, the PDF and the register work unchanged.
- **D2** Only photos and plain text are shown inside the page. PDFs and ZIPs are downloaded, then opened outside the app.
- **D3** The check runs in the caseworker's browser, on what is actually shown, against the sealed fingerprint. The server isn't trusted to say "it matches".

**Done when:** for a screenshot, a text file and a link she sent, the caseworker sees the content in place with "✓ Matches the seal" and the protocol number. A PDF or ZIP downloads. Every link she sends is sealed. Tests and typecheck pass.

**Agreed changes (2026-11-28, with the user):** the caseworker checks and organizes what she sent.
- Files are still sealed on arrival (that proves *when* she sent them). **Links are not sealed automatically**: after checking one, the caseworker uses "Capture now" (X, Telegram) or "Seal this link" (the exact address plus the time).
- Each item gets **"Where it comes from"** (WhatsApp, Viber, Instagram, Facebook, TikTok, Telegram, X, other), set by the caseworker, and the status *new → checked → done*.
- The check panel shows the content in place (photo, text; PDF/ZIP as a download) and "✓ Matches the seal" for sealed items.

Status: built (2026-11-28) on PR #11. Awaiting review.

**M10c build notes (2026-11-28):**
- **Backend:** migration `user_version` 6 adds `client_uploads.source` and `checked_at`. `POST /cases/:id/uploads/:uid/seal` seals a link's exact text through `receiver()`, as an intake record (`text/plain`; platform `other` for X, since the sealed platform list has no X). Upload actions add `checked` and `source`.
- **Case page:** "From her" lists date, type plus source, status *new → checked → done*, and sealed or not. **Check** opens a panel:
  - the photo shown in place (a `data:` URL, as the console's CSP has no `blob:`), a `.txt` as text, a PDF or ZIP as a download;
  - a link as the hostname alone, then the full address;
  - "✓ Matches the seal", from a SHA-256 the browser computes and compares with the seal's fingerprint, plus the protocol no. and time;
  - Capture now / Seal this link for unsealed links; "Where it comes from"; mark checked or done; delete.
- **Checks:**
  - `typecheck` clean; `npm test` 3 / 16 / 4. The M10b test now also covers setting a source (and refusing an unknown one), checked, sealing a link (once only), that the seal holds the link text's SHA-256, and that a file can't be "sealed" again.
  - `vite build` passes.
- **Not checked by eye:** the check panel itself (it needs a staff sign-in with data). Check it in `docker compose up`.

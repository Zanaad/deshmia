# Milestone plans

One section per milestone (SPEC §22): goal, what it does, decisions, done when, in plain language. No build notes, file lists or test counts: those belong in commit messages. The gaps table stays at the end.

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

Status: done.

**Goal:** when someone edits a sealed record, the verify page shows _which_ detail was changed (SPEC §15 step 2, §17.3 screen 7). Also, one bad record can no longer stop the timestamp retry for all the others.

**What it does:**

1. **The verify page marks each changed field** in red, "changed after sealing", next to what the sealed response says. If the sealed response itself was altered, it says that instead.
2. **The retry skips a record it can't read** and carries on with the rest.

**Decisions:**

- **D1** Only X and Telegram records are marked field by field. Client files have nothing to compare against; their check is the File match (M3).
- **D2** Showing the sealed version next to the changed one reveals nothing new: it's already inside the file being checked.

**Done when:** the "Edited sample" shows BROKEN with the Text field marked and both versions shown; an edited Telegram record is marked the same way; one unreadable waiting record doesn't stop another from being sealed.

---

# M10 Her access

Status: built and merged (PR #11). **Outside the original SPEC**, which said victims never use the app. Its safety is under review (gap #18) before real use.

**Goal:** a woman ASTRA already helps can send evidence and call for help without visiting ASTRA, and her caseworker checks and seals what she sends.

**What it does:**

1. **An access code, not an account.** Her caseworker creates it in person on the case page (e.g. `PR-7Q4K-H3XM-92PD`). It's shown once. There's no username, email, phone or recovery. A new code replaces the old one, the caseworker can cancel it any time, and 5 wrong tries lock it.
2. **Her page** is on the safe page's neutral address, under `/k`. Her session ends when the browser closes, after 15 idle minutes, or with quick exit.
3. **She sees her sealed records** (details open on tap) and, only if her caseworker allows it, downloads her certificates.
4. **She sends a file or a link** in under a minute, after the intimate-content question. A file is sealed at once and stored encrypted for her caseworker; a link is stored encrypted. At most 10 a day.
5. **"I'm in danger" button:** opens the phone's dialer with her country's emergency number (112 until verified numbers arrive). Signed in, it also alerts ASTRA's 24/7 duty line, with her location if she allows it: a red band on every staff screen, deleted after 7 days.
6. **"From her" on the case page:** the caseworker checks each item (the content in place, "✓ Matches the seal"), sets where it comes from, moves it from new to checked to done, captures or seals links, or deletes it.
7. **Clients under 18 are allowed.** A case can be marked so, which shows the caseworker a child-protection note.

**Decisions:**

- **D1** Codes, not accounts: no names, contact data or recovery (CLAUDE.md invariant 15).
- **D2** Her files are stored, encrypted with the case key: the one exception to "file bytes never leave the browser" (invariant 14), so she doesn't have to keep them on her phone.
- **D3** Under 18: girls can be clients, but content showing anyone under 18 in a sexual or intimate way is never captured or stored; it goes to the police or the hotline (invariant 12).
- **D4** A web page can't call the police or send them a location. The button opens the dialer, and the phone may share her location during the call. The alert to ASTRA exists because ASTRA has a 24/7 duty line.
- **D5** Speed over detail: she never types a description or picks a platform. Links aren't sealed automatically; the caseworker checks them first.
- **D6** No decoy code for now.

**Done when:** a caseworker creates and cancels a code; she sends a file and a link in under a minute each; the file is sealed at once and the caseworker sees it with "✓ Matches the seal"; a link becomes a capture in one click; the danger button opens the dialer and the alert reaches staff screens; 5 wrong tries lock the code; nothing names her.

---

# M11 The sticker maker (her way in, disguised)

Status: done (2026-11-28). Replaces her access code from M10. Its secret switch (Midnight) and hidden help are replaced by M12.

**Goal:** a woman can send ASTRA evidence the moment she has it, **without contacting ASTRA first and without anything that looks like ASTRA**. To anyone checking her phone, she's using an ordinary sticker maker.

**What it does:**

1. **A real sticker maker** on the neutral address (where the safe page was), called "Vibe Stickers" for now. Anyone can add screenshots (several at once) or paste a link, pick a style, add a caption and download a sticker sized for WhatsApp, Viber and Telegram. The sticker is a "vibe sticker": a cute shape, face or word bubble in the **colours** of the picture, so it never shows anything from the screenshot.
2. **Used normally, it sends nothing.** Stickers are made in the browser. If he or anyone else tries it, nothing reaches ASTRA and nothing is stored.
3. **Her secret switch:** choosing the **Midnight** style turns on sending. What's already in her pack and everything she adds after is **sealed and sent to ASTRA** (screenshots after the under-18 question); links go to ASTRA to capture. On screen it still just makes stickers, and Midnight looks like any other style. A tiny ☾ on a sticker means it arrived.
4. **Her pack number instead of a code from ASTRA.** The app always shows a pack number, e.g. _7Q4K-92PD_, in normal use too, so Midnight looks no different. She can quote it when she contacts ASTRA, or type it in next time ("add to my pack") so everything lands together. The number can only **add** to the pack, never show what's in it.
5. **Help, hidden:** in the secret mode, "More styles" also holds the call button (it opens the dialer with 112 and alerts ASTRA's duty line, with her location if she allows it), her pack number, "add to an earlier pack", and the help from the old safe page, now with signs of grooming for teens (case 2).
6. **For ASTRA:** each new pack arrives as a new case marked "from the sticker page", with her screenshots and links in "From her", checked and sealed as in M10. When she gets in touch and gives her pack number, the caseworker finds her case at once.
7. **Leaving fast:** Esc twice, or "New pack", resets it to an empty sticker maker. Nothing is kept in the browser.

**Decisions:**

- **D1 Nothing is sent unless she switches it on.** Everyday use is local only. That keeps his photos (or a stranger's) away from ASTRA and leaves nothing to see in the browser.
- **D2 The sticker never shows the content.** Only the colours are used, so the screenshot never appears on her screen, in her downloads or in a chat.
- **D3 Her M10 access code is removed,** with her records view and downloads. She can send but never see, so if he forces her to open it, there's nothing about him to find (closes gap #18). The CLAUDE.md rules about her access change to match.
- **D4 Anyone can start a pack,** so ASTRA will get some junk. Limits (5 new packs a day per device, 30 sends a day per pack) and the under-18 question keep it manageable.
- **D5 The disguise is a separate layer.** What sits underneath (sealing, packs, help, alert) doesn't know it's a sticker maker, so a second disguise (for example a "Good morning" card maker for older women) can be added later.
- **D6 The safe page moves inside the secret mode.** The neutral address shows only the sticker maker.
- **D7 Four languages,** as everywhere, and the name of the sticker maker is neutral: no ASTRA, no Dëshmia.

**Done when:**

- Used normally, the sticker maker makes and downloads a sticker from a photo or a link, and the browser sends nothing.
- In the secret mode, a screenshot becomes a sticker and appears in ASTRA's staff app as a sealed file in a new case; a link appears there ready to capture.
- Typing the pack number next time adds to the same case; the number shows nothing.
- The emergency button opens the dialer and alerts staff screens.
- Esc twice resets everything; the browser keeps nothing.
- Typecheck and tests pass, in four languages.

---

# M12 The code word (replaces Midnight)

Status: approved (2026-11-28).

**Goal:** sending to ASTRA is **one thing she types**, not a hidden button she has to find. Only women who know the word can send; everyone else just makes stickers.

**What it does:**

1. **The code word is "lavender"** (also _livando_, _лаванда_, _lavanda_; capitals don't matter). ASTRA gives it to her together with the address.
2. **She adds her screenshots** (one or several) or pastes a link, like any user, types **lavender** as the caption and taps **Make sticker**.
3. **The help page opens at once.** First one tap: "Does any picture show anyone under 18 in a sexual or intimate way?" On **No**, everything in her pack is sealed and sent to ASTRA. On **Yes**, nothing is sent and she's pointed to the police and the hotline.
4. **The help page shows:** "Sent to ASTRA ✓" with her case number to tell them when she calls, a big **Call for help** button (112, and ASTRA gets an alert), **Send more** (anything she adds now goes straight to ASTRA without the word), and short advice for women who are controlled (case 1) and for teens pushed online (case 2).
5. **Esc twice or "Back to stickers"** returns to a plain sticker maker. Nothing is kept in the browser.
6. **A real sticker maker:** the photo itself becomes the sticker, cut into a shape (blob, circle, heart, star) with a white edge; each style is a filter with its own decorations. A link becomes a face sticker in its colours.

**Decisions:**

- **D1 Without the word, nothing is sent.** Normal use, his included, stays on the phone.
- **D2 The word, not a style, is the switch.** Midnight goes back to being a normal style; "More styles" holds only styles; the ☾ signs go away.
- **D3 The help page is clear, not disguised.** She opened it on purpose; Esc twice hides it.
- **D4 Everything else from M11 stays:** the pack number, cases "from the sticker page", Find case.
- **D5 The photo itself becomes the sticker** (replaces M11's D2, colours only), cut into a shape with the style as a filter, so the app is worth using and looks real if he tries it. Her screenshot is already in her gallery, and nothing is saved unless she downloads.

**Done when:**

- A sticker with any other caption sends nothing.
- With "lavender", the help page opens; after "No", her screenshots and links appear in ASTRA's staff app in a new case.
- Call for help opens the dialer and alerts staff screens.
- Esc twice returns to an empty sticker maker.
- Typecheck and tests pass, in four languages.

---

# Gaps for real users

Status: in progress (see the last column). Items marked _outside SPEC_ need the team to agree and SPEC to change first.

**Who uses what:** the women ASTRA helps use the sticker maker on the neutral address (M11). Police, courts and lawyers use only the verify page and the PDF. ASTRA caseworkers use the staff app and the capture extension.

| #   | Who            | Gap                                                                                     | Why it matters                                                                                                     | Recommendation                                                                                                                                                                                                                                                                                                                                        | When             | Status |
| --- | -------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------ |
| 1   | Everyone       | The app runs only on a developer's laptop                                               | Nobody at ASTRA can reach it                                                                                       | Deploy as SPEC §20 says: one server, real domains with HTTPS, the neutral domain for the safe page, ASTRA's real signing key                                                                                                                                                                                                                          | Before real use  | Open   |
| 2   | Caseworkers    | New staff accounts need a command on the server                                         | ASTRA has several staff and they change; nobody there runs commands                                                | **Built:** two roles, admin and caseworker. The first admin is created at start from `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env` and must change the password at first sign-in. Admins create one-time invite links (24 h) with a role; the new colleague sets their own password. No public registration. _Outside SPEC_: SPEC still to be updated | Before real use  | Done   |
| 3   | Caseworkers    | No way to change a password, or to block someone who left                               | A former employee could still open victims' cases                                                                  | **Built:** "Change password" in the account menu (signs out other sessions); admins deactivate a colleague on the Staff page, which ends their sessions. The last admin can't be deactivated. A forgotten password is solved by a new invite                                                                                                          | Before real use  | Done   |
| 4   | Caseworkers    | The extension must be built from the code                                               | Staff can't get it                                                                                                 | **Built:** staff install TLSNotary's own Chrome Web Store extension (same version as our verifier) once, in a Chrome profile "ASTRA capture". The Capture page shows the three steps and the link. The build script and launcher are gone                                                                                                             | Before the pitch | Done   |
| 5   | Caseworkers    | Normal Chrome won't load an extension from a launcher                                   | The launcher needed Chromium                                                                                       | Solved by #4: the Web Store extension works in normal Chrome. If TLSNotary's store version moves ahead of ours, update our copy of TLSNotary                                                                                                                                                                                                          | With #4          | Done   |
| 6   | Caseworkers    | No written rule on which X account captures                                             | Using the client's own account can alert the abuser                                                                | ASTRA uses its own X account, logged in only inside the throwaway capture browser. The Capture page now says to sign in to X only in the "ASTRA capture" profile; still to agree which account and put it in the guide (#7)                                                                                                                           | Before real use  | Open   |
| 7   | Caseworkers    | No step-by-step guide                                                                   | Staff aren't technical                                                                                             | **Built:** a Guide page in the account menu, in all four languages: before you start (the extension), open a case, capture X, Telegram and a file, after sealing, giving it to the police or a court, staying safe at the screen. Text only, no videos. "What she sends" is left out until #18 is decided                                             | Before real use  | Done   |
| 8   | Caseworkers    | If X changes its site, X captures stop with a vague error                               | Staff don't know it's not their fault                                                                              | A clear message ("X changed something, tell your tech contact") and a short fix note for the developer (`x-post-notes.md` already explains the fix)                                                                                                                                                                                                   | Before real use  | Open   |
| 9   | Clients        | A client can't withdraw and have her data removed                                       | Privacy law (GDPR) and trust                                                                                       | **Close case**, _outside SPEC_: deletes the stored content and keys of that case, keeps only the seal numbers so the register has no gaps. Needs a lawyer's view on how long ASTRA must keep evidence                                                                                                                                                 | Before real use  | Open   |
| 10  | ASTRA          | No backups                                                                              | A broken server loses every case for good                                                                          | A daily encrypted backup of the database to a second place; the master key and signing key kept offline by two people                                                                                                                                                                                                                                 | Before real use  | Open   |
| 11  | Police, courts | One PDF per seal, not per case                                                          | A case with 20 posts means 20 files                                                                                | Case dossier PDF (PROPOSAL P3)                                                                                                                                                                                                                                                                                                                        | After the pitch  | Open   |
| 12  | Police, courts | FreeTSA timestamps carry no legal presumption                                           | A defence lawyer can question the time                                                                             | Qualified timestamp service (PROPOSAL P2)                                                                                                                                                                                                                                                                                                             | Before real use  | Open   |
| 13  | Police, courts | For Telegram posts, "what this proves" uses the X wording                               | Slightly inaccurate in court                                                                                       | A Telegram version of the text, like client files have                                                                                                                                                                                                                                                                                                | Small, any time  | Open   |
| 14  | Victims        | The safe page shows "to be confirmed" phone numbers                                     | She can't call anyone                                                                                              | Verified numbers per country and ASTRA's contact text (SPEC §23). The danger button (M10) uses the same numbers and falls back to 112                                                                                                                                                                                                                 | Before the pitch | Open   |
| 15  | Everyone       | Macedonian, BCMS and Albanian are machine-checked only                                  | A wrong word misleads a victim or a court                                                                          | Native-speaker review, first the safe page and the proves text (SPEC §23)                                                                                                                                                                                                                                                                             | Before real use  | Open   |
| 16  | Caseworkers    | The design looked dated and the header was crowded                                      | Staff use it every day; it should feel trustworthy                                                                 | **Built:** language and account menus in the header (no flags), one Sign out button that also hides the case, ruled record rows, cleaner forms and tables on every page, the verify page translated                                                                                                                                                   | Before the pitch | Done   |
| 17  | Victims        | The safe page loads the Cyrillic font only when she switches to Macedonian              | Strictly breaks "sends nothing after load" (the request goes only to our own server and carries nothing about her) | Load all font files up front on the safe page                                                                                                                                                                                                                                                                                                         | Small, any time  | Open   |
| 18  | Victims        | Her access code (M10) can be found or forced, and today it opens the evidence about him | If he gets in, he learns she's documenting him: the moment the risk rises most                                     | **Built (M11):** the code is gone. She sends through the sticker maker's secret mode to a pack that can only add, never show                                                                                                                                                                                                                          | Before the pitch | Done   |

**Recommended order:** for the pitch #14. Before ASTRA uses it for real: #1, #6, #7, #9, #10, then the rest.

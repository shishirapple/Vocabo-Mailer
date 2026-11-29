# Vocabo Mailer — Technical Handoff & Next-Feature Spec

> **মানুষের জন্য ছোট নোট (বাংলা):** এই ফাইলটা অন্য AI/ডেভেলপারকে দেওয়ার জন্য। এতে আছে:
> - এক্সটেনশন A থেকে Z কীভাবে কাজ করে
> - এখন পর্যন্ত কী কী আপডেট এসেছে
> - পরের ফিচার "Smart Edit" (ইমপোর্ট করা HTML ভিজুয়ালি এডিট) কীভাবে বানাতে হবে তার চূড়ান্ত পদ্ধতি
>
> কোডের সাথে (vocabo-mailer.zip) এই ফাইলটা দিলেই হবে। প্রযুক্তিগত শব্দ ঠিক রাখার জন্য বাকি অংশ ইংরেজিতে।

---

## 0. How to use this document

- **Sections 1–9** describe the extension as it exists today (version 2.3). Read them before touching code.
- **Section 10** is the changelog.
- **Section 11** is the backlog.
- **Section 12** is the specification of *Smart Edit — visual editing of any imported HTML email*. **It is implemented in 2.3** (see §12.14 for what was built and where it deliberately differs). Any change to Smart Edit must keep the guarantees in §12.2.

---

## 1. Product summary

**Vocabo Mailer** is a private Chrome extension (Manifest V3) built for **Vocabo**, an English-learning app for Bangla speakers. The team uses it to design HTML emails (often in Canva) and send them in bulk from their own accounts, one by one, with full status tracking. Recipients see the real design.

What it does:
- **Templates:** a visual drag-and-drop builder, a Custom HTML editor, HTML import, and a tool that fixes image links.
- **Campaigns:** recipients from CSV or saved lists, `{{variables}}`, A/B subject tests, scheduling, warm-up, frequency cap, UTM tags.
- **Sending:** through the Gmail API (the Chrome profile's Gmail) or SMTP accounts (cPanel/domain mail, Hostinger, Zoho paid, Brevo, Gmail App Password, custom) relayed by the team's own Cloudflare Worker.
- **Tracking:** opens, clicks, unsubscribes, bounces, replies, live status, and Insights per topic.
- **Team:** sync through the worker (Cloudflare D1), plus Telegram notifications.

Constraints that shaped every decision:
- **Free resources first.** Cloudflare Workers + D1 free tier, Gmail API, Brevo free plan (300/day), Cloudflare Pages for image hosting.
- **Volume:** about 200/day now, possibly 1–2k/day later (SMTP providers for that).
- **Users:** non-developers. The UI must be simple, tidy and professional.
  - UI strings are in **English**.
  - User-facing docs (`README.md`, `tracker/SETUP.md`) are in **Bangla**.

---

## 2. Hard rules for anyone changing the code

1. **Never overwrite or regenerate `manifest.json`'s `key` or `oauth2.client_id`.**
   - The `key` pins the extension ID to `ipallmgiefpjpomdbkcikanfgfbmadmi`, which is registered in Google Cloud OAuth.
   - The shipped manifest has a placeholder client_id. The user keeps their own manifest.
   - If you must add a permission, tell the user exactly which line to add.
2. **No build step.** The code is plain ES modules loaded directly by Chrome. Don't add bundlers, TypeScript, or npm runtime dependencies. Vendor small libraries only if unavoidable (MIT/ISC) and keep them under `lib/vendor/`.
3. **MV3 rules.**
   - The service worker is `background.js` (`type: module`). It can be killed at any time, so all state lives in `chrome.storage.local`.
   - Long work is driven by `chrome.alarms`.
   - Extension-page CSP forbids inline scripts. That includes iframes using `srcdoc`, which inherit the page CSP.
4. **Keep the view contract** (§7) and the `ui/kit.js` helpers. Don't introduce a framework.
5. **Don't break sending.** Campaigns copy `template.html` at creation time. Any new editor must output a complete, standalone, email-safe HTML string in `template.html`.
6. **Secrets.**
   - The worker SECRET and SMTP passwords are never written to synced docs, logs or exports. SMTP passwords are stored AES-GCM-encrypted in D1, never in the extension.
   - Changing the worker SECRET makes stored SMTP passwords unreadable. Warn the user before generating a new one.
7. **Keep version `1.0.0` in the manifest** unless told otherwise. The user reloads the unpacked extension with ↻; they should never "Remove" it, because that wipes `chrome.storage.local`.
8. **Every change ships with tests** (§9). All existing tests must pass.

---

## 3. Architecture

```
┌──────────────────────────── Chrome extension ─────────────────────────────┐
│                                                                            │
│  dashboard.html + app.js (router, sidebar, topbar)                         │
│     └─ views/*.js  (one module per page, "view contract")                  │
│     └─ builder-ui.js (visual builder, Shadow-DOM canvas)                   │
│     └─ ui/kit.js, ui/shared.js, ui/icons.js, ui/state.js                   │
│                │   reads/writes                                            │
│                ▼                                                           │
│        chrome.storage.local  ◄──── storage.onChanged → live re-render      │
│                ▲                                                           │
│                │   reads/writes, runtime.sendMessage({type})               │
│  background.js (service worker)                                            │
│     ├─ queue runner (alarm "runner", every 30 s, 25 s work window)         │
│     ├─ notices (alarm 15 min): bounces, unsubscribe replies, replies       │
│     ├─ stats (alarm 10 min): pull opens/clicks/unsubs, low-open auto-pause │
│     └─ sync (alarm 2 min): push/pull docs to the worker                    │
│                │                                    │                      │
└────────────────┼────────────────────────────────────┼──────────────────────┘
                 ▼                                    ▼
      Gmail API (OAuth via                 Cloudflare Worker (tracker/worker.js, v3)
      chrome.identity)                       + D1 database (free tier)
      send / drafts / read                   ├─ /o  open pixel   /c click redirect
      (bounces, replies)                     ├─ /u  unsubscribe page + one-click POST
                                             ├─ /i  hosted images
                                             ├─ /sync/*  team sync    /notify  Telegram
                                             └─ /smtp/*  SMTP relay (cloudflare:sockets)
                                                     │
                                                     ▼
                                     SMTP servers (cPanel, Hostinger, Brevo, Gmail App Pw…)

Image hosting for Canva emails: the team's GitHub repo → Cloudflare Pages
(https://email-template-assets.pages.dev/), folders images/ and icons/. Old files are never deleted.
```

---

## 4. File map

| Path | Responsibility |
|---|---|
| `manifest.json` | MV3 manifest. Permissions: identity, storage, unlimitedStorage, alarms, notifications. Hosts: gmail.googleapis.com, oauth2.googleapis.com. **Do not overwrite** (see §2). |
| `dashboard.html` | App shell: sidebar (`#nav`, `#quota`, `#account`), `#topbar`, `#content`, `#toasts`, `#modal-root`. |
| `app.js` | Router (`VIEWS`, `NAV`, `NAV_OF`), topbar/breadcrumbs, live re-render on storage changes (`watch`), Ctrl+S → `onSave`, 1 s `tick`, Gmail connect. |
| `background.js` | Service worker. Message handlers: `campaign:start/pause/resume/cancel/retryFailed/delete`, `notices:check`, `stats:refresh`, `sync:now`, `settings:changed`, `notify:test`. Runner: `runTick`, `pickCampaign`, `sendNext`, `prepareAb`, `decideAbWinner`, `checkNotices`, `syncStats`, `lowOpenCheck`, `syncNow`, `notify`, `telegram`. |
| `builder-ui.js` | `class Builder(root, design, {onChange, uploadImage, previewVars})`: palette, Shadow-DOM canvas, properties panel, inline double-click editing, drag-and-drop, undo/redo (80 snapshots), dark preview, conditions, image upload. API: `getDesign()`. |
| `lib/builder.js` | Pure (no DOM) builder model: `BLOCKS` catalogue (logo, heading, text, button, image, banner, offer, columns, callout, divider, spacer, footer, coupon, html), `COMMON_FIELDS`, `SETTINGS_FIELDS`, `newBlock`, `fmt` (mini-markdown), `renderBlock(b, settings)`, `renderEmail(design, title)`, `LAYOUTS` (winback, weekly, announcement, blank), `designFromLayout`, `designWarnings`, conditional markers `<!--vm-if:key:op:val-->…<!--vm-endif-->`. |
| `lib/assets.js` | Pure image-link tools: `findImageRefs` (exact offsets of every image reference, grouped into rows), `applyReplacements` (row-locked replace by offsets), `fixCanvaTags`, `leftovers`, `urlProblem`, `resolveLocal`, `defaultUrl`, `DEFAULT_ASSET_BASE`. |
| `lib/util.js` | `renderTemplate` (`{{var}}`, `{{var|fallback}}`, case-insensitive, applies conditionals for HTML), `findVariables`, `withPreheader`, `escapeHtml`, `isEmail`, `applyConditionals`, `addUtm`, `warmupLimit`, `effectiveDailyLimit`, `todayKey`, `nextLocalMidnight`, `slugify`, `unsubscribeUrl`, `formatDuration`. **Time always via `new Date(Date.now())`** (tests use a virtual clock). |
| `lib/mime.js` | `buildMessage({fromName, fromEmail, to, replyTo, subject, html, text, listUnsubscribe, listUnsubscribePost, smtp})`: UTF-8 multipart/alternative, RFC 2047 headers, List-Unsubscribe (+Post one-click). With `smtp: true` it adds Date and Message-ID. Also `toBase64Url`, `encodeHeader`, `formatAddress`. |
| `lib/gmail.js` | Gmail API wrapper: `connect`, `getProfile`, `sendRaw`, `createDraft`, `listMessages`, `getMetadata`, `disconnect`. Errors are `GmailError` with a `kind` and `retryable`. |
| `lib/store.js` | `chrome.storage.local` wrapper and data model (§5). |
| `lib/cloud.js` | Worker client: `health`, `fetchStats`, `pushDocs`, `pullDocs`, `notify`, `uploadImage`, `smtpSave`, `smtpDelete`. `smtpTest` and `smtpSend` never throw; they return `{ok, kind, error}`. |
| `lib/tracking.js` | `sign` (HMAC-SHA256, first 16 hex chars), `addTracking` (signed click URLs `/c/<cid>/<rid>/<sig>?u=` and pixel `/o/<cid>/<rid>/<sig>.gif`), `unsubLink` (`/u/<cid>/<rid>/<sig>`), `summarize`. |
| `lib/checks.js` | Pre-send checks: local/base64 images, size > 102 KB (Gmail clipping), spam words, missing unsubscribe, etc. |
| `lib/csv.js` | `parseCsv`, `parseRecipients`, `toCsv`. |
| `lib/providers.js` | SMTP presets: cpanel (`mail.<domain>`:465 SSL), hostinger (smtp.hostinger.com:465), zoho (smtppro.zoho.com:465, paid only), brevo (smtp-relay.brevo.com:587 STARTTLS, 300/day), gmail (smtp.gmail.com:465, App Password), custom. Also `presetHost`. |
| `ui/kit.js` | `$`, `$$`, `esc`, `icon`, `toast`, `openModal`, `confirmModal`, `promptModal`, `menu`, `badge`, `scoreRing`, `checksHtml`, `progress`, `meter`, `sw` (switch), `pickFiles`, `pickFolder`, `readDropped`, `download`, `setupDropzone`, `compressImage`, `debounce`, `withBusy`, `send` (runtime message), `timeAgo`, `shortTime`, `duration`, `slug`, `empty`. |
| `ui/shared.js` | `htmlToText`, `requireAccount`, `defaultAccount`, `composeRaw`, `sendRawVia`, `sendTestEmails`, `openGmailDraft`, `accountOptions`, `engagement`, `inboxSignal`. |
| `ui/icons.js` | Lucide-style SVG paths, used as `icon('name', 'sm')`. |
| `ui/state.js` | Shared `state` (settings, account, view, params, dirty, ui) and the `nav` facade. |
| `views/home.js` | Overview. |
| `views/templates.js` | Template grid, layout chooser, import (folder or HTML) → routes to `images.js` when images are not online. |
| `views/editor.js` | Template editor: Visual builder / Custom HTML modes, preview (desktop/mobile/dark), checks, test send ("From account"), Gmail draft, spam test (mail-tester), version history, **Fix images** button and local-image alert. |
| `views/images.js` | **Fix image links** (v2.2), see §6.2. |
| `smart-ui.js` | **Smart Edit** (v2.3): `class SmartEditor(root, smart, {onChange, uploadImage, assetBase})` — iframe canvas, overlay (selection boxes, section toolbar, edge "+" inserter, drop line, inline text toolbar), element panels, native block panel, theme panel, Smart Convert, undo/redo. API: `getModel()`, `getHtml()`, `destroy()`. |
| `lib/smart/*.js` | Smart Edit engine. `html.js` tokenizer + tree with offsets; `segment.js` container/section detection, nested groups, balance check, `importSmart`, `locate`, `eachSection`; `assemble.js` model → HTML, `ensureBlockCss`; `style.js` inline-style string editing (never CSSOM), colours, contrast; `vml.js` Outlook button/MSO mirroring; `theme.js` colour/font extract + replace; `detect.js` click → element type, `convertible`. |
| `ui/fields.js` | Property-panel fields shared by the Builder and Smart Edit (`fieldHtml`, `wireFields`, `pickImage`). |
| `views/campaigns.js` | Campaign list, duplicate. |
| `views/new-campaign.js` | New campaign: template, sender account, recipients, A/B, schedule, lists, frequency cap, UTM, preview, checks. |
| `views/campaign.js` | Campaign status: KPIs, A/B card, collapsible recipient list (email, status, time, next pending), segments, resend to non-openers. |
| `views/insights.js` | Live "Sending now" panel, heatmap, per-topic performance. |
| `views/audience.js` | Saved lists and suppression list. |
| `views/accounts.js` | Sending accounts: provider chooser, form (auto-fills host and user), Save & test, Test login, Send test, Make default, remove (blocked while a campaign uses the account). |
| `views/logs.js` | Activity log. |
| `views/settings.js` | Gmail, Sending & safety, **Image links (asset base URL)**, Cloud connection, Notifications, Deliverability, Backup. |
| `styles/app.css` | Design system: tokens (`--brand #06703f`, surfaces, radii, shadows), components, builder styles, `.fx-*` image-fixer styles. Fonts: Inter + Noto Sans Bengali (bundled). |
| `tracker/worker.js` | Cloudflare Worker v3 (§8). |
| `tracker/SETUP.md` | Bangla setup guide for the worker. |
| `README.md` | Bangla user guide. |

---

## 5. Data model (`chrome.storage.local`)

Every entity has its own key, so a save never rewrites everything.

| Key | Content |
|---|---|
| `settings` | `{fromName, replyTo, delaySec, jitter, dailyLimit, bounceAutoPause, lowOpenPause, freqCapDays, testEmails, assetBase, defaultAccountId, utm{enabled,source,medium}, warmup{enabled,startedAt}, telegram{enabled,botToken,chatId}, tracking{enabled,url,secret,opens,clicks,unsub,images,sync}}`. Read with `store.getSettings()` (deep-merged with defaults). |
| `account` | Gmail API account `{email, connectedAt}`. |
| `accounts` | SMTP accounts `[{id, type:'smtp', provider, label, fromEmail, fromName, host, port, secure:'ssl'|'starttls', user, dailyLimit, hourlyLimit, status, lastError, lastTestAt}]`. The password lives only in the worker. The virtual id `'gmail'` = the Gmail API account. |
| `acctUse:<id>` | Per-account usage `{date, day, hourKey, hour}`. |
| `daily` | Gmail daily counter `{date, count}`. |
| `tpl:<id>` | Template `{id, name, subject, preheader, html, text, mode:'visual'|'smart'|'code', design?, smart?, codeFromDesign?, createdAt, updatedAt}`. **`html` is always the final email.** `smart` is reused only while `assemble(smart) === html`; otherwise it is re-detected. |
| `tplv:<id>` | Last 15 versions `[{at, name, subject, preheader, html, design, mode}]`. |
| `camp:<id>` | Campaign: snapshot of subject/html/text, `fromName`, `fromEmail`, `accountId`, delay/jitter, `columns`, `recipients[{email, vars, status, attempts, sentAt, error, variant, messageId, threadId, replied…}]`, `status` (draft/scheduled/running/paused/completed/cancelled), `nextSendAt`, `ownerDevice`, `tracking`, `ab{…}`, `topic`, schedule, UTM. |
| `stats:<id>` | Pulled tracking stats `{fetchedAt, opens{rid:{first,n}}, clicks{rid:{first,n,urls}}, links{url:{n,people}}, unsubs{rid:{at}}}`. |
| `list:<id>` | Saved recipient list. |
| `suppression` | `{email: {reason, at}}`: unsubscribed, bounced, manual. |
| `logs` | Activity log entries. |
| `deviceId` | Generated once per installation (`dev_…`). |
| `syncDirty`, `syncTombstones`, `syncCursor`, `syncLast` | Team-sync bookkeeping. Synced prefixes: `tpl:`, `camp:`, `list:`. |
| `processedNotices` | Gmail message ids already handled (bounces/replies). |

---

## 6. How it works, A to Z

### 6.1 Templates

There are three ways to create a template:

1. **Visual builder** (`mode:'visual'`). Pick a layout, then drag blocks, edit properties, or double-click text to type directly.
   - The model is `design = {settings, blocks[]}`. `renderEmail` produces table-based, inline-styled HTML (600 px container, mobile media query, Bangla-safe font stack).
   - Blocks can carry conditions (`ifVar/ifOp/ifVal`). These render to `vm-if` comment markers, which `renderTemplate` resolves per recipient.
2. **Custom HTML** (`mode:'code'`). Paste or load HTML, with a live preview. Switching visual → code keeps `codeFromDesign`, so the editor can detect manual edits.
3. **Import.**
   - **Templates → Import HTML → Choose folder** (or drop the folder), or **Choose HTML file**.
   - If every image is already an https URL, the HTML is saved directly. Otherwise the **Fix image links** page opens (§6.2).

Every template gets pre-send checks, test sends (from any account), "Open as Gmail draft", a mail-tester spam test, and version history.

### 6.2 Fix image links (v2.2)

Canva exports reference local files (`images/3384cd….png`). The team uploads images to the GitHub repo behind Cloudflare Pages (`https://email-template-assets.pages.dev/`, folders `images/` and `icons/`). Online file names usually **differ** from the local names.

1. `findImageRefs(html)` finds every reference with its exact character offsets:
   - `img src`, `srcset`, `background=""`
   - `<link rel=preload as=image>`
   - VML `v:image` / `v:fill`
   - CSS `url()` in `style=""` and in `<style>`

   References to the same file are grouped into one **row**, even when written differently (`./`, `\`, `%20`, case, `?v=`). Rows are ordered as they appear in the email, labelled Top/Middle/Bottom, with the slot size from the HTML.
2. Table per row:
   - **Left:** the current path, plus a preview from the user's computer. The user chooses or drops the folder; `resolveLocal` maps the path to the file.
   - **Right:** the online URL box, pre-filled with `assetBase + <local folder>/`, plus a live preview of the online image with its natural size.
3. Validation:
   - Blocking: empty URL, URL ending in `/`, non-https, github.com/blob links.
   - Confirmation only: preview not loading, the same URL used in two rows.
4. **Replace & Preview.** `applyReplacements` writes each row's URL **only at that row's own offsets**. It then runs `fixCanvaTags`:
   - `{{ update_preferences }}` → `{{unsubscribe}}`
   - "View in browser" `{{ view_in_browser }}` link removed
   - `{{ unsubscribe }}` already works
5. Full preview → **Save template** (new template, or update of the editor's template plus a version). The original file on disk is never modified. **Download HTML** is available.

### 6.3 Campaigns

- **New campaign:** choose template, sender account (`accountId`: `'gmail'` or an SMTP account id), and recipients (CSV paste/upload or saved lists). CSV columns become variables. Then:
  - Optional A/B subject test: test %, wait hours, winner by opens or clicks.
  - Optional schedule.
  - Frequency cap: skip people emailed in the last N days.
  - UTM tags.
  - Preview and checks.
- **Start** saves `camp:<id>` and sends `campaign:start`. The UI navigates to the campaign status page.

### 6.4 Sending engine (`background.js`)

- **Runner.** The alarm `runner` fires every 30 s. `runTick` works for up to 25 s.
  - `pickCampaign` activates due scheduled campaigns, auto-resumes paused ones whose `resumeAt` passed, filters by `ownerDevice` (only the device that started a campaign sends it), and sorts by `nextSendAt`.
  - All campaign mutations go through `withLock` (a promise-chain mutex).
- **Limits.**
  - Gmail campaigns: global daily limit (`effectiveDailyLimit`, warm-up ramp 50→75→100→150→200→… up to `dailyLimit`). Hitting it pauses Gmail campaigns until local midnight.
  - SMTP campaigns: per-account daily/hourly limits via `smtpLimitHit` → pause with `resumeAt`.
- **`sendNext`.**
  - Skip suppressed addresses.
  - Mark the recipient `sending`.
  - Render subject/html with recipient vars, plus `{{unsubscribe}}` = signed https unsubscribe link (or a mailto fallback).
  - Add tracking (pixel + signed click URLs) and UTM.
  - Build MIME with List-Unsubscribe.
  - Send via `gmail.sendRaw` or `cloud.smtpSend`.
  - Record `messageId`/`threadId`, bump usage, then wait `delaySec` ± 30 % jitter.
- **Errors.**
  - Retryable errors (rate, network, 5xx): up to `MAX_ATTEMPTS = 3`, backoff `min(300 s, 15 s·2^attempts)`.
  - Auth/config errors pause the campaign and mark the SMTP account `status:'error'`.
  - Invalid recipient → `failed` with a human-readable reason.
- **A/B.** `prepareAb` sends both subjects to the test group, holds the rest (`held`), and `decideAbWinner` picks the winner after `waitHours`.
- **Auto-pause.** Bounce rate > 5 %, or open rate < 5 % after 2 h (needs tracking).
- **Notices** (every 15 min, Gmail account): mailer-daemon/X-Failed-Recipients bounces → suppression; "unsubscribe" replies → suppression; thread replies → `replied`.
- **Stats** (every 10 min): `cloud.fetchStats`, `lowOpenCheck`, unsubscribes → suppression.
- **Notifications:** Chrome notifications plus optional Telegram (via the worker).

### 6.5 Sync (team)

Dirty keys (`tpl:`/`camp:`/`list:`) and tombstones are pushed to `/sync/push`. Changes are pulled from `/sync/pull` using a server receive cursor (`rcv`). Docs applied from the remote don't re-mark themselves as dirty. Anyone with the same worker URL + secret shares data. Accounts are **not** synced.

---

## 7. UI system

### View contract
Each `views/*.js` exports `render(params, live)` returning:
```js
{ crumbs:[{label,to?}], title, sub, actions /*html*/, body /*html*/,
  mount(), onClick(e), onInput(e), onChange(e), onSave(), tick(), watch:['tpl:', 'camp:…'] }
```

How `app.js` uses it:
- It injects `title`, `actions` and `body`, then calls `mount()`, and delegates click/input/change on `.main`.
- When a storage key matching `watch` changes, it re-renders (debounced 300 ms, scroll kept).
- `state.dirty = true` triggers a "Leave without saving?" confirm on navigation.

### Design
- Tokens live in `styles/app.css`. Use existing components: `.card`, `.card-head`, `.btn` (primary/ghost/danger), `.seg`, `.badge`, `.chip`, `.alert`, `.collapse`, `.field`/`.label`/`.input`, `.table`, `.preview-frame`.
- The user explicitly dislikes ugly arrow/back buttons. Use breadcrumbs, a clean hierarchy and generous spacing.
- Modals go through `openModal`; menus through `menu(anchor, items)`.

---

## 8. Cloudflare Worker (`tracker/worker.js`, VERSION 3)

D1 tables: `events`, `docs` (with `rcv` cursor), `images` (base64), `accounts` (encrypted SMTP credentials).

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /o/<cid>/<rid>/<sig>.gif` | public (signed) | open pixel |
| `GET /c/<cid>/<rid>/<sig>?u=` | public (signed) | click log + redirect |
| `GET/POST /u/<cid>/<rid>/<sig>` | public (signed) | unsubscribe page / RFC 8058 one-click |
| `GET /i/<id>` | public | hosted image |
| `GET /health` | Bearer SECRET | `{version, features:[…,'smtp']}` |
| `GET /stats` | Bearer | events per campaign |
| `POST /sync/push`, `GET /sync/pull` | Bearer | team sync |
| `POST /img` | Bearer | upload image (builder) |
| `POST /notify` | Bearer | Telegram relay |
| `POST /smtp/save` / `test` / `send` / `delete` | Bearer | SMTP credentials (AES-GCM, key = SHA-256(`${SECRET}|vocabo-smtp-v1`)) and relay |

SMTP relay details:
- Uses `cloudflare:sockets`. Port 465 = implicit TLS; 587 = STARTTLS via `socket.startTls()`. Port 25 is blocked by Cloudflare.
- AUTH PLAIN/LOGIN, dot-stuffing, 25 s timeout.
- `classifySmtp` returns one of: auth, invalid_recipient, rate, rejected, network, config.

Researched facts:
- Cloudflare's own Email Service can't send to arbitrary recipients on the free plan.
- Zoho's Forever Free plan has no SMTP.

---

## 9. Tests

Tests live outside the extension folder (`tests/`).

| Command | What it covers |
|---|---|
| `node tests/unit.mjs` | util, mime, csv, checks, builder |
| `node tests/assets.mjs` | image-link parser/replacer, using the user's real Canva sample |
| `node tests/tracking.mjs` | signing and tracking rewrite |
| `node tests/runner.mjs`, `runner2.mjs`, `runner3.mjs` | Service-worker runner with a virtual clock, fake Gmail, fake worker; `runner3` = SMTP paths |
| `node --import ./tests/register.mjs tests/smtp.mjs` | Worker SMTP client against a fake `cloudflare:sockets` (module.register loader); D1 via a `node:sqlite` shim (`d1shim.mjs`) |
| `python3 tests/ui4.py` … `ui7.py`, `smoke.py` | Playwright (system Chrome) against `dashboard.html` served over HTTP, with a `chrome.*` stub (`stub2.js`) seeded with data. Takes screenshots. `ui6.py` = full Fix-image-links flow with routed fake pages.dev images. |

Rule: no page errors, all assertions green, and look at the screenshots.

---

## 10. Changelog

**1.0 — first version**
- Gmail API sending (exact HTML).
- Templates: paste/import HTML.
- One-by-one queue with per-recipient status and failure reasons.
- Test send, Gmail draft, pre-send checks, CSV recipients with `{{variables}}`.
- Daily limit, bounce detection, activity log.

**2.0 — big redesign** (everything suggested except Chrome Web Store publishing and conversion tracking, which were deliberately excluded)
- Professional UI/UX: sidebar groups, breadcrumbs, cards, live updates.
- Visual drag-and-drop builder with a Custom HTML tab, starter layouts, inline editing, undo/redo, dark preview, conditional blocks, image upload, version history.
- Campaigns:
  - Template preview, A/B subject test, scheduling, warm-up, frequency cap, UTM.
  - Saved lists and suppression list, segments, resend to non-openers.
  - After Start the UI goes to the status page, which has a collapsible recipient list (email | status | time | next pending).
- Insights: live "Sending now", heatmap, per-topic performance.
- Cloudflare Worker + D1: open/click tracking, unsubscribe page plus one-click header, image hosting, team sync, Telegram notifications.
- Reply detection, auto-pause on bounces or low opens, backup/restore, spam test via mail-tester.

**2.1 — Sending accounts**
- SMTP relay through the worker (v3) for cPanel/domain mail, Hostinger, Zoho (paid), Brevo, Gmail App Password and custom servers.
- Multiple accounts, chosen per campaign and per test send, with a default account.
- Encrypted credentials, per-account daily/hourly limits, account error states.
- Confirmed by the user: domain mail, multiple Gmails and Brevo all reach the inbox.

**2.3 — Smart Edit** (§12, implemented)
- Imported/code templates open in Smart Edit: click any text, image, button, link, box or section to edit it; double-click text to type with a formatting toolbar.
- Sections: move, duplicate, delete, background, hide on phones; Canva's big content block is split into its own rows (nested groups).
- Insert native blocks between sections (edge "+" or drag); new blocks `icons`, `columns2`, `columns3`, `imageText` (also in the visual builder).
- Theme panel: every colour and font in the email, replaced everywhere incl. Outlook VML; button contrast warnings.
- Smart Convert for icon rows, single images and single buttons; "Fix footer links" for Canva tags.
- Tests: `tests/smart.mjs` (G1 on a 15-email corpus + style/VML/theme units), `tests/ui8.py` (40 end-to-end checks on the Canva email), `tests/ui9.py` (open/edit/insert/save on every corpus email).

**2.2 — Fix image links**
- Folder/HTML import.
- Row-per-image table with local preview vs online preview, row-locked replacement.
- Canva footer-tag fixes.
- Settings → Image base URL (default `https://email-template-assets.pages.dev/`).
- Editor "Fix images" button and alert.

---

## 11. Backlog (not in scope unless asked)

- Gmail OAuth multi-account (today: one Gmail API account; other Gmails via App Password SMTP).
- Bounce/reply detection for SMTP accounts (IMAP or a Brevo webhook).
- Account rotation across senders.
- Syncing accounts to teammates.
- Automatic upload of images to GitHub.
- Hosted "view in browser" page.

---

## 12. NEXT FEATURE — Smart Edit: visual editing of any imported HTML email

### 12.1 Goal

After importing **any** HTML email (Canva first, but also Mailchimp, Stripo, Beefree, MJML output, Unlayer, hand-written), the user can redesign it visually, the way the builder works:

- Change **colours**: global theme and per element (buttons, backgrounds, text, icons' surroundings).
- Edit **text** inline, including links, bold/italic, size, colour and `{{variables}}`.
- Swap **images and icons**, change their links, size and alt text.
- Edit **buttons**: text, link, colours, roundness.
- **Rearrange** the email: move, duplicate and delete sections.
- **Add new things**: any builder block (heading, text, button, image, coupon, divider, spacer, custom HTML), **new layouts** (2/3-column rows) and **icon rows** (envelope, WhatsApp, Facebook, Instagram, …).
- Keep everything that already works: preview, checks, test send, versions, sending.

Non-goals: changing the column structure *inside* an imported section (e.g. turning 3 columns into 2). The user does that by inserting a native layout block and deleting the old section, or with Smart Convert (§12.10).

### 12.2 The decision and the guarantees

**Do not convert imported HTML wholesale into builder blocks.**

Real-world email HTML (Canva especially) is hundreds of nested tables plus Outlook-only code (`<!--[if mso]>…<![endif]-->`, VML `v:roundrect` buttons, `mso-*` styles). A full conversion loses spacing, fonts and Outlook rendering, and fails differently on every template.

**Instead, use the "Shell + Sections" model.** The imported email *becomes* a builder document whose blocks are either:
- **imported sections**: exact slices of the original HTML, edited in place, or
- **native blocks**: our existing builder blocks, inserted anywhere.

That is the compatibility layer with the builder: imported emails are converted *structurally* (into sections), not *semantically* (into blocks).

**Guarantees.** These are acceptance criteria; tests must prove them.

| # | Guarantee |
|---|---|
| G1 | **Byte-exact round trip.** Import → save with no edits produces exactly the original HTML. `shell.before + sections.join('') + shell.after === original`. Asserted at import time; on failure, fall back (G4). |
| G2 | **Locality.** Editing one section changes only that section's bytes. Untouched sections stay byte-identical. Theme operations are string-level replacements that touch only matching colour/font tokens. |
| G3 | **Outlook parity.** Every button/colour/link edit is mirrored into the VML/MSO code that represents the same element. |
| G4 | **Never lose content, never block.** Fallback ladder: (L1) sections detected → full Smart Edit; (L2) no container found → one section containing the whole body (element editing + theme still work; reordering just has one item); (L3) parse failure → open in Custom HTML with a banner. |
| G5 | **Email-safe output.** Inserted native blocks use the existing `renderBlock` (tables, inline styles). No editor attributes (`data-vm-*`, `contenteditable`, `spellcheck`) ever leak into saved HTML. |
| G6 | **Sending untouched.** `template.html` is always the fully assembled email. `background.js` needs no change. |

### 12.3 Data model

Extend templates:
```js
tpl = {
  …existing fields,
  mode: 'visual' | 'smart' | 'code',        // 'smart' is new
  html: '<!DOCTYPE …>…',                    // ALWAYS the assembled email (G6)
  smart: {
    v: 1,
    shell: { before: '…up to first section…', after: '…after last section…' },
    container: { tag: 'table' | 'div', width: 600, rowTag: 'tr' | 'div' },
    settings: { font, accent, linkColor, width, contentBg },  // derived at import, used for native blocks
    sections: [
      { id, kind: 'imported', html: '<tr>…</tr>', label: 'Image' | 'Text' | 'Button' | 'Icons' | 'Footer' | 'Section', dirty: false },
      { id, kind: 'block', block: { id, type: 'button', …props } },   // native builder block
    ],
  },
}
```
- `assemble(smart)` = `shell.before + sections.map(renderSection).join('') + shell.after`.
- `renderSection(native)` wraps `renderBlock(block, smart.settings)` in the container's row markup (§12.7).
- Versions (`tplv:`) also store `smart`.
- Templates imported before this feature (`mode:'code'`) open in Smart Edit by running the importer on `html` on demand. Nothing is migrated in storage until the user saves.

### 12.4 Import pipeline (`lib/smart/`)

Everything in `lib/smart/` is **pure JS (no DOM)** so it is testable in Node, except where marked "DOM".

**1. Tokenizer (`tokenize.js`).** Produces a linear token stream with offsets:
- `comment`: `<!--…-->`. Conditional comments `<!--[if mso]>…<![endif]-->` are **opaque single tokens**. Downlevel-revealed pairs `<!--[if !mso]><!-->` … `<!--<![endif]-->` are two comment tokens, and the markup between them is tokenized normally.
- `open` / `close` / `selfclose` tags, with name, attributes (and attribute value offsets), and start/end offsets.
- `text`, `doctype`, plus raw-text elements `<style>` and `<script>` whose content is not tokenized.

**2. Tree (`tree.js`).** Builds a light element tree from tokens with HTML implied-end rules:
- `td`/`th`/`tr`/`p`/`li` auto-close; a missing `tbody` is handled.
- Unclosed elements close at the parent's end; stray closes are ignored.
- Each node keeps `start`, `openEnd`, `closeStart`, `end` offsets into the original string.

**3. Find the content container (`segment.js`).**
- Candidates: `table` or `div` inside `body` whose `width` attribute, or style `width`/`max-width` in px, is between 320 and 800.
- Score each candidate by the visible text length + image count inside it. Choose the highest score; on a tie, choose the **outermost**.
- If there is no candidate: take the deepest element that contains ≥ 90 % of the body's text and has ≥ 2 element children.

**4. Find the section level.**
- For a table container: rows = direct-child `tr`s (through `tbody`/`thead`).
- For a div container: direct-child block elements.
- If there is exactly 1 row whose single cell contains exactly one element (ignoring whitespace/comments) that is a table/div → descend into it and repeat (max 8 levels).
- Stop when ≥ 2 rows exist.

**5. Slice.**
- Section `i` = `original.slice(row_i.start, row_i.end)`.
- Whitespace and comments **between** rows are prepended to the following section (and trailing ones appended to the last), so that G1 holds.
- `shell.before` = everything before the first section; `shell.after` = everything after the last.

**6. Balance check.**
- Each section must have balanced conditional comments (count `<!--[if` vs `<![endif]-->`, including split downlevel-revealed pairs) and balanced `table/tr/td/div` tags.
- An unbalanced section merges with the next one until balanced. If the end is reached while still unbalanced → L2.

**7. Assert G1.** If it fails → L2. If L2 fails → L3.

**8. Metadata.**
- `label` is guessed from content:
  - only an `img` → Image
  - a button (§12.6) → Button
  - ≥ 2 small linked images → Icons
  - contains "unsubscribe" or © → Footer
  - mostly text → Text
  - otherwise → Section
- `container` describes the row tag and width.
- `settings` (for native blocks) are derived from the document:
  - most frequent `font-family`
  - most frequent button background (`accent`)
  - most frequent link colour
  - container width
  - container background

**9. Canvas sanitising (DOM, `smart-ui.js`, canvas copy only — never saved).**
- Remove `<script>`, `on*` attributes and `javascript:` URLs.
- Keep `<style>`, conditional comments and everything else.

### 12.5 The canvas (`smart-ui.js`, class `SmartEditor`)

**API**, mirroring `Builder`:
```js
new SmartEditor(root, smart, { onChange, uploadImage, assetBase, previewVars })
.getModel()   // → smart (deep clone)
.getHtml()    // → assemble(smart)
.destroy()
```

**Layout:** the same three-panel shell as the builder (reuse `.bld-*` styles):
- Left: palette of native blocks, plus a "Theme" tab.
- Centre: canvas.
- Right: properties of the selected element or section.
- Toolbar: Undo, Redo, Desktop/Mobile, Dark.

**Rendering:**
- Use an `<iframe>` (not Shadow DOM), because imported emails need their own `<head>` styles, media queries and `body` styles.
- Set `srcdoc` = sanitized assembled HTML. Use **no `sandbox` attribute** (scripts are already stripped, and the extension CSP blocks inline scripts anyway). The parent page scripts into `iframe.contentDocument`; it is same-origin.
- Inject one editor `<style>` (outlines, hover, selection, toolbars) into the iframe head. It is canvas-only.
- Before rendering, the first element tag of each section gets `data-vm-sec="<id>"` (canvas copy only).
- After load, editable elements inside each section are tagged `data-vm-el="<n>"` by the detector (§12.6).

**Interaction:**
- Hover outlines the element. Click selects it and opens its properties panel. Double-click on text enters inline editing.
- Click on a section's empty area (or the breadcrumb chip "Section › Cell › Button") selects the section.
- The section toolbar floats at the top-right of the selected section: ↑ ↓ Duplicate Delete Background.
- A **"+" inserter** appears between sections on hover (and at the start and end). It opens the block palette, plus "Layouts" and "Icons".
- Dragging a palette tile onto the canvas shows a drop line between sections.
- Sections can also be dragged by their toolbar handle to reorder.
- Keyboard: Delete, Ctrl+D (duplicate), Ctrl+Z / Ctrl+Shift+Z, Esc (deselect), ↑/↓ (move section with Alt).
- Re-render strategy: structural changes (move, insert, delete, theme) re-render the iframe and restore scroll and selection. Inline text edits mutate the live DOM and commit on blur.

**Committing an element edit (DOM → model):**
1. Take the section root element in the iframe (`[data-vm-sec=id]`).
2. Clone it; strip `data-vm-*`, `contenteditable`, `spellcheck` and editor classes.
3. `section.html = section.prefix + clone.outerHTML + section.suffix`, where prefix/suffix are the inter-row whitespace and comments kept from the original slice.
4. Set `dirty = true`.

Only dirty sections are ever re-serialized (G2). Browser serialization quirks (an added `tbody`, quoting) are acceptable inside an edited section.

### 12.6 Element detection and editors (`lib/smart/detect.js` + panels in `smart-ui.js`)

Detection runs on the canvas DOM per section, in priority order:

| Type | Detected when | Properties panel / actions |
|---|---|---|
| **Button** | An `<a>` with ≤ 60 chars of text, AND (the `<a>` or its nearest `td`/`table` within 2 levels has a non-transparent background via `bgcolor` or `background(-color)`) AND padding or `display:block/inline-block`; OR an `<a>` whose class matches `/btn\|button/`; OR an `<a>` paired with a `v:roundrect` (same href) in a conditional comment within the nearest 3 ancestor cells. | Text, Link (URL with `{{var}}` allowed), Button colour, Text colour, Roundness (px), Full width (toggle), Align. |
| **Image** | `<img>` (including inside `<a>`). | Image URL (pre-filled `assetBase`, with live preview, same component as Fix image links), Upload (if worker images are on), Alt, Width px, Link (wrap/unwrap `<a>`), Align. |
| **Link** | Any other `<a>`. | URL, Text, Colour, Underline. |
| **Text** | The nearest block-level element (`td`, `p`, `h1–h6`, `div`, `li`) whose children are only text/inline nodes (`span`, `b`, `strong`, `i`, `em`, `u`, `a`, `br`, `font`, `sup`, `sub`). | Inline editing with a floating toolbar: Bold, Italic, Underline, Link, Text colour, Size, Clear formatting, Insert variable `{{name}}`. Paste as plain text. Enter = `<br>`. |
| **Cell/Box** | A `td`/`div` with its own background or border (e.g. an offer box). | Background colour, Border colour, Radius, Padding. |
| **Section** | The section root. | Background colour (applies to the root's `bgcolor`/`background-color`, or its first full-width table/td), Padding top/bottom, Hide on mobile (adds a class plus a media query in a shell `<style>`), Duplicate/Delete/Move. |

**Outlook mirroring rules (G3, `lib/smart/vml.js`)** for a button `<a>` with an associated VML comment node:
- **Link** → `<a href>` **and** VML `href="…"`.
- **Button colour:**
  - the cell's `bgcolor` attribute and `style background-color`/`background`
  - the `<a>`'s own background, if set
  - VML `fillcolor="…"`
  - VML stroke `color`/`strokecolor` — only when it equals the old fill
- **Text colour:**
  - the `<a>` and inner `<span>` `color`
  - `mso-style-textfill-fill-color`
  - VML `<center style="color:…">`
- **Text** → the inner text of the `<a>`/`<span>` **and** VML `<center>…</center>`.
- **Roundness** → `border-radius` on the cell/`<a>`, plus VML `arcsize = round(radius / heightPx * 100)%` (height read from the VML style `height:41px`).
- Images: MSO wrapper `width="N" style="width:Npx"` in the adjacent conditional comment of the same cell.

All VML edits are regex replacements on the comment node's `data`. Never re-parse VML as HTML.

**Image width:** set the `width` attribute and inline `width:Npx`, keep `max-width:100%;height:auto`, and apply the MSO wrapper rule above.

**Delete element:** allowed for images, buttons, links, text blocks and cells inside a multi-cell row:
- It removes the element.
- If its table cell becomes empty, it hides the cell content but keeps the cell, so column widths stay stable.

### 12.7 Native blocks inside imported emails

- Insert = create `{ kind:'block', block: newBlock(type) }` at the chosen index.
- **Row wrapper** by container type:
  - `rowTag 'tr'` → `<tr><td style="padding:0;vertical-align:top;">${renderBlock(b, smart.settings)}</td></tr>`
  - `rowTag 'div'` → `<div>${…}</div>`
- `smart.settings` supplies `font`, `accent`, `linkColor` and `width`, so new blocks match the imported design. These are editable in the Theme tab ("Style for new blocks").
- Selecting a native block opens the **same properties panel the builder uses** (`BLOCKS[type].fields` + `COMMON_FIELDS`). Reuse that code from `builder-ui.js`: extract the field-rendering into a shared helper instead of duplicating it.

**New blocks to add to `lib/builder.js`** (available in both builders):
1. **`icons`** (group "Social"): a row of linked icons.
   - Props: `items: [{src, href, alt}]`, `size` (px, default 28), `gap` (default 16), `align`, `bg`, padding.
   - **Presets** button adds the team's icons from `settings.assetBase`:
     - `icons/envelope-icon.png` (mailto), `icons/whatsapp-icon.png` (`https://wa.me/`), `icons/facebook-icon.png`, plus Instagram, LinkedIn and YouTube slots.
     - These follow the user's repo naming; the URL stays editable.
   - Rendered as a centered table with one `td` per icon; mobile-safe.
2. **`columns2` / `columns3`** (group "Layout"): generic columns.
   - Each column has image (optional), heading, text and button (optional), plus column background and radius.
   - Stacks on mobile using the existing `.col` media-query class.
   - The existing `columns` block stays as "2 cards".
3. **`imageText`** (group "Layout"): image left/right with a heading, text and button. Stacks on mobile.

### 12.8 Theme panel (`lib/smart/theme.js`, pure)

**Colours:**
- **Extraction.** Scan the full document string: shell + all imported sections + native block props. Look in:
  - every `style="…"` declaration and `<style>` blocks
  - attributes `bgcolor`, `color`, `fillcolor`, `strokecolor`, `<font color>`
  - **inside conditional comments** (VML)
- **Formats:** `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, and the named colours white/black/red/… (a mapping table).
- **Normalisation:** key = lowercase `#rrggbb` (alpha kept per occurrence).
- **Swatches:** sorted by usage count. Each shows a role hint (Background / Text / Button / Border, from the property) and a usage count. Hovering a swatch highlights the elements that use it in the canvas.
- **Replacement:** choosing a new colour for a swatch replaces **every occurrence** of that key, in any format, case-insensitive, at token boundaries. The original notation is kept: `#abc` → full `#rrggbb`, `rgba(...,a)` keeps `a`. Native block props with that value are updated too. The canvas previews live; changes commit on picker close, with one undo step.
- **Contrast warnings** (WCAG < 4.5:1) for button text vs button background, and body text vs its section background, after a theme change.

**Fonts:**
- Extract `font-family` stacks with usage counts and replace a stack everywhere.
- Offer presets: Bangla-safe `'Noto Sans Bengali','Hind Siliguri',Arial,Helvetica,sans-serif`, Arial, Georgia, Trebuchet.

**Implementation note:** theme operations run on **raw strings** (sections + shell). Because they don't re-serialize the DOM, they preserve G2 (they touch only the colour/font tokens). Mark sections whose string changed as dirty.

**Presets:** "Save as theme" and "Apply theme" store a small `{colors map, font}` in `settings.themes[]`, for reuse across imported templates.

### 12.9 Editor integration (`views/editor.js`)

- Mode switch becomes: **Visual builder** | **Smart edit** | **Custom HTML**.
  - Native builder templates (`design` present) use *Visual builder*.
  - Imported/code templates show *Smart edit* as the visual option. It is the default after import and after Fix image links.
- **Smart → Code:** the textarea shows `assemble(smart)`.
- **Code → Smart:** if the HTML changed, re-import (new sections). Warn that undo history resets.
- **Fix images** is also reachable from Smart edit (toolbar button). After Fix image links saves, re-import into `smart`.
- **Save:**
  - `html = assemble(smart)`; `mode = 'smart'`; store `smart`; `addVersion`.
  - Checks, preview, test send and Gmail draft all use `html`, unchanged.
- **Undo/redo:** snapshots of `smart` (JSON), 80 deep. Typing is debounced into one step (same pattern as `Builder.snapshotDebounced`).
- **Templates list:** a chip shows "Smart" for `mode:'smart'`.

### 12.10 Smart Convert (optional per section, last milestone)

For sections that match a known pattern, offer **"Convert to editable block"** in the section toolbar:
- Icons row → `icons` block (extract `src`/`href`/`alt`).
- Single image (optionally linked) → `image` block.
- Single button → `button` block (text, href, colours, radius).
- Heading-only / paragraph-only section → `heading` / `text` block (keeping colour, size, alignment).

Flow:
1. Show a before/after preview in a modal.
2. Apply = replace the imported section with the native block (one undo step).
3. Never auto-convert.
4. Never offer it for unrecognised sections.

### 12.11 Files to add or change

```
lib/smart/tokenize.js     tokenizer with offsets (pure)
lib/smart/tree.js         element tree with implied-end rules (pure)
lib/smart/segment.js      container + section detection, slicing, balance, G1 assert, fallbacks (pure)
lib/smart/assemble.js     assemble(smart), renderSection(), row wrappers (pure)
lib/smart/theme.js        colour/font extraction & replacement, contrast (pure)
lib/smart/vml.js          VML/MSO mirroring helpers (pure, string-based)
lib/smart/detect.js       element classification on a DOM section (DOM)
lib/smart/convert.js      Smart Convert pattern matchers (DOM)
smart-ui.js               class SmartEditor (canvas, panels, inserter, toolbar, theme tab)
lib/builder.js            + icons, columns2, columns3, imageText blocks
builder-ui.js             extract shared properties-panel renderer for reuse
views/editor.js           3-mode switch, save/load smart, re-import rules
views/templates.js        "Smart" chip; import → editor opens in Smart edit
views/images.js           after save → re-import into smart when coming from Smart edit
styles/app.css            .smart-* styles (reuse .bld-* where possible)
README.md (Bangla)        user guide section "Smart edit"
```

### 12.12 Milestones and acceptance criteria

| M | Scope | Done when |
|---|---|---|
| **M1** | tokenizer, tree, segmenter, assemble, data model; read-only canvas with section outlines; section toolbar (move/duplicate/delete); save | G1 passes on the whole corpus (§12.13). ≥ 2 sections detected on ≥ 85 % of the corpus. Reorder/delete/duplicate survive save → reload → send test. No `data-vm-*` in saved HTML. |
| **M2** | element detection; Text, Link, Image, Button (with VML mirroring), Cell, Section panels; delete element; undo/redo | Each element type is editable on all Canva samples. Button edits update the VML (asserted by unit tests on the user's sample). Untouched sections stay byte-identical after edits elsewhere (G2 test). |
| **M3** | "+" inserter and drag-in; native blocks in imported emails; new blocks `icons`, `columns2`, `columns3`, `imageText`; shared properties panel | New blocks render inside a Canva email at the container width and stack on mobile (Playwright screenshot at 375 px). The icons preset uses `assetBase`. |
| **M4** | Theme panel: colours (all formats, VML, native props), fonts, contrast warnings, saved themes | Changing Canva's green `#047244` updates the button cell, `<a>` and VML `fillcolor` in one step. Undo restores the exact previous string. |
| **M5** | Smart Convert, polish, Bangla docs | Converting the sample's icons row yields an `icons` block with 3 items and the correct hrefs (`mailto:`, `wa.me`, facebook). |

### 12.13 Test plan

- **Corpus** (`tests/corpus/`, at least 30 files):
  - ≥ 8 Canva exports, including the user's welcome email (`sample-online.html` / `sample-local.html`)
  - Mailchimp classic and new builder, Stripo, Beefree, MJML output, Unlayer/Klaviyo, a Substack-style newsletter, Litmus/Cerberus templates
  - Our own builder's output, a minimal hand-written email, HTML without `<html>`/`<body>`/doctype, a div-based layout, and one with broken/unclosed tags
- **Unit (Node):**
  - G1 round trip for every corpus file
  - Section counts and labels on known files
  - Balance merging
  - Theme extraction counts and replacement in every colour format (including inside conditional comments)
  - VML mirroring for button link/colour/text/radius
  - G2: edit one section via a string patch and diff the others
  - `assemble` with native blocks
- **Playwright (`tests/ui8.py` onward):**
  - Import the Canva sample → Smart edit
  - Edit the heading text, swap the hero image URL, recolour the button, move the offer box up, insert an icons block, change the theme green, save, reload; assert the stored HTML
  - Screenshots at desktop and 375 px
  - Zero page errors
- **Manual email check** before release: send a test of an edited Canva email to Gmail web, Gmail Android, and Outlook.com. Buttons, colours and links must match on all three.

### 12.14 Implementation notes (2.3) — where the build differs from the text above

- **Nested groups (spec change).** One level of sections is not enough for Canva: its 600px table has 3 rows and the third holds ~90 % of the email. A section holding ≥ 35 % of the email's content whose single cell wraps another table/div with ≥ 2 rows becomes `{kind:'group', open, close, rowTag, children}` (max depth 3). Children move only within their group; the section toolbar has "select the group". G1 still holds: `open + children + close` is the original slice. Canva welcome email → 15 editable sections.
- **Cell containers.** A row whose single cell holds ≥ 2 block elements (our own builder output, Cerberus) is a container with `rowTag:'raw'` (native blocks are inserted bare). MJML-style sibling 600px divs → their parent is the container.
- **Balance** also counts tags *inside* Outlook-only comments, so an MSO table opened in one row and closed in another is never split.
- **Canvas markers** are put only on the top-level elements of each section (`data-vm-p="<sid>:<k>"`, groups `data-vm-g`) by offset, never by regex over the document; selection boxes live in the parent page. Editing writes the style attribute *text* (`lib/smart/style.js`) — Chrome's CSSOM would drop `mso-*` properties.
- **"+" inserter** shows only within ~14px of a section's top/bottom edge so it never covers content.
- **Not built:** saved theme presets ("Save as theme"), per-section padding controls, "Split section" by hand. `previewVars` is accepted but unused.

---

*End of handoff. Code: `vocabo-mailer.zip`. Tests: `tests/`. The user's worker URL and secret are **not** included here on purpose. Ask the user for them, or use the Settings page of their installed extension.*

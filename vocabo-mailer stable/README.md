# Vocabo Mailer 2.0 — Chrome Extension

Canva বা নিজের visual builder দিয়ে বানানো HTML ইমেইল আপনার নিজের Gmail থেকে পাঠানোর টুল। ডিজাইন যেমন বানাবেন রিসিভার ঠিক তেমনই দেখবে। এক সাথে একজনকে বা শত শত মানুষকে পাঠানো যায়, প্রতিটা মেইলের লাইভ স্ট্যাটাস, open, click আর reply-সহ।

## 2.0-এ নতুন যা এসেছে

| এলাকা | ফিচার |
|---|---|
| **ডিজাইন** | পুরো ইন্টারফেস নতুন: আসল আইকন, breadcrumb নেভিগেশন, Inter আর Noto Sans Bengali ফন্ট, গোছানো কার্ড আর টেবিল |
| **Home** | আজ কতগুলো পাঠানো হয়েছে, ৩০ দিনের open, click আর reply, চলমান ক্যাম্পেইন, সাম্প্রতিক কার্যকলাপ, সেটআপ চেকলিস্ট |
| **Builder** | ইমেইলের লেখায় সরাসরি double-click করে এডিট করা যায় · Dark mode প্রিভিউ · নতুন Coupon ব্লক · কোনো ব্লক শুধু নির্দিষ্ট মানুষকে দেখানো যায় (যেমন plan = Free) · সরাসরি ছবি আপলোড · টেমপ্লেটের পুরনো ১৫টা ভার্সনে ফিরে যাওয়া · mail-tester দিয়ে Spam স্কোর টেস্ট |
| **ক্যাম্পেইন** | Subject A/B test (জয়ী subject নিজে থেকে বাকিদের কাছে যায়) · নির্দিষ্ট সময়ে পাঠানো · সেভ করা লিস্ট থেকে পাঠানো · গত কয়েক দিনে মেইল পাওয়া মানুষকে বাদ দেওয়া · লিংকে নিজে থেকে UTM · ক্যাম্পেইন কপি করা |
| **ফলাফল** | Reply ধরা · যারা খোলেনি তাদের এক ক্লিকে আবার পাঠানো · কে খুলেছে বা ক্লিক করেছে সেই ভাগ থেকে নতুন ক্যাম্পেইন, লিস্ট বা CSV · খোলা-বন্ধ করা যায় এমন রিসিপিয়েন্ট লিস্ট |
| **Insights** | "Sending now" লাইভ প্যানেল (প্রতি রিসিপিয়েন্টের স্ট্যাটাস আর সময়) · কোন সময়ে বেশি খোলে তার ছক · topic অনুযায়ী তুলনা · ক্যাম্পেইন টেবিল, যেকোনো কলাম দিয়ে সাজানো যায় |
| **Audience** | সেভ করা লিস্ট (Expired Premium, Free users…) · suppression list |
| **নিরাপত্তা** | Warm-up mode (দিনে ৫০টা থেকে ধীরে ধীরে বাড়ে) · কম মানুষ খুললে নিজে থেকে থেমে যায় · এক ক্লিকে unsubscribe পেজ, সাথে Gmail-এর নিজের Unsubscribe বাটন |
| **সিস্টেম** | Activity log (export করা যায়) · Cloudflare-এ নিজে থেকে ব্যাকআপ আর টিম সিঙ্ক · Telegram-এ নোটিফিকেশন |

## 2.1 — Sending accounts (কাস্টম ইমেইল)

এখন নিজের ডোমেইনের ইমেইল আর অন্য সার্ভিস থেকেও পাঠানো যায়। প্রতিটা ক্যাম্পেইনের জন্য **Send from**-এ অ্যাকাউন্ট বেছে নিতে হয়।

| অ্যাকাউন্ট | কীভাবে যোগ করবে | ফ্রি সীমা |
|---|---|---|
| এই Chrome প্রোফাইলের Gmail | আগের মতোই, Connect Gmail | দিনে ~৫০০ |
| **cPanel** (তোমার ডোমেইন) | cPanel → Email Accounts → **Connect Devices** থেকে host আর port নাও, মেইলবক্সের পাসওয়ার্ড দাও | হোস্টের নিয়ম অনুযায়ী (সাধারণত ঘণ্টায় ১০০–৫০০) |
| **Hostinger** | `smtp.hostinger.com`, port 465, মেইলবক্সের পাসওয়ার্ড | হোস্টের নিয়ম অনুযায়ী |
| **Zoho** (শুধু পেইড প্ল্যানে) | ডোমেইন অ্যাকাউন্টের জন্য `smtppro.zoho.com`, port 465 | প্ল্যান অনুযায়ী |
| **Brevo** | SMTP & API → SMTP login আর SMTP key, ডোমেইন verify করা থাকতে হবে | দিনে ৩০০ |
| **অন্য Gmail** | 2-Step Verification চালু করো, তারপর myaccount.google.com/apppasswords থেকে App Password বানাও | দিনে ~৫০০ |
| যেকোনো SMTP | host, port 465/587 (port 25 Cloudflare-এ বন্ধ) | — |

**শুরুর ধাপ:** `tracker/worker.js` আবার Cloudflare-এ paste করে Deploy করো (worker v3) → এক্সটেনশনে **Sending accounts** → **Add account** → প্রোভাইডার বেছে নাও → ইমেইল আর পাসওয়ার্ড দাও → **Save & test**।
সেভ করার সময় এক্সটেনশন নিজে লগইন করে দেখে নেয় সব ঠিক আছে কিনা। তারপর **Send test email** চেপে দেখে নাও মেইল ইনবক্সে পৌঁছাচ্ছে কিনা।

**সীমাবদ্ধতা:** Bounce আর reply এখন শুধু Gmail অ্যাকাউন্টে নিজে থেকে ধরা পড়ে। অন্য অ্যাকাউন্টের bounce সেই মেইলবক্সেই যাবে। Open, click আর unsubscribe সব অ্যাকাউন্টে কাজ করে।
**নিজের ডোমেইন থেকে পাঠানোর আগে:** SPF আর DKIM ঠিক করে নাও (cPanel → Email Deliverability → Repair), আর প্রথম সপ্তাহে দিনে ৫০–১০০টার বেশি পাঠিও না।
**টিমের জন্য:** আপাতত প্রতিটা কম্পিউটারে অ্যাকাউন্ট আলাদা করে যোগ করতে হবে।

## 2.2 — Fix image links (Canva-র লোকাল ছবি → অনলাইন লিংক)

Canva থেকে নামানো HTML-এ ছবির লিংক থাকে কম্পিউটারের ফাইলে (`images/xxxx.png`)। পাঠালে প্রাপক ভাঙা ছবি দেখবে। এখন এটা এভাবে ঠিক করবে:

1. ছবিগুলো GitHub repo-তে আপলোড করো (Cloudflare Pages নিজে deploy করবে)।
2. **Templates → Import HTML → Choose folder (HTML + images)** চাপো, Canva-র unzip করা ফোল্ডারটা দাও। চাইলে ফোল্ডারটা টেনে Templates পেজে ছেড়েও দিতে পারো।
3. প্রতিটা ছবির নিজের একটা সারি আসবে:
   - বাম পাশে: HTML-এ এখন যা আছে, আর তোমার কম্পিউটার থেকে ছবির প্রিভিউ
   - ডান পাশে: অনলাইন লিংকের ঘর। এখানে `https://email-template-assets.pages.dev/images/` আগে থেকেই বসানো থাকে। তুমি শেষে ফাইলের নাম লিখবে, দরকার হলে `images/`-কে `icons/` করবে।
4. লিংক লিখলেই ডান পাশে অনলাইন ছবি লোড হবে। একই সারির দুইটা ছবি মিলিয়ে দেখো।
5. **Replace & Preview** চাপো। প্রতিটা সারির লিংক শুধু সেই সারির জায়গাগুলোতেই বসবে। এরপর পুরো ইমেইলের প্রিভিউ দেখে **Save template** চাপো।

**সাথে নিজে থেকে যা হয়:**
- Canva-র `{{ update_preferences }}` লিংক তোমার unsubscribe পেজে যাবে।
- "View email in browser" লিংক সরিয়ে দেওয়া হবে।
- `<head>`-এর preload লাইনেও নতুন লিংক বসবে।

**জানা দরকার:**
- আগে থেকে থাকা টেমপ্লেট ঠিক করতে এডিটরে **Fix images** বাটন আছে।
- মূল URL বদলাতে চাইলে Settings → Image links থেকে বদলাবে।
- তোমার কম্পিউটারের আসল HTML ফাইল কখনো বদলায় না।
- Cloudflare Pages নামের ছোট-বড় হাতের অক্ষর আলাদা ধরে (`Hero.png` আর `hero.png` দুইটা আলাদা ফাইল)। লিংক না এলে প্রথমে নাম মিলিয়ে দেখো, তারপর deploy শেষ হলে **Check again** চাপো।

## 2.3 — Smart edit (ইমপোর্ট করা যেকোনো HTML ভিজুয়ালি এডিট)

Canva বা অন্য যেকোনো জায়গা থেকে আনা HTML এখন বিল্ডারের মতো করে এডিট করা যায়। কোড ধরতে হয় না, আর ডিজাইন ভাঙে না।

**খোলার নিয়ম:**
- ইমপোর্ট করা টেমপ্লেট নিজে থেকেই **Smart edit**-এ খোলে।
- আগের পুরোনো টেমপ্লেট খুললেও Smart edit-এ খুলবে।

**যা যা করা যায়:**
- **লেখা:**
  - ক্লিক করলে ডান পাশে রং, সাইজ, alignment আর bold।
  - **ডাবল-ক্লিক** করলে সরাসরি টাইপ করা যায়। উপরের কালো টুলবার থেকে bold, italic, লিংক, রং, সাইজ আর `{{name}}` বসানো যায়।
- **ছবি:** ক্লিক করে নতুন লিংক বসাও (প্রিভিউসহ), চওড়া, alt লেখা, আর ক্লিক করলে কোথায় যাবে।
- **বাটন:** লেখা, লিংক, বাটনের রং, লেখার রং, কোণ কতটা গোল। Outlook-এর লুকানো বাটন কোডও একসাথে বদলায়। লেখা পড়তে কষ্ট হলে সতর্ক করে।
- **সেকশন:**
  - সেকশনে ক্লিক করলে উপরে ছোট টুলবার আসে: উপরে/নিচে সরানো, কপি, মুছে ফেলা।
  - পেছনের রং বদলানো যায়, আর "Hide on phones" দিয়ে ফোনে লুকানো যায়।
- **নতুন ব্লক:**
  - দুই সেকশনের মাঝের কিনারায় মাউস নিলে **+** আসে। অথবা বাম পাশ থেকে ব্লক টেনে এনে বসাও।
  - নতুন ব্লক: Icon row (তোমার envelope/WhatsApp/Facebook আইকন আগে থেকেই বসানো), 2 columns, 3 columns, Image + text। পুরোনো সব ব্লকও আছে।
- **Colours & fonts:**
  - ইমেইলের সব রং একটা তালিকায় দেখায়। একটা বদলালে পুরো ইমেইলে, Outlook কোডসহ, একসাথে বদলায়।
  - ফন্টও এখান থেকে একসাথে বদলানো যায়।
- **Convert:** আইকনের সারি, একটা ছবি বা একটা বাটনের সেকশনকে এক ক্লিকে বিল্ডারের ব্লকে বদলানো যায়। তখন ফিল্ড দিয়ে সহজে এডিট করা যায়।
- **Canva ফুটার লিংক:** `{{ view_in_browser }}` বা `{{ update_preferences }}` থাকলে হলুদ সতর্কবার্তা আসে। **Fix footer links** চাপলেই ঠিক হয়ে যায়।
- **অন্যান্য:** Undo/Redo (Ctrl+Z / Ctrl+Y), Delete চেপে মুছে ফেলা, Ctrl+D দিয়ে সেকশন কপি, Desktop/Mobile/Dark প্রিভিউ।

**নিশ্চয়তা:**
- তুমি যেটুকু বদলাও, শুধু সেটুকুই বদলায়। বাকি ইমেইল অক্ষরে অক্ষরে আগের মতো থাকে, Outlook কোডসহ।
- এডিট ছাড়া সেভ করলে HTML হুবহু একই থাকে।

**কোড এডিট:** কোড দিয়ে কিছু করতে চাইলে **Custom HTML** ট্যাবে যাও। ফিরে এলে সেকশন আবার নতুন করে ধরা হয়।

## 1.x থেকে আপডেট করার নিয়ম

1. নতুন zip খুলে পুরনো ফোল্ডারের **সব ফাইল আর ফোল্ডার বদলে দিন**, শুধু **`manifest.json` বাদে** (ওটাতে আপনার Client ID আছে)।
   পুরনো `dashboard.js` আর `dashboard.css` আর লাগবে না, মুছে দিতে পারেন।
2. `chrome://extensions` → Vocabo Mailer → **↻ reload**
3. Cloudflare worker আপডেট করুন: `tracker/SETUP.md`-এর একদম উপরের অংশ দেখুন (শুধু কোড paste করে Deploy, ১ মিনিটের কাজ)।
4. Settings → Cloud connection-এ **Image hosting**, **One-click unsubscribe** আর (চাইলে) **Backup & team sync** চালু করে **Save changes** চাপুন।

আপনার টেমপ্লেট, ক্যাম্পেইন, suppression list আর Gmail কানেকশন যেমন ছিল তেমনই থাকবে।

## প্রথমবার সেটআপ (নতুন কম্পিউটারে)

1. পাঠানোর Gmail দিয়ে একটা আলাদা Chrome প্রোফাইল খুলুন, কারণ এক্সটেনশন ওই প্রোফাইলের অ্যাকাউন্ট থেকেই মেইল পাঠায়।
2. Google Cloud: প্রজেক্ট বানান → **Gmail API** চালু করুন → Google Auth Platform → Audience → External → নিজেকে **Test user** হিসেবে যোগ করুন → Clients → **Chrome Extension** → Item ID `ipallmgiefpjpomdbkcikanfgfbmadmi`
3. Client ID কপি করে `manifest.json`-এর `oauth2.client_id`-তে বসান → `chrome://extensions` → Developer mode → **Load unpacked** → এই ফোল্ডারটা বেছে নিন
4. এক্সটেনশন খুলে → **Connect Gmail**
5. ট্র্যাকিং, ছবি আপলোড, unsubscribe আর ব্যাকআপের জন্য: `tracker/SETUP.md`

## টিমের সাথে ব্যবহার
প্রত্যেক টিমমেট নিজের কম্পিউটারে এক্সটেনশন লোড করবেন। Settings → Cloud connection-এ একই Worker URL আর Secret বসিয়ে **Backup & team sync** চালু করলে সবাই একই টেমপ্লেট, ক্যাম্পেইন রিপোর্ট আর লিস্ট দেখবেন।
একটা ক্যাম্পেইন শুধু সেই কম্পিউটার থেকেই পাঠানো হয় যেখান থেকে সেটা শুরু হয়েছিল, অন্যরা শুধু তার স্ট্যাটাস দেখেন। এতে একই মানুষের কাছে দুইবার মেইল যায় না।

## লিমিট আর সতর্কতা
- @gmail.com থেকে দিনে প্রায় ৫০০টা (টুলের default ৪০০), Workspace থেকে প্রায় ২,০০০টা
- পাঠানো বা নির্দিষ্ট সময়ে শুরু হওয়ার জন্য কম্পিউটার চালু আর Chrome খোলা থাকতে হবে
- Gmail-এর Sent ফোল্ডার থেকে ক্যাম্পেইনের মেইল খুললে সেটাও open হিসেবে গোনা হতে পারে

## ফাইল স্ট্রাকচার
```
manifest.json        MV3, permissions, OAuth scopes
background.js        পাঠানোর ইঞ্জিন: কিউ, A/B, নির্দিষ্ট সময়ে পাঠানো, warm-up, retry; bounce, reply আর unsubscribe ধরা; stats, সিঙ্ক, নোটিফিকেশন
dashboard.html       অ্যাপের মূল কাঠামো
app.js               router, sidebar, top bar, লাইভ রিফ্রেশ
views/*.js           প্রতিটা পেজ: home, templates, editor, campaigns, new-campaign, campaign, insights, audience, logs, settings
ui/                  icons, UI kit (modal, toast, menu…), fields (প্রোপার্টি প্যানেল), shared helpers, state
builder-ui.js        ড্র্যাগ-ড্রপ ইমেইল বিল্ডার
smart-ui.js          Smart edit — ইমপোর্ট করা HTML ভিজুয়ালি এডিট (canvas, প্যানেল, থিম)
styles/app.css       ডিজাইন সিস্টেম
lib/                 gmail, mime, builder, checks, csv, store, tracking, cloud, util, assets (ছবির লিংক), providers
lib/smart/           Smart edit-এর ইঞ্জিন: html (parser), segment (সেকশন ভাগ), assemble, style, vml (Outlook), theme, detect
tracker/worker.js    Cloudflare worker v3 (tracking, unsubscribe, images, sync, notify, SMTP)
tracker/SETUP.md     worker সেটআপ আর আপডেট গাইড
```

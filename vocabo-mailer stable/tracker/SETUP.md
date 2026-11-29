# Cloud worker v3 — আপডেট (কাস্টম ইমেইল / SMTP পাঠানো)

v3-তে নতুন যোগ হয়েছে: **Gmail ছাড়া অন্য ইমেইল থেকে পাঠানো**। cPanel, Hostinger, Zoho, Brevo, বা App Password দিয়ে অন্য Gmail, সবই চলবে।
পাসওয়ার্ডগুলো এনক্রিপ্ট করে এই worker-এর ডাটাবেসে রাখা হয়। এনক্রিপশনের চাবি তোমার এখনকার SECRET, তাই নতুন কোনো secret বা binding লাগবে না।

1. Cloudflare → Workers & Pages → `vocabo-email-tracker` → **Edit code**
2. সব কোড মুছে নতুন `worker.js` paste করো → **Deploy**
3. এক্সটেনশন → Settings → Cloud connection → **Test connection**। "worker v3" দেখানোর কথা।

> খেয়াল রাখো: পরে কখনো SECRET বদলালে আগে সেভ করা সব অ্যাকাউন্টের পাসওয়ার্ড আর পড়া যাবে না। তখন প্রতিটা অ্যাকাউন্টে **Edit** চেপে পাসওয়ার্ড আবার দিতে হবে।

---

# Cloud worker v2 — আপডেট (আগে v1 সেটআপ করে থাকলে)

v2-তে নতুন যোগ হয়েছে: **unsubscribe পেজ**, **ছবি আপলোড**, **ব্যাকআপ ও টিম সিঙ্ক**, আর **Telegram নোটিফিকেশন**।
আপডেট করতে শুধু কোডটা বদলাতে হবে। নতুন কোনো binding বা secret লাগবে না।

1. Cloudflare → Workers & Pages → `vocabo-email-tracker` → **Edit code**
2. সব কোড মুছে এই ফোল্ডারের নতুন `worker.js`-এর পুরো কোড paste করুন → **Deploy**
3. Vocabo Mailer → Settings → Cloud connection → **Test connection** চাপুন। "Connected · worker v2" দেখানোর কথা।
4. (ঐচ্ছিক) Worker → Settings → Variables-এ `BRAND` নামে একটা Text variable যোগ করে মান দিন `Vocabo`। unsubscribe পেজে এই নামটাই দেখাবে।

নতুন টেবিলগুলো (docs, images) ট্র্যাকার নিজেই বানিয়ে নেয়।

---

# Open & Click Tracking — Setup (Cloudflare, ফ্রি, ~১০ মিনিট)

Chrome extension নিজে কোনো সার্ভার চালাতে পারে না, তাই কেউ মেইল খুলল বা লিংকে ক্লিক করল কিনা সেটা ধরতে একটা ছোট ট্র্যাকার সার্ভার লাগে। Cloudflare-এর ফ্রি প্ল্যানে দিনে ১ লাখ request পর্যন্ত চালানো যায়, যা দিনে ২,০০০ মেইলের জন্য যথেষ্টর চেয়ে অনেক বেশি।

## ১. Cloudflare অ্যাকাউন্ট
https://dash.cloudflare.com এ গিয়ে ফ্রি অ্যাকাউন্ট খুলুন। কার্ড লাগে না।

## ২. ডাটাবেস (D1) বানান
বাম মেনু → **Storage & Databases → D1 SQL Database** → **Create** → নাম দিন `vocabo-tracker` → Create।
টেবিল বানানো লাগবে না, ট্র্যাকার প্রথমবার চালু হওয়ার সময় নিজেই বানিয়ে নেয়।

## ৩. Worker বানান
1. বাম মেনু → **Workers & Pages** → **Create** → **Start with Hello World** (বা "Create Worker")
2. নাম দিন `vocabo-tracker` → **Deploy**
3. **Edit code** চাপুন → এডিটরের সব কোড মুছে এই ফোল্ডারের `worker.js` ফাইলের পুরো কোড paste করুন → **Deploy**

## ৪. ডাটাবেস যুক্ত করুন
Worker পেজ → **Settings → Bindings** → **Add** → **D1 database**
- Variable name: `DB` (হুবহু এভাবে, বড় হাতের অক্ষরে)
- Database: `vocabo-tracker`
→ **Deploy**/Save

## ৫. Secret key বসান
1. Vocabo Mailer খুলুন → **Settings → Open & click tracking** → **Generate** চাপুন → যে লম্বা কোড আসবে সেটা কপি করুন
2. Cloudflare-এ Worker → **Settings → Variables and Secrets** → **Add**
   - Type: **Secret**
   - Name: `SECRET`
   - Value: কপি করা কোড
   → **Deploy**/Save

## ৬. এক্সটেনশনে কানেক্ট করুন
1. Worker পেজের উপরে আপনার URL দেখাবে, যেমন `https://vocabo-tracker.yourname.workers.dev`। এটা কপি করুন।
2. Vocabo Mailer → Settings → Tracker URL-এ paste করুন। Secret key আগেই বসানো আছে।
3. **Test connection** চাপলে ✓ দেখানোর কথা
4. **Track opens & clicks on new campaigns**-এ টিক দিন → **Save tracking**

এখন থেকে নতুন প্রতিটা ক্যাম্পেইন ট্র্যাক হবে। Opened বা Clicked প্রতি ১০ মিনিটে নিজে থেকে আপডেট হয়, তাড়াতাড়ি দেখতে চাইলে ক্যাম্পেইন পেজে **↻ Refresh opens/clicks** চাপুন।

## কতটা নির্ভুল?
- **Clicks:** প্রায় ১০০% সঠিক।
- **Opens (Gmail):** ভালো। Gmail ছবি নিজে থেকে দেখায়, তাই কেউ মেইল খুললেই গোনা হয়। একই মানুষ বারবার খুললে সব সময় গোনা হয় না, তবে "কতজন খুলেছে" (unique) সংখ্যাটা ঠিক থাকে।
- **Opens (Apple Mail):** iPhone-এর Mail অ্যাপ আগে থেকেই ছবি লোড করে রাখে, তাই open একটু বেশি দেখাতে পারে।
- যার মেইলে ছবি বন্ধ করা আছে, সে খুললেও open গোনা হয় না। তবে সে ক্লিক করলে তখন open হিসেবে ধরা হয়।
- আপনি নিজে Gmail-এর **Sent** ফোল্ডার থেকে কোনো পাঠানো মেইল খুললে সেটাও ওই রিসিভারের open হিসেবে গোনা হতে পারে। তাই Sent ফোল্ডার থেকে ক্যাম্পেইনের মেইল খুলবেন না।

তাই সংখ্যাগুলো **এক ক্যাম্পেইনের সাথে আরেকটার তুলনা** করার জন্য সবচেয়ে কাজের: কোন subject বা কোন topic-এ বেশি মানুষ খুলছে আর ক্লিক করছে।

## পরে আরও ভালো করতে চাইলে
নিজের ডোমেইন হয়ে গেলে (যেমন `vocabo.app`), Worker-এ **Custom domain** যোগ করুন, যেমন `t.vocabo.app`। `workers.dev` সবার শেয়ার করা ডোমেইন, নিজের ডোমেইনের লিংকে spam filter বেশি ভরসা করে। তারপর এক্সটেনশনের Tracker URL বদলে দিলেই হবে।

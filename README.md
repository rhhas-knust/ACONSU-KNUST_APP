# ACONSU Web App

Official website + admin backend for **ACONSU — The Apostles' Continuation Students Union**.

## What's included

- **Public site**: Home dashboard, Bible reader, Events (with capacity/deadline-limited registration), Sermons & Media, Departments (with join forms), Prayer Wall, Discover/search, Custom Pages (admin-created galleries/bookshelves/info pages), Notifications, Contact.
- **Member accounts**: sign up, log in, edit profile, forgot/reset password, birthdays (month/day only — no year, ever), App Streak and Badges.
- **Admin dashboard** (`/admin.html`): manages all public content, executives, members (view/edit/delete), media library uploads, leadership accounts, and sends push/in-app announcements.
- **Leadership portals** — one signed-in area per office, each with its own account (see section 17):
  - **Coordinator** (`/coordinator.html`) — a read-only dashboard across every office.
  - **Finance** (`/finance.html`) — budgets with planned-vs-actual tracking, a full ledger, reports and CSV export.
  - **Shepherding** (`/shepherding.html`) — Sunday check-in at the door, the chapter's own list brought in from a spreadsheet, attendance registers, member records they can edit, and the contact-message inbox. It works on its own, before anyone has an app account.
  - **Publicity** (`/publicity.html`) — app + SMS announcements, scheduled sends, event updates, and the testimony inbox.
- **Installable app (PWA)** with offline support, real push notifications, and a Capacitor scaffold for native iOS/Android builds.
- **MongoDB Atlas** as the data store — a cloud database kept on three machines. Backups depend on the Atlas plan: **a free (M0) cluster has none**, so read [docs/operations.md](docs/operations.md) and set one up.
- **Email notifications** (password reset, admin alerts on new join/prayer/testimony/contact submissions) and **automatic image compression** on every upload.
- **Security hardening**: rate-limiting, secure session cookies, security headers, bcrypt-hashed passwords throughout.

---

## 0. First — fixing "I can't access the admin page"

This is almost always one of two things:

1. **You're opening `admin.html` as a file** (double-clicking it, or a `file://...` address in the browser bar) instead of visiting it through the running server. Because the admin page loads its data over the network, it only works at a URL like `http://localhost:3000/admin.html` (while `npm start` is running) or your live Render/Railway URL — never a `file://` path.
2. **The `.env` file isn't set up yet**, so the server is using the placeholder login `admin` / `changeme`. Open `.env` (copy it from `.env.example` if it doesn't exist) and check `ADMIN_USERNAME` / `ADMIN_PASSWORD` — log in with whatever you set there.

If you've deployed and it still doesn't work, open the browser's dev tools (F12) → Network tab, try logging in, and check the response for `/api/admin/login` — send me that error and I can pinpoint it.

---

## 1. MongoDB Atlas setup (step by step)

Atlas is MongoDB's official free cloud hosting. This gets your data off the server's local disk and into a proper managed database.

1. Go to **mongodb.com/cloud/atlas/register** and create a free account.
2. When prompted to create a cluster, choose the **free "M0" tier** — this costs nothing and is plenty for ACONSU's traffic.
3. Pick any cloud provider/region (closest to your users is fine) and click **Create**.
4. **Create a database user**: in the left sidebar, go to *Database Access* → *Add New Database User*. Choose a username and a strong password (save it somewhere safe — you'll need it in a moment).
5. **Allow network access**: go to *Network Access* → *Add IP Address* → choose **"Allow access from anywhere"** (`0.0.0.0/0`). This is the simplest choice and the one a free host needs, because it does not give the app a fixed address. It means the database username and password are the only lock, so make the password long and random (a password manager will make one). If your host gives the app fixed outgoing addresses, list those here instead and nobody else can reach the database at all.
6. Go back to *Database* → click **Connect** on your cluster → **Drivers** → copy the connection string. It looks like:
   ```
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
   ```
7. Paste that into your `.env` file as `MONGODB_URI`, replacing `<username>` and `<password>` with the ones from step 4, and add a database name before the `?`, e.g.:
   ```
   MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/aconsu?retryWrites=true&w=majority
   ```

## 2. Local setup

```bash
cd aconsu-app
npm install
cp .env.example .env
```

Fill in `.env`:
```
PORT=7000
NODE_ENV=development
SESSION_SECRET=some_long_random_string
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
MONGODB_URI=your_atlas_connection_string_from_step_1
```

**Import your existing content into Atlas** (departments, events, sermons — one-time):
```bash
node migrate-to-mongo.js
```
This is safe to re-run; it won't create duplicates.

Then start the app:
```bash
npm start
```

Visit `http://localhost:3000` for the public site, and `http://localhost:3000/admin.html` to log in.

## 3. Deployment (Render or Railway)

Same as before, with one addition — set `MONGODB_URI` as an environment variable on the host too:

**Render:**
1. Push this project to a GitHub repo.
2. New → Web Service → connect the repo.
3. Build command: `npm install`. Start command: `npm start`.
4. Under Environment, add: `SESSION_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `MONGODB_URI`, and `NODE_ENV=production`.
5. Deploy.

**Railway:**
1. Push to GitHub, then New Project → Deploy from GitHub repo.
2. Add the same environment variables under Variables (including `NODE_ENV=production`).
3. Deploy.

Because content now lives in Atlas rather than local JSON files, you no longer need to worry about persistent disks or losing data on redeploy.

**After deploying, check three things** (the first is the most important, and all three are explained in [docs/operations.md](docs/operations.md)):
1. Open `/api/health`. It must say `"production": true`. If it does not, `NODE_ENV=production` is missing from the host's environment.
2. Add a free uptime monitor on `/api/health` (every 5 minutes). It keeps a free host awake and emails you if the app goes down.
3. Find out whether your Atlas cluster has backups. A free one does not.

**No domain yet?** Everything works on Render's own address. `/api/health` lists what is waiting for a setting (`waitingForConfiguration`), and [docs/when-you-have-a-domain.md](docs/when-you-have-a-domain.md) is the checklist for the day one is bought. The app's address lives in one setting, `PUBLIC_BASE_URL`; the website's, in the repository variable `APP_URL`.

## 4. A real firewall — Cloudflare (free)

App code alone can't be a firewall — that protection has to sit in front of the server, at the network level. The straightforward way to get real protection (DDoS mitigation, a web application firewall, bot filtering) at no cost:

1. Create a free account at **cloudflare.com**.
2. Add your domain (if ACONSU doesn't have one yet, buy one — Namecheap or Cloudflare itself both work, roughly $10–15/year).
3. Point your domain's DNS to your Render/Railway app (Cloudflare walks you through this — usually a CNAME record to the URL Render/Railway gave you).
4. Turn on the **orange cloud** (proxy) on that DNS record — this routes all traffic through Cloudflare first.
5. Under **Security**, turn on "I'm Under Attack Mode" only if you're actively being attacked; otherwise the default "Medium" security level is enough for normal protection.

This blocks the vast majority of automated attacks before they even reach your server — well beyond what's possible in application code.

## 5. Other hardening already built in

- **Rate limiting**: the admin login is limited to 10 attempts per 15 minutes per IP, blocking brute-force password guessing. Public forms (join, prayer, testimony, contact) are limited to 20 submissions per 10 minutes per IP to block spam floods.
- **Session cookies** are `httpOnly` (invisible to malicious scripts) and marked `secure` automatically once `NODE_ENV=production` (so they only travel over HTTPS).
- **Helmet** sets standard security-related HTTP headers.
- **Change the defaults**: before going live, make sure `.env` has a real `SESSION_SECRET` (any long random string) and a strong `ADMIN_PASSWORD` — never deploy with the example values.

## 6. Project structure

```
aconsu-app/
  server.js               Express server + all API routes
  lib/
    db.js                 MongoDB Atlas connection
    models.js              Mongoose schemas
    repo.js                Generic CRUD used by server.js
    roles.js                Multi-chapter role hierarchy + chapter-scope resolution (section 20)
    gridfs.js              File storage (photos, ebooks, profile/exec photos)
    bibleBooks.js          Static book/chapter list for the Bible reader
    push.js                Web push notification sending + cleanup
    sms.js                 SMS sending via mNotify + audience resolution
    mailer.js              SMTP email sending (password reset, office alerts)
    imageProcess.js        Automatic image resize/compression on upload
    maps.js                Map links: which are accepted, and the spot each points at (section 27)
    csvTable.js            Reading a spreadsheet saved as CSV, for the imports below
    peopleImport.js        Reading a chapter's list from a CSV file, and who on it is new (Shepherding)
    listLink.js            Someone on Shepherding's list opens an app account: one person from then on
    booksImport.js         Bringing the books a chapter already keeps into the ledger
    attendance.js          Sunday check-in from several phones at once, and attendance rates
    globalMove.js          The one-time move of Global Settings into ACONSU-KNUST (docs/offices.md)
    baseUrl.js             The app's address in one place, and what waits for a domain (docs/when-you-have-a-domain.md)
    eraseMember.js         Erasing a member, and handing them everything held about them (section 28)
  migrate-to-mongo.js      One-time import of old local JSON data into Atlas
  migrate-multichapter.js One-time migration to the multi-chapter model — see section 20
  capacitor.config.json    Native app (iOS/Android) wrapper config
  eslint.config.js         The code checker (`npm run lint`): mistakes, not style
  test/
    smoke.js               End-to-end test of the portals (`npm test`)
    offices.js             The executive offices' workflows: outline, budgets, minutes, hand-over (`npm test`)
    offices-ui.js          The same screens in a real browser (`node test/offices-ui.js`, needs Playwright)
    account.js             My Account and changing a password (`npm test`)
    account-ui.js          Show / Hide on password boxes and the My Account page, in a browser (needs Playwright)
    chapter-look.js        A chapter's look, events, members and accounts change only when it asks (`npm test`)
    chapter-look-ui.js     The same, in a browser (needs Playwright)
    visit-ui.js            The home page and Plan your visit for a first-time visitor, and its map (needs Playwright)
    maps.js                Map links: the rules, every way of saving one, following a short link (`npm test`)
    global.js              Global Settings moved to ACONSU-KNUST once; chapters show only their own (`npm test`)
    shepherd-list.js       Shepherding's list from a CSV file, and Sunday check-in (`npm test`)
    shepherd-ui.js         The same on a phone, with two phones at the door (needs Playwright)
    books.js               The Treasurer and Financial Secretary: accounts, old books, Sunday offering (`npm test`)
    books-ui.js            The same on a phone, and linking a list person to their account (needs Playwright)
    domain.js              No domain yet: what works without one, and what switches on with it (`npm test`)
    privacy.js             Download my data, Delete my account, and the admin's delete doing the same (`npm test`)
    harness.js             In-memory stand-in for MongoDB, used by the test
  data/                    Old local JSON files — kept only as the migration source
  public/
    index.html, about.html, departments.html, department.html,
    events.html, media.html, bible.html, prayer.html, contact.html,
    login.html, register.html, forgot-password.html, reset-password.html,
    profile.html, notifications.html, discover.html, more.html,
    page.html, admin.html (also the Chapter Admin portal — section 20)
    national.html, coordinator.html, finance.html, shepherding.html, publicity.html
    manifest.json           PWA app manifest
    sw.js                   Service worker (offline support)
    icons/                  Generated app icons, all sizes
    css/style.css           Design system (colors, type, components)
    css/portal.css          Shared styling for the leadership portals
    js/main.js              Shared header/footer, chapter selection, auth state, PWA install, toasts
    js/admin.js             Admin / Chapter Admin dashboard logic
    js/portal.js            Shared portal shell — sign-in, nav, modals, formatting
    js/national.js          National Coordinator portal (chapters, national dashboard/announcements)
    js/coordinator.js       Chapter Coordinator dashboard (approvals, chapter-wide announcements)
    js/finance.js           Finance office (budgets, ledger, reports)
    js/shepherd.js          Shepherding portal (attendance, members, messages, membership workflow)
    js/shepherd-list.js     Shepherding: Sunday check-in at the door, and bringing the list in from CSV
    js/csv-import.js        The steps of bringing a CSV file in, shared by the list and the books
    js/office-books.js      The Treasurer's Sunday offering, the Sundays side by side, the books brought in
    js/my-data.js           Profile: download my data, delete my account
    js/publicity.js         Publicity portal (announcements, SMS, testimonies)
    images/logo.jpg         ACONSU logo
```

The executive offices (President, Vice President, the secretariat, Financial Secretary, Alumni President), their logins (`president.knust`, starting password `president123`, changed at the first sign-in), how an office is handed over, why the main admin changes a chapter's look, events, members and accounts only when the chapter asks, and why Global Settings are the national app's alone are described in [docs/offices.md](docs/offices.md).

Run `npm test` to check the portals still behave after a change — it boots the real
app against an in-memory database and exercises every portal route, permission rule
and money calculation. No database or network needed.

## 7. Custom pages, uploads, and event registration

**Custom Pages** (admin dashboard → *Custom Pages*): create new tabs that appear automatically in the main menu — no code changes needed. Three types:
- **Photo Gallery** — e.g. "Sunday Service Pictures." Upload photos to it from the Media Library.
- **E-Book / Resource Shelf** — e.g. "E-Book Store." Upload PDFs or other documents; each shows as a downloadable card.
- **Plain Info Page** — free text, for anything else (a doctrine statement, an FAQ, etc.).

Each page gets a slug (its URL, e.g. `ebook-store` → `yoursite.com/page.html?slug=ebook-store`) and a menu label. Toggle "Show in main menu" off if you want a page to exist without appearing in navigation yet.

**Media Library** (admin dashboard → *Media Library*): upload photos or documents (up to 30MB each), tag them as Photo or E-Book, and optionally attach them to one of your Gallery/Bookshelf pages so they show up publicly. Files are stored directly in MongoDB Atlas (via GridFS) — no separate file storage service required. Delete anytime from the same screen.

**Event Registration** (admin dashboard → *Events*, when adding/editing an event): turn on "Enable registration," optionally set a capacity (0 = unlimited) and a registration deadline. The public Events page then shows a live "spots left" badge and a Register button that automatically disables once the deadline passes or the event fills up. See who's registered anytime via the "View" button next to each event.

## 8. Executives and homepage/department imagery

**Executives** (admin dashboard → *Executives*): add each exec's name, role, a short bio, a display order, and an optional photo. They appear automatically on the public **About** page in the "Meet the Executives" section, and 1–2 of their photos also show up as gently floating accents in the About page hero.

**Department header images**: every department can carry its own header photo. Set one from the admin dashboard → *Departments* → **Header Image** on the department's row. The screen shows what is there now, lets you upload a replacement, or lets you pick something already in the media library. That photo then appears as the banner across the top of the department's own page (with the name and tagline over it) and as the thumbnail on its card in the departments list and on the home page. Departments without a photo fall back to the flame gradient, so nothing ever looks broken.

**Knowing where an image will go**: the Media Library's upload form now begins with **"Where will this image be used?"** Choosing an option explains, in plain words, exactly where the image will appear — and when the choice needs one, asks which department or page it belongs to. Pick "Department header" and the department is updated the moment the upload finishes; there's no second step to forget. Every card in the library then says what its image is doing ("Header for Choir", "On the Gallery page", "Floating photo on the home page") instead of leaving you to guess.

**Floating decorative images** on the Home, Departments, and individual Department pages pull automatically from any photo uploaded with the **"Floating home-page photo"** placement (or, from before placements existed, any Photo not attached to a page) — so a few favourite shots start "floating" across those hero sections without extra setup. No photos uploaded yet → those sections simply stay clean, nothing breaks.

## 9. UI/UX pass

A few things were added purely for feel:
- **Bottom tab bar on mobile** — Home, Events, Bible, Prayer, and a "More" tab that slides up a sheet with everything else (About, Departments, Sermons, custom pages, Contact, and Log In/Profile). This shows up automatically on any screen under 861px wide and gives the site a native-app feel instead of a mobile website feel; the desktop top nav stays as-is on wider screens. It's wired into every public page automatically — no per-page setup needed, and it'll pick up any new Custom Pages you add without further changes.
- **Toast notifications** confirm actions (join a department, submit a prayer request, register for an event) with a small notification in the corner, in addition to the inline message.
- **Scroll-reveal animations** — cards fade/slide into view as you scroll instead of popping in all at once.
- **Skeleton loading placeholders** on the About page while executive data loads, instead of a blank gap.
- **Visible focus outlines** on buttons/links/inputs for keyboard navigation and accessibility.
- Floating images and card hover/lift effects add some life without slowing the site down — they're disabled on mobile screens to keep things fast and uncluttered there.

## 10. Birthday celebrations

Members can optionally add their birthday — **month and day only, never a year** — when they sign up or later from their profile. This is a deliberate privacy choice: the database has no field for birth year anywhere, so a member's age can never be calculated or exposed, even by an admin looking directly at the database.

On the day itself, the homepage shows a celebratory banner — first name + last initial only (e.g. "Grace A.") with their profile photo if they have one. No email, phone, or any other detail is shown publicly. Admin can see the full list of members' birthdays (month/day) in the **Members** tab of the dashboard, for planning shout-outs or cards.

## 11. Bible reader

The new **Bible** tab (`/bible.html`) lets anyone read scripture directly in the app — pick a book, chapter, and translation (KJV, WEB, WEBBE, Open English Bible, and the Clementine Vulgate), and read right there, with Previous/Next chapter navigation. Each chapter can also be downloaded as a plain text file for offline reading.

This is powered by the free [bible-api.com](https://bible-api.com) service, called from the server (not the browser) so requests are cached for an hour and don't expose any third-party API directly to visitors.

**For full downloadable Bible versions** (entire PDFs or e-books per translation): use the **Custom Pages** feature you already have — create a Bookshelf-type page (e.g. titled "Bible Downloads"), then upload full versions as files via the Media Library, tagged to that page. The Bible reader page automatically detects a page like this (if its title or slug mentions "bible" or "scripture") and shows a "Browse Downloadable Versions" link pointing straight to it — no extra code needed on your end, just create the page and upload the files.

## 12. Member accounts

- **Sign up**: `/register.html` — name, email, password, optional phone and level.
- **Log in**: `/login.html`.
- **Profile**: `/profile.html` — update name/phone/level, upload a profile photo, change password, log out.

Logged-in members see their first name in the header (instead of "Log In"), linking straight to their profile. Passwords are hashed with bcrypt before ever touching the database — the app never stores or can see a plain-text password. Admin can see the full member list under **Members** in the admin dashboard (read-only for now — no editing/deleting from there yet; let me know if you want that added).

This is intentionally kept separate from admin auth — a member account can never access `/admin.html`, and an admin login can't be used to log into a member profile.

## 13. Installable App (PWA)

The site is now a full Progressive Web App — visitors on phones will see an "Install ACONSU App" prompt (or can use "Add to Home Screen" from their browser menu), after which it opens full-screen with its own icon, no browser bar, and works offline for pages already visited.

What's included:
- `manifest.json` — app name, icons (generated from your logo, all standard sizes), theme colors, and quick-action shortcuts to Events, Prayer Wall, and Sermons.
- `sw.js` (service worker) — caches the app shell and visited pages so the site loads instantly and works with a spotty or no connection. API data is always fetched fresh when online, and only served from cache as a fallback when offline. The admin dashboard is deliberately never cached, so it always reflects live login state.
- Icons in `/public/icons/` — generated from `logo.jpg` in every size iOS/Android expect, plus a "maskable" version for Android's adaptive icon shapes.

No setup needed — this works automatically once deployed over HTTPS (required for service workers; Render/Railway provide this by default).

## 14. Native App (iOS / Android) via Capacitor

For an actual installable app in the App Store / Play Store, this project is pre-wired for **Capacitor**, which wraps the live website in a native app shell. This is the practical path since the app needs its live database connection — it doesn't work as a fully offline bundled app.

**One-time setup (run on your own machine, after deploying the site):**

1. Deploy the site first (see section 3) and note your live URL.
2. Open `capacitor.config.json` and replace `YOUR-DEPLOYED-DOMAIN-HERE` with your real deployed URL (e.g. `https://aconsu.onrender.com` or your custom domain).
3. Install dependencies:
   ```bash
   npm install
   ```
4. Add the platforms you want to build for:
   ```bash
   npm run cap:add:android
   npm run cap:add:ios
   ```
5. Sync the config into the native projects:
   ```bash
   npm run cap:sync
   ```
6. Open in the native IDE to build and publish:
   ```bash
   npm run cap:open:android   # requires Android Studio
   npm run cap:open:ios       # requires Xcode (Mac only)
   ```

From there, each IDE handles building, signing, and submitting to the Play Store / App Store — standard Capacitor/native workflow, same as any other app. The Android app icon is the ACONSU logo and is made by `node design/app-icon/make-android-icons.js` (see `design/app-icon/README.md`); the launch screen is described in `design/launch-screen/README.md`. The iOS icon and splash still need setting once the `ios/` folder exists.

Building and submitting native apps requires tools (Android Studio, Xcode) that only run on your own computer, not in this chat — but the project is fully set up for it, so it's just running the commands above when you're ready.

## 15. Home dashboard and notifications

**Tile dashboard**: the homepage now leads with a grid of quick-access tiles (Bible, Events, Departments, Sermons, Prayer Wall, Notifications), with any Custom Pages you've created appended automatically. This sits above the existing department/event previews — the tiles are for fast navigation, the sections below are for browsing.

**Notifications** — two layers working together:
- **In-app feed** (`/notifications.html`, also reachable via the bell icon or the More page): every announcement and automatic update shows up here, newest first, with a small unread-count badge on the bell and the mobile "More" tab.
- **Real push notifications**: members turn alerts on under **Alerts** on their profile page, and get phone alerts even when the app isn't open — this uses the standard Web Push API (no third-party notification service, no per-message cost). There is deliberately no prompt or Enable button on the notifications page itself: a device that has already granted permission is quietly re-registered in the background, and everyone else is left alone until they go looking for the setting.

**The "More" page**: the More tab used to open a pop-up sheet. It is now a page of its own at `/more.html`, laid out as grouped tiles — Stay Connected, Grow, Belong, your custom pages, and an account section — with the signed-in member's name and photo across the top. Being a real page means it can be linked to, shared, and left with the back button like anything else in the app.

**What triggers a notification automatically:**
- A new **event** is created by admin → "New Event: [title]"
- A new **sermon** is added by admin → "New Sermon: [title]"
- Once a day, if it's someone's **birthday** → "🎉 Happy Birthday!" naming whoever's celebrating (first names only, consistent with the privacy approach used elsewhere)

**Manual announcements** can be sent from the admin dashboard's **Notifications** tab, and — with more control over channel, audience and timing — from the Publicity portal (section 17).

### Push notifications setup (required for phone alerts to work)

Push notifications need a one-time key pair (VAPID keys) so browsers trust that notifications are really coming from your server:

1. In the project folder, run:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Copy the two keys it prints into `.env`:
   ```
   VAPID_PUBLIC_KEY=...
   VAPID_PRIVATE_KEY=...
   VAPID_SUBJECT=mailto:youradminemail@example.com
   ```
3. Restart the server. That's it — no account, no third-party service, no per-notification cost.

If these aren't set, the app still works completely normally — the in-app notification feed keeps working, it just won't send real phone push alerts until the keys are added.

**A few real-world notes:**
- Push notifications need HTTPS, so this only works once deployed (Render/Railway provide HTTPS automatically) — it won't send real pushes on plain `localhost`.
- iPhones only support push notifications for sites that have been **added to the home screen** (installed as the PWA) — this is an Apple platform restriction, not something in this app's control. Android and desktop browsers support it directly, no install required.
- The automatic birthday and daily checks require the server process to keep running continuously — true by default on Render/Railway's standard web service plans, just flagging it in case you ever move to a "serverless"-style host where this wouldn't apply.

## 16. App Streak, Badges, and Discover

**App Streak** — logged-in members get a daily streak counter, shown on the Home greeting bar and the Profile page. It increments automatically the first time they open the app each day (silently, in the background — no action needed), and resets if a day is missed. Both current and longest streak are tracked.

**Badges** — computed live from real activity, not manually awarded, so they're always accurate:
- Welcome to ACONSU (everyone)
- 7-Day Streak / 30-Day Streak
- Scripture Reader (10+ Bible chapters read) / Deeply Rooted (50+)
- Prayer Warrior (submitted a prayer request)
- Serving Heart (joined a department)
- Event Goer (registered for an event)

Bible chapter reads are counted automatically each time a logged-in member opens a chapter in the Bible reader.

**Home page** now leads with a greeting bar (time-of-day greeting, streak flame, notification bell) and a proper "Verse of the Day" card, followed by the quick-access tile grid.

**Profile page** now leads with the member's name and photo (tap the camera icon to update instantly), quick-access pills (My Events, Prayer Wall, Departments), the streak card, and the badges grid — account editing and password change stay below as "Account Settings."

**Discover page** (`/discover.html`, reachable from the bell/More menu) — a search bar across sermons, departments, events, and custom pages, plus browsable tiles for Sermons, Bible, Departments, Events, and any Custom Pages you've created.

## 17. Leadership portals (Coordinator, Finance, Shepherding, Publicity)

The union's back office is split into four signed-in areas, one per office. They share a look and a login system but nothing else: each opens only its own work, so access follows the person holding the office rather than a password everyone knows.

| Portal | URL | What it opens |
| --- | --- | --- |
| Coordinator | `/coordinator.html` | Read-only dashboard across every office, plus who holds which portal |
| Finance | `/finance.html` | Budgets, ledger, reports, CSV export |
| Shepherding | `/shepherding.html` | Sunday check-in, the chapter's list (from CSV), attendance registers, member records, contact messages |
| Publicity | `/publicity.html` | Announcements (app + SMS), scheduled sends, events, testimonies |

None of these are linked from the public site. Give each leader their URL along with their credentials.

### Creating accounts

In the admin dashboard, open **Leadership Accounts** → **+ Add Account**. Enter the leader's name, a username, the portal their account should open, and a password (at least 8 characters). The password is shown in plain text while you type it so you can pass it on, then stored hashed — it can never be read back, only replaced.

An account can be disabled without deleting it (untick "Account is active"), which is the right move when someone steps down mid-term.

The old `SHEPHERD_USERNAME` / `SHEPHERD_PASSWORD` pair in `.env` still signs in to the shepherding portal, so nobody loses access the day this ships. Clear it once the shepherding lead has a proper account.

### Coordinator

The coordinator's dashboard reads across all four offices in one screen: balance in hand and this month's movement, the active budget's lines with progress bars, average attendance and the trend across recent services, how many people need following up, what publicity has sent and what is queued, and the counts of join requests, prayer requests and unanswered messages.

A coordinator sign-in also opens the other three portals — in view-only mode, with a banner saying so. They can see everything and change nothing; the office that owns the work still does it.

### Finance

Finance stands on its own, built the way a small finance office actually works.

**Budgets** — a budget covers a period (a term, an academic year) and is made of lines: planned income sources and planned spending areas. Actual figures are never typed into a budget. They are summed live from ledger entries booked against each line, so a budget can't drift out of step with the books. Each line shows planned, actual, variance and a progress bar; income going over plan reads as good, spending over plan reads as a problem.

**Ledger** — every cedi in and out, with the things an auditor asks about: how the money moved (cash, MoMo, bank, cheque), a reference (MoMo transaction ID, receipt number), who paid or was paid, which budget line it belongs to, an approval state for money that needs a second pair of eyes, and who recorded it. Filter by date range, type or budget.

**Reports** — a statement for any period, laid out to be read aloud at a meeting: income by source, expenditure by category, net for the period, and the running balance to date. Monthly movement is charted, and the whole filtered view exports to CSV for a spreadsheet or an audit.

Income sources stay fixed to the union's actual ones — **MoMo, Tithe, Harvest, Offertory, Other** — while expense categories are free text, since spending varies far more than giving does.

### The Financial Secretary and the Treasurer, on their own

These two executive offices can run the chapter's money before the rest of the app is in people's hands. The Treasurer holds the money and files every movement with evidence; the Financial Secretary keeps the books and records what is filed. The person holding the funds never writes them into the books.

**Their accounts.** Appointing either office (Leadership Accounts, role Executive, the office, and the member who holds it, with no username or password) issues the office's own login: `treasurer.knust` / `treasurer123` and `financialsecretary.knust` / `financialsecretary123`, where `knust` is the chapter's short name. The first sign-in asks for the email on the holder's member profile and a new password, within 14 days. Once a chapter has its own Coordinator, the Coordinator appoints them (the main admin only when the chapter asks).

**Where they land.** Both sign in at `/executive.html` and land on their money, with the rest of the Executive portal below it under *Everything else*: the Treasurer on **Account for Money**, the Financial Secretary on **The Books**. `/executive.html#treasury` and `/executive.html#ledger` open those straight away, for a bookmark on the phone.

**This Sunday's offering** (Treasurer). After the count: the service, the amount, how it came (cash, MoMo), who counted it with them, and a photo of the counted money or the count sheet, which is required. It waits for the Financial Secretary like any filing. One per service: if it was wrong, the Financial Secretary sends it back with a reason and it is filed again.

**The Sundays** (both, and the President and Vice President, who read the books). Each recent service with how many were checked in at the door (with walk-ins, from Shepherding's Sunday check-in) beside the offering, recorded or still waiting. Counts only: nobody's name reaches the books.

**Bringing in the books you already keep** (Financial Secretary: The Books, then *Bring in old books (CSV)*). Save the cash book from Excel or Google Sheets as CSV. The same three steps as Shepherding's list: match the columns, check, bring them in; nothing is written until the last. A cash book's *Receipts* and *Payments* columns, one *Amount* column with an *In/Out* column, or negative amounts for spending all work, and a running balance is left out (the ledger works it out). The check gives the totals in and out and the date range, to compare with the book before going on, and every row left out with its reason: no date, a date with no year, money in and out on one row, or no way to tell in from out. An offering, a harvest or MoMo giving is recognised from the category or, in a cash book without one, from the details. **Tithe is left out**, as the chapter keeps it in Welfare's own book. The entries are recorded as from the books kept before, and bringing the same file in again adds nothing.

### Shepherding

Shepherding can be used on its own, before the rest of the app is in people's hands: bring the chapter's existing list in once, then check people in every Sunday. Nobody on the list needs an account. When the app opens to members, people with accounts appear beside the list and are checked in the same way.

**Bringing your list in** — Members, then **Import list (CSV)**. Save the list from Excel (File, Save As, "CSV UTF-8") or Google Sheets (File, Download, "Comma-separated values"), with a row of headings at the top, and choose the file. Three steps, and nothing is written until the last:
1. *What is in each column?* Each column is matched to Name, Phone, Email, Level, Programme, Hall / hostel, Church department, Birthday, Emergency contact or Notes from its heading ("Phone Number", "Hall/Hostel", "Surname" + "Other names", a Google Form's "Timestamp" left out). Anything else, such as Gender, is kept in the person's notes under its own heading, or can be left out.
2. *Before anything is added* — who will be added, who is already on the list (their blanks are filled in from the file; nothing already written is changed), who already has an app account, and every row left out with its reason (no name; the same person as an earlier row). A phone number Excel has turned into 2.44E+08 is flagged rather than guessed.
3. *Bring them in.* They are marked as from the chapter's list and counted as members on the dashboards, not as visitors. Bringing the same file in again adds nobody.

Names typed in capitals are tidied ("KOFI MENSAH" becomes "Kofi Mensah"), a phone Excel dropped the leading 0 from gets it back, "Level 200" is 200, and only the birthday's day and month are kept (day first, as Ghana writes dates, unless the column is plainly month first). A sample list can be downloaded from the same screen. Up to 3,000 people, 1 MB, per file.

**Someone on the list who opens an app account** is joined to them. At registration this happens on its own only when it is certain: the same phone number or email, names that agree (every word of the shorter name is in the longer, so two sisters sharing a parent's phone are kept apart), and exactly one person on the list who fits. Anything less, Shepherding sees *Possible app account* beside the person in Members and links them by hand with **Link to account**. From then on they are one person: the care notes go with the account, and so do the Sundays they were checked in at, which count from when they were first on the list. Nothing from the list is shown on their account, since a phone number is not checked at registration; Shepherding sees how each link was made and can **Unlink** one that was wrong.

**Sunday Check-In** — the screen for the door, and the one to bookmark on the phones there: `/shepherding.html#checkin` opens straight on it. Type the start of a name (or a few digits of their phone) and tap: they are checked in at once, saved there and then, so a phone that sleeps or loses signal loses nothing already done. Enter checks in the only match. A wrong tap is taken back with **Undo**. Someone not on the list is added there and then with **Add as someone new** (name and phone), marked new for the team to follow up; a phone number already on the list is that person, not a second one. Members with the app can show the QR code on their membership card instead.

Any number of phones can work the door at once, all signed in to the Shepherding account. Every check-in goes onto one register for that Sunday and is never written over by another phone's (lib/attendance.js); each phone shows the same count, refreshed every 15 seconds.

**Attendance** — the register is the centre of this portal. Pick a date (it defaults to the Sunday just gone) and a service, then mark each person Present, Excused or Absent, with a headcount box for walk-in visitors who aren't on any list. A running tally shows how many are in the room as you go. Saving the same date twice updates that register rather than creating a second one, so corrections during the week are just an edit. Every person's attendance rate is available from their row. With check-in, only the people who came get a mark, so a Sunday someone was not checked in at counts as missed once they were on the list; Sundays from before they were on it are not held against them. The register is for corrections and for marking people excused: if someone was checked in at the door after it was opened, saving it is refused and it asks to be opened again, so nobody is marked absent by mistake.

**Members** — everyone with an ACONSU account appears automatically with their details pulled live from their account; visitors without accounts can be added by hand. Shepherding can now **edit a member's details** (name, phone, level, department, birthday) — they're the office that finds out a number has changed. Email and password stay with the member, since changing an email from someone else's screen is how people get locked out. Alongside that sits the pastoral layer only shepherding keeps: address, emergency contact, attendance pattern, last contact date and private notes.

Someone with no app account (brought in from the list, added at the door or by hand) has the same two buttons: **Details** corrects their name, phone, email, level, programme, department and birthday, and **Care Notes** keeps the pastoral layer. Each form changes only what it shows, so saving one never blanks the other; once they are linked to an account, the list's own name and phone are kept untouched, so an Unlink gives them back.

**Messages** — everything sent through the app's contact form arrives here, with a reply-by-email button and a handled/unhandled state. A copy is emailed to the shepherding address set under Site Settings (falling back to the main contact address).

### Publicity

**Send an announcement** — one composer, two channels. "In the app" posts to the notification feed and pushes an alert to phones that allowed them; "SMS" texts everyone in the chosen audience who has a phone number on file. The audience can be everyone or a single department, and each option shows how many numbers it will actually reach before you send. A live counter shows the character count and how many SMS segments each recipient will be charged.

**Scheduled** — write it now, send it at the right moment: the night before a programme, or first thing on Sunday. The server checks for due announcements every minute and claims each one atomically before sending, so a restart mid-send can never double-send. Queued items can be cancelled; sent ones keep a record of what happened.

**Events** — publicity keeps the calendar current. Adding an event announces it automatically; editing one offers to post an "Event Update" so people know it moved.

**Testimonies** — members' testimonies land here for review, and publishing one puts it on the public wall. A copy of each new testimony is emailed to the publicity address under Site Settings.

**SMS log** — the last 200 messages the app tried to send and what became of each, so a failed batch can be understood after the fact.

### SMS setup (mNotify)

SMS goes through [mNotify](https://mnotify.com), a Ghanaian bulk-SMS provider, so delivery to MTN/Telecel/AT numbers is direct. Add to `.env`:

```
MNOTIFY_API_KEY=your_api_key
SMS_SENDER_ID=ACONSU
```

The sender ID must be registered with mNotify first and is capped at 11 characters. Numbers are normalised before sending, so `024...`, `+233 24...` and `233...` all work; anything that can't be a Ghanaian mobile number is skipped rather than charged for.

Leave these blank and the app still works: publicity can compose, schedule and target messages, and every intended recipient is logged as "skipped" — nothing is delivered until the credentials are set, and no send silently fails.

### Data privacy note

These portals see phone numbers, addresses, attendance and financial records — meaningfully more sensitive than anything the public site touches. Treat leadership passwords with the same care as the database password, and disable an account the day someone leaves the role.

## 18. Password reset, email notifications, image compression, and admin polish

This closing pass fills in the remaining day-to-day gaps:

**Forgot / Reset Password** — members who forget their password can now recover their account themselves at `/forgot-password.html`, no admin involvement needed. A reset link is emailed (valid for 1 hour), and the response is always the same generic message whether or not the email exists, so this can't be used to check who has an account. Requires SMTP setup (below) to actually deliver the email — without it, the request still completes safely but no email goes out.

**Email notifications** — the admin now gets a real email whenever someone submits a **join request, prayer request, testimony, or contact message**, in addition to seeing it in the dashboard. Sent to whatever address is set as **Contact Email** under Site Settings.

**Email setup (SMTP)** — add to `.env`:
```
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
MAIL_FROM=ACONSU <noreply@aconsu.org>
```
Works with any standard SMTP provider — Gmail (using an [App Password](https://myaccount.google.com/apppasswords), not your normal password), SendGrid, Mailgun, Zoho, etc. Leave blank and the app runs completely normally — password reset and admin notification emails just won't send until this is filled in.

**Image compression** — every photo uploaded anywhere in the app (media library, executive photos, member profile photos, shepherding record photos) is now automatically resized (max 1600px) and compressed before being stored, cutting Atlas storage usage significantly with no visible quality loss. Non-image files (PDFs, etc.) pass through untouched.

**Admin can now edit and delete members** — previously read-only. Name, phone, level, and department can be edited from the Members tab; email and password changes still require the member to do it themselves (deliberately — prevents an admin action from silently locking someone out of their own account).

**Pagination** — every admin and Shepherding portal table that can grow large (Members, Join Requests, Prayer Requests, Testimonies, Contact Messages, Notification History, Media Library, Departments/Events/Sermons/Pages, and the Shepherding Members/Finance tables) now paginates at 12–15 rows per page instead of rendering everything at once.

## 19. Design

The app's colour is a deep navy (`#0B1A43`) with the crest's gold flame as the accent; see section 38 for how an admin changes it. Headings use Fraunces (serif, for warmth and gravity); body text uses Manrope (clean, easy to read on mobile).

## 20. Multi-chapter platform (Phase 2 of the ACONSU platform spec)

What used to be a single-chapter app (one ACONSU-KNUST) is now built to run **many ACONSU chapters from one deployment**, each with its own members, events, finances, attendance and content, with a National Coordinator overseeing all of them. This section covers what changed and how to switch a live install over.

### Hierarchy

```
National Coordinator          — every chapter (env admin login doubles as this — see below)
      ↓
Chapter Coordinator           — role 'coordinator' — top authority in ONE chapter
      ↓
Chapter Admin                 — role 'chapterAdmin' — day-to-day admin (this is admin.html)
      ↓
Executive / Finance / Shepherding / Publicity / Welfare / Department Leader
      ↓
Members  →  Visitors
```

`coordinator` keeps its original database value on purpose (nothing that already exists had to be renamed) — its *meaning* changed from "read-only rollup" to "highest local authority," gaining approval powers (finance entry approval) and a chapter-wide announcement tool on top of the read access it already had.

### How chapter isolation actually works

Every chapter-owned collection (members, events, departments, finance entries, attendance, shepherding records, join/prayer/testimony/contact submissions, custom pages, sermons, executives, scheduled notifications, SMS logs) carries a `chapterId`. This is enforced **server-side**, not just hidden in the UI (section 43):

- `lib/roles.js` → `getActingScope(req)` decides, from the session alone, which chapter (if any) a request may touch.
- Every chapter-scoped route filters reads and stamps writes through `chapterFilter(req)` / `chapterIdForWrite(req)` — a chapter-scoped account can never read or write another chapter's row even by guessing its id in the URL.
- A `chapterId` in a request **body** is never trusted for who-owns-this — it's always derived from the session server-side.
- National-level accounts (the env admin login, or a real `nationalCoordinator` account) can act across every chapter, and must explicitly pick one (`?chapterId=`) for anything that only makes sense for a single chapter (like the Chapter Coordinator dashboard).
- Notifications and events can be marked national (blank `chapterId` / `isNational: true`) to broadcast to every chapter — everything else defaults to exactly one chapter, never "all of them," unless a route is explicitly a national one.

`test/smoke.js` has a dedicated "chapter isolation" section that spins up a second chapter with its own Finance/Shepherding/Coordinator accounts and asserts none of it is reachable from the first chapter's accounts, including by guessing a document id directly.

### What's new

- **National Coordinator portal** (`/national.html`) — create/edit/activate/deactivate chapters, assign or change a Chapter Coordinator (the outgoing one steps down to Chapter Admin rather than losing their account), a national dashboard with aggregated (never individually-identifying) per-chapter comparison, and national announcements.
- **Chapter Coordinator** (`/coordinator.html`, upgraded) — same dashboard as before, now genuinely scoped to one chapter, plus an Approvals tab (finance entries flagged pending) and a chapter-wide announcement composer.
- **Chapter Admin** — `/admin.html` now accepts sign-in from a `chapterAdmin` or `coordinator` portal account, not only the legacy env admin login. A national/env-admin session gets a chapter picker on the Leadership Accounts form; a chapter-scoped account is auto-confined to its own chapter with no picker shown.
- **Registration** (`/register.html`) — now asks for a chapter, a profile photo (compulsory, section 6), programme and hostel, and a new account starts as a **visitor**, not a full member.
- **Membership workflow** (Shepherding → Membership Workflow tab) — visitor → under review → accepted → assigned shepherd + active, matching section 7. Activating a member issues their membership number and a QR token (the digital membership card and QR attendance scanning that consume these are Phase 3 work — the data is ready for them).
- Public pages pick up which chapter they're showing via a small chapter-selector (`main.js`: `ensureChapterSelected`) — invisible with one active chapter, asks once a second chapter exists, and a signed-in member's own chapter always wins.

### Migrating an existing (single-chapter) install

```bash
node migrate-multichapter.js
```

Safe to re-run — it only ever fills in a **missing** `chapterId`, never overwrites one that's already set. It creates one `Chapter` document from whatever is already in Site Settings, backfills that chapter's id onto every existing document, and grandfathers existing member accounts straight to **active** membership (they already went through the old direct-registration flow, so demoting them to "visitor" would be wrong). Existing admin/member logins are completely unaffected — nothing about how they sign in changed.

### Deliberately not in this pass

Matching the spec's own phased rollout, this pass was the *foundation* (chapter model, isolation, hierarchy, registration, membership workflow, national/chapter portals). Phase 3–4 (below) built directly on it. Community Chat, Groups, Welfare portal, Volunteer scheduling, Live Services, Seminars, E-Book Library, per-chapter payment/donation integration, and the full mobile UX overhaul are still ahead (Phases 5–9 of the spec).

## 21. Core features + spiritual life (Phases 3–4 of the platform spec)

Built directly on the Phase 2 foundation — every new piece below is chapter-isolated the same way (server-side, not just hidden in the UI) and covered by `test/smoke.js`.

**Executive Portal** (`/executive.html`) — an executive signs in with their own portal account (role `executive`) and can only ever edit the one Executive record tied to that account, never anyone else's. Position/department changes are snapshotted into history automatically, the same pattern as a member's academic history. Executives submit events from here, which land in Publicity's review queue rather than publishing directly.

**Event workflow** (section 9) — `Event.status` now runs `draft → submitted → approved/rejected → published`. Events created directly by Admin/Coordinator/Publicity still publish immediately (status defaults to `published`, so nothing existing changed behaviour). Only an executive's submission enters the pipeline: Publicity reviews it (`/api/publicity/events/:id/review`), then publishes it separately (`/api/publicity/events/:id/publish`) once any flyer is attached — the public `/api/events` endpoint only ever returns `published` events to anonymous visitors. Flyers upload through the same placement system as department headers and show on the event's card, on `events.html`, and in a flyer strip on the homepage once published.

**Form Builder** (section 11, `/api/forms`, Publicity portal → Forms) — one generic engine (short text, long text, multiple choice, checkboxes, dropdown, date, time, phone, email, file) reused for event registration, travelling-event sign-ups, executive info, department activities and welfare, so a new kind of form never needs a new schema. Chapter Admin/Coordinator or Publicity can build one; anyone can fill one in; submissions are viewable per-form.

**QR digital membership card + attendance** (sections 13–14) — every active member's card (`/card.html`, linked from Profile) shows a real, scannable QR code (generated server-side via the `qrcode` package, encoding an unguessable token — never the member's id or email). Shepherding's Attendance tab gained a Quick Check-In card: camera scanning via the browser's `BarcodeDetector` API where supported, with a manual name-search fallback everywhere else (section 13 requires this fallback explicitly). Both paths call the same server-side check that identifies the member *and verifies their chapter* before recording anything — a chapter's shepherd can never check in another chapter's member, even with a valid code.

**PDF reports** (section 37, via the new `pdfkit`-based `lib/pdf.js`) — Finance gained a PDF sibling to its existing CSV export; Shepherding gained a per-service attendance report, an attendance-percentage report across a date range, and a membership roster, all downloadable straight from the portal.

**Bible Study** (`/bible-study.html`, section 16) — chapter-scoped entries (topic, date, scripture reference, study material, questions, notes, resources) that link straight into the existing Bible reader (`bible.html` now accepts `?book=&chapter=` for exactly this). Managed from the admin dashboard's new Bible Study tab.

**Sermon Notes** (`/sermon-notes.html`, section 17) — private, member-owned notes (title, preacher, date, scripture, notes, summary, key lessons, reflections). No admin or shepherding view of these exists on purpose — they're personal.

**Prayer Wall** (`/prayer.html`, section 18) — prayer requests now carry a `visibility` (public / private / shepherd-only / anonymous) instead of a plain private flag. Public and anonymous requests appear on a real wall where members can tap "I'm praying for you" (tracked per-member, only a count is ever shown publicly) and the original submitter — or Shepherding, for anonymous ones — can mark a request answered with an optional testimony that then shows on the wall.

### New dependencies

`qrcode` and `pdfkit` — both pure-JS, no native compilation, same class of dependency as the ones already here. `npm audit` flagged 4 pre-existing high/critical advisories in **nodemailer, sharp, and Capacitor's `tar`** dependency (none from these two new packages) — all three fixes are breaking-change major-version bumps to libraries real features depend on (email delivery, image compression), so I left them for a dedicated, tested pass rather than bundling a risky upgrade into this one. Worth prioritizing soon.

## 22. Community, care and giving (Phases 5–6 of the platform spec)

**Social platform icons** — the footer (and anywhere else `socialLinksHtml()` is used) now renders real Facebook/Instagram/YouTube/WhatsApp icons instead of "IG/FB/YT/WA" text, matching the app's existing icon style. Only ever shows a platform a chapter/settings record actually has a link for.

**Groups** (`/groups.html`, `/group.html`, section 20) — Bible Study, Prayer, Fellowship, Cell and other groups, distinct from Departments (a group can optionally sit under one). Each group has a leader — who is very often just a member with no portal login at all, so leader permissions are checked against the member session directly, not the staff-only role system. A group's own leader can update its meeting details, resources, post announcements and log meetings (with attendance) without needing Chapter Admin access; Chapter Admin/Coordinator/Publicity create groups and (re)assign leadership from the admin dashboard's new Groups tab.

**Community Chat** (`/chat.html`, section 19) — chapter-wide discussion topics and replies. Moderation is deliberately simple: hide a message (soft-delete — nothing is destroyed, it just stops showing, from the admin dashboard's Chat Moderation tab), lock a topic, restrict a member from posting further (toggle on the Members tab — they can still read, just not post), and members can report a message to flag it for review.

**Volunteer / Service Scheduling** (section 23) — Publicity assigns ushers/prayer team/media/musicians/protocol/transport/other roles per event (Events tab → Volunteers); a member sees what they've been asked to serve on their Profile page and confirms or declines.

**Member Milestones** (section 36) — birthdays already ran their own daily check; this adds the ones a human has to notice. An executive-appointment notification fires automatically the first time someone sets up their Executive profile. Shepherding can log a graduation, membership anniversary, or anything else worth celebrating from a new Pastoral Care tab, which posts a congratulatory notification to the chapter.

**Welfare** (`/welfare.html`, `/welfare-portal.html`, section 33) — a member submits their own request and tracks its status (never their internal case notes); Shepherding can raise a referral on someone's behalf during pastoral care without seeing the full welfare queue themselves — that stays confidential to Welfare Officers and Chapter Admin/Coordinator, the same boundary a real welfare team keeps. Welfare Officers get their own portal (`/welfare-portal.html`) rather than the full admin dashboard.

**Giving** (`/give.html`, section 32) — deliberately **not** a live payment gateway; nothing in this codebase charges a card or moves money on its own. A member is shown their chapter's real MoMo/bank details (set by National/Chapter Admin under chapter payment config) and logs what they sent — Finance then reconciles each claim from a "Giving Claims" tab into a real ledger entry (or rejects it). This is the same honest, manual-first pattern already used for SMS/email: real, working, and upgradeable to a real gateway later without needing to be torn out.

All of the above is chapter-isolated the same way as everything else in this app, and `test/smoke.js` proves it end-to-end (a member can't read a group they haven't joined, a hidden chat message stays hidden, Finance can't browse the welfare queue, a confirmed gift actually moves the ledger by the right amount, and so on).

## 23. Reliability and security maintenance

The Phase 5–6 community routes now live in focused modules under `routes/` (`groups.js`, `chat.js`, and `member-services.js`). They are registered by `server.js` with the existing authentication and chapter-scoping helpers injected, so the app retains one authoritative session and permission model rather than creating parallel middleware.

This maintenance pass also closes direct-ID chapter-isolation checks for groups, chat topics/messages, and volunteer assignments. A logged-in member must now belong to the same chapter before any of those records can be read, joined, changed, reported, or responded to.

The dependency upgrade moves Nodemailer to 9.x, Sharp to 0.35.x and Capacitor to 8.x. At the time of the upgrade, `npm audit --omit=dev` reported **0 vulnerabilities** and the complete smoke-test suite passed. Android/iOS builds should be synced and built in their native toolchains after pulling this update (`npm run cap:sync`); no payment, email, image, or app data migration is required.

**Checks to run before pushing:** `npm test`, `npm run lint` (the code checker: a name used but never defined, a function defined twice, code that cannot run; never style) and, for anything on screen, `npm run ux`. CI runs all three, and each one fails the build.

## 24. Media & Content Hub (Phase 7 of the platform spec)

Phase 7 establishes a comprehensive multimedia and resource platform across all ACONSU chapters, with centralized management and granular chapter/national scoping.

### What's included:

- **Live Services** (`/content.html?kind=live_service`, section 24) — embeds responsive YouTube and Facebook livestreams directly in the app, with real-time live status badges and direct stream links. Administrators and Publicity officers can update stream links dynamically without code modifications.
- **Seminars & Workshops** (`/content.html?kind=seminar`, section 25) — multi-stage learning cards supporting the *Snapshot Image ➔ Short Video Preview ➔ Watch Full Session* workflow, with downloadable presentation notes.
- **E-Book Library** (`/content.html?kind=ebook`, section 28) — curated publications library with interactive category filter pills (*Bible Studies, Christian Growth, Devotionals, Leadership, Church History, ACONSU Publications*), in-page search, and direct GridFS PDF downloads.
- **This Week at ACONSU** (`/content.html?kind=weekly_highlight`, section 27) — high-visual highlight strip featuring chapter outreach, fellowship moments, campus events, and celebrations.
- **Founders & Church Heritage** (`/content.html?kind=founder`, `/content.html?kind=church_info`, `/content.html?kind=aconsu_info`, sections 29–30) — dedicated historical profiles and documentation celebrating the founders of the union, the history/vision/mission of The Apostles Continuation Church, and the national ACONSU campus network.
- **Content Manager Portal** (`/content-manager.html`, sections 10, 24–31) — full-featured media management portal with:
  - Drag-and-drop cover photo and PDF document uploads stored directly in MongoDB Atlas GridFS.
  - In-place editing (`PUT /api/admin/content/:id`) with pre-filled forms.
  - Draft vs. Published toggle and category tagging.
  - Type-filter tabs and live search bar.
  - National broadcast switch (`isNational`) for the National Coordinator.
- **Navigation & Discover Integration** (sections 40, 42) — Live Services, Seminars, and E-Books are wired directly into `/more.html` and the Discover page (`/discover.html`), with global search indexing across all published ContentItems.
- **Publicity Portal Linkage** — a dedicated **Media & Content** management tab embedded directly in the Publicity Portal navigation (`/publicity.html`).
- **Feature Flag Gating** (section 39) — National Coordinator can globally toggle `liveStreaming`, `seminars`, and `ebooks` on or off via `/api/national/features`.
- **Automatic Storage Cleanup** — deleting any content item via `DELETE /api/admin/content/:id` automatically deletes its associated cover image and PDF document from GridFS, preventing orphaned storage leaks.

## 25. National Management (Phase 8 of the platform spec)

Phase 8 completes the National Coordinator's toolkit with real-time oversight, historical reporting, feature-flag governance, and cross-chapter announcements — all scoped so that sensitive per-member data never leaves the chapter that owns it (section 38).

### National Dashboard (`/national.html` → Dashboard tab)

A live, aggregated overview across every chapter:
- Total / active chapters, total members, total visitors, executives, upcoming events, and the national financial balance.
- Per-chapter comparison table showing member counts, visitor counts, executive counts, upcoming events, last service attendance, and running balance — never individually-identifying data.
- Generated-at timestamp so the viewer always knows how fresh the numbers are.

API: `GET /api/national/dashboard` (requires `nationalCoordinator` or the env-admin session).

### Chapter Management (Chapters tab)

Create, edit, activate/deactivate chapters, and assign or change each chapter's Chapter Coordinator — all from one screen.

| Action | API |
| --- | --- |
| List all chapters | `GET /api/national/chapters` |
| Create a chapter | `POST /api/national/chapters` (body: `{ id, name, institution?, location?, ... }`) |
| Edit a chapter | `PUT /api/national/chapters/:id` |
| Activate / deactivate | `PATCH /api/national/chapters/:id/status` (body: `{ status: "active" \| "inactive" }`) |
| Assign coordinator | `POST /api/national/chapters/:id/assign-coordinator` (body: `{ username, name, password }` for new, or `{ staffId }` to promote existing) |

Assigning a new coordinator automatically steps down the previous one to Chapter Admin rather than deleting their account.

### Feature Configuration (Features tab)

The National Coordinator controls which optional modules are available platform-wide. A disabled module remains safely stored — it is simply not offered publicly.

Available toggles: Bible, Bible Study, Events, Donations, Welfare, Community Chat, E-Books, Live Streaming, Attendance, Seminars, Prayer Wall, Groups, Departments.

| Action | API |
| --- | --- |
| View current flags | `GET /api/national/features` |
| Update flags | `PUT /api/national/features` (body: `{ modules: { ebooks: false, ... } }`) |

Only recognised boolean keys are accepted — a crafted request cannot add arbitrary configuration fields.

### National Reports

**Live overview** (Reports tab) — chapter-level comparison only, never a list of individual members or finances:

`GET /api/national/reports/overview` → returns per-chapter active members, visitors, event count, services recorded, and open welfare requests.

**Historical snapshots** — persist a point-in-time snapshot of the live dashboard into a `NationalReport` document, useful for tracking growth trends over weeks/months:

| Action | API |
| --- | --- |
| Take a snapshot | `POST /api/national/reports/snapshot` (optional body: `{ region, continent }`) |
| Retrieve history | `GET /api/national/reports/history?from=YYYY-MM-DD&to=YYYY-MM-DD` |

Each snapshot captures total chapters, active chapters, total members, total visitors, national balance, and per-chapter breakdowns at the moment it's taken.

### National Announcements (Announcements tab)

A single composer that reaches every chapter at once — for anything that isn't chapter-specific. Each Chapter Coordinator has their own chapter-wide announcement tool for local news.

`POST /api/national/announcements` (body: `{ title, body, channels: ["app", "sms"] }`)

Channels: `app` posts to the notification feed and fires push alerts; `sms` texts every member with a phone number on file. Blank `chapterId` ensures the notification appears in every chapter's feed.

### Alumni wall, weekly spotlight and monthly theme (Alumni and Monthly Theme tabs)

Church-wide, like the founders: no chapter filter on reads. Code lives in `routes/church-life.js`; the pure rules (ISO week, month key, who is celebrated next) in `lib/churchLife.js`.

- **Alumni ask to be listed** from the website or the app (`POST /api/public/alumni-requests`, no account needed): a photo, a name, a few lines, optionally what they do now / class / a private contact, and a consent box. A hidden field catches bots, 5 requests an hour per device, at most 200 waiting, links and non-images refused, and the photo is re-encoded so its location data is dropped. The browser-facing CORS allow-list is `SITE_ORIGINS` (default `https://rhhas-knust.github.io`).
- **Two admins can approve** (the same handlers behind two doors, in `mountAlumniReview`): **National** (`/api/national/alumni`) for any chapter, and a **chapter's own admin or coordinator** (`/api/admin/alumni`) for their chapter only. Another chapter's id is simply "not found". Approve, edit, decline (the photo is deleted), unlist, remove, or add someone directly (a chapter admin's always lands in their own chapter). Choosing the week's spotlight stays with National. Approved people show on the public wall, in the app's members-only Alumni Connect, and, after the next refresh, on the chapter website. The private contact never leaves the server (`publicAlumnus()` is a whitelist).
- **One alumnus is celebrated each ISO week**, chosen the first time anyone asks and then fixed. Whoever has waited longest goes next, so nobody has a second turn before everyone has had a first. National can pin someone (`/api/national/alumni/spotlight/pin`) or hand the week back.
- **Monthly theme**: title, scripture, a few lines and up to six prayer flyers, for a month (`YYYY-MM`), written ahead of time if wanted. National can write it directly (`PUT /api/national/themes/:month`, live at once). A **chapter's admin can only propose** one (`PUT /api/admin/themes/:month`): it is `pending`, shown nowhere, until National approves it (`POST /api/national/themes/:id/decision`), or declines it with a reason the chapter admin sees and can correct. Once approved a chapter can no longer change it, and approving a second chapter's proposal for the same month replaces the live one, so a month never has two. `GET /api/public/theme` returns the current month's approved theme only; a month with none returns nothing rather than last month's.
- **The website** is static and never asks the app while someone is looking. `GET /api/public/site-feed?chapter=<id>` is read by a scheduled GitHub Actions job (`site/tools/sync-feed.js`, every three hours) that saves it into the site as plain files. See `site/README.md`.

### Schemas

Two dedicated schemas support this phase:

- **NationalFeature** — `{ key (unique), enabled, description }` with timestamps. Backs the feature-flag toggle UI.
- **NationalReport** — `{ reportDate, region, continent, metrics (Mixed) }` with timestamps. Stores historical snapshots for trend analysis.

### Security

All national routes require `rolesLib.requireNational`, which accepts either:
1. A `StaffUser` account with role `nationalCoordinator`.
2. The legacy env-admin session (`ADMIN_USERNAME` / `ADMIN_PASSWORD`).

A Chapter Coordinator, Chapter Admin, or any chapter-level role receives `401` — `test/smoke.js` verifies this explicitly.

## 26. Mobile UX Overhaul & Native App / PWA Polish (Phase 9 of the platform spec)

Phase 9 polishes the ACONSU platform into a smooth, responsive, native-feeling mobile experience across Progressive Web App (PWA) installs, Capacitor iOS/Android native wraps, and mobile browsers.

### What's included:

- **Enhanced Service Worker & App Shell (`sw.js` — `aconsu-v6`)**:
  - Expanded `APP_SHELL` pre-caches all public interfaces added across Phases 3–8 (`content.html`, `welfare.html`, `groups.html`, `group.html`, `chat.html`, `bible-study.html`, `sermon-notes.html`, `card.html`, `give.html`, `department.html`, `forgot-password.html`, `reset-password.html`, and all icons).
  - Explicit `LIVE_ONLY` bypass for all administrative and leadership portals (`admin.html`, `coordinator.html`, `finance.html`, `shepherding.html`, `publicity.html`, `national.html`, `executive.html`, `welfare-portal.html`, `content-manager.html`) ensuring sensitive session states are never served from a stale cache.
  - Automatic cache cleanup on version change.
- **Web App Manifest Shortcuts (`manifest.json`)**:
  - Direct quick-action shortcuts for Events, Bible Reader, Media & Content Hub, Prayer Wall, and Community Groups.
  - Configured categories (`lifestyle`, `social`, `books`, `education`) and standalone display modes.
- **Mobile Touch Polish & Bottom Sheets (`style.css`)**:
  - **Notch & Safe-Area Inset Support**: `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` integrated into headers, bottom navigation bar, and modals.
  - **Mobile Bottom Sheets**: Modals on mobile viewports (`<600px`) automatically morph into sliding bottom sheets (`slideUpSheet` animation) anchored to the bottom with touch-friendly padding.
  - **Touch Active States**: Subtle micro-scaling feedback (`transform: scale(0.97)`) on buttons, tiles, cards, and bottom navigation icons with tap-highlight suppression (`-webkit-tap-highlight-color: transparent`).
  - **Momentum Scrolling**: `-webkit-overflow-scrolling: touch` and smooth scrolling across all containers.
- **Native Hardware APIs & Network Status (`main.js`)**:
  - **Haptic Feedback**: `triggerHaptic()` triggers micro-vibration pulses (`navigator.vibrate`) on tab taps and user confirmations on supported devices.
  - **Native Web Share API**: `shareContent()` provides one-tap sharing for events, sermons, scriptures, and testimonies with automatic clipboard copy fallback.
  - **Live Online / Offline Detection**: Real-time listeners automatically notify the user with non-intrusive toast indicators when connectivity drops (`📡 You are currently offline`) and resumes (`⚡ Back online!`).

## 27. Map links: where to find us

Wherever a place is typed (a chapter's meeting place, an event's location, where a department or a group meets, a group's meeting log) there is a **Map link** box beside it. Paste the Share link from Google Maps (find the place, press Share, then Copy link). Apple Maps and OpenStreetMap links work too, and so does Google's "Embed a map" snippet, which gives the exact pin.

Wherever the place is shown, people then get:

- **Open in Maps**: the link as the chapter gave it. On a phone it opens the maps app, where directions are.
- **Show the map here**: the map inside the app. It loads only when pressed, so Google sees nothing and no data is used until someone asks for it (the privacy and cookies pages say so).

ACONSU-KNUST starts from the link its website already uses (`site/chapter.js`, the "Open in Maps" for the Acci Ayeduase Auditorium), so the website and the app point at the same hall. That is filled in at start-up only where the chapter has left the box blank; a chapter's own link is never replaced.

How it works (`lib/maps.js`, `checkMapLink` in `server.js`):

- Every save that carries `mapUrl`, by any route, as JSON, a plain form or alongside an upload, is checked once on the server: only a map service's own `https` address is kept, anything else is refused with a reason shown beside the box.
- The spot the app draws (`mapPlace`) is worked out on the server from the link and never taken from the request.
- A short share link (`maps.app.goo.gl/...`) does not say where it points, so the server follows it in the background, one redirect at a time and only while every hop stays on a map service. Until then the page offers the link (and, for a chapter's meeting place, a map searched by its name and address). Set `MAP_LINK_RESOLVE=off` to stop the server following links (the tests do).
- The page checks the link again before linking or framing it, and the content security policy lets a frame load only from Google.

## 28. Your data: download it, or delete your account

The privacy page promises that a member can have their account and personal information deleted. This is how that promise is kept.

**On the profile page**, under **Your data**, a member types their password and can:
- **Download my data**: one file with everything ACONSU holds about them (their profile, notes, requests, messages, giving, Sundays, care record, and what they sent before they had an account, found by their email or phone). Other people's names and ids are left out of shared records.
- **Delete my account**: they also type DELETE. Their account goes, and with it what is theirs alone; they are signed out on every phone.

**The chapter admin's Delete member** does exactly the same erasing. It used to remove only the member record and photo.

What erasing does (`lib/eraseMember.js`, `PLAN` lists every record type):
- deleted: their notes, forms, posts, messages, requests, registrations, care record, devices, photos, and what they sent without an account (matched by email or phone in their chapter);
- kept without their name: money (the books must still add up), a Sunday mark (the count must stay right), a chat topic others wrote in;
- they come off groups, meetings, prayer lists, and anyone they shepherded;
- a leadership login linked to them is closed and signed out, and its roster card shows the office as vacant until it is handed over.

**Old things are cleared every day** (`lib/retention.js`): notifications, the record of texts sent and contact-form messages after 12 months, chat messages after 2 years. Each can be changed in days (`RETAIN_NOTIFICATIONS_DAYS`, `RETAIN_SMS_LOG_DAYS`, `RETAIN_CONTACT_MESSAGES_DAYS`, `RETAIN_CHAT_DAYS`; 0 keeps that kind for ever), and the privacy page states the same numbers (a test checks they match). It runs a minute after the app starts and then daily, under a lock in the database (`lib/jobLock.js`) so that when two copies of the app are running, only one does it.

`test/privacy.js` reads every schema and fails if a field holding a member's id (any field with `memberId` in its name) is not covered by `PLAN`, so a new record type cannot be added and forgotten. Both actions ask for the password again and are limited to a few tries an hour (`PRIVACY_RATE_LIMIT_MAX`, default 5).

## 29. Leaders' sign-in: a second step, rests after wrong tries, 12-character passwords

**Second step.** After their password, a leader can be asked for the six-digit code an authenticator app on their phone shows (Google Authenticator, Microsoft Authenticator and the like; the standard time-based code, `lib/totp.js`, checked against the standard's own test values). It is set up on **My Account**: password again, scan the QR code, type the first code, save the ten recovery codes (each works once; only their hashes are kept). A code works for its 30 seconds and one step either side, and never twice.

**Who needs it** (`lib/secondStep.js`): the National and Chapter Coordinators, chapter admins, Finance, Shepherding and Welfare accounts, and executives whose office reaches the books (President, Financial Secretary, Treasurer). Anyone else may turn it on, and off again.

**Rolled out gently.** With `ENFORCE_LEADER_2FA` blank, the portal only asks, with a banner. Set it to `on` and each of those leaders gets 14 days (from that day, or from when their account was made), counted down in a banner; after that, signing in opens only the screen to set it up. Nobody is locked out on the day, and sessions already open carry on.

**A lost phone.** Sign in with a recovery code. Out of codes: the Chapter Coordinator (or chapter admin, or National) presses **Reset second step** on the leadership accounts list. That is written on the account's own log with who did it, the holder is signed out, and they set it up again at their next sign-in. Nobody can reset their own.

**Wrong tries.** Five wrong passwords or codes in a row and the account rests: a minute, then two, four, eight and so on up to an hour. This is on top of the limit per address. The account's log says so, the accounts list shows it, and **Unlock** there clears it.

**12 characters.** A leader's password needs at least 12 characters wherever it is set (by them or for them). Existing shorter passwords keep working until they are changed. Members' passwords stay at 8.

**Not covered:** the administrator login set in the server's settings (`ADMIN_USERNAME`/`ADMIN_PASSWORD`) has no account to hold a second step. Give it a long password and use a National Coordinator account for day-to-day work.

## 30. Chapter walls in the data layer

Every read or write through `lib/repo.js` on a record that holds people's data or a chapter's own work (members, leadership accounts, care records, the books, registers, welfare, giving, prayer requests, messages, groups, chat and the rest: `CHAPTER_SCOPED`) must say which chapter it is about, with a `chapterId` in its filter (or, for a create, in its data). A call that means every chapter says so with `repo.allChapters()` (National's totals, the scheduled jobs, public content when no chapter is chosen), and a member reaching their own record by the id in their signed-in session says `repo.ownRecord()`. Both are a symbol the database never sees. Anything else is refused with an error naming the place in the code.

Not walled: the chapters themselves and what is union-wide or public by design (Alumni Connect and the alumni wall, monthly themes, events, sermons, pages, content, departments, the roster cards, founders, the council, notifications).

National keeps its reach: totals and comparisons across chapters, and any one chapter's records once it is chosen, as `GOVERNANCE_TIER_REVIEW.md` describes; it does not see members of every chapter merged together.

`test/chapter-wall.js` checks the rule, reads every data-layer call in the code without running it (458 on walled records) and fails if one leaves its chapter out, and checks a chapter admin cannot reach another chapter's records. The whole test suite runs with the wall on, so a route that turns out chapterless at run time fails its test. Wiring this in found and closed one real gap: a chapter admin could mark another chapter's prayer request answered by its id.

If a page breaks in production with `Chapter guard` in the logs, set `CHAPTER_GUARD=warn` on Render to let it through while it is fixed (each place is logged once), then remove it.

## 31. Sharing to WhatsApp, with link previews

A Share button on every event, every sermon and every public prayer request, on the verse of the day, and Invite a friend on the home page and the profile (`public/js/share.js`). It opens the phone's own share sheet when it has one, which includes WhatsApp, and goes straight to WhatsApp otherwise. The link is the app's chosen address (`PUBLIC_BASE_URL`, given to the page by `GET /api/public/address`), or the page's own while there is none. No tracking parameter is ever added.

A link to an event or sermon opens on that event or sermon, and when it is pasted into a chat the preview shows it: the shareable pages (`PAGES` in `routes/share.js`) are sent with Open Graph tags filled in, with the event's flyer as the picture. A draft or missing event gets the events page's own preview. `og:url` and the canonical link are only given once an address is chosen, so a preview never names the stand-in.

Counts, not tracking (`lib/metrics.js`): each share adds one to that day's count for its kind, and the sign-up form adds one to "sign-ups started" the first time someone types in it. A row is a kind, a day and a number; nothing about who is kept. Only the keys in `KEYS` are stored. The National Health panel reads them.

`test/share.js` checks the counts, the address and the previews (including that a draft never shows); `test/share-ui.js` checks the button in a browser.


## 32. Today screens and first steps for leaders

Every leaders' portal (Coordinator, Finance, Shepherding, Publicity, Welfare, Executive) opens on **Today**: at most five big buttons for what that office does each week, each showing how many are waiting where there is such a number ("1 Confirm giving: claim waiting"). Everything else is in the menu under **All tools**, folded away on a phone, with an All tools button on Today to open it. The chapter admin gets the same five buttons at the top of its dashboard. The Treasurer and the Financial Secretary still land on their money, as before; Today is first in their menu. The reminder about a starting password or a missing second step now shows on Today, so every leader sees it first.

Under the buttons, a new leader gets **First steps in this office**: three to five screens to open, then the how-to video (`public/video/how-to-aconsu.mp4`). A step ticks itself off when its screen is opened, from the list or the menu, and the list can be hidden. It is kept on the account (`StaffUser.firstRun`, per portal; the env admin's on a `SystemState` row), so it follows the person to another phone (`routes/today.js`, `GET`/`POST /api/portal/first-run`).

This is only a layout (`public/js/today.js`, each portal's `today` in its own script). No panel or permission changed. Every count is read from a route that portal's screens already read, so a count this account may not see is left off; `test/today.js` fails if a Today count reads any other route. `test/today-ui.js` signs into all seven at phone width.

## 33. National's Health panel

National Portal, **Health** (National only, `GET /api/national/health?days=7|28|90`, `routes/health-panel.js`): is the app doing its job? Sign-ups finished beside sign-ups started, members active in the last 7 days (opened the app signed in, from `lastActiveDate`), shares by kind, and giving claims by where they stand (waiting, confirmed, turned down), for the period asked for, week by week and chapter by chapter.

Counts only. Shares and sign-ups started are the day counts in `lib/metrics.js` (union-wide; nothing about who); the rest are totals worked out from the records the app keeps anyway. No cookie, no outside service, and no name or id in the response (`test/share.js` checks). Sign-ups started are counted only from this release on, and the panel says so while finished outnumbers started.

## 34. The visitor QR code at the door

Shepherding makes a QR code for one service on one day (**Sunday Check-In**, Visitor QR code) and shows it on a phone or prints it. A visitor scans it with their own phone, which opens a short form in the browser (`public/welcome.html`, on its own: no app shell and no install prompt). They give their name and phone number (needed), what they study, their hall or hostel and how they heard about us (optional), and tick to agree that Shepherding may keep them. They are then checked in to that service, and the thank-you screen links to the website: when and where we meet, what is coming up, the home page, and Create a full account.

- **Already on the list:** the same phone number with a name that agrees ("Ama" and "Ama Owusu") is that person, member or list record, checked in as themselves; nothing new is kept. This is the same rule as adding a newcomer at the door (`attendance.findOnList`). A known number with a name that does not agree is added as someone new rather than checking somebody else in. Members are still checked in at the door as before.
- **Someone new** is added to the chapter's list as new (`origin: 'qr'`, `consentedAt`), with a note of the day and how they heard, for Shepherding to follow up.
- **The answer is the same** either way, so the form cannot be used to find out who is on the list.
- **The code** (`DoorCode`, chapter-walled) carries a random token, never an id. It works only on its own day, Shepherding can replace it (the old one stops at once) or turn it off, anyone working the door can show it, and only Shepherding makes it. Per-network limit `DOOR_CHECKIN_LIMIT_MAX` (default 60 per 10 minutes), at most 500 check-ins per code, and a hidden field that catches scripts.

`test/door-checkin.js` (in `npm test`) and `test/door-ui.js` (two phones: Shepherding and a visitor).

## 35. A shorter sign-up, signing in by phone, and the photo straight after

Signing up asks for a **name, a phone number, the chapter, a password** and agreement to the Terms. An **email address is optional**. Programme, level, hall, birthday and "I have finished my studies" moved to the profile, which asks for them gently ("A few more details, when you have a minute", with Not now) and never requires them. The password stays required until a chapter's own SMS works (Phase 5b).

- **The photo** is not on the form but is still required: sign-up goes straight to `photo.html` (take one or choose one), and until there is a photo every page of the app sends a signed-in member back there, remembering where they were going (`/api/auth/me` says `needsPhoto`; `POST /api/member/photo`). The privacy pages, the Terms and the photo step are let through.
- **Signing in** takes a phone number (024..., +233 24..., 233 24..., all one number: `lib/phone.js`) or an email address. A wrong password and a number nobody has get the same answer. Accounts from before keep signing in with their email and password.
- **One account per phone number** (Ghanaian mobile numbers) and per email address, among accounts that have one. A number from another country needs an email address to sign in with. The profile can no longer blank the number (it used to, whenever the form left it out), and changing it to another account's is refused.
- **On start-up** (`lib/memberAccount.js`, in the background): the old member email index, which made an email compulsory, is replaced by one that is unique only among accounts with an email; and older accounts get the phone key they sign in with. Both only add and are done once; `scripts/member-accounts.js` does the same by hand, with a dry run first. `phoneKey` then follows `phone` on every save and update (schema hooks).

`test/signup.js` (in `npm test`) and `test/signup-ui.js` (the whole journey on a phone). The older suites sign their people up with an email only; the test harness gives each such sign-up a phone number of its own.

## 36. Codes by text: sign in, a new password, sign up without one

Where a member's chapter can send texts (its own mNotify account, or the shared one in `MNOTIFY_API_KEY`), the sign-in page offers **Sign in with a code by text instead**, and **Forgot password?** takes a phone number and texts a code to choose a new password with (an email address still gets the link). Where it cannot, the pages say so plainly and offer the password and email instead (`GET /api/auth/sms-status`).

**Signing up without a password** is offered only where the chapter has **its own** SMS account (the decision of 30 October): the sign-up form texts a code to the number, and the code takes the password's place. Such an account signs in with codes; its profile offers to set a first password without asking for an old one, and Download my data / Delete my account confirm with a code instead of the password.

How the codes work (`lib/smsCode.js`, `routes/phone-signin.js`):
- 6 digits, from a secure random source; only a keyed hash is stored (HMAC with `SESSION_SECRET`); 10 minutes; once; 5 wrong tries end it.
- No more than 3 codes to one number in 15 minutes or 10 a day, counted whoever asks, plus a per-network limit (`SMS_CODE_LIMIT_MAX`, `SMS_CODE_TRY_LIMIT_MAX`).
- **No account enumeration:** asking for a code gives the same answer, at the same speed, whether or not anyone has the number; nothing is sent unless someone does. A number shared by two older accounts cannot choose between them: email and password instead.
- **Never in a log:** the SMS log records "ACONSU signin code (not kept)", not the code (Publicity can read that log). On a development machine (`NODE_ENV` not `production`) the code is also printed in the server console, to try it without texts; never in production.
- A new password by code signs out every device that was signed in.
- Ghanaian numbers only (`lib/phone.js`); a number from another country is never texted.

`test/sms-codes.js` (in `npm test`) answers the SMS provider itself and reads the codes from the texts; `test/sms-ui.js` walks all three journeys on a phone.

Not tested here: a real text arriving on a real phone through mNotify.

## 37. Giving, with or without an account (manual)

Anyone can give (decisions of 30 October: manual only, no Paystack or other paid provider until the owner asks; giving without an account allowed). The Give page shows the chapter's own Mobile Money number (Welfare's for tithe), the giver sends from their own MoMo or bank app, then says what they sent and from which number and network.

- **Without an account:** their name, the number they sent from, and agreement to keeping them with the gift. They get a **receipt on screen at once** and a **link of their own** (`give.html?receipt=...`) to see later whether it arrived; it shows only their first name, the amount and where it stands. Per-network limit `GIVING_GUEST_LIMIT_MAX` (default 10 an hour), a hidden field for scripts, Ghanaian numbers only.
- **Finance (or Welfare, for tithe) confirm what arrived**, in the same queues as members' gifts (marked "No account", with the number). The confirm dialog asks for **the amount the account received**, filled in with what the giver said; the books hold what arrived, and the gift keeps both. A guest's receipt then goes to their number by **SMS** where the chapter can send texts; members are told in the app as before. Also in reconciliation batches.
- **Provider interface** (`lib/payments`): `createCharge`, `verifyWebhook`, `parseEvent`, chosen by `PAYMENT_PROVIDER`. Only `manual` exists, which charges nothing and takes no notifications. A provider other than manual runs as a sandbox unless `PAYMENT_MODE=live`.
- **The webhook route** (`POST /api/payments/webhook/:provider`) is ready for a provider added later and answers "not found" for manual. It reads the body itself, before the JSON parser, so the signature is checked against the exact bytes; refuses a wrong signature, a reference the app never gave out, and another chapter's; records a provider's retry once (claimed in one step); never counts a different amount (it waits for a person); and puts a paid gift in the books as **pending, `source: 'online'`**, for a person to approve, like any money in. Tested with a stand-in provider that exists only in `test/giving.js`.
- **Payments setup** (chapter admin, Chapter Settings): how giving is paid, and for a provider later, the exact address to paste into its dashboard (from `lib/baseUrl.js`). `/api/health` reports the giving mode.

`test/giving.js` (in `npm test`) and `test/give-ui.js` (a guest gives on a phone, Finance confirms, the receipt link updates).

## 38. The app's colour (navy by default, and an admin can change it)

The whole palette comes from **one colour**. The default is the navy `#0B1A43`.

- **Who chooses.** The national admin sets the union's colour in **Global Settings, App colour**. A chapter admin can set their own in **Chapter Settings, App colour**, or leave it on "Use the national colour". A chapter that chooses nothing follows the national one.
- **How.** Pick one of the suggestions (midnight navy, royal blue, teal, forest green, burgundy, violet, charcoal) or type any `#RRGGBB`. The page recolours as soon as you choose, so you see it before saving.
- **It cannot be made unreadable.** `lib/brand.js` turns the colour into every colour the stylesheet uses, light and dark, and checks each text-on-background pair against WCAG 2.2 AA (4.5:1). A colour too light to carry white button text is darkened until it can, and the picker says so. `test/brand.js` tries 5,760 colours across every hue and fails if any palette comes out below AA.
- **How it reaches a page.** Every page loads `/theme.css` (served by `routes/brand.js`, checked with the server each time) right after `style.css`; `public/js/brand.js` asks for the visitor's chapter's version as early as it can. `style.css` also carries the default palette as a fallback, kept in step by `node scripts/sync-brand-css.js` (a test fails if it drifts).
- **Where it does not reach.** Things that are files, not pages, cannot follow an admin's choice: the installed app's icon and splash screen, the Android launcher icon, the manifest's browser-bar colour, the marketing site in `site/` (it is a separate static site), and the how-to video. These are the default navy. Changing the default means `DEFAULT_BRAND` in `lib/brand.js`, `node scripts/sync-brand-css.js`, and the files below.
- **The emblem.** `scripts/recolor-brand.js` recoloured the crest and every icon from purple to navy (the flame and torch are untouched). The originals are in `design/brand-original/`; copy one back over its file to undo. The how-to video and its poster were not remade and still show the old colour.
- **Verse cards.** The first card background is now "App colour", drawn in the viewer's chapter's colour. A shared link that still says `style=purple` gets it.

## 39. With no signal: the offline outbox

Sunday check-in at the door, prayer requests and the contact form keep working without signal (BUILD_PROMPT_OPUS item 8). What cannot be sent is kept on the phone (IndexedDB, `public/js/outbox-core.js`), shown as **waiting to send** (a line at the foot of the page; a check-in shows it on the person's row), and sent by itself, **in the order it was made**, the moment the phone is back online: by the page (`public/js/outbox.js`), or by the service worker even if the page was closed (Background Sync, where the phone supports it).

- **Never twice:** each queued request carries an `Idempotency-Key` made once on the phone. The server (`lib/idempotency.js`) keeps the first answer to each key for a day and gives it again, with `Idempotent-Replay: true`, without doing the work again; a second copy arriving while the first is still being handled is told to try again (409). So a request that reached the server but whose answer was lost on a bad connection still counts once. Keys are per person, method and path; requests without one are handled as before. Used on `/api/prayer-requests`, `/api/contact` and the door's `/api/attendance/mark`, `unmark`, `newcomer` and `scan`.
- **Order:** while anything is waiting, new submissions queue behind it. Something the server turns down for good (a 4xx) is taken out and reported; no signal, a busy or sleeping server (409, 429, 5xx) waits for the next try.
- At the door, a check-in made offline has no Undo until it is sent; the screen catches up with the server once everything has gone.
- The leaders' portals are not kept for offline opening (they never were): this covers the signal dropping while the check-in screen is open, which is what happens in a full hall.

`test/outbox.js` (in `npm test`) and `test/outbox-ui.js` (a phone goes offline: a prayer request and three check-ins are kept, then sent once the phone is back; an answer lost on the way back still counts once). Not tested here: Background Sync with the page closed (needs a real phone).

## 40. server.js, in smaller files

`server.js` is being taken apart into `routes/`, one area at a time, each moved **unchanged** (BUILD_PROMPT_OPUS item 9). Done so far: payments (`routes/giving.js`), a member's own account (`routes/member-account.js`: sign-up, sign-in, profile, photo, password, Download my data, Delete my account) and notifications (`routes/notifications.js`: the `createNotification` helper every part of the app uses, the feed, push subscriptions, the main admin's notification). Each file exports a `register...(app, deps)` function; what it still borrows from `server.js` (limiters, session helpers, upload settings) is passed in by name, so nothing is hidden.

The smoke suite reads `server.js` and `routes/*` together, so a rule it checks is found wherever the route now lives. Moving a route changes nothing a person sees, which is what the full test run and the browser suites are for.

## 41. Only the app's own scripts run

The browser runs scripts from this app's own files and nothing else (`lib/securityHeaders.js`): no script written into a page runs, and no `onclick=` or other `on...=` attribute does either (`script-src-attr 'none'`). So text that slips into a page (a name, a prayer request, a post) can never run as code, even if a page forgot to escape it.

- **Every page's own script is a file**, `public/js/pages/<page>.js`, loaded at the foot of the page as before. A button that used to go somewhere with `onclick=` now carries `data-href="/page.html"` (handled in `main.js`); one that opened a panel carries `data-open-panel` (`portal.js`). Buttons drawn by a script get their listener from that script.
- **Two exceptions, each allowed by its exact fingerprint (sha256) and nothing else:** the few lines at the top of every page that set light or dark before the page is drawn (they must run before anything loads), and the offline page's few lines (it is shown when nothing can load). If either is changed, the browser refuses it until the fingerprint in `lib/securityHeaders.js` is changed to match. To work out the new one: `node -e "const s=require('fs').readFileSync('public/index.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1]; console.log(require('crypto').createHash('sha256').update(s).digest('base64'))"` (use `offline.html` and its second script for the other). `test/csp.js` fails, and names the page, if any page carries an inline script that matches neither.
- Styles still allow inline style: a style cannot run code, and the pages carry a lot of it.
- The service worker keeps the page scripts of the pages it keeps for offline use (`sw.js`, cache `aconsu-v39`).

`test/csp.js` (in `npm test`: the policy, every inline script against the two fingerprints, no `on...=` in a page or in markup a script builds, no `javascript:` links, every page script present and loaded) and `test/csp-ui.js` (opens all 51 pages on a phone and the admin portal signed in, and checks the browser refused nothing and every page's script ran).

## 42. The portals and the admin on a phone

The leaders' portals and the admin are built for a desk, so a phone needs a few things of its own. All of them come from shared files, so a new panel gets them without asking.

- **Wide tables become cards** (`public/js/main.js`, `stackWideTables`, and `.stack-table` in `style.css`). Below 640px, a table of four or more columns shows each row as a card: the first column (who or what the row is) as its title, then each value beside its column's name, then the row's buttons. The column names are copied onto the cells as tables are drawn, so no table is written twice. A table of three columns or fewer keeps its columns with tighter cells. A table that needs its columns side by side opts out with `data-keep-table`; the import preview does. The Executive portal's tables keep their own phone layout (`card-table`).
- **Thumb-sized:** on a phone every button and field in a portal, the admin and their dialogs is at least 44px tall, and checkboxes 22px.
- **The menus:** a portal's menu lies over the page under the header and scrolls on its own; a tap beside it or Escape closes it. The admin's menu button carries its three lines again (they went with the emoji in October and left an empty button) and the quick-actions button is labelled **Shortcuts**. Both menus tell a screen reader whether they are open.
- **The header names the chapter once:** "ACONSU-KNUST", not "ACONSU: ACONSU-KNUST".

`test/phone-ui.js` signs in to the admin, the chapter admin and every office's portal at 390px, opens all 121 panels, and fails on anything that slides sideways, a wide table that is not cards, or a button or field under 44px; it also checks a laptop still gets its tables.

## 43. Giving cards

Every person who gives has a card of their own: each gift of theirs, the total received and anything still waiting, by purpose and by year (`lib/givingCards.js`, `routes/giving-cards.js`, drawn by `public/js/giving-cards.js`).

- **Offerings are never on a card.** They are the congregation's, given together on a Sunday, not one person's. A claim Finance or Welfare turned down is not on one either.
- **What counts:** a confirmed gift at what the account actually received; a claim still waiting for Finance or Welfare is on the card too, marked *waiting*, at what the giver said they sent, and kept out of the received total.
- **Whose card:** a member's gifts are theirs by account. Someone without an account is known by the number they sent from (written any way: 024..., +233 24...), so every gift from that number is one card; with no usable number, by the name they gave.
- **Who sees which:**
  - **Finance**, *Giving Cards*: a card for everyone who gives to the treasury (harvest, general giving, other), with a search by name or a few digits of the number, and a download for the records (CSV).
  - **Welfare**, *Tithe Cards*: a card for everyone who pays tithe, which goes to Welfare's own account.
  - **A member**: their own card on the Give page (Profile, *Giving Card*), tithe included; their list of every gift they told us about, offerings too, stays underneath.
  - **Someone without an account**: their receipt link shows their card, every gift sent from that number to that chapter, with their first name only and never the number.

`test/giving-cards.js` (in `npm test`) and `test/give-ui.js` (the guest's card on their receipt, Finance's card and search, a member's own card).

## 44. An executive's office on their own profile

When a member is made an executive (appointed to an office by the Coordinator, given an executive account, or their application approved), the app already fills their roster card from their profile: name, photo, phone and email. Now:

- **Their profile says which office they hold**, under their name: a badge such as **President**, with the department they lead where there is one. Their **membership card** says it too. An office they claimed but the Coordinator has not confirmed says so.
- **It follows the seat.** The office is shown only while the seat is current: once the term ends or the office is handed over, it goes from their pages, with nothing for anyone to remember to clear.
- **Their roster card keeps up with their profile.** A new photo, name, phone or email on their profile reaches the card wherever the card still showed what the profile did. Before, a new profile photo deleted the old one and left the roster card pointing at a picture that was gone. Anything set on the card itself (a formal portrait, an office email) is kept.

`officeOf` in `routes/member-account.js`; `test/executive-profile.js` (in `npm test`).

**Your office, from the profile.** A member who holds a leadership login (an executive office, the Finance Office, Shepherding, Publicity, Welfare, the Coordinator, the Chapter Admin, National) sees **Your office** on their profile, with a button into each portal their login opens (`portalsOf` in `routes/member-account.js`). The button opens that portal's sign-in with their office username already filled in and the cursor in the password; the password stays theirs to type, with the second step for leaders, so being signed in to the app never opens an office by itself. Only current logins are listed: once a term ends or an account is switched off, the button goes. The Publicity Head gets Publicity as well as the Executive Portal.

## 45. Email on Render: Brevo's web API

Since September 2025 Render's free web services cannot open the email ports (25, 465, 587), so email sent by SMTP from there times out, and a forgotten-password link never arrives (the page cannot say so: it gives the same answer whether or not an account exists). With **`BREVO_API_KEY`** set, the app sends through Brevo's web API over ordinary HTTPS instead (`lib/mailer.js`); SMTP is still used when only the SMTP settings are there. `MAIL_FROM` must be a sender verified in Brevo.

To check it: admin, **Global Settings, Email, Send a test email**. It sends the same way a reset does, and when it fails it says why in words: email not set up, a blocked port, a refused key or login, an unverified sender. `test/mailer.js` (in `npm test`).

## 46. The monthly theme on an older database

The theme's first version (2 October 2026) allowed one theme record per month, whatever its state. Every version since allows several (a chapter's proposal waiting, one declined, National's own) and keeps one of them live. MongoDB keeps an index until it is told to drop it, so a database made then still had the old rule: a month that held a chapter's proposal took no theme from National, and the portal said only "Could not save the theme". On start the app now puts the right index in place (`month_one_approved`, one approved theme per month) and drops the old one (`lib/themeIndex.js`, in the background, once; it deletes no record and logs `Monthly theme: ...`). A theme save that fails now writes the reason to the server log. `test/theme-index.js` (in `npm test`).

## 47. The Media office: the live stream and the sermons

The Media Head and the Assistant Media Head open the **Media portal** (`/media-portal.html`) with their office sign-in, the same way the Publicity Head opens Publicity. A chapter admin or Coordinator can also make **Media** accounts for volunteers. The service itself is streamed on the church's YouTube channel (a laptop with OBS, or a phone); the portal is the control room around it (`routes/media.js`, `public/js/media-portal.js`):

- **Go Live**: paste the stream's YouTube link, or pick it from the channel's latest videos. Go live now puts a "Live now" banner on the app's home page and sends members a push alert (optional). Set it up for later shows "Live Sun 9:00" on the home page the day before. A stream left live for six hours stops saying "Live now" by itself.
- **End, then keep as sermon**: ending the stream leaves the recording waiting on Go Live; one tap keeps it as that day's sermon (title, preacher, date, link and picture filled in), and the stream is not kept twice.
- **Sermons**: add from the channel's latest videos or a pasted link (the title fills itself in), or an audio link from elsewhere. Links must be https. The same video is not added twice.
- **Sunday Checklist**: before, during and after the service, shared by the team for the day.
- **How to stream**: first-time YouTube setup (live streaming can take 24 hours to switch on), streaming from a laptop with OBS (no subscribers needed), from a phone (the YouTube app needs 50 subscribers; Larix Broadcaster works before that), data and upload speed, free song-words software (FreeShow, OpenLP), and music rights (CCLI's streaming licence).
- **Media Setup**: the church's YouTube channel ID (it starts with UC). The server reads YouTube's public video details and channel feed for it, with no Google key; if YouTube does not answer, links can still be pasted and titles typed (`lib/youtube.js`).

**Who else**: the chapter admin keeps the sermons (Sermons panel) and live services (Content Manager) as a backup. Publicity no longer posts live services; it keeps everything else in the Content Manager. The home banner now says "Live now" only while a stream is live; a live service posted the old way (a link, no state) shows there only if it was marked featured. The Sermons page shows a link only when it is a web address. `test/media.js` (in `npm test`), and the Media portal is in the phone, password-box, Today and policy browser checks.

## 48. Leaders sign in to their portal with their app password

A leader is a member first, so the password they use in the app opens their office's portal too. Every portal's sign-in (and the admin page for chapter admins and Coordinators) takes the office username, or the phone number or email used in the app, with the app password. The office's own password keeps working.

- **Which office**: each portal says which office it is for, so someone who is both an executive and, say, the Publicity Head lands in the right one. Two offices that use the same portal ask for that office's username instead.
- **A leader's rules still hold**: the app password must have at least 12 characters to open a portal (a shorter one is refused, saying to lengthen it on the profile); a second step set up is still asked for; an ended term or a switched-off account opens nothing; the chosen chapter must be theirs; and a wrong office password still counts towards resting the account.
- **The starting password goes**: an office still on its starting password (`president123`) that is opened with the app password takes the app password, so the guessable one stops working at once and there is nothing more to choose.

`/api/portal/login` (server.js), `test/app-password.js` (in `npm test`).

## 49. Fingerprint or face sign-in (passkeys)

Members and leaders can sign in with their phone's fingerprint or face instead of typing a password: on the app's login page, on every portal's sign-in, and on the admin page for chapter admins and Coordinators ("Sign in with fingerprint or face"). They set it up once per phone, signed in, from **Fingerprint or face sign-in** on their profile, or from **My account** in their portal; the same card lists their devices and removes one.

- **How it works**: passkeys (WebAuthn), built into Chrome, Safari, Edge and Firefox on Android, iPhone, Mac and Windows. The phone keeps the private key and asks for the fingerprint or face before using it; the server keeps only the public key (`Passkey` collection) and checks each sign-in with `@simplewebauthn/server`. The fingerprint and face never leave the phone. No outside service, no cost.
- **One per person**: a passkey belongs to the member, so the same fingerprint opens the app and their office's portal, with the same office rules as the app password (`officeOpenedBy`: the portal must be one their office uses, an ended term opens nothing, the chapter must be theirs, a resting account stays resting).
- **Counts as both steps**: user verification is required (a phone that only holds the key is not enough), so for a leader a passkey stands in for the password and the authenticator code together.
- **The web address is part of it**: a passkey made on `aconsu-knust-app.onrender.com` works only there (and on `PUBLIC_BASE_URL` once set, for new ones). After moving to a new address, people set it up again; their password still works meanwhile. In production the allowed addresses are `PUBLIC_BASE_URL` and Render's own `RENDER_EXTERNAL_URL`, never the request's Host.
- **The Android app**: shown only where the phone's browser engine supports it; otherwise the button does not appear and the password works as before.
- **Privacy**: removed with the account ("Delete my account"), and listed by device in "Download my data".

`routes/passkeys.js`, `public/js/passkey.js`; `test/passkey.js` (in `npm test`, with a software authenticator) and `test/passkey-ui.js` (Chromium's virtual authenticator).

## 50. Members stay signed in

A member used to be signed out 8 hours after signing in, even in the installed app. Now a member stays signed in for 90 days, counted again from each day they open the app (the session is renewed once a day, so a member who opens it weekly never signs in again on that phone), the way X or WhatsApp behave. Signing out, changing the password (which ends their other sessions), "Delete my account" and an admin's revocation still end it at once. Leaders stay signed in to their portal for 30 days, renewed each day they use it (`LEADER_SESSION_MS`). Because that is long, a leader's sign-in is checked against their account once a day: an account switched off ends it, and the deadline to set up an authenticator code still arrives (unless they signed in with a fingerprint, which already counts as both steps). Handing an office over, switching an account off or changing its role from the app ends it at once, as before. The main admin's own login (`ADMIN_USERNAME`, the master key) keeps 8 hours. `server.js` (MEMBER_SESSION_MS, LEADER_SESSION_MS), `test/stay-signed-in.js` (in `npm test`).

## 51. Media Tools in the Media portal

The Media portal has a **Media Tools** screen for the recordings: compress a video, extract the audio (an audio version of the sermon for members with little data), split a long video into upright clips for Shorts, TikTok, Reels and WhatsApp Status, and transcribe with subtitles and key points. They are the Video Compressor (`rhhas-knust/Video-Compressor`, https://rhhas-knust.github.io/Video-Compressor/), opened in its own tab: everything runs on the device and nothing is uploaded, so it is linked rather than copied in (copying would mean loosening this app's script policy for its page and keeping two copies in step). To point it elsewhere, set `MEDIA_TOOLS_URL` (an https address) on Render; blank uses the address above (`routes/media.js`).

## 52. Reviewing many members at once

Shepherding's **Membership Workflow** used to take each newcomer through three steps, one person at a time (Begin Review, Accept, Assign Shepherd & Activate), and an executive through a fourth (Promote to Executive) before the Coordinator could appoint them in another portal.

- **Tick and accept**: tick people (or Select all) and press **Accept & activate**. Each becomes an active member with a membership number and their digital card, and is given a shepherd: shared out among the check-up team, whoever looks after the fewest first (the Coordinator counts, by office), or all to one shepherd chosen from the list. Someone who already has a shepherd keeps them. **Begin review** works on many at once too. Each row also has its own **Accept & activate**. Up to 300 at a time; anyone who cannot be moved is listed with the reason, and the rest are done. `POST /api/shepherd/members/bulk-stage`.
- **Membership numbers** now follow the highest number already given in the chapter, so a number is never given twice (counting active members could repeat one once someone moved on to Worker or Executive).
- **Executives**: appointing someone to an office marks them Executive on their membership record (with a number if they had none), so Shepherding does not have to promote them first. The Coordinator's **Waiting for an account** list is one table: choose each person's office (and department, for offices that run one), tick, **Appoint selected**, and get one sheet of logins with **Copy all**. They can also sign in with their own app password or a fingerprint.

`test/membership-review.js` (in `npm test`), `test/review-ui.js` (browser).

**Undoing a promotion, and appointing without typing names.** In the Membership Workflow, everyone on the Alumni list has **Bring back**, and active members have **Change stage**: either puts them on any stage, forwards or back, keeping their shepherd, membership number and card. "Mark as Alumni" asks first. Both appoint forms (the Coordinator's Leadership Accounts and the admin's) take the account's name from the member chosen, so there is no Full Name to type; only an account with no member behind it (a National Coordinator or Patron) asks for one, and editing an account can still correct its name.

**A sign-in that ended while a page was open** (it ran its time, or was ended elsewhere) used to show only "Not authenticated" when Save was pressed. Now every portal and the admin page go back to their sign-in screen and say the sign-in had ended and the last change was not saved (`window.AconsuSignedOut`, called by `fetchJSON` in `public/js/main.js` on that answer).

## 53. Notifications clear after two days

The notifications feed and bell show only the last 2 days (`NOTIFICATIONS_SHOW_DAYS`, default 2; 0 = no limit), so old notices clear away by themselves. They stay stored for the admin's history (the admin's Notifications panel asks for all of them with `?all=1`, which only a chapter admin or above gets) until the yearly clear-out. `routes/notifications.js`, `test/notifications-age.js` (in `npm test`).

## 54. The profile's four cards are four rows

Your office, Where You Stand, Your Department and Fingerprint or face sign-in were four cards of explanation at the top of the profile. They are now four rows, each a label and a value ("Your office · Executive Portal", "Membership · Member", "Department · None yet", "Fingerprint sign-in · Not set up"). Your office opens the portal; Membership opens to the membership number, shepherd and card; Department opens to the departments, their notices and "Serve somewhere else too" (or goes to the list when there is none); Fingerprint sign-in opens to the devices and the set-up button (`AconsuPasskey.renderRow`). Portals' My account keeps the full fingerprint card.

## 55. The offices are the executives'; heads set up their own department; shorter descriptions

- **The office is the executive.** Finance, Shepherding, Publicity, Welfare and Media are run by the executive in that office, for their one-year term: the Financial Secretary runs Finance, the Shepherding Head runs Shepherding, the Publicity Head runs Publicity, the Welfare Head (and Assistant) runs Welfare, the Media Head (and Assistant) runs Media (`OFFICE_PORTAL_OF_POSITION` in `lib/positions.js`). The Treasurer does not run Finance: the person holding the money does not record it. These are no longer separate accounts to give out, so one person can no longer be "Media" while another is the Media Head: the appoint forms offer only Chapter Admin and Executive, and "Offices still to fill" lists the executive offices themselves. Accounts made the old way keep working (shown as "own account") until switched off. The Shepherding and Welfare Heads need the second step, as those offices always have.
- **A department head sets up their own department.** A head can be appointed before their department exists ("None yet: they set it up themselves"). Their Executive Portal then asks them to set it up: a new department with its name (suggested from the office, "Media" for the Media Head), a line about it, a description, and when and where it meets; or one of the chapter's departments that nobody leads. It becomes theirs at once (roster card and member record), and the departments page names them as its head. A department that is named must still be one of the chapter's; two with the same name are refused. `POST /api/executive/my-department`, `GET /api/executive/my-department/choices`.
- **Shorter descriptions.** Each screen's opening paragraph in the portals and the admin is cut to its first line, with "More" to read the rest (`public/js/main.js`, `shortenDescriptions`).

`test/key-offices.js` (in `npm test`).

## 56. Department chat; the About page's leaders from their profiles; the National Coordinator hidden

- **Every department has its own chat**, on its page (`/department.html?id=...#chat`). Nobody sets it up and nobody keeps a list: on every request the server works out who is in, from the department's members (their profile's departments) and its head (the executive whose roster card carries it). Someone who joins the department is in; someone who leaves is out. Members post and reply; the head pins and removes messages; a writer removes their own; a member restricted from Community Chat reads but cannot post. A new message is pushed to everyone in the department, a reply to the people in that conversation, never to the writer. Members open it from the profile's Department row ("Choir chat"), a head from the same row ("You lead it") or from My Department in the Executive Portal. Messages are kept with the Small Groups' posts (group id `dept:<department id>`), so the same clear-out and account deletion cover them. `routes/department-chat.js`: `GET|POST /api/departments/:id/chat`, `POST /api/departments/:id/chat/:postId/pin`, `DELETE /api/departments/:id/chat/:postId`.
- **The About page lists the chapter's leaders.** "Meet the Executives" shows the chapter's Coordinator and its executives, in order of office, with their names, photos, phone numbers and email addresses taken from their app profiles wherever the roster card has none. With no chapter chosen it lists every chapter's Coordinator, as before. The executives list (`/api/executives`) fills blank cards from profiles the same way.
- **The National Coordinator is hidden from the public lists** (the About page and `/api/national/executives`) until Global Settings' "Show the National Coordinator on the public leadership lists" is ticked (`showNationalCoordinator`, off by default). The council, which is members only, still lists them.

`test/department-chat.js` (in `npm test`).

## 57. Photos and PDFs in the department chat; events that really repeat

- **Photos and PDFs in the department chat.** Everyone in a department can send up to four with a message (or on their own), each up to 10 MB; photos are made smaller before they are kept. A file is checked by what it is, not what it is called: only JPEG, PNG, GIF, WebP and PDF get through. The files are private (category `department-chat`): only the department's members and its head, signed in to the app, can open them, through the same `/api/files/:id` as everything else. Removing a message deletes its files (and its replies' files), and deleting an account deletes the files that person sent. Photos show as thumbnails that open full size; a PDF shows as a tap-to-open row with its name and size.
- **Events that repeat.** An event's form has "Repeats": every week, every other week, or every month (on the same date, such as the 15th, or the same weekday, such as the first Saturday or the last Friday), with an optional end date. The words ("Every Wednesday") are written for you. The event keeps one date, the next time it happens, and moves itself on once that day has gone, whenever events are read and once an hour, so the home page, the Events page, the dashboards' counts and shared links all show the next one (`lib/recurrence.js`).
  - **Registrations start afresh each time.** Each registration records the date it is for (`occurrenceDate`), the count and capacity are for the next one only, and the admin's registrations list shows which date each is for. A repeating event takes registrations until its day; the deadline is for one-off events.
  - **One time can be called off or moved** ("This one" in the events table of the admin, Chapter Admin, National and Publicity portals): call it off and the event moves to the one after; move it to another day or time before the next one and the people already registered keep their places. The chapter is told either way. `POST /api/admin/events/:id/skip-next|move-next`, `POST /api/publicity/events/:id/skip-next|move-next`.
  - **The Events page** lists what is coming up first, soonest first, with "Then 17 Nov, 24 Nov, 1 Dec" under a repeating event and "Moved this time" when it is; past events are under "Past events" below.
  - Events made before this keep their hand-typed "recurring" label and their one date.

`test/recurring-events.js` and `test/department-chat.js` (in `npm test`).

## 58. Membership numbers are never given twice

- **The cause.** A membership number was worked out as "the highest given so far, plus one": read, then written. Two acceptances at the same moment (two shepherds, or a batch being accepted while the Coordinator appointed someone) read the same highest number and both gave out the next one.
- **The fix.** Each chapter has a counter in the database (`Counter`, key `membershipNumber:<chapter>`) that is moved on and read in one step, so no two requests can get the same number. It starts from the highest number already given, so no number on an existing card is reused (`lib/membershipNumbers.js`).
- **Numbers already given twice are mended** when the server starts: the member who has been a member longest keeps the number, each other one gets the next free number, and the number they had is kept on their record (`previousMembershipNumbers`). The server log names each change. It changes nothing once there are no duplicates.

`test/membership-numbers.js` (in `npm test`), which reproduces the old double-numbering with overlapping requests.

## 59. The service timer in the Technical Head's portal

- **The Church Timer** (its own app and repository, `rhhas-knust/Church-Timer`) runs the countdown on the TV during services, controlled from a phone. The Technical Head now has a **Service Timer** section in the Executive Portal (capability `serviceTimer`, granted to `technical_head`).
- They paste the timer's link once (the address of its phone screen; for one church among several on the same timer, the `/c/<code>` link). It is kept on the chapter (`serviceTimerUrl`, https only; a link to one of its screens is taken back to the timer itself, `lib/serviceTimer.js`).
- From then on the section has one tap each for **the controller** (asks for the timer's PIN), **the TV screen** (`/tv`, no PIN; with what to type on a smart TV and how to install the Android TV app from `/apk`) and **customising** the logo, colours and sessions (`/settings`).
- `GET|PUT /api/executive/service-timer`. The timer's PIN stays in the timer app (`CONTROLLER_PIN`); nothing about it is kept here.

`test/service-timer.js` (in `npm test`).

## 60. Tips: the explanations out of the way

- Every screen in the portals, the admin and their pop-up forms now shows its title and what can be done, without paragraphs. The explanations are still there behind **Tips**, a small button next to each screen's title: one tap shows them on every screen, and the choice is remembered on that device (`public/js/main.js`, `tipsToggle`; it replaces the one-line "More" clamp).
- Hidden until Tips: a screen's opening line (`.panel-head .sub` / `p`), field hints (`.hint`), and anything marked `data-tip`. A rule someone has to follow (a password's length, a sender name's 11 characters, a ledger category) is marked `data-keep` and always shows; so do error and success messages.
- The Service Timer is three buttons (Controller, TV screen, Customise), with the link behind "Change the timer link".
- Printing a screen prints its explanations too.

## 61. Joining as a member, a visitor or one of the alumni; the level moves up each August

- **Sign-up asks "I am joining as": a member (chosen already), a visitor, or alumni** (finished my studies).
  - **A member** is in at once: stage `active`, with their membership number.
  - **A visitor** starts as a visitor, as everyone used to, for Shepherding to receive.
  - **Alumni** are alumni at once (`alumni`, `registeredAsAlumni`), give the year they finished, and get a number; no review to go through.
  - A sign-up that says nothing (an older app) is a member. Nothing else can be chosen.
  - Shepherding can still move anyone later (Members, Change stage), for instance a member who is really a visitor.
- **The level moves up by itself every 1 August** (`lib/studyYear.js`). Each member records the academic year their level was true for (`levelAcademicYear`, set at sign-up and whenever the level is edited). Twice a day the server moves levels on by the years since: "200", "Level 200" and "L200" become 300, "Year 2" becomes "Year 3", up to 600 or Year 6. The old level is kept in the academic history. A level it cannot read ("Final year") is left alone, alumni are not moved, and a level from before this was added starts counting from now rather than jumping.
- Sign-up stays short: the level is asked for on the profile, as before, and dated when it is saved.

`test/signup-kinds.js` (in `npm test`); `test/smoke.js` follows visitors through being received.

## 62. Volunteers for each time of a repeating event; the last long notes behind Tips

- A repeating event's volunteers are asked for one time of it (`occurrenceDate` on the assignment, its series date): next week starts with nobody, a volunteer is not asked again for a week that has gone or was called off, and serving the same event in another week is not a clash. A one-off event's volunteers are as they were. The Publicity volunteers window names the date.
- The giving setup note (admin), the two-step sign-in note (Account) and the Sunday register note (Shepherding) are behind Tips or cut to one line.

## 63. Mongoose 9, and a test against a real database

- Mongoose 9.13.6 and its MongoDB driver 7.9.1 replace Mongoose 8 with a pinned driver; the driver advisories that kept the Dependency audit red are gone. `findOneAndUpdate(..., { new: true })`, which Mongoose 9 deprecates, is `{ returnDocument: 'after' }` everywhere.
- `test/real-db.js` runs the real app against a real MongoDB (set `MONGODB_TEST_URI`, for example `mongodb://127.0.0.1:27017`; it makes and drops a database of its own, and skips when the variable is not set). CI runs it on every pull request with a MongoDB 7 service ("Real database"). Run it before any Mongoose or driver upgrade.

## 64. Fingerprint check-in at the door, for any reader

- **The bridge** (`fingerprint-bridge/`, plain Node 20, no dependencies) runs on the church computer the reader is plugged into. It shows the door screen at `http://127.0.0.1:7070` (only that computer's own browser can open it), enrols members (three reads of the same finger, refused if the reads differ or the finger is already someone else's), recognises them, and tells the app who was recognised. Fingerprints are kept only on that computer, encrypted (AES-256-GCM under the station key), and never sent anywhere. Check-ins made while the internet is down are kept and sent later, counting for the day they happened (up to three days back). Every few minutes it deletes the fingerprints of anyone no longer enrolled. Setup: `fingerprint-bridge/README.md`.
- **Any reader:** an adapter per kind (`fingerprint-bridge/adapters/`): `simulator` (no reader, for practice and tests), `command` (a USB reader whose maker's kit is driven by two small programs, capture and match) and `on-device` (a terminal that matches by itself and reports a user number). Once a model is chosen, only its small helper programs are written.
- **The app** (`routes/fingerprint.js`): Shepherding makes a station key under **Fingerprint Check-In** (shown once, kept as a hash, closed at any time). The station signs in with it to list the chapter's members (name and number only), record an enrolment (only with `consent: true`; the app keeps when and where they agreed, `Member.fingerprint`, never a fingerprint) and check someone in (`lib/attendance.js`, as Sunday Check-In does). A member sees on their profile that they are enrolled, and can remove it. The privacy policy says all this (version 2026-12-19).

`test/fingerprint.js` and `test/fingerprint-bridge.js` (both in `npm test`; the second runs the bridge with each kind of adapter).

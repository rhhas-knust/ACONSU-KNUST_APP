# Decisions to be made

Written 15 December 2026, after the security and UX audit. Each item says what it is, why it matters, the choices, what I recommend, and how to do it. Tick them off as you go.

The code-side fixes from the audit are already done and merged: the database driver bug that could hand one user's reply to another, two open redirects, the Bible reader relay, the Alumni filter in dark mode, and the 24 px tick boxes.

---

## 1. Upgrade the database layer to Mongoose 9 (security)

**What:** Mongoose 8, which the app uses to talk to MongoDB, pins an older database driver. I patched the most serious bug in that driver. Two advisories remain, and only Mongoose 9 fixes them:
- **SRV validation (GHSA-qmhq-mh7j-xr7c):** an attacker who controls the DNS answers for your Atlas address could redirect the app's database connection. This is hard to pull off, but it is real.
- **OIDC environment confusion (GHSA-c5cf-gf4q-92vj):** only affects apps that sign in to the database with OIDC. This app uses a username and password, so the affected code never runs.

**Why it matters now:** until this is done, the **Dependency audit** check on GitHub fails on every pull request. That makes it easy to start ignoring red checks, which is the real danger.

**Choices:**
- **A. Upgrade to Mongoose 9 (recommended).** It's a major version, so it needs testing against a real database, not just the test suite, which uses a stand-in database.
- **B. Accept the two advisories for a few weeks** in a dated exceptions list, so CI is green again until the upgrade. I tried to set this up, but it was blocked because it loosens a security check, so it needs your explicit go-ahead.
- **C. Leave the audit red** until the upgrade. This is not recommended, for the reason above.

**How (A):**
1. Make a free second Atlas cluster, or a second database on the same one, as staging, and copy a backup into it.
2. Ask me (or whoever maintains the code) to upgrade to Mongoose 9 on a branch, run the tests, then run the app against staging. Sign in, check someone in, record giving, upload a picture and export a report.
3. Merge only when all of that works.

**My recommendation:** A, within the next few weeks. B is reasonable in the meantime if you want green checks.

**Progress (16 December): A is done on a branch, waiting for your staging check.** Mongoose is now 9.13.6, with the MongoDB driver it ships (7.9.1), and the old pin on the driver is gone. The Dependency audit passes at the level CI checks. The `new: true` option Mongoose 9 deprecates is replaced everywhere by `returnDocument: 'after'`. A new test, `test/real-db.js`, runs the real app against a real MongoDB 7 (sign-up with a photo, sessions, the member hooks, membership numbers under load, repeating events, a chat file, the books, export and deletion) and passes on both Mongoose 8 and 9; CI now runs it on every pull request as "Real database". What is left is step 2 above against your own data: a copy of the Atlas database, the app pointed at it, and the checks listed there, before merging.

---

## 2. Turn on the second sign-in step for leaders (security)

**What:** leaders' accounts (Finance, Welfare, Shepherding, Coordinator) can see money and pastoral records. They currently sign in with a password alone. The app already supports an authenticator app (Google Authenticator, Microsoft Authenticator) as a second step, but it isn't required yet.

**Choices:** turn it on now, or after one more meeting where you walk leaders through it.

**How:** on Render, go to Environment and add `ENFORCE_LEADER_2FA` = `on`. Each leader is then given 14 days to set it up, with a banner telling them so, before it becomes required. If a leader loses their phone, an admin resets it under Leadership Accounts.

**My recommendation:** on now. The pilot is over and the grace period protects anyone who is slow to set it up.

---

## 3. Put Cloudflare in front of the app (security, free)

**What:** right now anyone on the internet talks to Render directly. Cloudflare's free plan sits in front and filters floods of traffic (denial of service), known bad bots and obvious attacks before they reach the app.

**The catch:** Cloudflare works with a domain you own. Without a domain, this waits.

**How:** README section 4, once you have a domain (see also `docs/when-you-have-a-domain.md`).

**My recommendation:** do it at the same time as buying the domain.

---

## 4. Atlas database settings (security and data safety)

**What, and what to do:**
- **Password:** the database allows connections from any address (`0.0.0.0/0`, which a free host needs), so the database user's password is the only lock. Make sure it is long and random, from a password manager. If you change it, update `MONGODB_URI` on Render.
- **Backups:** a free (M0) Atlas cluster has **no backups**. Either move to a paid size that includes them, or run `scripts/backup.sh` from your own computer on a schedule (at least weekly, and before any big change). Rehearse one restore once, so you know it works (`docs/operations.md` section 3).
- **Who has access:** in Atlas, check that only people who need it are members of the project.

**My recommendation:** check the password today, and decide between a paid plan and weekly `backup.sh` this week. Members, the finance ledger and pastoral notes are all in that one database.

---

## 5. Automatic dependency updates with Dependabot (security): done

**What:** GitHub can open a pull request whenever a package the app uses gets a security fix, so a fix isn't left waiting for someone to notice. CI runs on each one before it's merged.

**How:** add a file `.github/dependabot.yml` (I can do this when asked) that checks npm packages weekly and GitHub Actions monthly. Then merge its pull requests when their checks are green.

**Done (15 December):** `.github/dependabot.yml` is added. GitHub will open its first pull requests on the next Monday. Merge each one when its checks are green; a major version (for example Mongoose 9) still needs the testing described in item 1.

---

## 6. The Christmas look (design)

**What:** it's on automatically from 1 December to 6 January. It adds a holly garland, a star and snowflakes on the home page, Christmas greetings, a Christmas card that gathers the season's services, and a Christmas verse card.

**Decisions:**
- Keep it automatic, switch it on or off yourself, or change the dates. It's under Global Settings → Christmas look.
- Name your Christmas events with words like "Carols", "Christmas", "Nine Lessons", "Watch Night" or "Crossover", so they appear in the Christmas card on the home page.

**My recommendation:** keep it on Automatic, and add the carol service, Christmas service and Watch Night as events now.

---

## 7. Things only you can check

- **The live site:** I can't reach it from my sandbox. After this deploys, open `/api/health` and confirm `production: true` with no warnings. Then look at the home page on a phone to see the Christmas look.
- **Real phones:** the checks ran in a desktop browser at phone sizes. Try sign-up, check-in and giving on a cheap Android and an iPhone.
- **Screen reader:** do one pass with TalkBack (Android), the one most students will have.

---

## 8. Make the repo private and move the website to Vercel (security and hosting)

**What:** the repository is public, so anyone can read the app's code and anything the website sync writes into it. Making it private removes that. The catch is that the website is published with GitHub Pages, which on the free plan only works for public repositories, so it has to move first.

**Decided (15 December):** stay on GitHub Pages for now; move to Vercel later.

**Costs to know about once private:**
- **GitHub Pages stops** on the free plan. Paying for GitHub Pro (about $4 a month) would keep it.
- **GitHub Actions minutes become limited**, to about 2,000 a month on a free private repo. The website workflow runs every 3 hours (roughly 700 minutes a month on its own), and the tests run on every push and Dependabot pull request. Moving the website takes most of that away.

**Choices for the website:**
- **Vercel Hobby (free; the plan).** Fast worldwide, a preview of each change, and an easy custom domain later. The free plan is for non-commercial use, which a student fellowship fits. I believe it connects only to repositories owned by a personal GitHub account, not an organisation, so check this when signing up.
- **Render static site (free).** Same account as the app, and private repositories are fine.
- **Stay on GitHub Pages and pay for GitHub Pro.**

**What has to move with it:** the website build fetches the alumni wall and monthly theme from the app (`site/tools/sync-feed.js`, which needs `APP_URL`) and shrinks images (`site/tools/shrink-images.js`). On Vercel that becomes a short `vercel.json` (build command and output folder `site`). The 3-hourly refresh becomes a tiny scheduled job that calls Vercel's deploy hook, which takes seconds of Actions time.

**Progress (19 December): step 1 is ready.** `vercel.json`, `site/tools/build.js` and the scheduled refresh (`.github/workflows/vercel-refresh.yml`) are in the repository. The full steps, with every click, are in `site/README.md` under "Moving to Vercel". GitHub Pages keeps publishing until step 4 below.

**Order, so the site is never down:**
1. Ask me to add `vercel.json` and the deploy-hook workflow on a branch, and merge it.
2. Create the Vercel project from this repository **while it is still public**, and set `APP_URL` to the app's address.
3. Check the Vercel address shows the site, the alumni wall and this month's theme.
4. Switch off GitHub Pages, and remove `.github/workflows/pages.yml`.
5. Make the repo private: GitHub, then Settings, General, Danger Zone, Change visibility. Only the owner can do this.
6. Check Render and Vercel still have access to the now-private repository, then push a small change and watch both redeploy.
7. When a domain is bought, point the website's address at Vercel (and see `docs/when-you-have-a-domain.md` for the app).

---

## Already decided or done (for the record)

- Patched database driver (6.22.0): done.
- Open redirects on the second-step page and the photo page: closed.
- Bible reader: only forwards real passages, and is rate-limited.
- Alumni filter in dark mode, and 24 px tick boxes: fixed.
- Christmas look: built, and on Automatic.

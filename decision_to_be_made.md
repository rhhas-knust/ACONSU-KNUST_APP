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

## Already decided or done (for the record)

- Patched database driver (6.22.0): done.
- Open redirects on the second-step page and the photo page: closed.
- Bible reader: only forwards real passages, and is rate-limited.
- Alumni filter in dark mode, and 24 px tick boxes: fixed.
- Christmas look: built, and on Automatic.

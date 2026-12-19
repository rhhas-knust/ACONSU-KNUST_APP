# The chapter landing site

A plain website for a chapter: who you are, when you meet, how to reach you.
**No server, no database, no build step, and nothing to pay for.** Five files
and a logo.

It is deliberately separate from the ACONSU app. The app is a members' system
and will keep growing; this is the page you can give to someone today.

## Publishing it, for free

Any of these host a folder of files at no cost and with no cold start — the
page is already there when someone opens it, unlike a server that has to wake
up first.

| Where | How |
|---|---|
| **GitHub Pages** | Repo → Settings → Pages → Source: **GitHub Actions**. That is all — `.github/workflows/pages.yml` does the rest, and republishes whenever anything in `site/` changes on `main`. |
| **Netlify** | Drag this `site` folder onto app.netlify.com. That is the whole process. |
| **Cloudflare Pages** | Connect the repo, set the build output directory to `site`, leave the build command empty. |

### Why a workflow for GitHub Pages and not just a folder setting

Publishing from a branch, GitHub Pages offers exactly two folders: the repo
root and `/docs`. **It cannot be pointed at `site/`.** The alternatives were to
rename this folder to `docs/` — misleading, and it would fight with any real
documentation later — or to keep a second copy of it on a `gh-pages` branch
that somebody has to remember to sync. The workflow keeps one copy, here, and
publishes it.

You do not have to run anything. Set the source to GitHub Actions once, and
every push that touches `site/` republishes.

All three give you a free `https://` address. A custom domain (say
`aconsuknust.org`) is the only part that costs money, and only if you want one
— it is roughly GHS 150–250 a year, and the hosting above stays free either
way.

### About the address

GitHub Pages will serve this at `rhhas-knust.github.io/ACONSU-KNUST_APP/` —
the app's repository name, in the address of a church landing page. Every path
in these files is relative, so it works perfectly well there; it just reads
oddly.

Two ways to a cleaner address, if it matters:

- **A custom domain.** Works with all three hosts above, costs money.
- **A repository named `rhhas-knust.github.io`**, which GitHub serves at the
  bare `rhhas-knust.github.io`. That is a *separate repository*, not a branch —
  copy this folder into it. Free.

Netlify and Cloudflare both hand you a tidier free address than GitHub does
(`aconsu-knust.netlify.app`), so if the address bothers you and a domain is out
of reach, start there.

## Making it yours

Edit **`chapter.js`**. Nothing else. It is the only file with your details in
it, and every field is commented.

Then replace `images/logo.jpg` with your own.

### Anything left blank disappears

This is the rule the whole site is built on. A blank phone number does not
render an empty row. No service times hides the whole "When we meet" section —
*and* removes the "Plan a Visit" button that would have scrolled to it, because
a link to a section that is not there is a promise the page does not keep.

So **publish it today with half of it filled in.** It will look finished, not
abandoned. Fill in the rest as you get it.

### The freshers link

`freshers.link` takes either of two things, and they are not the same:

| What you paste | What it does |
|---|---|
| `https://chat.whatsapp.com/XXXXXXXX` | Joins the group. In WhatsApp: open the group → tap its name → **Invite to group via link** → Copy link. This is almost certainly what you want. |
| `0547541623` | Opens a chat with that person, with `freshers.message` typed in ready to send. |

Write a number however you normally would — `0547541623`, `+233 547 541 623`,
`(0244) 000-000` all work. WhatsApp actually needs the international form with
no leading zero, and the page converts it for you using `countryCode`.

A group invite cannot carry a prefilled message; WhatsApp does not allow it, so
`message` is ignored for one.

**Blank the link and the whole band disappears** — which is how you take it
down when freshers' week is over.

### A photo behind the heading

Set `heroImage` to a file in `images/`, written relative to this folder:

```js
heroImage: 'images/header.jpg',
heroImageTone: 'dark',
```

Blank keeps the navy-and-gold gradient, which is a perfectly good header —
only use a photo if it is a good one.

**What makes a good one:** wide rather than tall (it is cropped to a band),
busy at the edges rather than the middle, since the heading sits over the
centre. A congregation, the auditorium, the campus.

**Size it first.** About 1600px wide and under 300KB. A 4MB photo straight off
a phone costs a fresher on campus data real money and several seconds — and it
is the first thing on the page, so nothing else shows until it loads.

`heroImageTone` decides the words, not the picture: `dark` puts the heading in
white over a darkened photo and suits almost anything; `light` keeps the navy
heading and lays a pale wash over instead, for a very pale photo. The photo
never goes on bare either way, so the heading stays readable whatever you
photographed.

### Pictures on the activities

Each entry in `ministries` takes an optional `photo`, shown as a band across
the top of its card:

```js
{ name: 'Prayer', blurb: '…', photo: 'images/prayer.jpg' },
```

A card without one starts at its heading rather than showing a grey box, so
you can add pictures as you take them. About 1200px wide is plenty — they are
displayed roughly 400px across.

### You do not have to resize anything

Upload the photo straight off your phone. **A workflow shrinks anything
oversized before the site is published**, and commits the smaller file back to
the repo.

A phone photo is typically 4–12MB and several thousand pixels wide. Nothing on
this page is displayed wider than 1600px, so all that weight buys nothing and
costs a visitor on campus data real money and several seconds. The shrinker
brings a 12MB photo down to a couple of hundred KB.

It only ever makes files smaller, and it only ever asks one question: **is
this wider than 1600px?**

- Anything already that narrow is left byte for byte as it was — however many
  times the workflow runs.
- If re-encoding would make a file *bigger*, the original is kept.
- Which way up the phone was held is honoured, so nothing arrives sideways.
- PNGs stay PNGs, so a logo keeps its transparency.

Deciding on **file size** instead would look more thorough and would be wrong:
whether a file is "too big" does not stop being true after one pass, so a photo
that is still large after shrinking comes back every run, gives up another
slice of quality, and is committed again. Width settles after one pass and
stays settled.

You can also run it yourself before committing:

```
node site/tools/shrink-images.js
```

### Who leads the chapter

Two lists in `chapter.js`, both optional:

- **`coordinators`** — photo, name, role, a sentence or two, and contact. A
  chapter with two coordinators lists two; the cards sit side by side.
- **`executives`** — just the name and the office. President, Vice President,
  General Secretary, Organising Secretary, and whatever else you hold.

Photos go in `images/` and the path is written relative to this folder:
`photo: 'images/coordinator-yaw.jpg'`. **Somebody with no photo yet gets their
initials in a circle**, so put the names up now and add the pictures when you
have them.

Phone numbers can be written however you normally write them; they are dialled
in international form so a call works from outside Ghana too.

> **On publishing phone numbers.** This page is on the open internet — anyone
> can read it, and so can anything that scrapes it. That is a different thing
> from a number inside the app, which is behind a login. Leave `phone` blank
> and the line simply does not appear; an email alone is often enough.

Empty both lists and the whole Leadership section goes.

### The wider church, and the founding fathers

This chapter is one part of The Apostles' Continuation Church, and the men who
founded the church are not the chapter's own leadership — so they get their own
section, under the **church's** logo rather than the chapter's, and above the
coordinators who lead here.

Two things in `chapter.js`:

```js
church: {
  name: "The Apostles' Continuation Church",
  logo: 'images/church-logo.png',
  blurb: 'Our chapter is one part of the wider church.',
},

founders: [
  { name: 'Apostle Kwame Anane', role: 'Founder',        about: 'Began the work in 1961.', photo: 'images/founder.jpg' },
  { name: 'Elder Kofi Mensah',   role: 'Founding Member', about: '', photo: '', inMemoriam: true },
],
```

- **`church.logo`** is the general logo of the whole church, shown above the
  founders. It is **fitted whole rather than cropped**, so it keeps the space
  drawn around it and a round seal does not come out square. A PNG keeps its
  transparency.
- **`founders`** is the list. A row with no name is skipped, and somebody with
  no photo yet gets their initials — so put the names up now and add the
  pictures as you find them.
- **`inMemoriam: true`** marks one who has gone. It adds a quiet line under the
  card rather than doing anything to his picture, so his card reads like the
  others'.

The two halves stand on their own: the logo with no photographs yet is a
section worth publishing, and so are the names before anybody has found the
logo file. Blank the logo and leave the names out and **the whole section
disappears**, like everything else here.

**The portraits are framed standing, not cropped to a circle** like the
chapter's own people. These are formal studio portraits: the head sits in the
top third, and a circle centred on one shows a tie and a pair of folded arms.
So a founder's photo can be a full standing shot — it is framed 3:4 with the
crop held high. A head-and-shoulders photo works just as well.

A note on the initials: a title is not a name, so *Apostle Kwame Anane* gets
**KA** and not AK. Apostle, Rev, Elder, Pastor, Dr and the rest are skipped —
unless the title is all you have written, in which case it is kept.

### Reports anyone can read

A PDF the page links to — an outreach write-up, an annual review, the things a
chapter gets asked for and ends up digging out of WhatsApp.

Put the file in a `files/` folder inside this one (make it if it is not there),
then add a row:

```js
reports: [
  {
    title: 'Orphanage Outreach',
    date: 'September 2026',          // free text, shown under the title
    blurb: 'Where we went, what we took, and what it cost.',
    photo: 'images/orphanage-2026.jpg',   // optional, shown across the top
    file: 'files/orphanage-outreach-2026.pdf',
  },
],
```

The whole card is the link, so there is no small target to miss on a phone, and
it opens in a new tab rather than navigating the reader away from the page.

**`photo` is optional**, and the easiest place to find one is inside the report
itself — a group shot from the week it describes. It is shown as a band across
the top of the card, the same as an activity. A card without one starts at its
title rather than showing a grey box.

- **A row needs both a `title` and a `file`.** A title with nothing behind it is
  a card that goes nowhere, so it is skipped.
- **An empty list hides the whole section**, like everything else here.
- **A mistyped path fails the build**, the same check that guards the
  photographs — better than a reader finding a 404.

> **The shrinker does not touch PDFs.** It only ever resizes pictures. A report
> goes up exactly as large as it is, and a 20MB PDF costs a reader on campus
> data real money. If yours is heavy, export it again at a lower quality before
> putting it here.

### Alumni, and the month's theme

Neither of these is typed into `chapter.js`. They are written in the **app**, by
National, and the site picks them up by itself.

- **Alumni.** An alumnus sends a photo, a name and a few lines — from this page
  or from the app. An admin approves it in the app: National (any chapter), or the
  chapter's own admin (their chapter's requests only, under Alumni Wall).
  Once approved they appear in the app's Alumni Connect at once, and on this page
  the next time the site refreshes.
- **This week's alumnus.** One person is celebrated each week, the same one in the
  app and here. It changes on Monday. National can choose who, or leave it to the
  rotation, which gives everybody a turn before anyone gets a second.
- **The month's theme and its daily meditative prayer.** A chapter's admin sends it
  from the app (Monthly Theme) and National approves it; National can also write it
  directly. Next month's can be sent ahead of time, and it appears on the first of
  the month. A month with no theme shows nothing at all. See
  [Changing the theme and the prayer each month](#changing-the-theme-and-the-prayer-each-month)
  just below.

**How it gets here.** This page never asks the app while someone is looking: the
app sleeps on free hosting and takes up to a minute to wake, and a visitor should
not wait for that. Instead the *Landing site* workflow runs **every three hours**
(and whenever the site changes), asks the app once — waiting for it to wake if it
has to — and saves the answer as plain files next to the page:
`data/feed.json`, and the photos in `images/alumni/` and `images/theme/`. These
are published but never saved into the repository: it is public, and git keeps
everything it is given, so someone who asks to come off the wall would otherwise
stay in its history. (The `data/feed.json` you see in the repository is the empty
one a never-refreshed site shows.) If the app cannot be reached, the workflow
carries over the copy the live site shows now, so the last good wall stays up. To see a change straight away rather than within three
hours: GitHub → **Actions** → **Landing site** → **Run workflow**.

You do not edit those files. They are rewritten on every refresh.

Two settings in `chapter.js` (the `alumni` block):

```js
alumni: {
  chapterId: 'aconsu-knust',   // this chapter's id in the app: only its own alumni are listed
  requestUrl: 'https://aconsu-knust-app.onrender.com',   // where "Ask to be listed" sends a request
},
```

- **`chapterId`** must match the chapter's id in the app exactly. If it does not,
  the wall will be empty. (National portal → Chapters shows it.)
- **`requestUrl`** is the app's address. It is the *only* place this page talks to
  the app, and only when someone presses **Send**. Blank it and the form goes away;
  the wall still shows. Leave the address itself as it is: when the app moves to a
  domain, set the repository variable `APP_URL` (Settings → Secrets and variables →
  Actions → Variables) and the publish writes the new address into the pages.
- Point the refresh at a different app by setting a repository variable called
  `APP_URL` (Settings → Secrets and variables → Actions → Variables).

> **GitHub switches off scheduled workflows in a public repository after 60 days
> with no activity at all.** If the wall ever stops updating, open Actions and
> re-enable *Landing site*; a push to `main` also wakes it.

### Changing the theme and the prayer each month

Once a month there is a theme (a title, a Bible verse, a line about it, and its
flyer) and a daily meditative prayer (the words, when to pray it, and its flyer).
They are one record, so they change together. There are two ways to change them.
Use the first; keep the second for when the app is not an option.

**1. In the app (the usual way).** National portal, **Monthly Theme**. Fill in:

| Field | What it is |
|---|---|
| Month | The month it is for. Next month's can be done early; it shows on the 1st. |
| Theme, Scripture, A few lines | "Winning Souls", "Luke 15:4-7", the line about it. |
| Theme flyer | The picture for the theme itself. |
| Daily meditative prayer, the words | Leave a blank line between paragraphs. |
| When to pray it | One short line, for example "10 minutes, morning and evening". |
| Prayer flyer | The picture of the prayer. |

Save, and the app shows it on the home page at once. **The site follows by
itself within about three hours** (or straight away from GitHub → Actions →
Landing site → Run workflow). A chapter admin does the same under their own
Monthly Theme; National approves it before it is shown anywhere.

**2. In `chapter.js` (the code way).** The `monthly` block holds one month's
theme and prayer. You change it once a month, then push:

```js
monthly: {
  month: '2026-10',                       // the month it is for: year-month, numbers only
  title: 'Winning Souls',
  scripture: 'Luke 15:4-7',
  blurb: 'Operation: tell someone about Christ Jesus!',
  flyers: ['images/monthly/2026-10-theme.jpg'],
  prayerNote: '10 minutes, morning and evening.',
  prayer: [
    'Father, I impact the world with Your Word.',      // one line per paragraph
    'In Jesus\' name, Amen.',
  ],
  prayerFlyers: ['images/monthly/2026-10-prayer.jpg'],
},
```

- **It only shows during its own month.** Leave October's in place in November
  and nothing from it appears; the page does not need tidying to stay correct.
- **The app wins.** If a theme has been saved in the app for the month, the site
  shows that and ignores this block. So the block is a stand-in until the site's
  next refresh, not a second thing to keep up to date.
- **Put the pictures in `images/monthly/`**, named by month (`2026-11-theme.jpg`,
  `2026-11-prayer.jpg`). Not in `images/theme/`: that folder is cleared and
  refilled from the app on every refresh, and anything placed there by hand is
  deleted.
- Any line left out simply does not appear, and a block with no `title` shows
  nothing. The test suite checks that every picture named here exists, so a
  mistyped path shows up in CI (`npm test`) rather than as a broken picture on
  the page; the publish itself only checks that `chapter.js` parses.

### Before you publish, fill in at least

- `serviceTimes` — when and where you actually meet. Until this is set, the
  whole "When we meet" section is hidden, and that is the one thing a visitor
  came for.
- `contact.email` or `contact.phone` — some way to reach a person.

Everything else already has sensible content in it.

## Another chapter

Copy this folder, change `chapter.js`, change the logo. That is the whole job.
Nothing in the other files is specific to KNUST.

## What is in here

| File | What it is |
|---|---|
| `chapter.js` | **Your details.** The only file you edit. |
| `index.html` | The page structure. |
| `styles.css` | ACONSU's colours and type. Follows the reader's light/dark setting. |
| `site.js` | Fills the page from `chapter.js` and `data/feed.json`, and hides what is empty. |
| `images/` | Your logo, and any photos you add. `images/alumni/` and `images/theme/` are filled in automatically; the flyers you place for `chapter.js` go in `images/monthly/`. |
| `data/feed.json` | The alumni, this week's spotlight and the month's theme. Written automatically; do not edit. |
| `tools/` | Resizes oversized photos, and copies the alumni and theme in from the app. Both run on their own. |

## Looking at it before you publish

Open `index.html` in a browser. It works straight off the disk — no server
needed. What you see is what gets published, with one exception: a browser will
not read `data/feed.json` from a file on your disk, so the alumni and the theme
only appear once the site is online. Everything else is exactly as it will be.


## Pages, privacy and icons

- `privacy.html`, `terms.html` and `cookies.html` are filled from `chapter.js` (name, location, contact email), so edit that file and they follow.
- The site sets no cookies and loads nothing from other companies. Its Content-Security-Policy (in the `<meta>` tag at the top of
  `index.html`) allows only this folder and one address to send the alumni request to. If you change `alumni.requestUrl` in
  `chapter.js`, change `connect-src` in that tag to match, or the form will be blocked by the browser.
- Fonts are in `fonts/`. The icons are `favicon.ico`, `favicon-16.png`, `favicon-32.png` and `apple-touch-icon.png`.
- `heroImageAlt` in `chapter.js` describes the photo beside the heading for people who cannot see it.


## The alumni form, and sharing it

The home page only shows a button; the form is its own page, `alumni-request.html`, so the link can be passed around (WhatsApp, a flyer, a QR code).

- `alumni-request.html` is the whole form. People send their details for the alumni team and Alumni Connect, and can also tick a box to ask for the public Alumni wall (that part asks for a photo and a few words).
- `alumni-request.html?for=wall` opens the same form with the wall box already ticked. Use it when the link is specifically for the wall.
- The page has a "Share this form" button that opens the phone's share sheet, or copies the link.
- What comes in appears in the app: National portal, Alumni, "Details for Alumni Connect", with a spreadsheet download. A chapter's admin sees their own chapter's.

## Using your own domain name

The site works on any domain. To move it:

1. Get the domain (see below). Register it in the chapter's name and with a chapter email address, not a personal one, so it survives a change of leaders.
2. GitHub repository, Settings, Pages, Custom domain: enter it, and add the DNS records GitHub shows at the registrar (a CNAME to `rhhas-knust.github.io` for a `www` or sub-domain). Tick "Enforce HTTPS" once it is allowed.
3. In Render, set `SITE_ORIGINS` for the app to the new address as well as the old one, separated by a comma (for example `https://aconsuknust.me,https://rhhas-knust.github.io`). Without this the browser blocks the alumni form from sending.
4. The site's own files need no change: every link in it is relative.

## Moving to Vercel (ready, not switched yet)

The website can be published on Vercel instead of GitHub Pages, so the repository can be made private (`decision_to_be_made.md`, item 8). Everything Vercel needs is in the repository:

- `vercel.json`: install with `npm ci`, build with `node site/tools/build.js`, publish the `site` folder, and a few safety headers.
- `site/tools/build.js`: the same steps as the Pages publish (refuse a site whose scripts do not parse, fetch the alumni wall and monthly theme from the app, shrink pictures, write in the app's address).
- `.github/workflows/vercel-refresh.yml`: every three hours, asks Vercel to rebuild, so a newly approved alumnus or a new month's theme appears. It does nothing until the `VERCEL_DEPLOY_HOOK` secret is set.

Steps, in this order, so the site is never down:

1. On vercel.com, sign up with GitHub (the Hobby plan is free), then **Add New, Project**, and import this repository **while it is still public**. Vercel reads `vercel.json`; leave the framework as "Other" and the root directory as the repository's root.
2. In the project's **Settings, Environment Variables**, add `APP_URL` = the app's address (today `https://aconsu-knust-app.onrender.com`). Deploy.
3. Open the Vercel address (`https://<project>.vercel.app`) and check the home page, the alumni wall and this month's theme.
4. In Render, add the Vercel address to the app's `SITE_ORIGINS`, after a comma: for example `https://rhhas-knust.github.io,https://<project>.vercel.app`. Without this the browser blocks the alumni form on the new address.
5. In Vercel, **Settings, Git, Deploy Hooks**: create one for branch `main`, copy its address, and in GitHub add it as the repository secret `VERCEL_DEPLOY_HOOK` (Settings, Secrets and variables, Actions). Run **Website refresh (Vercel)** once from the Actions tab to check it.
6. Switch off GitHub Pages (Settings, Pages) and delete `.github/workflows/pages.yml`, or ask for it to be removed.
7. Make the repository private (Settings, General, Danger Zone). Then push a small change and check that Render and Vercel both redeploy.

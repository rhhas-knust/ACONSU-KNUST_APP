// The website's build on Vercel: the same steps the GitHub Pages publish runs
// (.github/workflows/pages.yml), in one command, so the site can move to Vercel
// and the repository can then be made private (decision_to_be_made.md, item 8).
//
//   node site/tools/build.js        (Vercel runs it; see vercel.json)
//
// 1. Refuse to publish a site that will not run: every site/*.js and
//    site/tools/*.js must parse. One unclosed quote in chapter.js blanks the
//    whole page, so a broken file fails the build and the last good version
//    stays up.
// 2. Bring in the alumni wall, the weekly spotlight and the monthly theme from
//    the app (sync-feed.js). These are published, never committed. When the app
//    cannot be reached, the copy the live site shows is carried over.
// 3. Shrink oversized pictures (shrink-images.js). On Vercel the smaller copy
//    is only published, not saved back to the repository.
// 4. Write the app's address into the pages (app-address.js).
//
// Settings, in the Vercel project's Environment Variables:
//   APP_URL   the app's address (unset: Render's, as on GitHub Pages)
//   LIVE_URL  the website's own address, for the carried-over copy (unset:
//             Vercel's production address for the project)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SITE = path.join(__dirname, '..');
const run = (script, env) => execFileSync(process.execPath, [path.join(__dirname, script)], { stdio: 'inherit', env: { ...process.env, ...env } });

function parses() {
  const files = [
    ...fs.readdirSync(SITE).filter(f => f.endsWith('.js')).map(f => path.join(SITE, f)),
    ...fs.readdirSync(__dirname).filter(f => f.endsWith('.js')).map(f => path.join(__dirname, f))
  ];
  for (const f of files) {
    try {
      execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
    } catch (e) {
      console.error(`${path.relative(process.cwd(), f)} does not parse, so the site is not published. The last published version stays up.\n${String(e.stderr || e.message)}`);
      process.exit(1);
    }
  }
  console.log(`${files.length} site scripts parse`);
}

function settings() {
  const appUrl = String(process.env.APP_URL || '').trim() || 'https://aconsu-knust-app.onrender.com';
  const production = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  const liveUrl = String(process.env.LIVE_URL || '').trim() || (production ? `https://${production}` : '');
  return { APP_URL: appUrl, LIVE_URL: liveUrl };
}

if (require.main === module) {
  parses();
  const env = settings();
  run('sync-feed.js', env);
  run('shrink-images.js', env);
  run('app-address.js', env);
  console.log('Site built.');
}

module.exports = { settings };

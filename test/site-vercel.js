// The website's Vercel setup (vercel.json, site/tools/build.js and the
// scheduled refresh) stays in step with what the GitHub Pages publish does.
//
//   node test/site-vercel.js     (also run by `npm test`)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failures = 0;
const check = (label, cond, detail) => {
  if (cond) console.log(`  ok   ${label}`);
  else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail)}` : ''}`); }
};

const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
check('Vercel publishes the site folder, built by site/tools/build.js', v.outputDirectory === 'site' && v.buildCommand === 'node site/tools/build.js' && v.framework === null, v);
const build = fs.readFileSync(path.join(root, 'site/tools/build.js'), 'utf8');
check('the build runs the same steps as the GitHub Pages publish', ['sync-feed.js', 'shrink-images.js', 'app-address.js', '--check'].every(s => build.includes(s)));
const { settings } = require('../site/tools/build.js');
const keep = { ...process.env };
delete process.env.APP_URL; delete process.env.LIVE_URL;
process.env.VERCEL_PROJECT_PRODUCTION_URL = 'aconsu-site.vercel.app';
const s1 = settings();
check('with nothing set, the app is Render\'s and the live copy is the Vercel production address', s1.APP_URL === 'https://aconsu-knust-app.onrender.com' && s1.LIVE_URL === 'https://aconsu-site.vercel.app', s1);
process.env.APP_URL = 'https://app.example.org'; process.env.LIVE_URL = 'https://www.example.org';
const s2 = settings();
check('APP_URL and LIVE_URL win when set', s2.APP_URL === 'https://app.example.org' && s2.LIVE_URL === 'https://www.example.org', s2);
Object.keys(process.env).forEach(k => { if (!(k in keep)) delete process.env[k]; });
Object.assign(process.env, keep);
const refresh = fs.readFileSync(path.join(root, '.github/workflows/vercel-refresh.yml'), 'utf8');
const pages = fs.readFileSync(path.join(root, '.github/workflows/pages.yml'), 'utf8');
const cron = (t) => (t.match(/cron: '([^']+)'/) || [])[1];
check('the refresh keeps the same clock as the Pages publish', cron(refresh) && cron(refresh) === cron(pages), [cron(refresh), cron(pages)]);
check('and does nothing, without failing, until the deploy hook is set', /VERCEL_DEPLOY_HOOK/.test(refresh) && /exit 0/.test(refresh));

console.log(failures ? `\n${failures} FAILURES` : '\nall Vercel website checks passed');
process.exit(failures ? 1 : 0);

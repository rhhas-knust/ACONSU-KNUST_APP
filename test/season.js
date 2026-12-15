// The Christmas look: when it is on, who can switch it, and what it changes.
//
//   node test/season.js     (also run by `npm test`)
const fs = require('fs');
const path = require('path');
require('./harness.js');
const season = require('../lib/season');

let failures = 0;
function check(label, cond, detail) {
  if (cond) console.log(`  ok   ${label}`);
  else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail).slice(0, 300)}` : ''}`); }
}
const at = (iso) => new Date(`${iso}T12:00:00Z`);

(async () => {
  console.log('\n== when it is on ==');
  check('automatic: on from 1 December', season.activeSeason('auto', at('2026-12-01')) === 'christmas' && season.activeSeason('auto', at('2026-11-30')) === '');
  check('automatic: on through 6 January (Epiphany), off from the 7th', season.activeSeason('auto', at('2027-01-06')) === 'christmas' && season.activeSeason('auto', at('2027-01-07')) === '');
  check('on means on, in July too', season.activeSeason('christmas', at('2027-07-01')) === 'christmas');
  check('off means off, on Christmas Day too', season.activeSeason('off', at('2026-12-25')) === '');
  check('anything else is treated as automatic', season.activeSeason('snow', at('2026-12-25')) === 'christmas' && season.activeSeason(undefined, at('2026-08-01')) === '');

  console.log('\n== what it changes on the page ==');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  const block = css.slice(css.indexOf('/* ---------- the Christmas look'));
  check('the decorations are drawn in the stylesheet, only while the look is on', /:root\[data-season="christmas"\] #homeHero::before/.test(block));
  check('nothing in them moves', !/animation|@keyframes|transition:\s*transform/.test(block));
  check('the season\'s links are full-size taps', /\.christmas-events a \{[^}]*min-height: 44px/.test(block));
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'pages', 'index-2.js'), 'utf8');
  check('the season\'s card and greetings write only escaped event text', /escapeHtml\(e\.title\)/.test(page) && /escapeHtml\(when\(e\)\)/.test(page));

  console.log('\n== the real app ==');
  process.env.MONGODB_URI = 'mongodb://stub/aconsu_season';
  process.env.PORT = '4362';
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'admin123';
  process.env.SESSION_SECRET = 'test';
  require('../server.js');
  await new Promise((r) => setTimeout(r, 1200));
  const BASE = 'http://127.0.0.1:4362';
  let jar = '';
  const call = async (method, p, body) => {
    const h = {}; if (jar) h.cookie = jar; if (body) h['content-type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.getSetCookie(); if (sc.length) jar = sc.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  let r = await call('PUT', '/api/admin/settings', { season: 'christmas' });
  check('only the national admin can switch it', r.status === 401 || r.status === 403, r.status);
  await call('POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
  r = await call('PUT', '/api/admin/settings', { season: 'snow' });
  check('a choice that is not automatic, on or off is refused', r.status === 400, r.data);
  await call('PUT', '/api/admin/settings', { season: 'christmas' });
  r = await call('GET', '/api/settings');
  check('switched on, every page is told', r.data.season === 'christmas', r.data.season);
  r = await call('GET', '/api/verse-styles');
  check('and the Christmas verse card is offered', r.data.styles.some((s) => s.value === 'christmas'), r.data.styles.map((s) => s.value));
  await call('PUT', '/api/admin/settings', { season: 'off' });
  r = await call('GET', '/api/settings');
  check('switched off, pages are told nothing', r.data.season === '', r.data.season);
  r = await call('GET', '/api/verse-styles');
  check('and the Christmas card is not offered', !r.data.styles.some((s) => s.value === 'christmas'));
  const img = await fetch(`${BASE}/api/verse-image?style=christmas&verse=Peace&reference=Luke%202:14`);
  check('a Christmas card link shared earlier still makes a card', img.status === 200 && /image\/png/.test(img.headers.get('content-type')), img.status);

  console.log(failures ? `\n${failures} FAILURES` : '\nall season checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

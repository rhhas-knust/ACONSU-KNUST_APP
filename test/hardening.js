// Today's hardening: the Bible reader only forwards real passages, and the two
// pages that send people back somewhere only send them to this site.
//
//   node test/hardening.js     (also run by `npm test`)
const fs = require('fs');
const path = require('path');
require('./harness.js');

let failures = 0;
function check(label, cond, detail) {
  if (cond) console.log(`  ok   ${label}`);
  else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail).slice(0, 300)}` : ''}`); }
}

(async () => {
  console.log('\n== going back only to this site ==');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const pattern = (src, name) => {
    const m = src.match(new RegExp(`/\\^\\\\/\\(\\?!\\[/\\\\\\\\\\]\\)\\[[^\\]]+\\]\\*[^/]*\\$/`));
    return m ? new RegExp(m[0].slice(1, -1)) : null;
  };
  for (const file of ['public/js/second-step-page.js', 'public/js/photo.js']) {
    const src = read(file);
    const re = pattern(src);
    check(`${file}: the allowed-address rule is there`, !!re);
    if (!re) continue;
    const ok = (b) => re.test(b) && !b.includes('//');
    check(`${file}: a page on this site is allowed`, ok('/admin.html') && ok('/index.html'));
    check(`${file}: another site is refused, however it is written`,
      ['//16909060', '//evil.com', '/\t/evil.com', 'https://evil.com', '/\\evil.com', '/a//b', 'javascript:alert(1)'].every((b) => !ok(b)));
  }

  console.log('\n== the Bible reader forwards only real passages ==');
  process.env.MONGODB_URI = 'mongodb://stub/aconsu_hardening';
  process.env.PORT = '4361';
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'admin123';
  process.env.SESSION_SECRET = 'test';
  require('../server.js');
  await new Promise((r) => setTimeout(r, 1200));
  const BASE = 'http://127.0.0.1:4361';
  const get = async (q) => { const r = await fetch(`${BASE}/api/bible/passage?${q}`); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  let r = await get('book=Hezekiah&chapter=1');
  check('a book that is not in the Bible is refused before anything is fetched', r.status === 400 && /not in the Bible/.test(r.data.error), r);
  r = await get('book=John&chapter=22');
  check('a chapter past the end of the book is refused, and says how many there are', r.status === 400 && /1 to 21/.test(r.data.error), r);
  r = await get('book=John&chapter=0');
  check('chapter 0 is refused', r.status === 400, r.status);
  r = await get('book=John&chapter=3&translation=' + encodeURIComponent('kjv/../../x'));
  check('a version name that is not a plain word is refused', r.status === 400, r);
  r = await get('book=John&chapter=3&translation=nasb2020');
  check('a version we may not reproduce still answers with where to read it', r.status === 409 && r.data.externalVersion, r.status);

  console.log(failures ? `\n${failures} FAILURES` : '\nall hardening checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

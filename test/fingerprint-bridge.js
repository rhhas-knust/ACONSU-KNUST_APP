// The fingerprint bridge end to end: the app, and the bridge that would run on
// the church computer, with each kind of reader adapter (the simulator, a
// reader driven through its maker's kit, and a terminal that matches by
// itself), the last two played by small stand-in programs.
//
//   node test/fingerprint-bridge.js     (also run by `npm test`)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fakeModels } = require('./harness.js');
const { createBridge } = require('../fingerprint-bridge/lib/bridge');

(async () => {
  Object.assign(process.env, { MONGODB_URI: 'mongodb://stub/aconsu_fp_bridge', PORT: '4387', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', SESSION_SECRET: 'test', LOGIN_RATE_LIMIT_MAX: '500' });
  delete process.env.SHEPHERD_USERNAME;
  let failures = 0;
  function check(label, cond, detail) {
    if (cond) console.log(`  ok   ${label}`);
    else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail).slice(0, 600)}` : ''}`); }
  }
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  async function until(fn, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(50); } return false; }

  require('../server.js');
  await wait(1200);
  const BASE = 'http://127.0.0.1:4387';
  const jars = {};
  async function call(jar, method, p, body) {
    const h = {};
    if (jars[jar]) h.cookie = jars[jar];
    if (body) h['content-type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.getSetCookie();
    if (sc.length) jars[jar] = sc.map(c => c.split(';')[0]).join('; ');
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
  const C = 'aconsu-knust';
  await call('admin', 'POST', '/api/admin/login', { username: 'admin', password: 'admin123' });
  await call('admin', 'POST', '/api/national/chapters', { id: C, name: 'ACONSU-KNUST', institution: 'KNUST' });
  let n = 0;
  async function member(name, extra) {
    n += 1;
    const f = new FormData();
    f.append('profileImage', new Blob([Buffer.from(name)], { type: 'image/png' }), 'me.png');
    Object.entries({ name, email: `fb${n}@example.com`, phone: `02448900${String(n).padStart(2, '0')}`, password: 'a-good-long-password', chapterId: C, consent: 'true', ...(extra || {}) }).forEach(([k, v]) => f.append(k, v));
    const out = await (await fetch(BASE + '/api/auth/register', { method: 'POST', body: f })).json();
    return { id: out.member.id, email: `fb${n}@example.com` };
  }
  const lead = await member('Shep Lead', { joiningAs: 'visitor' });
  await call('admin', 'POST', '/api/admin/staff', { username: 'shep.fb', name: 'Shep Lead', role: 'shepherding', password: 'Office-Pass-12345', memberId: lead.id, chapterId: C });
  fakeModels.StaffUser._docs.forEach(a => { a.mustChangePassword = false; a.mustSetUpSecondStep = false; });
  await call('shep', 'POST', '/api/portal/login', { username: 'shep.fb', password: 'Office-Pass-12345', portal: 'shepherding' });
  const ama = await member('Ama Door');
  const kofi = await member('Kofi Door');
  const esi = await member('Esi Door');
  const key = (await call('shep', 'POST', '/api/shepherd/fingerprint/stations', { name: 'Main door' })).data.key;
  const present = (memberId) => {
    const reg = fakeModels.AttendanceRecord._docs.find(a => a.chapterId === C && a.date === new Date().toISOString().slice(0, 10) && a.serviceType === 'sunday');
    return !!(reg && reg.marks.some(m => m.memberId === memberId && m.status === 'present'));
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aconsu-fp-'));

  console.log('\n== the simulator: enrol and check in ==');
  const sim = createBridge({ server: BASE, stationKey: key, port: 7181, dataDir: path.join(tmp, 'sim'), reader: { type: 'simulator' }, log: false });
  await sim.start();
  const door = (method, p, body) => fetch(`http://127.0.0.1:7181${p}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ status: r.status, data: await r.json().catch(() => ({})) }));
  let r = await door('GET', '/api/state');
  check('the bridge signs in and shows the station on the door screen', r.data.station === 'Main door' && r.data.chapter === 'ACONSU-KNUST' && r.data.online === true, r.data);
  r = await door('GET', '/api/people?q=ama');
  check('the operator finds a member by name', r.data.people.length === 1 && r.data.people[0].id === ama.id, r.data);
  r = await door('POST', '/api/enrol', { memberId: ama.id });
  check('enrolling needs the box ticked to say they agreed', r.status === 400, r.data);
  const place = async (word) => { await until(async () => (await door('POST', '/api/simulate', { word })).data.placed); };
  const enrolling = door('POST', '/api/enrol', { memberId: ama.id, consent: true });
  for (let i = 0; i < 3; i += 1) await place('ama-thumb');
  r = await enrolling;
  check('her finger is read three times and she is enrolled', r.status === 200 && r.data.name === 'Ama Door', r.data);
  check('the app records that she agreed, and holds no fingerprint', !!fakeModels.Member._docs.find(m => m.id === ama.id).fingerprint.consentAt);
  const sealed = fs.readFileSync(path.join(tmp, 'sim', 'fingerprints.enc'), 'utf8');
  check('the computer keeps it encrypted: her name is not readable in the file', !sealed.includes('Ama Door') && sim.store.count() === 1);
  await place('ama-thumb');
  check('placing her finger checks her in to today\'s service', await until(() => present(ama.id)));
  await place('someone-else');
  check('an unknown finger is not checked in', !present(kofi.id) && (await until(async () => (await door('GET', '/api/state')).data.events.some(e => e.type === 'unknown'))));
  const enrollingWrong = door('POST', '/api/enrol', { memberId: kofi.id, consent: true });
  await place('kofi-thumb'); await place('kofi-index');
  r = await enrollingWrong;
  check('enrolment stops if the reads are not the same finger', r.status === 409, r.data);
  const enrollingDup = door('POST', '/api/enrol', { memberId: kofi.id, consent: true });
  for (let i = 0; i < 3; i += 1) await place('ama-thumb');
  r = await enrollingDup;
  check('and if that finger is already someone else\'s', r.status === 409 && /Ama Door/.test(r.data.error), r.data);
  // fetch() will not send another Host, so this one is made by hand.
  const status = await new Promise((resolve) => require('http').get({ host: '127.0.0.1', port: 7181, path: '/api/state', headers: { host: 'evil.example:7181' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', () => resolve(0)));
  check('the door screen answers only this computer\'s own browser (not a name pointed at it)', status === 403, status);

  console.log('\n== without internet ==');
  const realCheckin = sim.api.checkin;
  sim.api.checkin = async () => { throw new Error('fetch failed'); };
  fakeModels.AttendanceRecord._docs.length = 0;
  await place('ama-thumb');
  check('a check-in while offline is kept', await until(() => sim.store.queue.list().length === 1));
  sim.api.checkin = realCheckin;
  await sim.sync();
  check('and sent when the internet is back', present(ama.id) && sim.store.queue.list().length === 0);

  console.log('\n== removed on the profile ==');
  await call('ama', 'POST', '/api/auth/login', { email: ama.email, password: 'a-good-long-password' });
  await call('ama', 'POST', '/api/member/fingerprint/remove');
  await sim.sync();
  check('the bridge deletes her fingerprint from the computer at its next sync', sim.store.count() === 0 && !sim.store.get(ama.id));
  await sim.stop();

  console.log('\n== a reader driven through its maker\'s kit ==');
  // Stand-ins for the two small programs written for the model the church buys.
  const kit = path.join(tmp, 'kit');
  fs.mkdirSync(kit);
  const fingerFile = path.join(kit, 'finger.txt');
  fs.writeFileSync(path.join(kit, 'capture.js'), `
    const fs = require('fs'); const f = ${JSON.stringify(fingerFile)}; const end = Date.now() + 800;
    (function poll() { if (fs.existsSync(f)) { const t = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f); process.stdout.write('T:' + t + '\\n'); process.exit(0); }
      if (Date.now() > end) process.exit(2); setTimeout(poll, 30); })();`);
  fs.writeFileSync(path.join(kit, 'match.js'), `
    let s = ''; process.stdin.on('data', d => s += d).on('end', () => { const { probe, candidates } = JSON.parse(s);
      const hit = candidates.find(c => c.template === probe); process.stdout.write(JSON.stringify(hit ? { id: hit.id, score: 90 } : { id: null })); });`);
  const kitBridge = createBridge({
    server: BASE, stationKey: key, port: 7182, dataDir: path.join(tmp, 'kit-data'), log: false,
    reader: { type: 'command', capture: { command: process.execPath, args: [path.join(kit, 'capture.js')], timeoutSeconds: 5 }, match: { command: process.execPath, args: [path.join(kit, 'match.js')] }, threshold: 50 }
  });
  await kitBridge.start();
  const touch = async (finger) => { await until(() => !fs.existsSync(fingerFile), 3000); fs.writeFileSync(fingerFile, finger); await until(() => !fs.existsSync(fingerFile), 3000); };
  const kitEnrol = kitBridge.enrol({ memberId: kofi.id });
  for (let i = 0; i < 3; i += 1) await touch('kofi');
  await kitEnrol;
  check('a member is enrolled through the kit\'s programs', kitBridge.store.get(kofi.id) && kitBridge.store.get(kofi.id).templates.length === 3);
  await touch('kofi');
  check('and checked in when the kit recognises them', await until(() => present(kofi.id)));
  await kitBridge.stop();

  console.log('\n== a terminal that matches by itself ==');
  const feed = path.join(kit, 'terminal.log');
  fs.writeFileSync(feed, '');
  fs.writeFileSync(path.join(kit, 'listen.js'), `
    const fs = require('fs'); const f = ${JSON.stringify(feed)}; let seen = 0;
    setInterval(() => { const lines = fs.readFileSync(f, 'utf8').split('\\n').filter(Boolean); while (seen < lines.length) process.stdout.write(lines[seen++] + '\\n'); }, 30);`);
  const term = createBridge({
    server: BASE, stationKey: key, port: 7183, dataDir: path.join(tmp, 'term-data'), log: false,
    reader: { type: 'on-device', listen: { command: process.execPath, args: [path.join(kit, 'listen.js')] }, pattern: 'USER=(\\d+)' }
  });
  await term.start();
  r = await term.enrol({ memberId: esi.id, deviceUserId: '17' });
  check('a member is linked to their user number on the terminal', r.name === 'Esi Door' && term.store.get(esi.id).deviceUserId === '17');
  fs.appendFileSync(feed, 'VERIFY OK USER=17 at 09:12\n');
  check('and checked in when the terminal reports that number', await until(() => present(esi.id)));
  fakeModels.Member._docs.find(m => m.id === esi.id).fingerprint = null;
  await term.sync();
  check('when they remove it, the door screen lists the user number to delete on the terminal', term.state.removeOnDevice.some(x => x.deviceUserId === '17'), term.state.removeOnDevice);
  await term.stop();

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(failures ? `\n${failures} FAILURES` : '\nall fingerprint bridge checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Fingerprint check-in, the app's side: Shepherding makes a station key, the
// church computer's bridge signs in with it, enrols members with their
// agreement and checks them in; a member can remove theirs; and no fingerprint
// ever reaches the app.
//
//   node test/fingerprint.js     (also run by `npm test`)
const { fakeModels } = require('./harness.js');

(async () => {
  Object.assign(process.env, { MONGODB_URI: 'mongodb://stub/aconsu_fingerprint', PORT: '4386', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin123', SESSION_SECRET: 'test', LOGIN_RATE_LIMIT_MAX: '500' });
  delete process.env.SHEPHERD_USERNAME;
  let failures = 0;
  function check(label, cond, detail) {
    if (cond) console.log(`  ok   ${label}`);
    else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail).slice(0, 600)}` : ''}`); }
  }
  require('../server.js');
  await new Promise(r => setTimeout(r, 1200));
  const BASE = 'http://127.0.0.1:4386';
  const jars = {};
  async function call(jar, method, p, body, headers) {
    const h = { ...(headers || {}) };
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
  await call('admin', 'POST', '/api/national/chapters', { id: 'aconsu-ucc', name: 'ACONSU-UCC', institution: 'UCC' });
  let n = 0;
  async function member(name, chapterId, extra) {
    n += 1;
    const f = new FormData();
    f.append('profileImage', new Blob([Buffer.from(name)], { type: 'image/png' }), 'me.png');
    Object.entries({ name, email: `fp${n}@example.com`, phone: `02448800${String(n).padStart(2, '0')}`, password: 'a-good-long-password', chapterId: chapterId || C, consent: 'true', ...(extra || {}) }).forEach(([k, v]) => f.append(k, v));
    const out = await (await fetch(BASE + '/api/auth/register', { method: 'POST', body: f })).json();
    return { id: out.member.id, email: `fp${n}@example.com` };
  }
  const lead = await member('Shep Lead', C, { joiningAs: 'visitor' });
  await call('admin', 'POST', '/api/admin/staff', { username: 'shep.fp', name: 'Shep Lead', role: 'shepherding', password: 'Office-Pass-12345', memberId: lead.id, chapterId: C });
  fakeModels.StaffUser._docs.forEach(a => { a.mustChangePassword = false; a.mustSetUpSecondStep = false; });
  await call('shep', 'POST', '/api/portal/login', { username: 'shep.fp', password: 'Office-Pass-12345', portal: 'shepherding' });
  const ama = await member('Ama Finger');
  const kofi = await member('Kofi Finger');
  const away = await member('Abena UCC', 'aconsu-ucc');
  await call('ama', 'POST', '/api/auth/login', { email: ama.email, password: 'a-good-long-password' });

  console.log('\n== a station ==');
  let r = await call('shep', 'POST', '/api/shepherd/fingerprint/stations', { name: 'Main door' });
  check('Shepherding makes a station, and sees its key once', r.status === 200 && typeof r.data.key === 'string' && r.data.key.length >= 32 && r.data.station.name === 'Main door', r.data);
  const key = r.data.key;
  const stationId = r.data.station.id;
  const doc = fakeModels.FingerprintStation._docs.find(s => s.id === stationId);
  check('the key is kept only as a hash', doc && doc.keyHash && doc.keyHash !== key && !JSON.stringify(doc).includes(key));
  r = await call('shep', 'GET', '/api/shepherd/fingerprint/stations');
  check('the list never shows a key', r.status === 200 && r.data.stations.length === 1 && !JSON.stringify(r.data).includes(key) && !JSON.stringify(r.data).includes('keyHash'), r.data);
  r = await call('ama', 'POST', '/api/shepherd/fingerprint/stations', { name: 'Sneaky' });
  check('a member cannot make one', r.status === 401 || r.status === 403, r.status);
  const as = { authorization: `Bearer ${key}` };

  console.log('\n== the bridge signs in ==');
  r = await call(null, 'GET', '/api/fingerprint/station', null, as);
  check('with its key', r.status === 200 && r.data.station === 'Main door' && r.data.chapter === 'ACONSU-KNUST', r.data);
  r = await call(null, 'GET', '/api/fingerprint/station', null, { authorization: 'Bearer not-a-real-key-not-a-real-key-not-a-real-key' });
  check('and not without it', r.status === 401);
  r = await call(null, 'GET', '/api/fingerprint/people', null, as);
  const names = (r.data.people || []).map(p => p.name);
  check('it gets the chapter\'s members, with only a name, a number and whether they are enrolled', names.includes('Ama Finger') && !names.includes('Abena UCC')
    && Object.keys(r.data.people[0]).sort().join() === 'enrolled,id,name,number', r.data.people && r.data.people[0]);

  console.log('\n== enrolling ==');
  r = await call(null, 'POST', '/api/fingerprint/enrol', { memberId: ama.id }, as);
  check('not without their agreement', r.status === 400 && /agreement/.test(r.data.error), r.data);
  r = await call(null, 'POST', '/api/fingerprint/enrol', { memberId: ama.id, consent: true, template: 'AAAA' }, as);
  const amaDoc = fakeModels.Member._docs.find(m => m.id === ama.id);
  check('with it, they are enrolled, and when and where they agreed is recorded', r.status === 200 && amaDoc.fingerprint && amaDoc.fingerprint.consentAt && /Main door/.test(amaDoc.fingerprint.consentRecordedBy), amaDoc.fingerprint);
  check('no fingerprint is stored by the app, even if one is sent', !JSON.stringify(amaDoc).includes('AAAA'));
  r = await call(null, 'POST', '/api/fingerprint/enrol', { memberId: away.id, consent: true }, as);
  check('a member of another chapter cannot be enrolled here', r.status === 404, r.data);
  r = await call('shep', 'GET', '/api/shepherd/fingerprint/stations');
  check('Shepherding sees how many are enrolled', r.data.enrolled === 1, r.data);

  console.log('\n== checking in ==');
  r = await call(null, 'POST', '/api/fingerprint/checkin', { memberId: ama.id }, as);
  const today = new Date().toISOString().slice(0, 10);
  const register = fakeModels.AttendanceRecord._docs.find(a => a.chapterId === C && a.date === today && a.serviceType === 'sunday');
  check('a recognised member is checked in to today\'s service', r.status === 200 && r.data.member.name === 'Ama Finger' && r.data.present === 1
    && register && register.marks.some(m => m.memberId === ama.id && m.status === 'present'), r.data);
  r = await call(null, 'POST', '/api/fingerprint/checkin', { memberId: ama.id }, as);
  check('a second touch is not a second check-in', r.status === 200 && r.data.alreadyMarked === true && r.data.present === 1, r.data);
  r = await call(null, 'POST', '/api/fingerprint/checkin', { memberId: kofi.id }, as);
  check('someone not enrolled is not checked in by fingerprint', r.status === 404, r.data);

  console.log('\n== removing ==');
  r = await call('ama', 'GET', '/api/member/standing');
  check('the member\'s profile shows they are enrolled', r.data.fingerprintEnrolled === true, r.data.fingerprintEnrolled);
  r = await call('ama', 'POST', '/api/member/fingerprint/remove');
  check('the member removes it themselves', r.status === 200 && fakeModels.Member._docs.find(m => m.id === ama.id).fingerprint === null);
  r = await call(null, 'GET', '/api/fingerprint/people', null, as);
  check('and the bridge is told they are not enrolled, so it deletes theirs', r.data.people.find(p => p.id === ama.id).enrolled === false);
  r = await call(null, 'POST', '/api/fingerprint/checkin', { memberId: ama.id }, as);
  check('a fingerprint check-in for them is refused from then on', r.status === 404);

  console.log('\n== closing the station ==');
  r = await call('shep', 'POST', `/api/shepherd/fingerprint/stations/${stationId}/close`);
  r = await call(null, 'GET', '/api/fingerprint/people', null, as);
  check('once closed, its key stops working at once', r.status === 401, r.data);

  console.log(failures ? `\n${failures} FAILURES` : '\nall fingerprint checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

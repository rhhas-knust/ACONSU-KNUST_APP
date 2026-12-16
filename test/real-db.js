// The app against a REAL MongoDB, not the stand-in every other suite uses.
//
// The other suites swap the database for an in-memory double (test/harness.js),
// which is fast and catches the app's own mistakes, but cannot tell whether
// Mongoose and the MongoDB driver still behave as the app expects. This one
// can: it starts the real server on a real database and walks through the jobs
// that lean on the database most (sign-up with a photo, sessions, the hooks on
// a member, the membership-number counter under load, events that repeat, a
// department chat with a file, the books, a member's export and deletion).
// It exists to prove a Mongoose or driver upgrade before it reaches Atlas.
//
//   MONGODB_TEST_URI=mongodb://127.0.0.1:27017 node test/real-db.js
//
// Skipped (and passing) when MONGODB_TEST_URI is not set, so `npm test` and a
// laptop without MongoDB are unaffected. CI runs it with a MongoDB service.
// It uses a database of its own, named with the time, and drops it at the end.

const base = process.env.MONGODB_TEST_URI;
if (!base) {
  console.log('real-db: MONGODB_TEST_URI is not set; skipped.');
  process.exit(0);
}

(async () => {
  const dbName = `aconsu_realdb_${Date.now()}`;
  const uri = `${base.replace(/\/+$/, '')}/${dbName}`;
  Object.assign(process.env, {
    MONGODB_URI: uri, PORT: '4391', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'admin-pass-123456',
    SESSION_SECRET: 'real-db-test-secret-real-db-test-secret', LOGIN_RATE_LIMIT_MAX: '500', NODE_ENV: 'test'
  });
  delete process.env.SHEPHERD_USERNAME;
  let failures = 0;
  function check(label, cond, detail) {
    if (cond) console.log(`  ok   ${label}`);
    else { failures++; console.log(`  FAIL ${label}${detail !== undefined ? ` - ${JSON.stringify(detail).slice(0, 600)}` : ''}`); }
  }

  const mongoose = require('mongoose');
  require('../server.js');
  const BASE = 'http://127.0.0.1:4391';
  // Wait for the server to be listening and the database connected.
  let health = null;
  for (let i = 0; i < 60 && !(health && health.ok); i += 1) {
    await new Promise(r => setTimeout(r, 500));
    health = await fetch(`${BASE}/api/health`).then(r => r.json()).catch(() => null);
  }
  console.log(`\n== Mongoose ${mongoose.version}, MongoDB driver ${require(require.resolve('mongodb/package.json', { paths: [require.resolve('mongoose')] })).version}, database ${dbName} ==`);
  check('the app starts on a real database and says it is connected', health && health.ok && health.database && health.database.connected, health && health.database);

  const jars = {};
  async function call(jar, method, p, body, headers) {
    const h = { 'X-Chapter-Id': 'aconsu-knust', ...(headers || {}) };
    if (jars[jar]) h.cookie = jars[jar];
    const isForm = body instanceof FormData;
    if (body && !isForm) h['content-type'] = 'application/json';
    const res = await fetch(BASE + p, { method, headers: h, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const sc = res.headers.getSetCookie();
    if (sc.length) jars[jar] = sc.map(c => c.split(';')[0]).join('; ');
    const type = res.headers.get('content-type') || '';
    return { status: res.status, data: type.includes('json') ? await res.json().catch(() => ({})) : await res.arrayBuffer() };
  }
  const C = 'aconsu-knust';
  const Member = mongoose.model('Member');
  const sharp = require('sharp');
  const photo = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 30, g: 60, b: 120 } } }).png().toBuffer();

  try {
    console.log('\n== setting up ==');
    let r = await call('admin', 'POST', '/api/admin/login', { username: 'admin', password: 'admin-pass-123456' });
    check('the main admin signs in (a session kept in MongoDB)', r.status === 200, r.data);
    r = await call('admin', 'POST', '/api/national/chapters', { id: C, name: 'ACONSU-KNUST', institution: 'KNUST' });
    check('a chapter is created', r.status === 200, r.data);

    let n = 0;
    async function signUp(name, extra) {
      n += 1;
      const f = new FormData();
      f.append('profileImage', new Blob([photo], { type: 'image/png' }), 'me.png');
      Object.entries({ name, email: `real${n}@example.com`, phone: `02447700${String(n).padStart(2, '0')}`, password: 'a-good-long-password', chapterId: C, consent: 'true', ...(extra || {}) })
        .forEach(([k, v]) => f.append(k, v));
      const res = await fetch(`${BASE}/api/auth/register`, { method: 'POST', body: f, headers: { 'X-Chapter-Id': C } });
      return { status: res.status, data: await res.json().catch(() => ({})), email: `real${n}@example.com` };
    }

    console.log('\n== signing up and signing in ==');
    const ama = await signUp('Ama Real');
    check('someone signs up with a photo', ama.status === 200, ama.data);
    const amaDoc = await Member.findOne({ id: ama.data.member.id }).lean();
    check('they are a member at once, with a number from the database counter', amaDoc.membershipStage === 'active' && amaDoc.membershipNumber === 'ACONSU-KNUST-0001', amaDoc && { stage: amaDoc.membershipStage, number: amaDoc.membershipNumber });
    check('the phone is kept in its one form by the save hook', amaDoc.phoneKey === '233244770001', amaDoc.phoneKey);
    r = await call('ama', 'POST', '/api/auth/login', { email: ama.email, password: 'a-good-long-password' });
    check('they sign in', r.status === 200, r.data);
    r = await call('ama', 'GET', '/api/auth/me');
    check('and the next request knows who they are (the session store works)', r.data && r.data.member && r.data.member.id === ama.data.member.id, r.data);
    r = await call('ama', 'GET', `/api/files/${amaDoc.profileImageFileId}`);
    check('their photo comes back out of GridFS', r.status === 200 && r.data.byteLength > 100, { status: r.status, bytes: r.data.byteLength });
    r = await call('ama', 'PUT', '/api/member/profile', { name: 'Ama Real', phone: '055 123 4567', level: '200' });
    const amaAfter = await Member.findOne({ id: ama.data.member.id }).lean();
    check('changing the phone on the profile updates its one form too (the update hook)', r.status === 200 && amaAfter.phoneKey === '233551234567', { status: r.status, phoneKey: amaAfter.phoneKey });
    check('and the level is dated to this academic year', amaAfter.level === '200' && /^\d{4}\/\d{4}$/.test(amaAfter.levelAcademicYear || ''), amaAfter.levelAcademicYear);

    console.log('\n== shepherding and membership numbers ==');
    const lead = await signUp('Kojo Lead', { joiningAs: 'visitor' });
    r = await call('admin', 'POST', '/api/admin/staff', { username: 'shep.real', name: 'Kojo Lead', role: 'shepherding', password: 'Office-Pass-12345', memberId: lead.data.member.id, chapterId: C });
    check('a Shepherding account is made for a member', r.status === 200, r.data);
    await mongoose.model('StaffUser').updateMany({}, { $set: { mustChangePassword: false, mustSetUpSecondStep: false } });
    r = await call('shep', 'POST', '/api/portal/login', { username: 'shep.real', password: 'Office-Pass-12345', portal: 'shepherding' });
    check('and signs in to the portal', r.status === 200, r.data);
    const visitors = [];
    for (let i = 0; i < 8; i += 1) visitors.push((await signUp(`Visitor ${i}`, { joiningAs: 'visitor' })).data.member.id);
    await Promise.all(visitors.map(id => call('shep', 'PATCH', `/api/shepherd/members/${id}/stage`, { stage: 'active' })));
    const numbers = (await Member.find({ id: { $in: visitors } }).lean()).map(m => m.membershipNumber);
    check('eight people accepted at the same moment all get a number', numbers.length === 8 && numbers.every(Boolean), numbers);
    check('and no two are the same (the counter is atomic on a real database)', new Set(numbers).size === 8, numbers);
    r = await call('shep', 'GET', '/api/shepherd/members');
    check('Shepherding lists the chapter\'s people', Array.isArray(r.data) && r.data.length >= 10, Array.isArray(r.data) ? r.data.length : r.data);

    console.log('\n== events that repeat ==');
    const lastWeek = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    r = await call('admin', 'POST', '/api/admin/events', { title: 'Midweek Fellowship', date: lastWeek, time: '18:30', chapterId: C, repeat: { every: 'week' }, registrationEnabled: true, capacity: 5 });
    check('a weekly event is saved with its series', r.status === 200 && r.data.item.repeat && r.data.item.repeat.every === 'week', r.data);
    const eventId = r.data.item.id;
    r = await call(null, 'GET', '/api/events');
    const ev = (r.data || []).find(e => e.id === eventId);
    check('it has moved on to today', ev && ev.date === today && ev.repeats === true, ev);
    r = await call(null, 'POST', `/api/events/${eventId}/register`, { name: 'Guest', email: 'guest@example.com' });
    check('someone registers for this time', r.status === 200, r.data);
    r = await call('admin', 'POST', `/api/admin/events/${eventId}/skip-next`);
    check('this time is called off and the event moves to next week', r.status === 200 && r.data.item && r.data.item.date > today, r.data);

    console.log('\n== a department chat with a file ==');
    r = await call('admin', 'POST', '/api/admin/departments', { name: 'Choir', chapterId: C });
    const choirId = r.data.item.id;
    await Member.updateOne({ id: ama.data.member.id }, { $set: { departments: [choirId] } });
    const f = new FormData();
    f.append('body', 'This week\'s hymns');
    f.append('files', new Blob([Buffer.from('%PDF-1.4\n% hymns\n%%EOF\n')], { type: 'application/pdf' }), 'Hymns.pdf');
    r = await call('ama', 'POST', `/api/departments/${choirId}/chat`, f);
    check('a member posts a PDF to their department\'s chat', r.status === 200 && r.data.item && r.data.item.attachments.length === 1, r.data);
    const pdfId = r.data.item && r.data.item.attachments[0].fileId;
    r = await call('ama', 'GET', `/api/files/${pdfId}`);
    check('and opens it again', r.status === 200, r.status);
    r = await call(null, 'GET', `/api/files/${pdfId}`);
    check('a visitor cannot', r.status === 404, r.status);

    console.log('\n== the books ==');
    const fin = await signUp('Esi Finance', { joiningAs: 'visitor' });
    await call('admin', 'POST', '/api/admin/staff', { username: 'fin.real', name: 'Esi Finance', role: 'finance', password: 'Office-Pass-12345', memberId: fin.data.member.id, chapterId: C });
    await mongoose.model('StaffUser').updateMany({}, { $set: { mustChangePassword: false, mustSetUpSecondStep: false } });
    r = await call('fin', 'POST', '/api/portal/login', { username: 'fin.real', password: 'Office-Pass-12345', portal: 'finance' });
    r = await call('fin', 'POST', '/api/finance/entries', { entryType: 'income', category: 'offertory', amount: 250, date: today, description: 'Sunday offering' });
    check('Finance records an offering', r.status === 200, r.data);
    r = await call('fin', 'GET', '/api/finance/export.csv');
    const csv = Buffer.from(r.data).toString('utf8');
    check('and exports the ledger', r.status === 200 && /250/.test(csv), { status: r.status, csv: csv.slice(0, 200) });

    console.log('\n== a member\'s own data ==');
    r = await call('ama', 'POST', '/api/member/export', { password: 'a-good-long-password' });
    check('a member downloads everything held about them', r.status === 200, r.status);
    r = await call('ama', 'POST', '/api/member/delete-account', { password: 'a-good-long-password', confirm: 'DELETE' });
    check('and deletes their account', r.status === 200, r.data);
    check('which is gone from the database', !(await Member.findOne({ id: ama.data.member.id }).lean()));
    r = await call(null, 'GET', `/api/files/${amaDoc.profileImageFileId}`);
    check('with their photo', r.status === 404, r.status);
  } catch (e) {
    failures++;
    console.log(`  FAIL the walk-through stopped: ${e && e.stack}`);
  } finally {
    try { await mongoose.connection.db.dropDatabase(); } catch (e) { /* best effort */ }
  }

  console.log(failures ? `\n${failures} FAILURES` : '\nall real-database checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

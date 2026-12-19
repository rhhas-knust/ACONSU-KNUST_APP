// The fingerprint bridge: the reader on one side, the app on the other, and a
// door screen in the computer's own browser (http://127.0.0.1:7070).
//
// Recognising someone happens here, on the church computer, never in the app.
// The app is told only "this member was recognised" and checks them in, exactly
// as a tap on their name in Sunday Check-In would. When the internet is down
// the check-in is kept and sent once it is back.
//
// Every few minutes the bridge asks the app who is enrolled, and deletes from
// this computer the fingerprints of anyone who is not any more (they removed
// it on their profile, or their account was deleted).

const fs = require('fs');
const http = require('http');
const path = require('path');
const { createStore } = require('./store');
const { createApi, isOffline } = require('./api');
const { createAdapter } = require('../adapters');

const SAMPLES = 3; // a finger is read three times at enrolment
const today = () => new Date().toISOString().slice(0, 10);
const SERVICES = ['sunday', 'midweek', 'special'];

function createBridge(config) {
  if (!config.server || !config.stationKey) throw new Error('config.json needs "server" (the app\'s address) and "stationKey" (from Shepherding, Fingerprint Check-In).');
  const store = createStore({ dataDir: config.dataDir || path.join(process.cwd(), 'data'), stationKey: config.stationKey });
  const api = createApi({ server: config.server, stationKey: config.stationKey });
  const adapter = createAdapter(config.reader || { type: 'simulator' });
  const port = Number(config.port) || 7070;

  const state = {
    station: '', chapter: '', online: false, error: '', lastSync: null,
    mode: 'checkin', serviceType: SERVICES.includes(config.serviceType) ? config.serviceType : 'sunday',
    people: [], removeOnDevice: []
  };
  const events = [];
  const clients = new Set();
  function emit(type, data) {
    const ev = { type, at: new Date().toISOString(), ...data };
    events.unshift(ev);
    events.length = Math.min(events.length, 50);
    for (const res of clients) res.write(`data: ${JSON.stringify(ev)}\n\n`);
    if (config.log !== false) console.log(`[${ev.at}] ${type}${data && data.message ? `: ${data.message}` : ''}`);
  }

  // ---------- checking in ----------
  async function checkIn(memberId) {
    const person = store.get(memberId);
    const name = person ? person.name : '';
    try {
      const out = await api.checkin(memberId, { serviceType: state.serviceType });
      state.online = true;
      emit('checked-in', { name: out.member.name || name, already: !!out.alreadyMarked, present: out.present, message: `${out.member.name || name}${out.alreadyMarked ? ' (already in)' : ''}` });
    } catch (e) {
      if (isOffline(e)) {
        state.online = false;
        store.queue.add({ memberId, date: today(), serviceType: state.serviceType, at: new Date().toISOString() });
        emit('checked-in', { name, queued: true, message: `${name} (saved; sent when the internet is back)` });
      } else {
        emit('refused', { name, message: e.message });
      }
    }
  }

  async function flushQueue() {
    const queued = store.queue.list();
    if (!queued.length) return;
    const left = [];
    for (const item of queued) {
      try {
        await api.checkin(item.memberId, { date: item.date, serviceType: item.serviceType });
      } catch (e) {
        if (isOffline(e)) { left.push(item); state.online = false; }
        // Any other answer (too long ago, not enrolled any more) is final.
      }
    }
    store.queue.replace(left);
    if (left.length < queued.length) emit('sent', { message: `${queued.length - left.length} saved check-in(s) sent` });
  }

  // ---------- keeping in step with the app ----------
  async function sync() {
    try {
      if (!state.station) Object.assign(state, (({ station, chapter }) => ({ station, chapter }))(await api.station()));
      const { people } = await api.people();
      state.people = people;
      state.online = true;
      state.error = '';
      state.lastSync = new Date().toISOString();
      const enrolled = new Set(people.filter(p => p.enrolled).map(p => p.id));
      for (const kept of store.all()) {
        if (enrolled.has(kept.id)) continue;
        store.remove(kept.id);
        if (adapter.kind === 'device' && kept.deviceUserId) {
          const done = adapter.deleteUser ? await adapter.deleteUser(kept.deviceUserId).catch(() => false) : false;
          if (!done) state.removeOnDevice.push({ deviceUserId: kept.deviceUserId, name: kept.name });
        }
        emit('removed', { name: kept.name, message: `${kept.name}'s fingerprint deleted from this computer` });
      }
      await flushQueue();
    } catch (e) {
      if (isOffline(e)) state.online = false;
      else state.error = e.message;
    }
  }

  // ---------- the reader ----------
  let loopAbort = null;
  let stopped = false;
  let busy = Promise.resolve();

  async function recognise() {
    while (!stopped) {
      if (state.mode !== 'checkin') { await new Promise(r => setTimeout(r, 200)); continue; }
      loopAbort = new AbortController();
      let probe;
      try {
        probe = await adapter.capture({ signal: loopAbort.signal });
      } catch (e) {
        if (!stopped && e.message !== 'aborted' && e.message !== 'replaced') { emit('reader', { message: e.message }); await new Promise(r => setTimeout(r, 2000)); }
        continue;
      }
      const candidates = store.all().filter(p => (p.templates || []).length).map(p => ({ id: p.id, templates: p.templates }));
      let hit = null;
      try { hit = candidates.length ? await adapter.match(probe, candidates) : null; } catch (e) { emit('reader', { message: e.message }); }
      if (hit && store.get(hit.id)) await checkIn(hit.id);
      else emit('unknown', { message: 'Not recognised. Please check in by name.' });
    }
  }

  // Enrolling one person, with the reader held for it while it lasts.
  function enrol({ memberId, deviceUserId }) {
    const run = async () => {
      const person = state.people.find(p => p.id === memberId);
      if (!person) throw Object.assign(new Error('That member is not in the list from the app. Refresh and try again.'), { status: 404 });
      if (adapter.kind === 'device') {
        const number = String(deviceUserId || '').trim();
        if (!/^\d{1,10}$/.test(number)) throw Object.assign(new Error('Type the user number the terminal gave them.'), { status: 400 });
        const taken = store.byDeviceUser(number);
        if (taken && taken.id !== memberId) throw Object.assign(new Error(`User ${number} is already ${taken.name}.`), { status: 409 });
        await api.enrol(memberId);
        store.put(memberId, { name: person.name, deviceUserId: number });
      } else {
        state.mode = 'enrolling';
        if (loopAbort) loopAbort.abort();
        try {
          const samples = [];
          for (let i = 1; i <= SAMPLES; i += 1) {
            emit('enrol-step', { name: person.name, step: i, of: SAMPLES, message: `${person.name}: place the finger (${i} of ${SAMPLES})` });
            const t = await adapter.capture({});
            if (samples.length) {
              const same = await adapter.match(t, [{ id: 'first', templates: [samples[0]] }]);
              if (!same) throw Object.assign(new Error('That was a different finger, or not read well. Start again with the same finger.'), { status: 409 });
            }
            samples.push(t);
          }
          const already = store.all().filter(p => p.id !== memberId && (p.templates || []).length);
          const dup = already.length ? await adapter.match(samples[0], already.map(p => ({ id: p.id, templates: p.templates }))) : null;
          if (dup) throw Object.assign(new Error(`This finger is already enrolled for ${store.get(dup.id).name}.`), { status: 409 });
          await api.enrol(memberId);
          store.put(memberId, { name: person.name, templates: samples });
        } finally {
          state.mode = 'checkin';
        }
      }
      person.enrolled = true;
      emit('enrolled', { name: person.name, message: `${person.name} enrolled` });
      return { name: person.name };
    };
    const job = busy.then(run, run);
    busy = job.catch(() => {});
    return job;
  }

  async function remove(memberId) {
    const kept = store.get(memberId);
    await api.remove(memberId).catch((e) => { if (!isOffline(e)) throw e; });
    store.remove(memberId);
    if (kept && kept.deviceUserId) {
      const done = adapter.deleteUser ? await adapter.deleteUser(kept.deviceUserId).catch(() => false) : false;
      if (!done) state.removeOnDevice.push({ deviceUserId: kept.deviceUserId, name: kept.name });
    }
    const person = state.people.find(p => p.id === memberId);
    if (person) person.enrolled = false;
    emit('removed', { name: kept ? kept.name : '', message: `${kept ? kept.name : 'Fingerprint'} removed` });
  }

  // ---------- the door screen ----------
  const page = fs.readFileSync(path.join(__dirname, 'door.html'));
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  function send(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function body(req) {
    return new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (d) => { raw += d; if (raw.length > 64 * 1024) { reject(new Error('too large')); req.destroy(); } });
      req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
    });
  }
  const server = http.createServer(async (req, res) => {
    // Only this computer's own browser: a page on the internet cannot reach the
    // door screen by pointing a name at 127.0.0.1 (DNS rebinding).
    if (!allowedHosts.has(String(req.headers.host || ''))) return send(res, 403, { error: 'Only from this computer.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'", 'x-frame-options': 'DENY' });
        return res.end(page);
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        return send(res, 200, {
          station: state.station, chapter: state.chapter, online: state.online, error: state.error, lastSync: state.lastSync,
          mode: state.mode, serviceType: state.serviceType, services: SERVICES, reader: adapter.describe, readerKind: adapter.kind,
          simulated: !!adapter.simulated, enrolledHere: store.count(), queued: store.queue.list().length,
          removeOnDevice: state.removeOnDevice, events: events.slice(0, 20)
        });
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': open\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return undefined;
      }
      if (req.method === 'GET' && url.pathname === '/api/people') {
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const list = state.people.filter(p => !q || p.name.toLowerCase().includes(q) || String(p.number).toLowerCase().includes(q)).slice(0, 30);
        return send(res, 200, { people: list.map(p => ({ ...p, here: !!store.get(p.id) })) });
      }
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
      const b = await body(req);
      if (url.pathname === '/api/enrol') {
        if (b.consent !== true) return send(res, 400, { error: 'Tick the box once they have agreed.' });
        return send(res, 200, await enrol({ memberId: String(b.memberId || ''), deviceUserId: b.deviceUserId }));
      }
      if (url.pathname === '/api/remove') { await remove(String(b.memberId || '')); return send(res, 200, { success: true }); }
      if (url.pathname === '/api/service') {
        if (!SERVICES.includes(b.serviceType)) return send(res, 400, { error: 'Unknown service' });
        state.serviceType = b.serviceType;
        return send(res, 200, { serviceType: state.serviceType });
      }
      if (url.pathname === '/api/sync') { await sync(); return send(res, 200, { online: state.online, error: state.error }); }
      if (url.pathname === '/api/removed-on-device') {
        state.removeOnDevice = state.removeOnDevice.filter(r => String(r.deviceUserId) !== String(b.deviceUserId));
        return send(res, 200, { success: true });
      }
      if (url.pathname === '/api/simulate' && adapter.simulated) return send(res, 200, { placed: adapter.place(String(b.word || '')) });
      return send(res, 404, { error: 'Not found' });
    } catch (e) {
      return send(res, e.status || 500, { error: e.message || 'Something went wrong' });
    }
  });

  let timers = [];
  return {
    store, state, adapter, api,
    async start() {
      if (adapter.open) await adapter.open();
      if (adapter.kind === 'device') {
        adapter.onIdentify((deviceUserId) => {
          const person = store.byDeviceUser(deviceUserId);
          if (person) checkIn(person.id);
          else emit('unknown', { message: `User ${deviceUserId} on the terminal is not linked to a member yet.` });
        });
      }
      await sync();
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
      timers = [setInterval(sync, (config.syncMinutes || 5) * 60 * 1000), setInterval(flushQueue, 60 * 1000)];
      if (adapter.kind === 'computer') recognise();
      emit('ready', { message: `Door screen at http://127.0.0.1:${port}` });
    },
    async stop() {
      stopped = true;
      timers.forEach(clearInterval);
      if (loopAbort) loopAbort.abort();
      for (const res of clients) res.end();
      await new Promise(r => server.close(r));
      if (adapter.close) await adapter.close();
    },
    sync, checkIn, enrol, remove, port
  };
}

module.exports = { createBridge };

// Fingerprint check-in at the door, for any fingerprint reader.
//
// The reader is plugged into the church computer, which runs the fingerprint
// bridge (fingerprint-bridge/). The bridge talks to the reader through an
// adapter for its model, keeps the fingerprints on that computer (encrypted),
// and recognises people there. This app never receives a fingerprint: only
// "this member was recognised", and only from a station Shepherding made.
//
// A station signs in with a key, sent as `Authorization: Bearer <key>`. The
// key is shown once, when Shepherding makes the station, and kept here only as
// a hash; Shepherding can close a station at any time, and its key stops
// working at once.
//
// Enrolling needs the member's agreement, recorded with when and at which
// station. A member can remove their fingerprint themselves on their profile;
// the bridge then deletes it from the church computer at its next sync (every
// few minutes), and so it does for anyone whose account is deleted.

const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const attendance = require('../lib/attendance');

const KEY = /^[A-Za-z0-9_-]{32,128}$/;
const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const today = () => new Date().toISOString().slice(0, 10); // Ghana keeps UTC all year
const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function registerFingerprintRoutes(app, deps) {
  const { repo, models, rolesLib, requireShepherd, requireMember, actorName } = deps;

  const chapterOf = (req) => {
    const scope = rolesLib.chapterFilter(req);
    return scope.chapterId && scope.chapterId !== '__no_access__' ? scope.chapterId : null;
  };
  const view = (s, enrolled) => ({
    id: s.id, name: s.name, active: s.active !== false, lastSeenAt: s.lastSeenAt || null,
    createdAt: s.createdAt || null, createdBy: s.createdBy || '', ...(enrolled !== undefined ? { enrolled } : {})
  });

  // ---------- Shepherding's side ----------
  app.get('/api/shepherd/fingerprint/stations', requireShepherd, async (req, res) => {
    try {
      const chapterId = chapterOf(req);
      if (!chapterId) return res.status(403).json({ error: 'Open your chapter first.' });
      const [stations, enrolled] = await Promise.all([
        repo.getAll('fingerprintStations', { chapterId }),
        models.Member.countDocuments({ chapterId, 'fingerprint.enrolledAt': { $ne: null } })
      ]);
      res.json({ stations: stations.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(s => view(s)), enrolled });
    } catch (e) { res.status(500).json({ error: 'Could not load the fingerprint stations' }); }
  });

  // A new station, and its key, shown this once.
  app.post('/api/shepherd/fingerprint/stations', requireShepherd, async (req, res) => {
    try {
      const chapterId = chapterOf(req);
      if (!chapterId) return res.status(403).json({ error: 'Open your chapter first.' });
      const key = crypto.randomBytes(32).toString('base64url');
      const station = await repo.create('fingerprintStations', {
        chapterId, name: oneLine(req.body && req.body.name, 40) || 'Door',
        keyHash: hashKey(key), active: true, createdBy: actorName(req)
      }, 'fps');
      res.json({ success: true, station: view(station), key });
    } catch (e) { res.status(500).json({ error: 'Could not make the station' }); }
  });

  app.post('/api/shepherd/fingerprint/stations/:id/close', requireShepherd, async (req, res) => {
    try {
      const chapterId = chapterOf(req);
      const station = chapterId ? await repo.getById('fingerprintStations', req.params.id, { chapterId }) : null;
      if (!station) return res.status(404).json({ error: 'Station not found' });
      await repo.patchById('fingerprintStations', station.id, { active: false, closedAt: new Date(), closedBy: actorName(req) }, { chapterId });
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Could not close the station' }); }
  });

  // ---------- the member's own ----------
  app.get('/api/member/fingerprint', requireMember, async (req, res) => {
    const m = await repo.getById('members', req.session.memberId, repo.ownRecord());
    res.json({ enrolled: !!(m && m.fingerprint && m.fingerprint.enrolledAt), enrolledAt: (m && m.fingerprint && m.fingerprint.enrolledAt) || null });
  });
  app.post('/api/member/fingerprint/remove', requireMember, async (req, res) => {
    try {
      await models.Member.updateOne({ id: req.session.memberId }, { $set: { fingerprint: null } });
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Could not remove it' }); }
  });

  // ---------- the station (the fingerprint bridge) ----------
  const stationLimiter = rateLimit({ windowMs: 60 * 1000, max: 240, standardHeaders: true, legacyHeaders: false });
  async function station(req, res, next) {
    const m = /^Bearer\s+(\S+)$/.exec(String(req.get('authorization') || ''));
    if (!m || !KEY.test(m[1])) return res.status(401).json({ error: 'This station has no key, or not one this app made.' });
    const found = await models.FingerprintStation.findOne({ keyHash: hashKey(m[1]) }).lean();
    if (!found || found.active === false) return res.status(401).json({ error: 'This station\'s key is not valid any more. Ask Shepherding for a new one.' });
    req.station = found;
    // Not on every request: once a minute is enough to say the station is alive.
    if (!found.lastSeenAt || Date.now() - new Date(found.lastSeenAt).getTime() > 60000) {
      models.FingerprintStation.updateOne({ id: found.id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
    }
    next();
  }
  const memberOfStation = (req, memberId) => repo.getById('members', String(memberId || ''), { chapterId: req.station.chapterId });

  app.get('/api/fingerprint/station', stationLimiter, station, async (req, res) => {
    const chapter = await repo.getById('chapters', req.station.chapterId);
    res.json({ station: req.station.name, chapter: chapter ? chapter.name : req.station.chapterId, today: today() });
  });

  // Who can be enrolled: the chapter's members, with as little as a door needs
  // (name and membership number), and whether each is enrolled. A fingerprint
  // kept on the computer for anyone not enrolled here is deleted by the bridge.
  app.get('/api/fingerprint/people', stationLimiter, station, async (req, res) => {
    try {
      const members = await repo.getAll('members', { chapterId: req.station.chapterId });
      res.json({
        people: members
          .filter(m => m.membershipStage !== 'alumni')
          .map(m => ({ id: m.id, name: m.name || '', number: m.membershipNumber || '', enrolled: !!(m.fingerprint && m.fingerprint.enrolledAt) }))
          .sort((a, b) => a.name.localeCompare(b.name))
      });
    } catch (e) { res.status(500).json({ error: 'Could not load the members' }); }
  });

  app.post('/api/fingerprint/enrol', stationLimiter, station, async (req, res) => {
    try {
      const member = await memberOfStation(req, req.body && req.body.memberId);
      if (!member) return res.status(404).json({ error: 'That member is not in this chapter.' });
      if (req.body.consent !== true) return res.status(400).json({ error: 'Ask them first: a fingerprint is kept only with their agreement.' });
      const now = new Date();
      await models.Member.updateOne({ id: member.id }, { $set: { fingerprint: {
        enrolledAt: now, consentAt: now, consentRecordedBy: `${req.station.name} (fingerprint station)`, stationId: req.station.id
      } } });
      res.json({ success: true, member: { id: member.id, name: member.name } });
    } catch (e) { res.status(500).json({ error: 'Could not enrol them' }); }
  });

  app.post('/api/fingerprint/remove', stationLimiter, station, async (req, res) => {
    try {
      const member = await memberOfStation(req, req.body && req.body.memberId);
      if (member) await models.Member.updateOne({ id: member.id }, { $set: { fingerprint: null } });
      res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Could not remove it' }); }
  });

  // Recognised at the door: checked in to today's service, exactly as a tap on
  // their name in Sunday Check-In would.
  app.post('/api/fingerprint/checkin', stationLimiter, station, async (req, res) => {
    try {
      const member = await memberOfStation(req, req.body && req.body.memberId);
      if (!member || !(member.fingerprint && member.fingerprint.enrolledAt)) {
        return res.status(404).json({ error: 'Not enrolled here any more. Check in by name instead.' });
      }
      const serviceType = attendance.SERVICE_TYPES.includes(req.body.serviceType) ? req.body.serviceType : 'sunday';
      // A check-in the bridge kept while the internet was down carries the day
      // it happened, and counts for that day; but never a day ahead, nor one
      // more than three days back.
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.date || '')) ? String(req.body.date) : today();
      const oldest = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
      if (day > today() || day < oldest) return res.status(400).json({ error: 'That check-in is for a day that is too long ago, or still to come.' });
      const result = await attendance.setMark({
        scope: { chapterId: req.station.chapterId }, chapterId: req.station.chapterId,
        date: day, serviceType, person: { memberId: member.id, name: member.name },
        present: true, recordedBy: `Fingerprint: ${req.station.name}`
      });
      res.json({
        success: true, alreadyMarked: !result.changed,
        member: { id: member.id, name: member.name, number: member.membershipNumber || '' },
        present: ((result.record && result.record.marks) || []).filter(m => m.status === 'present').length
      });
    } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not check them in' }); }
  });
}

module.exports = { registerFingerprintRoutes, hashKey };

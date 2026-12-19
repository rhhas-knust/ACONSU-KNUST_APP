// What the bridge keeps on the church computer, in one file, encrypted.
//
// For each enrolled member: their id and name, and either the fingerprint
// templates the reader produced (readers whose kit compares fingerprints on the
// computer) or the user number the reader holds them under (readers that
// compare on the device). A template is the reader's own description of a
// fingerprint, not a picture of it. Nothing here is ever sent to the app.
//
// The file is sealed with AES-256-GCM under a key made from the station key,
// so the file on its own, copied off the computer, cannot be read. Writes go to
// a temporary file first and are then moved into place, so a power cut while
// saving leaves the last good copy, never half of one.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FILE = 'fingerprints.enc';
const QUEUE = 'pending-checkins.json';

function keyFrom(stationKey, salt) {
  return crypto.scryptSync(String(stationKey), salt, 32);
}

function seal(obj, stationKey) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(stationKey, salt), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return JSON.stringify({ v: 1, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64') });
}

function open(text, stationKey) {
  const box = JSON.parse(text);
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(stationKey, Buffer.from(box.salt, 'base64')), Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.body, 'base64')), decipher.final()]).toString('utf8'));
}

function writeSafely(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function createStore({ dataDir, stationKey }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, FILE);
  const queueFile = path.join(dataDir, QUEUE);
  let data = { people: {} };
  if (fs.existsSync(file)) {
    try {
      data = open(fs.readFileSync(file, 'utf8'), stationKey);
    } catch (e) {
      throw new Error(`Could not open ${file}. Was the station key changed? With a new key, enrol everyone again (move the old file away first).`, { cause: e });
    }
  }
  const save = () => writeSafely(file, seal(data, stationKey));

  return {
    all: () => Object.entries(data.people).map(([id, p]) => ({ id, ...p })),
    get: (id) => (data.people[id] ? { id, ...data.people[id] } : null),
    byDeviceUser: (deviceUserId) => {
      const hit = Object.entries(data.people).find(([, p]) => String(p.deviceUserId || '') === String(deviceUserId));
      return hit ? { id: hit[0], ...hit[1] } : null;
    },
    put(id, person) { data.people[id] = { ...(data.people[id] || {}), ...person, updatedAt: new Date().toISOString() }; save(); },
    remove(id) { const had = !!data.people[id]; delete data.people[id]; if (had) save(); return had; },
    count: () => Object.keys(data.people).length,

    // Check-ins made while the app could not be reached, sent later. Only ids
    // and times: nothing about a fingerprint.
    queue: {
      list: () => (fs.existsSync(queueFile) ? JSON.parse(fs.readFileSync(queueFile, 'utf8')) : []),
      add(item) { const q = this.list(); q.push(item); writeSafely(queueFile, JSON.stringify(q)); },
      replace(items) { writeSafely(queueFile, JSON.stringify(items)); }
    }
  };
}

module.exports = { createStore, seal, open };

// The bridge's calls to the app, signed in with the station key.
function createApi({ server, stationKey, timeoutMs = 15000 }) {
  const base = String(server || '').replace(/\/+$/, '');
  async function call(method, p, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(base + p, {
        method,
        headers: { authorization: `Bearer ${stationKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `The app answered ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    station: () => call('GET', '/api/fingerprint/station'),
    people: () => call('GET', '/api/fingerprint/people'),
    enrol: (memberId) => call('POST', '/api/fingerprint/enrol', { memberId, consent: true }),
    remove: (memberId) => call('POST', '/api/fingerprint/remove', { memberId }),
    checkin: (memberId, extra) => call('POST', '/api/fingerprint/checkin', { memberId, ...(extra || {}) })
  };
}

// The app could not be reached (no internet, or Render asleep and slow to
// wake), as opposed to the app answering no.
const isOffline = (e) => !e.status;

module.exports = { createApi, isOffline };

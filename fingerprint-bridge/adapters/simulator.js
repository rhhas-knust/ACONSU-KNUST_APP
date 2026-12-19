// No reader: "placing a finger" is typing a word on the door screen (the
// Simulate box). The same word is the same finger. For practising the whole
// flow at church before the reader arrives, and for the tests.
const crypto = require('crypto');

module.exports = function simulator() {
  let waiting = null; // the capture waiting for a finger

  return {
    kind: 'computer',
    describe: 'Simulator (no reader)',
    simulated: true,
    capture({ signal } = {}) {
      return new Promise((resolve, reject) => {
        if (waiting) waiting.reject(new Error('replaced'));
        waiting = { resolve, reject };
        if (signal) signal.addEventListener('abort', () => { if (waiting && waiting.resolve === resolve) { waiting = null; reject(new Error('aborted')); } }, { once: true });
      });
    },
    async match(probe, candidates) {
      for (const c of candidates) if (c.templates.includes(probe)) return { id: c.id, score: 100 };
      return null;
    },
    // The door screen's Simulate box.
    place(word) {
      const template = crypto.createHash('sha256').update(`finger:${String(word).trim().toLowerCase()}`).digest('base64');
      if (!waiting) return false;
      const w = waiting;
      waiting = null;
      w.resolve(template);
      return true;
    }
  };
};

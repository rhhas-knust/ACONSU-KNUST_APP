// Any reader whose maker's kit (SDK) can be driven by a small program. Two
// programs, set in config.json, written once for the model the church buys:
//
//   capture: waits for a finger and prints its template, as one line of text
//            (base64 or hex), then exits 0. Exits non-zero, printing nothing,
//            when no finger came in time; the bridge simply asks again.
//   match:   reads JSON on its input:
//              { "probe": "<template>", "candidates": [{ "id": "...", "template": "..." }] }
//            and prints JSON: { "id": "<best id>", "score": 87 }, or { "id": null }.
//
// "threshold" (optional) is the lowest score that counts as a match, on the
// kit's own scale; leave it out to accept whatever the match program returns.
//
//   "reader": {
//     "type": "command",
//     "capture": { "command": "C:\\\\aconsu\\\\reader\\\\capture.exe", "args": [], "timeoutSeconds": 20 },
//     "match":   { "command": "C:\\\\aconsu\\\\reader\\\\match.exe", "args": [] },
//     "threshold": 40
//   }
const { spawn } = require('child_process');

function run({ command, args = [], input, timeoutMs, signal }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    const kill = () => { try { child.kill(); } catch (e) { /* gone */ } };
    const timer = timeoutMs ? setTimeout(kill, timeoutMs) : null;
    if (signal) signal.addEventListener('abort', kill, { once: true });
    child.stdout.on('data', (d) => { out += d; if (out.length > 4 * 1024 * 1024) kill(); });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { if (timer) clearTimeout(timer); reject(new Error(`Could not start ${command}: ${e.message}`)); });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (signal && signal.aborted) return reject(new Error('aborted'));
      resolve({ code, out, err });
    });
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}

module.exports = function command(config) {
  const cap = config.capture || {};
  const mat = config.match || {};
  if (!cap.command || !mat.command) throw new Error('The command reader needs "capture.command" and "match.command" in config.json.');
  const threshold = typeof config.threshold === 'number' ? config.threshold : null;

  return {
    kind: 'computer',
    describe: `Reader through ${cap.command}`,
    async capture({ signal } = {}) {
      for (;;) {
        if (signal && signal.aborted) throw new Error('aborted');
        const { code, out } = await run({ command: cap.command, args: cap.args, timeoutMs: (cap.timeoutSeconds || 20) * 1000, signal });
        const template = out.split(/\r?\n/).map(s => s.trim()).find(Boolean);
        if (code === 0 && template) return template;
        // No finger in time: ask again, unless stopped.
      }
    },
    async match(probe, candidates) {
      const flat = [];
      for (const c of candidates) for (const t of c.templates) flat.push({ id: c.id, template: t });
      if (!flat.length) return null;
      const { code, out, err } = await run({ command: mat.command, args: mat.args, input: JSON.stringify({ probe, candidates: flat }), timeoutMs: (mat.timeoutSeconds || 15) * 1000 });
      if (code !== 0) throw new Error(`The match program failed: ${err.trim().slice(0, 200)}`);
      let answer;
      try { answer = JSON.parse(out); } catch (e) { throw new Error('The match program did not print JSON.', { cause: e }); }
      if (!answer || !answer.id) return null;
      const score = Number(answer.score);
      if (threshold !== null && !(score >= threshold)) return null;
      return { id: String(answer.id), score: Number.isFinite(score) ? score : null };
    }
  };
};

module.exports.run = run;

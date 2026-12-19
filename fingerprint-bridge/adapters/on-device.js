// A terminal that keeps the fingerprints itself and only says who it
// recognised, by its own user number. People are enrolled on the terminal (its
// own menu); on the door screen the operator then links that user number to
// the member.
//
// "listen" is a program that keeps running and prints one line each time the
// terminal recognises someone, with the user number in it (for example a small
// script reading the terminal's USB or serial port, or its network feed). The
// first run of digits on the line is taken as the number, unless "pattern"
// (a regular expression with one group) says otherwise.
//
// "delete" (optional) removes a user from the terminal; {user} is replaced by
// the number. Without it, the door screen lists who to remove on the terminal.
//
//   "reader": {
//     "type": "on-device",
//     "listen": { "command": "python", "args": ["C:\\\\aconsu\\\\reader\\\\listen.py"] },
//     "pattern": "USER=(\\\\d+)",
//     "delete": { "command": "python", "args": ["C:\\\\aconsu\\\\reader\\\\delete.py", "{user}"] }
//   }
const { spawn } = require('child_process');
const { run } = require('./command');

module.exports = function onDevice(config) {
  const listen = config.listen || {};
  if (!listen.command) throw new Error('The on-device reader needs "listen.command" in config.json.');
  const pattern = config.pattern ? new RegExp(config.pattern) : /(\d+)/;
  let child = null;
  let stopped = false;
  const handlers = [];

  function start() {
    if (stopped) return;
    child = spawn(listen.command, listen.args || [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        const m = pattern.exec(line);
        if (m && m[1]) handlers.forEach(fn => fn(m[1]));
      }
    });
    child.on('error', () => {});
    // If the listener stops (the terminal was unplugged), start it again shortly.
    child.on('close', () => { child = null; if (!stopped) setTimeout(start, 3000); });
  }

  return {
    kind: 'device',
    describe: `Terminal through ${listen.command}`,
    async open() { start(); },
    async close() { stopped = true; if (child) child.kill(); },
    onIdentify(fn) { handlers.push(fn); },
    async deleteUser(deviceUserId) {
      if (!config.delete || !config.delete.command) return false;
      const args = (config.delete.args || []).map(a => String(a).replace('{user}', String(deviceUserId)));
      const { code } = await run({ command: config.delete.command, args, timeoutMs: 15000 });
      return code === 0;
    }
  };
};

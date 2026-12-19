#!/usr/bin/env node
// The fingerprint bridge, for the church computer at the door.
//
//   node bridge.js                 reads config.json next to this file
//   node bridge.js path/to/config.json
//
// Then open http://127.0.0.1:7070 in the computer's browser: that is the door
// screen. See README.md for setting it up.
const fs = require('fs');
const path = require('path');
const { createBridge } = require('./lib/bridge');

const file = path.resolve(process.argv[2] || path.join(__dirname, 'config.json'));
if (!fs.existsSync(file)) {
  console.error(`No settings at ${file}. Copy config.example.json to config.json and fill it in (README.md).`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!config.dataDir) config.dataDir = path.join(path.dirname(file), 'data');

const bridge = createBridge(config);
bridge.start().catch((e) => { console.error(e.message); process.exit(1); });
const stop = () => bridge.stop().finally(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

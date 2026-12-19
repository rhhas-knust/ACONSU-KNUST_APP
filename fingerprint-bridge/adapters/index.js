// How the bridge talks to a fingerprint reader: one adapter per kind of reader.
// The rest of the bridge (enrolling, recognising, checking in, the door screen,
// the encrypted store) is the same whatever reader is plugged in.
//
// Two kinds of reader exist, and an adapter is one or the other:
//
// kind 'computer': the reader only reads; comparing fingerprints is done on the
//   computer by the maker's software kit (SDK). Most USB readers are like this
//   (ZKTeco SLK20R and ZK4500, DigitalPersona U.are.U, SecuGen Hamster...).
//   The adapter provides:
//     capture({ signal })            -> a template (string), the next finger placed
//     match(probe, candidates)       -> { id, score } of the best match, or null
//                                       candidates: [{ id, templates: [string] }]
//
// kind 'device': the reader is a terminal that keeps fingerprints and compares
//   them itself, and only says which of its user numbers it recognised (many
//   standalone attendance terminals). The adapter provides:
//     onIdentify(fn)                 -> calls fn(deviceUserId) for each person
//     deleteUser(deviceUserId)       -> true when done on the device; false
//                                       when someone must do it on the terminal
//
// Both may provide open() and close().
//
// The adapters here:
//   simulator  practice without a reader: "place a finger" by typing a name
//   command    any reader whose maker's kit can be driven by a small program
//              (one to capture, one to compare); see adapters/README.md
//   on-device  any terminal whose recognitions a small program can print, one
//              user number per line

const adapters = {
  simulator: require('./simulator'),
  command: require('./command'),
  'on-device': require('./on-device')
};

function createAdapter(config) {
  const type = config && config.type;
  if (!adapters[type]) throw new Error(`Unknown reader type "${type}". Use one of: ${Object.keys(adapters).join(', ')}.`);
  const adapter = adapters[type](config);
  if (adapter.kind === 'computer' && (typeof adapter.capture !== 'function' || typeof adapter.match !== 'function')) {
    throw new Error(`The ${type} adapter must provide capture() and match().`);
  }
  if (adapter.kind === 'device' && typeof adapter.onIdentify !== 'function') {
    throw new Error(`The ${type} adapter must provide onIdentify().`);
  }
  return adapter;
}

module.exports = { createAdapter, types: Object.keys(adapters) };

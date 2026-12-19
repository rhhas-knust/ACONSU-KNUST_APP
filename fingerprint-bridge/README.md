# Fingerprint check-in: the bridge for the church computer

People check in at a service by placing a finger on a reader at the door. This
small program runs on the church computer the reader is plugged into. It:

- shows the **door screen** in the computer's browser, at `http://127.0.0.1:7070`
  ("Welcome, Ama" for each person, and the place to enrol people);
- reads fingers through an **adapter for the reader's model**, so any reader can
  be used;
- keeps the fingerprints **only on this computer**, encrypted, and recognises
  people here;
- tells the app only **who was recognised**, and the app checks them in exactly as
  a tap on their name in Sunday Check-In would;
- keeps check-ins made while the **internet is down** and sends them when it is
  back (they still count for the day they happened);
- every few minutes, **deletes the fingerprints** of anyone who removed theirs on
  their profile, or whose account was deleted.

Fingerprints are never sent to the app or anywhere else. Enrolling needs the
person's agreement, which the app records with the time and the station.
Checking in by name always stays available.

## Setting it up

1. **Install Node.js** (version 20 or newer) on the church computer, from nodejs.org.
2. **Copy this folder** (`fingerprint-bridge`) onto the computer, for example to
   `C:\aconsu\fingerprint-bridge`.
3. **Make a station key.** In the Shepherding portal, open **Fingerprint
   Check-In**, type a name (for example "Main door") and press **Make a station
   key**. Copy the key: it is shown only once.
4. **Fill in the settings.** Copy `config.example.json` to `config.json` and fill it in:
   - `server`: the app's address, for example `https://aconsu-knust-app.onrender.com`
   - `stationKey`: the key from step 3
   - `reader`: leave it as `{ "type": "simulator" }` until the reader is set up (step 6)
5. **Start it.** Open a terminal in the folder and run `node bridge.js`. Then open
   `http://127.0.0.1:7070` in the browser on that computer.
   With the simulator, "placing a finger" means typing a word in the Simulate box,
   and the same word counts as the same finger. Use it to practise enrolling and
   checking in before the reader arrives.
6. **Connect the reader.** See "Readers" below. Change `reader` in `config.json`
   and start the bridge again.
7. **Start it with the computer.** On Windows, put a shortcut that runs
   `node C:\aconsu\fingerprint-bridge\bridge.js` in the Startup folder (press
   Win+R, type `shell:startup`). Set the browser to open `http://127.0.0.1:7070`
   when it starts.

Keep `config.json` and the `data` folder private. The data folder holds the
encrypted fingerprints, sealed with the station key. If the key is replaced
(a new station key from Shepherding), everyone has to be enrolled again: move the
old `data` folder away first.

If the computer is stolen or replaced, close the station in the Shepherding
portal. Its key stops working at once.

## Enrolling someone

On the door screen, under **Enrol someone**: find their name, press **Enrol**,
tick the box once they have agreed, press **Enrol** again, and have them place
the same finger **three times**. The bridge refuses if the three reads do not
match each other, or if that finger is already enrolled for someone else.

To remove someone, find their name and press **Remove**. A member can also
remove theirs on their own profile in the app.

## Readers

There are two kinds of fingerprint reader. The bridge supports both.

**1. A USB reader whose maker supplies a software kit (SDK).** The reader only
reads, and the comparing is done on the computer by the maker's kit. Most USB
readers are like this, for example the ZKTeco SLK20R or ZK4500, the
DigitalPersona U.are.U 4500 and the SecuGen Hamster Pro 20. For these, two
small helper programs are written once for the model, using its kit:

- `capture`: waits for a finger and prints its template (one line of text);
- `match`: compares one template against a list and prints the best match.

The full contract is in `adapters/command.js`. Then set:

```json
"reader": {
  "type": "command",
  "capture": { "command": "C:\\aconsu\\reader\\capture.exe", "args": [], "timeoutSeconds": 20 },
  "match":   { "command": "C:\\aconsu\\reader\\match.exe", "args": [] },
  "threshold": 40
}
```

**2. A standalone terminal that keeps fingerprints and matches them itself.**
These are attendance terminals with their own screen and menu. People are
enrolled on the terminal; on the door screen you then link the terminal's user
number to the member. A small program reads the terminal's output and prints one
line per recognition (see `adapters/on-device.js`):

```json
"reader": {
  "type": "on-device",
  "listen": { "command": "python", "args": ["C:\\aconsu\\reader\\listen.py"] },
  "pattern": "USER=(\\d+)",
  "delete": { "command": "python", "args": ["C:\\aconsu\\reader\\delete.py", "{user}"] }
}
```

Without `delete`, the door screen lists the user numbers to remove on the
terminal by hand when someone withdraws.

**Before buying a reader**, check that the maker supplies a software kit for the
computer's system (usually Windows), with **1:N identification** (recognising one
person among many), not only "match against one person". A reader sold only for
unlocking the computer (Windows Hello) cannot be used. Once the model is chosen,
the helper programs are written for it, and nothing else in the bridge or the app
changes.

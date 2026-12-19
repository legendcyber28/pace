# Pace

See where you rush when you talk.

Pace is a rehearsal coach for a demo, an interview answer or a talk. You speak for a minute in
front of your camera; Pace watches your breathing rate and whether you are speaking, and gives
you back a map of the exact seconds where your breathing ran ahead of your own baseline. Those
are the seconds a listener hears you speed up - usually the part you know least well.

Built for the DEV Presage SmartSpectra SDK Challenge: Round Two.

## What it measures, and what it does not

Two live signals drive everything:

- **Breathing rate** (`breathing.rate`) - the signal the whole app is built on.
- **Speaking** (`face.talking`) - so a pause is not read as calm.

Pulse rate (`cardio.pulseRate`) is shown because it comes free once breathing is measured.

Pace makes no health claims. It is not a medical device, it does not diagnose anything, and it
does not tell you what to do about your breathing. It tells you where you sped up.

## How it works

```
browser (camera, 320x240, ~12 fps)
   |  raw RGB frames over a local WebSocket
   v
server.mjs  -->  @smartspectra/node-sdk  (on this machine)
   |                breathing rate - pulse - talking
   v
browser UI  -->  baseline = median of stable reads over the first 25 s
                 rushing  = speaking while breathing >= 15% above baseline
                 timeline = one 500 ms cell per moment of the session
```

The page never talks to Presage. The SDK does, once, to check the API key and subscription; the
measurement itself runs locally. Frames are measured in memory and dropped - there is no
recording, no upload, no database, no analytics, no `localStorage`.

## Run it

Requirements: Node.js 20 or newer, a webcam, and a free SmartSpectra API key.

```bash
git clone <this repo> pace
cd pace
npm install
cp .env.example .env          # put your key in SMARTSPECTRA_API_KEY
npm start                     # http://localhost:8787
```

Open http://localhost:8787, read the consent panel, press **Start with my camera**, sit so your
face and chest are in frame, and talk for a minute.

No key or no camera? **Show me with a simulated signal** runs the same interface on a fixed
script so you can see the UX. It is labelled "SIMULATED SIGNAL - not a measurement" everywhere
it appears, and it never claims to be one. `http://localhost:8787/?sim=1` does the same thing
for screenshots.

Supported platforms are the ones the SDK ships binaries for: Linux x64/arm64, macOS arm64,
Windows x64.

## Consent and data handling

- **Camera consent is a screen, not a checkbox.** Nothing opens the camera until you press
  Start on the panel that explains what is read and what is kept. Stop ends the session and
  releases the camera immediately.
- **No video is recorded, stored or transmitted.** Frames are drawn to a 320x240 canvas,
  reduced to raw RGB bytes, sent over a WebSocket to the local Node process, handed to the SDK,
  and dropped. No frame is written to disk or to any network service.
- **No measurements are stored.** The session lives in page memory and dies when you press Run
  it again or close the tab. There is no database, no file, no `localStorage`, no cookie and no
  analytics.
- **API key handling.** The key is read from `SMARTSPECTRA_API_KEY` in the server process
  environment. It is never sent to the browser, never logged and never committed - `.env` is in
  `.gitignore`.
- **SDK network use and telemetry.** The SDK contacts Presage to authenticate the key and
  validate the subscription; that is the only outbound call. Telemetry is off unless you set
  `SMARTSPECTRA_TELEMETRY=true`.
- **Deleting your data.** There is nothing to delete. Closing the tab and stopping the server
  removes everything the session produced.

## Limits, honestly

- Breathing rate needs roughly 20-30 seconds of usable video before it is stable, so a session
  shorter than that has a weak baseline.
- The camera wants your chest visible, decent light and not much movement. Pace shows the rate
  as `--` until it has a stable read rather than guessing.
- The baseline is your own first 25 seconds, so a session that starts while you are already
  rushing reads as "normal" for that session.
- The 15% threshold is a judgement call, not a measurement standard.

## What it looks like

All three screenshots are the simulated signal (`?sim=1`), which the app labels on screen. It is
there so the interface can be seen without a camera or an API key.

**Before it starts.** The consent panel is a screen you have to read, not a checkbox.

![Consent panel before the camera opens](docs/consent.png)

**Live.** Breathing rate against your own baseline, and a cell for every half second of the session.
Red is speaking while breathing ran at least 15% above your baseline.

![Live session, red cells where the breathing ran ahead of the baseline](docs/live.png)

**Summary.** How long you spoke, how long of that was rushing, and the exact stretches.

![Summary listing the seconds where the breathing ran ahead](docs/summary.png)

## Licence

MIT.

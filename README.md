# Nocturn Companion

The Novation Nocturn has printed labels and no screen. Nocturn Companion is that screen. It's a small, always-on-top Mac app that shows what every knob and button on your Nocturn does in Ableton Live right now. It updates as you change device, page, mode or values.

It works with **Nocturn_Automap**, a Live 12 control script included in this repository. The script gives the Nocturn Automap-style control (knobs follow Live's blue hand, hand-picked layouts for Live's effects, EQ Eight band control and a mixer mode) and sends its live state to the app.

## What you need

- A Mac, with Ableton Live 12.
- A Novation Nocturn and the free **Nocturn** bridge app from reFuse Software (refusesoftware.com/nocturn), which turns the Nocturn into a standard MIDI device.
- To run from source: [Node.js](https://nodejs.org) (LTS) with npm.

## Run it

```bash
git clone https://github.com/tflx77/nokturn-kontrol.git
cd nokturn-kontrol
npm install
npm start
```

## Install the Live script

On first run, click **Install the Live script…** in the app's waiting screen, or choose **Nocturn Companion › Install Live Script…** from the menu. The app copies `live-script/Nocturn_Automap` into `~/Music/Ableton/User Library/Remote Scripts/`, and asks for your User Library folder if it's somewhere else.

Then:
1. Start the Nocturn app **before** Live.
2. In Live, open **Settings › Link, Tempo & MIDI** and set Control Surface 1 to **Nocturn_Automap**, with **Nocturn** as input and output.
3. Under MIDI Ports, keep **Remote** on for the Nocturn input and output, and turn **Track** off for the Nocturn input.
4. Restart Live after installing or updating the script.

The app shows "Live: track name" with a green light once the script is talking to it.

## Using the app

- **Themes:** switch between **Studio**, **Hardware** and **Rack Sampler** in the title bar. The layout never changes between themes; only the look does. The app remembers your choice.
- **On top / Pop up:** the button in the title bar switches between two modes (or press Cmd+T). Both keep the window above Live, including when Live is full screen.
  - **On top:** the window is always visible.
  - **Pop up:** the window stays hidden until you touch a knob or the crossfader, press a button or turn the speed dial. It appears without taking focus from Live, stays up while your finger is on a knob or a button is held, and hides 2 seconds after you let go. It stays up while you're moving the mouse over it.
- **Size:** resize the window freely; the controller scales to fit. The app remembers the window's size and position.
- **Front strip:** each button shows its function. Learn and View show the view that's active (Clip or Device, Arrange or Session), and Browser, Hot-Swap and Mixer light up while they're on, as do the buttons on the Nocturn itself.
- **Scrolling tracks:** while you hold the speed dial down and turn it to move through tracks, the window turns see-through (20%) so you can see Live's track list behind it. It's fully visible again when you let go.
- **Show / hide:** in On top mode, press **Inst** on the Nocturn to hide the app, and again to bring it back without taking focus from Live. Cmd+Shift+N in the app, or clicking its Dock icon, also shows or hides it.

The control script is documented in [`live-script/Nocturn_Automap/README.md`](live-script/Nocturn_Automap/README.md), with a table of every control in [`QUICK_REFERENCE.md`](live-script/Nocturn_Automap/QUICK_REFERENCE.md).

## Build a Mac app

```bash
npm run dist
```

This creates `dist/Nocturn Companion-<version>-universal.dmg` and a `.zip`, which run on both Apple silicon and Intel Macs. The app isn't notarised by Apple, so the first time someone opens it macOS blocks it. To open it:
1. Open **System Settings › Privacy & Security**.
2. Scroll down and click **Open Anyway** next to Nocturn Companion, then confirm.

You only need to do this once.

## How it works

The script sends its state as a small JSON message over UDP to `127.0.0.1:9123`. It sends when anything changes, and every 2 seconds as a heartbeat. The app listens on that port. Nothing leaves your Mac, and the script works the same whether the app is running or not. If no message arrives for 5 seconds, the app shows "Waiting for Live".

## Adding a theme

Themes live in [`app/renderer/themes.js`](app/renderer/themes.js). Copy an entry, give it a new key and name, and change its colours and styles. It appears in the theme switch automatically. Each theme has:
- static CSS for surfaces such as the body, slots, knob caps and strip;
- small functions for the parts that depend on state, such as the LED rings (lit up to the current value), the pads (lit or unlit) and the colour of the words inside the front-strip buttons.

## Project layout

```
app/
  main.js            window, UDP listener, settings, script installer, menu
  preload.js         the small API the display is allowed to use
  renderer/          the display: index.html, styles.css, themes.js, renderer.js
live-script/
  Nocturn_Automap/   the Live 12 control script (copied into Live by the installer)
```

## Limitations

- **Plug-in windows and the Arrangement mixer:** Live doesn't let control scripts open plug-in windows or show the Arrangement mixer.
- **LFO and Shaper:** the page 1 layouts for these Max for Live devices are best guesses until their control names are confirmed in the script's `nocturn_devices.txt`.
- **Port 9123:** the app needs this local port. Only one copy of the app can run at a time.

Nocturn Companion is an independent project. It isn't made by or affiliated with Novation, Focusrite, Ableton or reFuse Software.

# Nocturn_Automap

A MIDI Remote Script that gives the Novation Nocturn Automap-style control in Ableton Live 12, without Novation's discontinued Automap software. The knobs follow whichever device Live's blue hand is on, with hand-picked layouts for Live's main effects and EQ Eight. There's also a mixer mode for the selected track.

For a table of every control, see [QUICK_REFERENCE.md](QUICK_REFERENCE.md).

## What you need

- **Ableton Live 12.** Written and tested against Live 12.4 on macOS (Apple silicon).
- **The Nocturn bridge app** from reFuse Software (free, refusesoftware.com/nocturn). The Nocturn doesn't send standard MIDI, so this app translates it. It creates virtual MIDI ports named "Nocturn", sends everything on channel 1, and lights the LEDs from what the script sends back.

## Installing

1. Put the `Nocturn_Automap` folder in `~/Music/Ableton/User Library/Remote Scripts/`. Don't rename it. Live uses the folder name.
2. Start the Nocturn app **before** Live. It's worth adding it to System Settings › General › Login Items.
3. Start Live and open Settings › Link, Tempo & MIDI:
   - Control Surface 1: **Nocturn_Automap**
   - Input: **Nocturn**, Output: **Nocturn**
   - Under MIDI Ports, keep **Remote** on for the Nocturn input and output, and turn **Track** off for the Nocturn input. If Track is on, the Nocturn's touch messages arrive as very low notes on armed tracks.

Live only reads remote scripts at startup, so restart Live after changing any of these files.

## How it works

**Device control.** The script follows the selected track and device, and puts Live's blue hand on that device. Each device is split into pages:

- **Page 1** is a hand-picked layout from `layouts.py`, where the device has one.
- **Pages 2 onwards** are Ableton's own named pages, the same ones Push shows. The script asks Live itself for them, so they match your exact version of Live.
- Racks show their macros. Any other device or plug-in uses Ableton's pages, or its controls in groups of 8 if Live has none.

On every page, controls with only two states (on/off, A/B) go on the numbered buttons, and everything else goes on the knobs. If that leaves knobs spare on page 1, they borrow controls from later pages. Each device remembers which page it was on.

Some layout slots depend on a switch on the device. Delay's time knobs follow Sync, for example, and Roar's knobs follow the selected stage. The script watches those switches and reassigns the knobs as soon as one changes.

**EQ Eight** has its own mode. The numbered buttons select bands, and pressing the selected band's button again switches it on or off. The knobs control that band's Frequency, Gain, Q and Type, plus Output and Scale. Page − and Page + step through the bands, and the knobs follow EQ Eight's L/R or M/S edit side.

**Mixer mode** is a toggle on the Mixer button. The knobs control the selected track's sends, the numbered buttons reset sends to zero, the crossfader pans and the speed dial sets the volume.

## Nocturn Companion app

The script sends its live state (device, page, knob and button labels, values and lights) as JSON over UDP to `127.0.0.1:9123`. It sends whenever something changes, and every 2 seconds as a heartbeat. The Nocturn Companion app listens there and shows the Nocturn's current functions on screen. Nothing leaves your Mac, and the script works the same without the app. The Inst button shows and hides the app. The state also counts touches, button presses and dial turns, so the app's Pop up mode can show it while you use the controller.

## Files

| File | Purpose |
|---|---|
| `__init__.py` | Entry point Live loads. Logs any startup error to `nocturn_log.txt` |
| `Nocturn.py` | The control surface: controls, device following, pages, modes, LEDs and the Companion state messages |
| `layouts.py` | Page 1 layouts per device, and how devices are recognised |
| `nocturn_devices.txt` | Written by the script: each laid-out device's real control names, any unmatched layout slots, and its switch states, logged the first time you select it in a session |
| `nocturn_log.txt` | Written only if something goes wrong: errors with full tracebacks |
| `README.md`, `QUICK_REFERENCE.md` | This documentation |

## Changing a layout

Each entry in `LAYOUTS` (in `layouts.py`) has a page name and 8 slots, one per knob. A slot lists one or more options, and the first one the device has wins:

```python
'saturator': ('Saturator', [
    ['Drive'],
    ['Type'],
    ...
]),
```

- `'Name'` uses that control if the device has it. Matching ignores case, spaces and punctuation.
- `('Name', 'Switch', ('A', 'B'))` uses it only while the control `Switch` shows A or B, e.g. `('L 16th', 'L Sync', ('On',))`.
- `{Param}` inside a name is replaced by that control's current value. For example, `'Shaper {Stage Select} Amt'` becomes `'Shaper 2 Amt'`.

To find a device's exact control names, select the device with the script running, then look in `nocturn_devices.txt`. To add a device, add a `LAYOUTS` entry, then map its class or browser name to that entry in `ALIASES`. Restart Live afterwards.

## MIDI map (channel 1)

| CC | Control |
|---|---|
| 1–8 | Encoders 1–8 (relative: 1 = clockwise, 127 = anticlockwise) |
| 9 | Speed dial (relative) |
| 10 | Crossfader |
| 11–18 | Numbered buttons 1–8 (also LEDs) |
| 19–26 | Learn, View, Page −, Page +, User, FX, Inst, Mixer |
| 27 | Speed dial push |

Encoder rings and button LEDs are lit by sending values back on the same CC. The Nocturn app's touch messages (notes 1–10) are used only to tell the Nocturn Companion app that you're using the controller.

## Limitations

- **Plug-in windows:** Live doesn't let scripts open or close plug-in windows, or a plug-in's parameter list.
- **Arrangement mixer:** scripts can't show or hide it. The Mixer button gives you a mixer mode on the Nocturn instead.
- **LFO and Shaper:** these are Max for Live devices, and their page 1 names are best guesses until `nocturn_devices.txt` records the real ones.
- **Button under the speed dial:** that's a logo, not a button, so it sends nothing.

## Troubleshooting

- **Nothing responds:** check that the Nocturn app shows "Nocturn Found: Yes" and was started before Live. Then check the Settings above, and look in `nocturn_log.txt`.
- **No MIDI light in Live:** that's expected for script-handled controls when Track is off. Turn Track on briefly to check that MIDI is arriving.
- **A knob controls the wrong thing:** look for the device in `nocturn_devices.txt`. An "unmatched knobs" entry means a name in `layouts.py` doesn't exist in your version of Live.
- **Going back to an earlier version:** previous versions are in `User Library/_nocturn_backups`.

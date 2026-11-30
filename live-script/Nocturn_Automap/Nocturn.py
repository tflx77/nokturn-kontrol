# Nocturn_Automap - Automap-style control for the Novation Nocturn in Ableton Live
# Works with the reFuse Software "Nocturn" bridge app (virtual MIDI port "Nocturn", channel 1).
#
# Knobs 1-8 (CC 1-8)        variable controls of the selected device's current page
#                           (EQ Eight: selected band Freq, Gain, Q, Type, then Output, Scale)
# Numbered buttons 1-8      two-state (on/off) controls of the current page, lit when on
#   (CC 11-18)              EQ Eight: select band 1-8; press the selected band again = band on/off
# Speed dial turn (CC 9)    previous / next device
# Speed dial press + turn   previous / next track
# Speed dial quick press    selected device on/off
# Crossfader (CC 10)        master crossfader
#
# Bottom row (CC 19-26):
#   Learn   toggle Clip / Device view
#   View    swap Arrangement / Session view
#   Page -  previous page (EQ Eight: previous band)
#   Page +  next page (EQ Eight: next band)
#   User    show / hide the browser
#   FX      Hot-Swap presets for the selected device
#   Inst    show / hide the Nocturn Companion app
#   Mixer   toggle mixer mode for the selected track:
#             knobs 1-8 = sends A-H, numbered buttons 1-8 = reset that send to 0 (lit if send > 0),
#             crossfader = pan, speed dial turn = track volume (press + turn still changes track)
#   User and FX light while the browser or Hot-Swap is active.
#
# Touching a knob or the crossfader (the Nocturn app's touch notes 1-10), pressing a button or
# turning the speed dial counts as activity: in Pop up mode the companion app appears, and stays
# up while a knob is still touched or a button is still held.
#
# The script also sends its live state as JSON to the Nocturn Companion app on 127.0.0.1:9123.

from __future__ import absolute_import, print_function

import os
import re
import json
import time
import socket
import traceback
import functools

import Live
from _Framework.ControlSurface import ControlSurface
from _Framework.InputControlElement import MIDI_CC_TYPE, MIDI_NOTE_TYPE
from _Framework.EncoderElement import EncoderElement
from _Framework.ButtonElement import ButtonElement
from _Framework.SliderElement import SliderElement

from .layouts import LAYOUTS, ALIASES

# Ableton's own (Push) banking: named pages per device, incl. Max for Live devices' own pages.
try:
    from ableton.v3.control_surface.default_bank_definitions import BANK_DEFINITIONS as _ABL_DEFS
    from ableton.v3.control_surface.banking_util import BankingInfo as _AblBankingInfo
    from ableton.v2.control_surface.device_parameter_bank import create_device_bank as _abl_create_bank
    _ABL_INFO = _AblBankingInfo(_ABL_DEFS)
    _ABL_ERROR = None
except Exception:
    _ABL_INFO = None
    _ABL_ERROR = traceback.format_exc()

CHANNEL = 0  # MIDI channel 1
ENCODER_CCS = list(range(1, 9))
SPEED_DIAL_CC = 9
FADER_CC = 10
TOP_BUTTON_CCS = list(range(11, 19))   # numbered buttons 1-8
LEARN_CC = 19
VIEW_CC = 20
PAGE_DOWN_CC = 21
PAGE_UP_CC = 22
USER_CC = 23
FX_CC = 24
INST_CC = 25
MIXER_CC = 26
SPEED_DIAL_PUSH_CC = 27
TOUCH_NOTES = list(range(1, 11))  # touch sensors: encoders, speed dial, crossfader

# Live state for the on-screen companion app (UDP, this Mac only). Sends are fire-and-forget:
# nothing changes if the app isn't running.
COMPANION_ADDR = ('127.0.0.1', 9123)
HEARTBEAT_TICKS = 20  # update_display runs about every 100 ms, so about every 2 s
HOLD_LIMIT = 30.0     # seconds; forget a touch or press whose release never arrived

RELATIVE = Live.MidiMap.MapMode.relative_two_compliment
NavDirection = Live.Application.Application.View.NavDirection

_LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nocturn_log.txt')
_DEVICE_LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'nocturn_devices.txt')
_logged_layouts = set()


def _log(text):
    try:
        with open(_LOG, 'a') as f:
            f.write(text + '\n')
    except Exception:
        pass


def _logged(fn):
    @functools.wraps(fn)
    def wrapper(*a, **k):
        try:
            return fn(*a, **k)
        except Exception:
            _log('Error in %s:\n%s' % (fn.__name__, traceback.format_exc()))
    return wrapper


def _find(device, *names):
    wanted = [n.lower() for n in names]
    for p in device.parameters:
        if p.name.lower() in wanted:
            return p
    return None


def _is_eq8(device):
    return device is not None and device.class_name == 'Eq8'


def _eq8_band_params(device, band):
    """band is 1-based. Follows EQ Eight's edit side (A, or B for R / S in L/R and M/S modes)."""
    side = 'A'
    try:
        if device.global_mode != 0 and device.edit_mode:
            side = 'B'
    except Exception:
        pass
    n = band
    return {
        'on': _find(device, '%d Filter On %s' % (n, side), '%d Filter On' % n),
        'freq': _find(device, '%d Frequency %s' % (n, side), '%d Frequency' % n),
        'gain': _find(device, '%d Gain %s' % (n, side), '%d Gain' % n),
        'q': _find(device, '%d Q %s' % (n, side), '%d Resonance %s' % (n, side), '%d Q' % n),
        'type': _find(device, '%d Filter Type %s' % (n, side), '%d Filter Type' % n),
    }


def _rack_banks(device):
    macros = [p for p in device.parameters[1:] if p.name.lower().startswith('macro')]
    if not macros:
        macros = list(device.parameters[1:17])
    try:
        macros = macros[:max(1, device.visible_macro_count)]
    except Exception:
        macros = macros[:8]
    banks, names = [], []
    for i in range(0, len(macros), 8):
        chunk = macros[i:i + 8]
        banks.append(chunk + [None] * (8 - len(chunk)))
        names.append('Macros %d-%d' % (i + 1, i + len(chunk)))
    return banks, names


def _sequential_banks(device):
    params = list(device.parameters[1:])
    banks, names = [], []
    for i in range(0, len(params), 8):
        chunk = params[i:i + 8]
        banks.append(chunk + [None] * (8 - len(chunk)))
        names.append('Params %d-%d' % (i + 1, i + len(chunk)))
    return banks, names


def _ableton_banks(device):
    """Pages as Push shows them, resolved by Live's own banking code. Returns ([], []) on failure."""
    if _ABL_INFO is None or device is None:
        return [], []
    bank = None
    banks, names = [], []
    try:
        bank = _abl_create_bank(device, _ABL_INFO)
        count = bank.bank_count()
        for i in range(count):
            bank.index = i
            params = [entry[0] if isinstance(entry, tuple) else entry for entry in (bank.parameters or [])]
            params = (list(params) + [None] * 8)[:8]
            banks.append(params)
            names.append(bank.name or ('Page %d' % (i + 1)))
    except Exception:
        _log('Ableton banking failed for %s:\n%s' % (getattr(device, 'name', '?'), traceback.format_exc()))
        banks, names = [], []
    finally:
        if bank is not None:
            try:
                bank.disconnect()
            except Exception:
                pass
    return banks, names


def _other_pages(device):
    banks, names = _ableton_banks(device)
    if not banks:
        banks, names = _sequential_banks(device)
    return banks, names


def _norm(text):
    return ''.join(c for c in str(text).lower() if c.isalnum())


def _layout_key(device):
    for attr in ('class_name', 'class_display_name', 'name'):
        try:
            key = ALIASES.get(_norm(getattr(device, attr)))
        except Exception:
            key = None
        if key:
            return key
    return None


def _display(param):
    try:
        return str(param.str_for_value(param.value))
    except Exception:
        try:
            return str(param)
        except Exception:
            return ''


def is_toggle(param):
    """Two-state controls (on/off, A/B) belong on buttons; everything else on knobs."""
    try:
        return bool(param.is_quantized) and (param.max - param.min) == 1
    except Exception:
        return False


_PLACEHOLDER = re.compile(r'\{([^}]+)\}')


def _custom_page(device, key):
    label, slots = LAYOUTS[key]
    lookup = {}
    for p in device.parameters[1:]:
        lookup.setdefault(_norm(p.name), p)

    def get(name):
        def fill(match):
            ref = lookup.get(_norm(match.group(1)))
            return _display(ref).strip() if ref is not None else '?'
        return lookup.get(_norm(_PLACEHOLDER.sub(fill, name)))

    switches = []
    for options in slots:
        for option in options:
            names = [option[1]] if isinstance(option, tuple) else []
            names += _PLACEHOLDER.findall(option[0] if isinstance(option, tuple) else option)
            for n in names:
                sp = lookup.get(_norm(n))
                if sp is not None and sp not in switches:
                    switches.append(sp)

    page, missing = [], []
    for i, options in enumerate(slots):
        param = None
        for option in options:
            if isinstance(option, tuple):
                name, switch_name, values = option
                switch = get(switch_name)
                if switch is None:
                    continue
                if _norm(_display(switch)) not in [_norm(v) for v in values]:
                    continue
                param = get(name)
            else:
                param = get(option)
            if param is not None:
                break
        page.append(param)
        if param is None:
            missing.append(i + 1)

    if key not in _logged_layouts:
        _logged_layouts.add(key)
        try:
            with open(_DEVICE_LOG, 'a') as f:
                f.write('%s [%s / %s] unmatched knobs: %s\n  switches: %s\n  params: %s\n' % (
                    key, getattr(device, 'class_display_name', '?'), device.class_name,
                    missing or 'none',
                    ', '.join('%s=%s' % (sp.name, _display(sp)) for sp in switches) or 'none',
                    ', '.join(p.name for p in device.parameters)))
        except Exception:
            pass
    return page, label, switches


def device_banks(device):
    """Pages for a device: (banks, names, spare knob controls for page 1, layout switches)."""
    if device is None:
        return [], [], [], []
    if getattr(device, 'can_have_chains', False):
        banks, names = _rack_banks(device)
        return banks, names, [], []
    key = _layout_key(device)
    banks, names = _other_pages(device)
    if not key:
        return banks, names, [], []
    page, label, switches = _custom_page(device, key)
    # Controls from Ableton's pages that can fill page 1's spare knobs, in page order.
    used = set(id(p) for p in page if p is not None)
    spares = []
    for bank in banks:
        for p in bank:
            if p is not None and id(p) not in used and not is_toggle(p):
                spares.append(p)
                used.add(id(p))
    # Ableton's 'Main' page largely duplicates the hand-picked page, so leave it out.
    extra = [(b, n) for b, n in zip(banks, names) if n != 'Main']
    return [page] + [b for b, n in extra], [label] + [n for b, n in extra], spares, switches


def split_page(page):
    """Split a page into (knob params, button params): variable controls vs two-state controls."""
    knobs, buttons = [], []
    for p in page:
        if p is None:
            continue
        (buttons if is_toggle(p) else knobs).append(p)
    return knobs, buttons


class Nocturn(ControlSurface):

    def __init__(self, c_instance):
        ControlSurface.__init__(self, c_instance)
        self._watched_track = None
        self._device = None
        self._watched_eq_view = None
        self._banks = []
        self._bank_names = []
        self._spares = []
        self._switches = []
        self._bank_index = 0
        self._bank_memory = {}
        self._dial_track_mode = False
        self._push_time = None
        self._turned_while_held = False
        self._watched_switches = []
        self._watched_toggles = []
        self._button_params = []
        self._reassign_pending = False
        self._mixer_mode = False
        self._knob_params = []
        self._watched_values = []
        self._state_dirty = True
        self._ticks = 0
        self._last_views = None
        self._activity = 0     # counts Nocturn touches and presses; the app wakes when it changes
        self._app_toggles = 0  # counts Inst presses; the app shows / hides when it changes
        self._held = {}        # touched knobs / held buttons -> time pressed
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._sock.setblocking(False)
        with self.component_guard():
            self._setup_controls()
            self._nocturn_track_changed()
        if _ABL_ERROR:
            _log('Ableton banking unavailable, using fallback:\n' + _ABL_ERROR)
        self.show_message('Nocturn connected')

    # ---------------------------------------------------------------- setup
    def _setup_controls(self):
        def button(cc):
            return ButtonElement(True, MIDI_CC_TYPE, CHANNEL, cc)
        self._encoders = tuple(
            EncoderElement(MIDI_CC_TYPE, CHANNEL, cc, RELATIVE) for cc in ENCODER_CCS)
        self._speed_dial = EncoderElement(MIDI_CC_TYPE, CHANNEL, SPEED_DIAL_CC, RELATIVE)
        self._fader = SliderElement(MIDI_CC_TYPE, CHANNEL, FADER_CC)
        self._top_buttons = tuple(button(cc) for cc in TOP_BUTTON_CCS)
        self._dial_push = button(SPEED_DIAL_PUSH_CC)
        self._learn_button = button(LEARN_CC)
        self._view_button = button(VIEW_CC)
        self._page_down_button = button(PAGE_DOWN_CC)
        self._page_up_button = button(PAGE_UP_CC)
        self._user_button = button(USER_CC)
        self._fx_button = button(FX_CC)
        self._inst_button = button(INST_CC)
        self._mixer_button = button(MIXER_CC)

        self._listeners = [
            (self._speed_dial, self._on_speed_dial),
            (self._dial_push, self._on_dial_push),
            (self._learn_button, self._on_learn),
            (self._view_button, self._on_view),
            (self._page_down_button, self._on_page_down),
            (self._page_up_button, self._on_page_up),
            (self._user_button, self._on_user),
            (self._fx_button, self._on_fx),
            (self._inst_button, self._on_inst),
            (self._mixer_button, self._on_mixer),
        ]
        for element, cb in self._listeners:
            element.add_value_listener(cb)
        for b in self._top_buttons:
            b.add_value_listener(self._on_top_button, identify_sender=True)

        # Activity for the companion app. Knobs and the crossfader are mapped straight to Live,
        # so their touch sensors stand in for them.
        self._touches = tuple(ButtonElement(True, MIDI_NOTE_TYPE, CHANNEL, n) for n in TOUCH_NOTES)
        self._activity_sources = list(self._touches) + list(self._top_buttons) + [
            e for e, cb in self._listeners]
        for element in self._activity_sources:
            element.add_value_listener(self._on_activity, identify_sender=True)

    # ------------------------------------------------------ device following
    def _on_selected_track_changed(self):
        ControlSurface._on_selected_track_changed(self)
        self._nocturn_track_changed()

    @_logged
    def _nocturn_track_changed(self):
        track = self.song().view.selected_track
        if self._watched_track is not None:
            try:
                if self._watched_track.view.selected_device_has_listener(self._update_device):
                    self._watched_track.view.remove_selected_device_listener(self._update_device)
            except Exception:
                pass
        self._watched_track = track
        if track is not None:
            try:
                track.view.add_selected_device_listener(self._update_device)
            except RuntimeError:
                pass
        self._update_device()

    @_logged
    def _update_device(self):
        track = self.song().view.selected_track
        device = None
        if track is not None:
            device = track.view.selected_device
            if device is None and len(track.devices) > 0:
                device = track.devices[0]
        try:
            self.song().appointed_device = device  # Live's "blue hand"
        except Exception:
            pass
        if device != self._device:
            self._remember_bank()
            self._unwatch_eq_view()
            self._device = device
            self._load_banks()
            self._bank_index = self._recall_bank()
            self._watch_eq_view()
            self._watch_switches()
        self._assign_controls(announce=False)

    def _load_banks(self):
        self._banks, self._bank_names, self._spares, self._switches = device_banks(self._device)
        self._bank_index = min(self._bank_index, max(0, len(self._banks) - 1))

    # Layout switches (e.g. Sync on/off): re-pick assignments when they change
    def _watch_switches(self):
        self._unwatch_switches()
        for p in self._switches:
            try:
                p.add_value_listener(self._on_switch_changed)
                self._watched_switches.append(p)
            except Exception:
                pass

    def _unwatch_switches(self):
        for p in self._watched_switches:
            try:
                p.remove_value_listener(self._on_switch_changed)
            except Exception:
                pass
        self._watched_switches = []

    def _on_switch_changed(self):
        if not self._reassign_pending:
            self._reassign_pending = True
            self.schedule_message(1, self._refresh_layout)

    @_logged
    def _refresh_layout(self):
        self._reassign_pending = False
        if self._device is None:
            return
        self._load_banks()
        self._assign_controls(announce=False)

    # Two-state controls on the numbered buttons: keep their lights in step
    def _watch_toggles(self, params):
        self._unwatch_toggles()
        for p in params:
            try:
                p.add_value_listener(self._on_toggle_value_changed)
                self._watched_toggles.append(p)
            except Exception:
                pass

    def _unwatch_toggles(self):
        for p in self._watched_toggles:
            try:
                p.remove_value_listener(self._on_toggle_value_changed)
            except Exception:
                pass
        self._watched_toggles = []

    def _on_toggle_value_changed(self):
        self._update_leds()

    # EQ Eight: follow the band selected in Live's own UI
    def _watch_eq_view(self):
        if _is_eq8(self._device):
            try:
                view = self._device.view
                view.add_selected_band_listener(self._on_eq_band_changed)
                self._watched_eq_view = view
            except Exception:
                self._watched_eq_view = None

    def _unwatch_eq_view(self):
        if self._watched_eq_view is not None:
            try:
                self._watched_eq_view.remove_selected_band_listener(self._on_eq_band_changed)
            except Exception:
                pass
        self._watched_eq_view = None

    @_logged
    def _on_eq_band_changed(self):
        self._assign_controls(announce=False)

    def _eq_selected_band(self):
        try:
            return max(0, min(7, int(self._device.view.selected_band)))
        except Exception:
            return 0

    def _select_eq_band(self, index):
        try:
            self._device.view.selected_band = index
        except Exception:
            _log('Could not set selected_band:\n' + traceback.format_exc())
        self._assign_controls()

    # --------------------------------------------------------- assignment
    def _device_key(self):
        try:
            return hash(self._device)
        except Exception:
            return id(self._device)

    def _remember_bank(self):
        if self._device is not None:
            self._bank_memory[self._device_key()] = self._bank_index

    def _recall_bank(self):
        if self._device is None:
            return 0
        index = self._bank_memory.get(self._device_key(), 0)
        return min(index, max(0, len(self._banks) - 1))

    def _selected_track_mixer(self):
        track = self.song().view.selected_track
        return track.mixer_device if track is not None else None

    def _device_controls(self):
        """(knob params, numbered-button params) for the current device page."""
        dev = self._device
        if dev is None:
            return [], []
        if _is_eq8(dev):
            band = self._eq_selected_band() + 1
            bp = _eq8_band_params(dev, band)
            return [bp['freq'], bp['gain'], bp['q'], bp['type'],
                    _find(dev, 'Output', 'Output Gain'), _find(dev, 'Scale')], []
        if not self._banks:
            return [], []
        page = self._banks[self._bank_index]
        knobs, buttons = split_page(page)
        if self._bank_index == 0:
            # Fill knobs left spare on the hand-picked page (two-state controls moved to buttons,
            # or a name the device doesn't have) from Ableton's pages.
            knobs += self._spares[:8 - len(knobs)]
        return knobs[:8], buttons[:8]

    def _sends(self):
        mixer = self._selected_track_mixer()
        return list(mixer.sends)[:8] if mixer is not None else []

    def _assign_controls(self, announce=True):
        knobs, buttons = self._device_controls()
        self._button_params = buttons
        with self.component_guard():
            params = ((self._sends() if self._mixer_mode else knobs) + [None] * 8)[:8]
            self._knob_params = params
            for encoder, param in zip(self._encoders, params):
                encoder.release_parameter()
                if param is not None:
                    encoder.connect_to(param)
                else:
                    encoder.send_value(0, True)
            self._fader.release_parameter()
            self._fader.connect_to(self._fader_target())
        self._watch_toggles(buttons)
        self._watch_values([p for p in params if p is not None] + list(buttons) + [self._fader_target()])
        self._update_leds()
        if announce and self._device is not None and not self._mixer_mode:
            if _is_eq8(self._device):
                band = self._eq_selected_band() + 1
                on = _eq8_band_params(self._device, band)['on']
                state = '' if on is None else (' (on)' if on.value else ' (off)')
                self.show_message('%s: Band %d%s' % (self._device.name, band, state))
            elif self._bank_names:
                self.show_message('%s: %s  (page %d of %d)' % (
                    self._device.name, self._bank_names[self._bank_index],
                    self._bank_index + 1, len(self._banks)))

    def _update_leds(self):
        if self._mixer_mode:
            sends = self._sends()
            for i, b in enumerate(self._top_buttons):
                on = i < len(sends) and sends[i].value > sends[i].min
                b.send_value(127 if on else 0, True)
        elif _is_eq8(self._device):
            selected = self._eq_selected_band()
            for i, b in enumerate(self._top_buttons):
                b.send_value(127 if i == selected else 0, True)
        else:
            for i, b in enumerate(self._top_buttons):
                on = i < len(self._button_params) and bool(self._button_params[i].value)
                b.send_value(127 if on else 0, True)
        if _is_eq8(self._device):
            sel = self._eq_selected_band()
            self._page_down_button.send_value(127 if sel > 0 else 0, True)
            self._page_up_button.send_value(127 if sel < 7 else 0, True)
        else:
            self._page_down_button.send_value(127 if self._bank_index > 0 else 0, True)
            self._page_up_button.send_value(127 if self._bank_index < len(self._banks) - 1 else 0, True)
        self._mixer_button.send_value(127 if self._mixer_mode else 0, True)
        self._state_dirty = True

    @staticmethod
    def _flip(param):
        if param is not None and param.is_enabled:
            param.value = param.max if param.value == param.min else param.min

    def _show_device_view(self):
        app_view = self.application().view
        if not app_view.is_view_visible('Detail/DeviceChain'):
            app_view.show_view('Detail')
            app_view.show_view('Detail/DeviceChain')
        return app_view

    # -------------------------------------------------- numbered buttons
    @_logged
    def _on_top_button(self, value, sender):
        index = self._top_buttons.index(sender)
        if not value:
            self._update_leds()
            return
        if self._mixer_mode:
            sends = self._sends()
            if index < len(sends):
                sends[index].value = sends[index].min
                self.show_message('%s reset' % sends[index].name)
            self._update_leds()
            return
        if self._device is None:
            return
        if _is_eq8(self._device):
            if index == self._eq_selected_band():
                self._flip(_eq8_band_params(self._device, index + 1)['on'])
                self._assign_controls()
            else:
                self._select_eq_band(index)
        elif index < len(self._button_params):
            p = self._button_params[index]
            self._flip(p)
            self.show_message('%s: %s' % (p.name, _display(p)))
            self._update_leds()

    def _hot_swap(self):
        if self._device is None:
            return
        try:
            self.song().view.select_device(self._device)
        except Exception:
            pass
        self._show_device_view().toggle_browse()
        self.show_message('Hot-Swap: %s' % self._device.name)

    # ------------------------------------------------------ paging
    def _change_page(self, step):
        if self._device is None:
            return
        if _is_eq8(self._device):
            new_band = self._eq_selected_band() + step
            if 0 <= new_band <= 7:
                self._select_eq_band(new_band)
            return
        self._load_banks()
        new_index = self._bank_index + step
        if 0 <= new_index < len(self._banks):
            self._bank_index = new_index
            self._assign_controls()
        else:
            self._update_leds()

    @_logged
    def _on_page_down(self, value):
        if value:
            self._change_page(-1)

    @_logged
    def _on_page_up(self, value):
        if value:
            self._change_page(1)

    # ----------------------------------------------------- view buttons
    @_logged
    def _on_learn(self, value):
        """Toggle Clip / Device view."""
        if not value:
            return
        app_view = self.application().view
        if not app_view.is_view_visible('Detail'):
            app_view.show_view('Detail')
        if app_view.is_view_visible('Detail/Clip'):
            app_view.show_view('Detail/DeviceChain')
            self.show_message('Device view')
        else:
            app_view.show_view('Detail/Clip')
            self.show_message('Clip view')

    @_logged
    def _on_view(self, value):
        """Swap Arrangement / Session view."""
        if not value:
            return
        app_view = self.application().view
        if app_view.is_view_visible('Session'):
            app_view.focus_view('Arranger')
            self.show_message('Arrangement view')
        else:
            app_view.focus_view('Session')
            self.show_message('Session view')

    @_logged
    def _on_user(self, value):
        """Show / hide the browser."""
        if not value:
            return
        app_view = self.application().view
        if app_view.is_view_visible('Browser'):
            app_view.hide_view('Browser')
        else:
            app_view.show_view('Browser')

    @_logged
    def _on_inst(self, value):
        """Show / hide the companion app."""
        if value:
            self._app_toggles += 1
            self._state_dirty = True

    # ------------------------------------------------------ FX / mixer
    @_logged
    def _on_fx(self, value):
        """Hot-Swap presets for the selected device."""
        if value:
            self._hot_swap()

    @_logged
    def _on_mixer(self, value):
        """Toggle mixer mode: knobs = sends, buttons = reset send, fader = pan, dial = track volume."""
        if not value:
            return
        self._mixer_mode = not self._mixer_mode
        self._assign_controls(announce=not self._mixer_mode)
        if self._mixer_mode:
            track = self.song().view.selected_track
            self.show_message('Mixer: %s  (knobs = sends, buttons = reset send, crossfader = pan, dial = volume)'
                              % (track.name if track else ''))

    # --------------------------------------------------------- speed dial
    def _toggle_device_on_off(self):
        if self._device is not None and len(self._device.parameters) > 0:
            p = self._device.parameters[0]
            self._flip(p)
            self._state_dirty = True
            self.show_message('%s: %s' % (self._device.name, 'On' if p.value else 'Off'))

    @_logged
    def _on_dial_push(self, value):
        if value > 0:
            self._push_time = time.time()
            self._turned_while_held = False
            self._dial_track_mode = True
            self._state_dirty = True
        else:
            quick = (self._push_time is not None and not self._turned_while_held
                     and time.time() - self._push_time < 0.6)
            self._dial_track_mode = False
            self._push_time = None
            self._state_dirty = True
            if quick:
                self._toggle_device_on_off()

    @_logged
    def _on_speed_dial(self, value):
        step = 1 if value < 64 else -1
        if self._dial_track_mode:
            self._turned_while_held = True
            self._state_dirty = True
            tracks = self._all_tracks()
            current = self.song().view.selected_track
            if current in tracks:
                index = max(0, min(len(tracks) - 1, tracks.index(current) + step))
                self.song().view.selected_track = tracks[index]
                self.show_message('Track: %s' % tracks[index].name)
        elif self._mixer_mode:
            mixer = self._selected_track_mixer()
            if mixer is not None:
                vol = mixer.volume
                vol.value = max(vol.min, min(vol.max, vol.value + step * 0.01))
                self.show_message('%s volume: %s' % (self.song().view.selected_track.name, _display(vol)))
        else:
            self._scroll_device(NavDirection.right if step > 0 else NavDirection.left)
            if self._device is not None:
                self.show_message('Device: %s' % self._device.name)

    def _all_tracks(self):
        song = self.song()
        return list(song.visible_tracks) + list(song.return_tracks) + [song.master_track]

    def _scroll_device(self, direction):
        self._show_device_view().scroll_view(direction, 'Detail/DeviceChain', False)
        self._update_device()

    # ------------------------------------------------------ companion app
    def _fader_target(self):
        mixer = self._selected_track_mixer()
        if self._mixer_mode and mixer is not None:
            return mixer.panning
        return self.song().master_track.mixer_device.crossfader

    def _watch_values(self, params):
        self._unwatch_values()
        for p in params:
            if p is None or p in self._watched_values:
                continue
            try:
                p.add_value_listener(self._on_value_changed)
                self._watched_values.append(p)
            except Exception:
                pass

    def _unwatch_values(self):
        for p in self._watched_values:
            try:
                p.remove_value_listener(self._on_value_changed)
            except Exception:
                pass
        self._watched_values = []

    def _on_value_changed(self):
        self._state_dirty = True

    def _on_activity(self, value, sender):
        # The speed dial only sends turn steps; touch sensors and buttons also send a release (0).
        if sender is not self._speed_dial:
            if value:
                self._held[sender] = time.time()
            else:
                self._held.pop(sender, None)
            self._state_dirty = True
        if value:
            self._activity += 1
            self._state_dirty = True

    def _holding(self):
        now = time.time()
        for element, since in list(self._held.items()):
            if now - since > HOLD_LIMIT:
                del self._held[element]
        return bool(self._held)

    def _view_state(self):
        """Which views the front-strip buttons switch, as Live shows them right now."""
        try:
            view = self.application().view
            vis = view.is_view_visible
            browse = bool(getattr(view, 'browse_mode', False))
            return (vis('Detail'), vis('Detail/Clip'), vis('Session'), vis('Browser'), browse)
        except Exception:
            return (False, False, False, False, False)

    def _check_views(self):
        views = self._view_state()
        if views != self._last_views:
            self._last_views = views
            detail, clip, session, browser, browse = views
            self._user_button.send_value(127 if browser else 0, True)
            self._fx_button.send_value(127 if browse else 0, True)
            self._state_dirty = True

    def update_display(self):
        ControlSurface.update_display(self)
        self._check_views()
        self._ticks += 1
        if self._state_dirty or self._ticks >= HEARTBEAT_TICKS:
            self._state_dirty = False
            self._ticks = 0
            self._send_state()

    @_logged
    def _send_state(self):
        try:
            self._sock.sendto(json.dumps(self._state()).encode('utf-8'), COMPANION_ADDR)
        except (socket.error, OSError):
            pass  # app not running or busy

    @staticmethod
    def _param_state(p, label=None):
        if p is None:
            return None
        try:
            span = float(p.max - p.min) or 1.0
            value = (p.value - p.min) / span
        except Exception:
            value = 0.0
        return {'label': label or p.name, 'display': _display(p), 'value': round(value, 4)}

    def _state(self):
        song = self.song()
        track = song.view.selected_track
        dev = self._device
        eq = _is_eq8(dev) and not self._mixer_mode
        mode = 'mixer' if self._mixer_mode else ('eq' if eq else 'device')
        returns = list(song.return_tracks)

        eq_names = ('Frequency', 'Gain', 'Q', 'Filter type', 'Output', 'Scale')
        knobs = []
        for i, p in enumerate(self._knob_params):
            label = None
            if self._mixer_mode and i < len(returns):
                label = returns[i].name
            elif eq and i < len(eq_names):
                label = eq_names[i]
            knobs.append(self._param_state(p, label))

        buttons = []
        if self._mixer_mode:
            sends = self._sends()
            for i in range(8):
                if i < len(sends):
                    buttons.append({'label': 'Reset send %s' % chr(65 + i),
                                    'on': sends[i].value > sends[i].min})
                else:
                    buttons.append(None)
        elif eq:
            sel = self._eq_selected_band()
            for i in range(8):
                on = _eq8_band_params(dev, i + 1)['on']
                buttons.append({'label': 'Band %d' % (i + 1), 'on': i == sel,
                                'enabled': bool(on.value) if on is not None else True})
        else:
            for i in range(8):
                p = self._button_params[i] if i < len(self._button_params) else None
                buttons.append({'label': p.name, 'on': bool(p.value)} if p is not None else None)

        if eq:
            index, count, page_name = self._eq_selected_band(), 8, 'Band %d' % (self._eq_selected_band() + 1)
        else:
            index, count = self._bank_index, len(self._banks)
            page_name = self._bank_names[self._bank_index] if self._bank_names else ''
        step = 'band' if eq else 'page'
        detail, clip, session, browser, browse = self._last_views or self._view_state()
        # label: the word shown in the button; caption: what the button switches between.
        funcs = [
            {'label': 'Clip' if clip else 'Device', 'caption': 'Clip / Device', 'lit': detail},
            {'label': 'Session' if session else 'Arrange', 'caption': 'Arrange / Session', 'lit': True},
            {'label': 'Prev ' + step, 'lit': index > 0 and not self._mixer_mode},
            {'label': 'Next ' + step, 'lit': index < count - 1 and not self._mixer_mode},
            {'label': 'Browser', 'lit': browser},
            {'label': 'Hot-Swap', 'lit': browse},
            {'label': 'Hide app', 'caption': 'Show / hide app', 'lit': False},
            {'label': 'Mixer', 'lit': self._mixer_mode},
        ]
        fader = self._fader_target()
        return {
            'v': 1,
            'mode': mode,
            'track': track.name if track is not None else '',
            'device': dev.name if dev is not None else '',
            'deviceOn': bool(dev.parameters[0].value) if dev is not None and len(dev.parameters) else None,
            'page': {'index': index, 'count': count, 'name': page_name},
            'knobs': knobs,
            'buttons': buttons,
            'funcs': funcs,
            'dial': {
                'turn': 'Turn: track volume' if self._mixer_mode else 'Turn: devices',
                'hold': 'Press + turn: tracks',
                'tap': 'Quick press: device on / off',
                'held': self._dial_track_mode,
                # pressed and turned: scrolling through tracks (the app turns see-through)
                'scrolling': self._dial_track_mode and self._turned_while_held,
            },
            'fader': self._param_state(fader, 'Track pan' if self._mixer_mode else 'Crossfader'),
            'activity': self._activity,
            'appToggle': self._app_toggles,
            'holding': self._holding(),
        }

    # -------------------------------------------------------------- teardown
    def disconnect(self):
        self._unwatch_eq_view()
        self._unwatch_switches()
        self._unwatch_toggles()
        self._unwatch_values()
        if self._watched_track is not None:
            try:
                self._watched_track.view.remove_selected_device_listener(self._update_device)
            except Exception:
                pass
        for b in self._top_buttons:
            try:
                b.remove_value_listener(self._on_top_button)
            except Exception:
                pass
        for element in self._activity_sources:
            try:
                element.remove_value_listener(self._on_activity)
            except Exception:
                pass
        for element, cb in self._listeners:
            try:
                element.remove_value_listener(cb)
            except Exception:
                pass
        for encoder in self._encoders:
            encoder.release_parameter()
        self._fader.release_parameter()
        try:
            self._sock.close()
        except Exception:
            pass
        ControlSurface.disconnect(self)

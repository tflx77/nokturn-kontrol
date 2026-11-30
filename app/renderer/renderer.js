/* global THEMES */
// Draws the Nocturn once, then updates labels, values and lights from the script's state messages.

(() => {
  const STAGE = { width: 1240, height: 620 };
  const OFFSETS = [34, 92, 0, 62, 62, 0, 92, 34]; // knob heights, as on the hardware
  const STALE_MS = 5000; // the script sends at least every 2 s while Live runs

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  };

  let themeId = 'studio';
  let state = null;
  let lastMessage = 0;

  // ------------------------------------------------------------ build the controller
  const knobs = [];
  const pads = [];
  const funcs = [];
  const row = $('row');
  const strip = $('strip');

  function column(i) {
    const col = el('div', 'col', row);
    el('div', null, col).style.height = OFFSETS[i] + 'px';
    const knob = el('div', 'knob', col);
    const ring = el('div', 'ring', knob);
    const cap = el('div', 'cap', knob);
    const pointer = el('div', 'pointer', cap);
    const label = el('div', 'klabel', col);
    const value = el('div', 'kvalue', col);
    const slot = el('div', 'slot', col);
    const blabel = el('div', 'blabel', col);
    const pad = el('div', 'pad', col);
    knobs[i] = { ring, cap, pointer, label, value, slot };
    pads[i] = { label: blabel, pad };
  }

  for (let i = 0; i < 4; i++) column(i);
  const center = el('div', 'center', row);
  const plate = el('div', 'plate', center);
  const dial = el('div', 'dial', plate);
  const dring = el('div', 'dring', dial);
  const dcap = el('div', 'dcap', dial);
  const dTurn = el('div', 'dline turn', plate);
  const dHold = el('div', 'dline', plate);
  const dTap = el('div', 'dline', plate);
  const fader = el('div', 'fader', center);
  const ticks = el('div', 'ticks', fader);
  const track = el('div', 'track', fader);
  const fcap = el('div', 'fcap', fader);
  const fLabel = el('div', 'flabel', center);
  const fValue = el('div', 'fvalue', center);
  for (let i = 4; i < 8; i++) column(i);

  function func(i) {
    const f = el('div', 'func', strip);
    funcs[i] = { pad: el('div', 'fpad', f), caption: el('div', 'fcaption', f) };
  }
  for (let i = 0; i < 4; i++) func(i);
  const status = el('div', 'status', strip);
  const sDevice = el('div', 'sdevice', status);
  const sPage = el('div', 'spage', status);
  for (let i = 4; i < 8; i++) func(i);

  // ------------------------------------------------------------ themes
  function buildThemePicker() {
    const box = $('themes');
    box.innerHTML = '';
    Object.keys(THEMES).forEach((id) => {
      const b = el('button', null, box);
      b.type = 'button';
      b.textContent = THEMES[id].name;
      b.setAttribute('aria-pressed', String(id === themeId));
      b.addEventListener('click', () => {
        themeId = id;
        window.companion.setTheme(id);
        buildThemePicker();
        render();
      });
    });
  }

  // ------------------------------------------------------------ render
  const css = (node, text) => { node.style.cssText = text; };
  const mode = () => (state && state.mode) || 'device';

  function render() {
    const T = THEMES[themeId] || THEMES.studio;
    const acc = T.accent[mode()] || T.accent.device;
    const mixer = mode() === 'mixer';
    const s = state || {};

    document.body.style.cssText = T.css.page;
    css($('controller'), T.css.body);
    css(strip, T.css.strip);
    css(center, T.css.center);
    css(plate, T.css.plate);

    knobs.forEach((k, i) => {
      const p = (s.knobs || [])[i];
      const v = p ? Math.max(0, Math.min(1, p.value || 0)) : 0;
      css(k.ring, T.ring(!!p, v, acc));
      css(k.cap, T.css.cap + `; transform: rotate(${-135 + v * 270}deg)`);
      css(k.pointer, T.css.pointer);
      css(k.slot, T.css.slot);
      k.label.textContent = p ? p.label : '';
      k.label.style.color = T.labelOn;
      k.value.textContent = p ? p.display : '';
      k.value.style.color = T.valueText || acc;
    });

    pads.forEach((b, i) => {
      const p = (s.buttons || [])[i];
      let text = p ? p.label : '';
      if (p && p.enabled === false) text += ' (off)';
      b.label.textContent = text;
      b.label.style.color = p && p.enabled === false ? T.labelOff : T.labelOn;
      css(b.pad, T.pad(!!(p && p.on), mixer, acc));
    });

    funcs.forEach((f, i) => {
      const p = (s.funcs || [])[i];
      const lit = !!(p && p.lit);
      f.pad.textContent = p ? p.label : '';
      css(f.pad, T.funcPad(lit, acc) + `; color: ${T.funcText(lit)}`);
      f.caption.textContent = (p && p.caption) || '';
      f.caption.style.color = T.funcLabel;
    });

    const d = s.dial || {};
    css(dring, T.dialRing(acc));
    css(dcap, T.css.dialCap);
    [dTurn, dHold, dTap].forEach((n) => css(n, T.css.dialText));
    dTurn.textContent = d.turn || 'Turn: devices';
    dHold.textContent = d.hold || 'Press + turn: tracks';
    dTap.textContent = d.tap || 'Quick press: device on / off';
    dHold.classList.toggle('active', !!d.held);
    dTurn.style.color = T.dialTurn || acc;

    const fd = s.fader;
    css(ticks, T.css.ticks);
    css(track, T.css.track);
    const fv = fd ? Math.max(0, Math.min(1, fd.value || 0)) : 0.5;
    css(fcap, T.css.faderCap + `; left: ${8 + fv * 84}%`);
    fLabel.textContent = fd ? fd.label : 'Crossfader';
    fLabel.style.color = T.faderLabel || acc;
    fValue.textContent = fd ? fd.display : '';

    let where = 'Waiting for Live';
    let pg = '';
    if (state) {
      where = s.mode === 'mixer' ? `Mixer: ${s.track}` : (s.device || 'No device');
      if (s.mode !== 'mixer' && s.deviceOn === false) where += ' (off)';
      if (s.page && s.mode !== 'mixer' && s.page.count) {
        pg = s.mode === 'eq'
          ? `Band ${s.page.index + 1} of ${s.page.count}`
          : `Page ${s.page.index + 1} of ${s.page.count}: ${s.page.name}`;
      }
    }
    sDevice.textContent = where;
    sPage.textContent = pg;
    status.style.color = T.status;
  }

  // ------------------------------------------------------------ connection
  function setConnected(on) {
    $('connection').classList.toggle('live', on);
    $('connection').querySelector('.text').textContent = on
      ? `Live: ${state && state.track ? state.track : 'connected'}`
      : 'Waiting for Live';
    $('waiting').hidden = on;
  }

  setInterval(() => {
    if (state && Date.now() - lastMessage > STALE_MS) {
      state = null;
      setConnected(false);
      render();
    }
  }, 1000);

  // ------------------------------------------------------------ scale to window
  function fit() {
    const vp = $('viewport');
    const scale = Math.min(vp.clientWidth / STAGE.width, vp.clientHeight / STAGE.height);
    $('stage').style.transform = `translate(-50%, -50%) scale(${scale})`;
  }
  window.addEventListener('resize', fit);

  // ------------------------------------------------------------ wiring
  const onTopBtn = $('ontop');
  const showOnTop = (on) => onTopBtn.setAttribute('aria-pressed', String(on));
  onTopBtn.addEventListener('click', async () => {
    const s = await window.companion.setOnTop(onTopBtn.getAttribute('aria-pressed') !== 'true');
    showOnTop(s.alwaysOnTop);
  });
  $('install').addEventListener('click', () => window.companion.installScript());

  // Opacity: how see-through the window rests while the Nocturn isn't in use.
  const opacityInput = $('opacity');
  const opacityValue = $('opacity-value');
  const showOpacity = (fraction) => {
    const pct = Math.round(fraction * 100);
    opacityInput.value = String(pct);
    opacityValue.textContent = `${pct}%`;
  };
  opacityInput.addEventListener('input', () => {
    const v = Number(opacityInput.value) / 100;
    opacityValue.textContent = `${opacityInput.value}%`;
    window.companion.previewOpacity(v);
  });
  opacityInput.addEventListener('change', async () => {
    const s = await window.companion.setOpacity(Number(opacityInput.value) / 100);
    showOpacity(s.opacity);
    window.companion.previewOpacity(null);
  });
  document.documentElement.addEventListener('mouseenter', () => window.companion.pointer(true));
  document.documentElement.addEventListener('mouseleave', () => window.companion.pointer(false));

  window.companion.onState((msg) => {
    if (!msg || msg.v !== 1) return;
    state = msg;
    lastMessage = Date.now();
    setConnected(true);
    render();
  });
  window.companion.onListenerError((text) => {
    const e = $('listener-error');
    e.textContent = text;
    e.hidden = false;
  });
  window.companion.onSettings((s) => showOnTop(s.alwaysOnTop));

  window.companion.getSettings().then((s) => {
    if (THEMES[s.theme]) themeId = s.theme;
    showOnTop(s.alwaysOnTop);
    showOpacity(s.opacity ?? 1);
    buildThemePicker();
    render();
    setConnected(false);
    fit();
  });
})();

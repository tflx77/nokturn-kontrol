// Themes change only how the controller looks; the layout never moves.
// To add a theme, copy one entry, give it a new key and name, and change its colours and styles.
//
// Static parts are plain CSS strings. State-dependent parts are small functions:
//   ring(on, value, accent)      encoder LED ring; value 0..1 sets how much of the ring is lit
//   dialRing(accent)             speed dial ring
//   pad(lit, mixer, accent)      numbered pad
//   funcPad(lit, accent)         front-strip pad
//   funcText(lit)                colour of the word inside a front-strip pad
// dialTurn sets the colour of the speed dial's main line (null = the mode's accent colour).
// Optional: valueText and faderLabel set the colour of knob values and the crossfader label
// (default: the mode's accent colour), for themes where the accent is hard to read on the body.
// eslint-disable-next-line no-unused-vars
const THEMES = {
  studio: {
    name: 'Studio',
    accent: { device: '#f2a33a', eq: '#f2a33a', mixer: '#43c9de' },
    css: {
      page: 'background: #c7cbcf',
      body: 'background: #24272b; border-radius: 30px; box-shadow: inset 0 1px 0 #3b4046, 0 18px 40px rgba(30,34,40,.28)',
      slot: 'background: linear-gradient(#1a1c1f, #2b2f34)',
      cap: 'background: radial-gradient(circle at 40% 35%, #4a4f56, #1b1e21 70%)',
      pointer: 'background: #e9e7e1',
      center: 'background: #2c3035; border-radius: 16px',
      plate: 'background: transparent',
      dialCap: 'background: radial-gradient(circle at 40% 35%, #50565d, #1c1f22 72%)',
      dialText: 'color: #e4e2dc',
      ticks: 'background: repeating-linear-gradient(90deg, #5a6068 0 1px, transparent 1px 14px)',
      track: 'background: #121416',
      faderCap: 'width: 28px; height: 34px; top: 10px; border-radius: 6px; background: linear-gradient(#5a6068, #2e3237); border: 1px solid #8e959d',
      strip: 'background: #30343a; border-top: 1px solid #3d4248',
    },
    labelOn: '#ffffff',
    labelOff: '#8a9098',
    funcLabel: '#c9ccd0',
    status: '#ffffff',
    dialTurn: null, // null = use the mode's accent colour
    ring(on, value, accent) {
      const a = Math.round(value * 270);
      const lit = on ? accent : '#3d4248';
      return 'background: radial-gradient(circle closest-side, #24272b 0 80%, transparent 81%), '
        + `conic-gradient(from 225deg, ${lit} 0 ${a}deg, #3d4248 ${a}deg 270deg, transparent 270deg)`;
    },
    dialRing(accent) {
      return `background: radial-gradient(circle closest-side, #2c3035 0 86%, transparent 87%), ${accent}`;
    },
    pad(lit, mixer, accent) {
      return `background: ${lit ? accent : '#383c42'}; border-radius: 9px; box-shadow: inset 0 -2px 0 #2a2d31`;
    },
    funcPad(lit, accent) {
      return `background: ${lit ? accent : '#1b1d20'}; border: 1px solid ${lit ? accent : '#454a51'}; border-radius: 9px`;
    },
    funcText(lit) {
      return lit ? '#16181b' : '#e4e2dc';
    },
  },

  hardware: {
    name: 'Hardware',
    accent: { device: '#ff6a5c', eq: '#ff6a5c', mixer: '#4fd873' },
    css: {
      page: 'background: #c7cbcf',
      body: 'background: linear-gradient(#333336, #1f1f21); border-radius: 46px; box-shadow: inset 0 2px 0 #4b4b50, 0 24px 48px rgba(20,22,26,.4)',
      slot: 'background: #151516; box-shadow: inset 0 2px 4px rgba(0,0,0,.8)',
      cap: 'background: radial-gradient(circle at 42% 34%, #ffffff, #c9cdd1 55%, #8f959b 100%); box-shadow: 0 3px 6px rgba(0,0,0,.55)',
      pointer: 'background: #3a3d41',
      center: 'background: transparent',
      plate: 'background: linear-gradient(#e6e8ea, #cfd3d6); border-radius: 14px; box-shadow: inset 0 -2px 0 rgba(0,0,0,.12)',
      dialCap: 'background: radial-gradient(circle at 42% 34%, #ffffff, #c9cdd1 55%, #8f959b 100%); box-shadow: 0 3px 6px rgba(0,0,0,.4)',
      dialText: 'color: #1f2328',
      ticks: 'background: repeating-linear-gradient(90deg, #d7d9db 0 2px, transparent 2px 12px)',
      track: 'background: #0d0d0e',
      faderCap: 'width: 26px; height: 50px; top: 2px; border-radius: 8px; background: linear-gradient(90deg, #c9cdd1, #ffffff 45%, #b8bdc2); box-shadow: 0 3px 6px rgba(0,0,0,.6)',
      strip: 'background: linear-gradient(#f3f4f5, #d8dbde)',
    },
    labelOn: '#ffffff',
    labelOff: '#8a8a90',
    funcLabel: '#3a3f45',
    status: '#1f2328',
    dialTurn: '#b3261e',
    ring(on, value) {
      const a = Math.round(value * 270);
      return 'background: radial-gradient(circle closest-side, #29292b 0 78%, transparent 79%), '
        + `conic-gradient(from 225deg, transparent 0 ${a}deg, rgba(29,29,31,.88) ${a}deg 360deg), `
        + `repeating-conic-gradient(from 225deg, ${on ? '#ff3b30' : '#4a2b2b'} 0 9deg, #1d1d1f 9deg 22.5deg)`;
    },
    dialRing() {
      return 'background: radial-gradient(circle closest-side, #d9dcdf 0 76%, transparent 77%), '
        + 'repeating-conic-gradient(from -4deg, #35d05a 0 8deg, #9aa09f 8deg 18deg)';
    },
    pad(lit, mixer) {
      const on = mixer ? 'radial-gradient(circle at 50% 40%, #8ef0a5, #1f9e44)' : 'radial-gradient(circle at 50% 40%, #ff8a80, #d3202a)';
      return `background: ${lit ? on : 'linear-gradient(#f1f3f4, #c4c8cc)'}; border-radius: 11px; `
        + 'box-shadow: inset 0 -3px 0 rgba(0,0,0,.2), 0 2px 3px rgba(0,0,0,.5)';
    },
    funcPad(lit) {
      return `background: ${lit ? 'radial-gradient(circle at 50% 40%, #8ef0a5, #1f9e44)' : 'linear-gradient(#ffffff, #dde0e3)'}; `
        + 'border: 1px solid #b9bec3; border-radius: 11px; box-shadow: 0 2px 3px rgba(0,0,0,.18)';
    },
    funcText(lit) {
      return lit ? '#0b2e16' : '#2a2e33';
    },
  },

  rack: {
    name: 'Rack Sampler',
    // A late-80s rack sampler: light grey panel, blue backlit display, grey cylinder knobs, cream keys.
    accent: { device: '#f06a22', eq: '#f06a22', mixer: '#4f86bf' },
    css: {
      page: 'background: #4a4c4e',
      body: 'background: linear-gradient(#e0dfda, #c9c7c0); border-radius: 8px; box-shadow: inset 0 2px 0 #f1f0ec, inset 0 -3px 0 #b2b0a8, 0 20px 44px rgba(10,12,14,.45)',
      slot: 'background: #c2c0b8; box-shadow: inset 0 2px 3px rgba(0,0,0,.22)',
      cap: 'background: radial-gradient(circle at 50% 42%, #a3a8ac, #858b8f 58%, #646a6e 100%); box-shadow: 0 0 0 2px #5a6064, 0 4px 6px rgba(0,0,0,.4)',
      pointer: 'background: #e8452c; width: 6px; height: 16px; border-radius: 1px',
      center: 'background: #18191b; border-radius: 6px; box-shadow: inset 0 0 0 4px #0e0f10, 0 2px 0 rgba(255,255,255,.6)',
      plate: 'background: linear-gradient(#3169c0, #1f4b95); border-radius: 3px; box-shadow: inset 0 0 0 2px #163a75, inset 0 0 18px rgba(170,205,255,.25)',
      dialCap: 'background: radial-gradient(circle at 50% 42%, #a3a8ac, #858b8f 58%, #646a6e 100%); box-shadow: 0 0 0 2px #4d5357, 0 4px 8px rgba(0,0,0,.5)',
      dialText: 'color: #d6e6ff',
      ticks: 'background: repeating-linear-gradient(90deg, #5b6168 0 1px, transparent 1px 12px)',
      track: 'background: #000000',
      faderCap: 'width: 24px; height: 44px; top: 5px; border-radius: 3px; background: linear-gradient(90deg, #8f9599, #c9cdd0 50%, #8f9599); box-shadow: 0 2px 5px rgba(0,0,0,.7)',
      strip: 'background: linear-gradient(#9aa5af, #86919b); border-top: 2px solid #b6bfc7',
    },
    labelOn: '#1b1d20',
    labelOff: '#8d8f93',
    funcLabel: '#1b2025',
    status: '#111417',
    dialTurn: '#ffffff',
    valueText: '#a8231f',
    faderLabel: null,
    ring(on, value, accent) {
      const a = Math.round(value * 270);
      // a printed dot scale around the knob; dots up to the value light in the accent colour
      return `background: conic-gradient(from 225deg, ${on ? accent : '#7a7e82'} 0 ${a}deg, #7a7e82 ${a}deg 270deg, transparent 270deg); `
        + '-webkit-mask: radial-gradient(circle closest-side, transparent 0 83%, #000 84% 97%, transparent 98%), '
        + 'repeating-conic-gradient(from 225deg, #000 0 6deg, transparent 6deg 22.5deg); '
        + '-webkit-mask-composite: source-in; mask-composite: intersect';
    },
    dialRing() {
      return 'background: radial-gradient(circle closest-side, transparent 0 86%, #1f4b95 87%), '
        + 'repeating-conic-gradient(#a9c8f5 0 4deg, transparent 4deg 15deg)';
    },
    pad(lit, mixer, accent) {
      const on = mixer ? 'linear-gradient(#8ab8e6, #4f86bf)' : `linear-gradient(#ffb072, ${accent})`;
      return `background: ${lit ? on : 'linear-gradient(#f4f2ec, #dedad1)'}; border: 2px solid #5b6268; border-radius: 4px; `
        + 'box-shadow: 0 3px 0 #3f4549, 0 4px 5px rgba(0,0,0,.3)';
    },
    funcPad(lit) {
      return `background: ${lit ? 'linear-gradient(#ffb072, #f06a22)' : 'linear-gradient(#f4f2ec, #dedad1)'}; `
        + 'border: 2px solid #4d555b; border-radius: 4px; box-shadow: 0 3px 0 #3a4045';
    },
    funcText(lit) {
      return lit ? '#1a1410' : '#22262a';
    },
  },
};

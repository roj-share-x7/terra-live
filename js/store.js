// Central app state + tiny event bus.

const listeners = new Map();

export const store = {
  state: {
    timeline: {
      t: Date.now(),
      live: true,
      playing: false,
      speed: 1800 // replay seconds per real second
    },
    layers: { quakes: true, spacewx: true, neo: true, iss: true },
    selection: null, // { type: 'quake'|'neo'|'iss', data }
    feeds: {},       // name → { status: 'wait'|'ok'|'stale'|'down', t, note }
    data: {
      quakes: [],
      quakesGenerated: 0,
      kp: [],
      plasma: [],
      mag: [],
      ovation: null,
      asteroids: [],
      neoOrbits: new Map(), // id → elements
      issNow: null,
      issTrack: []
    },
    log: []
  },

  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt).delete(fn);
  },

  emit(evt, payload) {
    const set = listeners.get(evt);
    if (set) for (const fn of set) fn(payload);
  },

  setFeed(name, status, note = '') {
    const f = this.state.feeds[name] ?? { t: 0 };
    this.state.feeds[name] = { status, t: status === 'ok' ? Date.now() : f.t, note };
    this.emit('feed', name);
  },

  addLog(msg, cls = '') {
    this.state.log.push({ t: Date.now(), msg, cls });
    if (this.state.log.length > 120) this.state.log.splice(0, this.state.log.length - 120);
    this.emit('log');
  },

  select(sel) {
    this.state.selection = sel;
    this.emit('select', sel);
  },

  toggleLayer(name) {
    this.state.layers[name] = !this.state.layers[name];
    this.emit('layers', name);
  }
};

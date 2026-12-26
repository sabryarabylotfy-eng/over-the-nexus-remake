/* Character themes.
 *
 * One audio file per character lives in themes/, named after the character's
 * key from themes.json. A file you drop in replaces whatever the build would
 * otherwise play for that character, with no code change and no rebuild: the
 * loader asks the folder what is there every time it starts.
 *
 * Keys come from the game's own deck identifiers (bin/deck_filename.bin); the
 * aliases in themes.json are the other spellings that resolve to the same
 * character, so yusei.mp3 and yusei_fudo.mp3 both work.
 */
const Music = (() => {
  const state = {
    manifest: null,
    loading: null,
    exts: ['ogg', 'opus', 'mp3', 'm4a', 'aac', 'wav', 'flac'],
    found: new Map(),      // key -> url or null
    audio: null,
    playing: null,         // key currently playing
    volume: 0.55,
    muted: false,
  };

  function normalise(s) {
    return String(s || '').toLowerCase().replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '');
  }

  async function load() {
    if (state.manifest) return state.manifest;
    if (state.loading) return state.loading;
    state.loading = fetch('/themes.json', { cache: 'no-cache' })
      .then(r => r.json())
      .then(doc => {
        state.manifest = doc;
        if (Array.isArray(doc.extensions) && doc.extensions.length) state.exts = doc.extensions;
        return doc;
      })
      .catch(() => ({ characters: [] }));
    return state.loading;
  }

  // Every name a file for this character may be called, most specific first.
  function candidates(key) {
    const out = [];
    const push = n => { if (n && !out.includes(n)) out.push(n); };
    push(normalise(key));
    const m = state.manifest || { characters: [] };
    for (const c of m.characters) {
      const names = [c.key].concat(c.aliases || []);
      if (names.some(n => normalise(n) === normalise(key))) {
        push(c.key);
        (c.aliases || []).forEach(push);
        if (c.name) push(c.name);
      }
    }
    return out;
  }

  async function probe(url) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      if (r.ok) return url;
      // some static servers answer 405/501 to HEAD; try a ranged GET
      if (r.status === 405 || r.status === 501) {
        const g = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-1' }, cache: 'no-cache' });
        if (g.ok || g.status === 206) return url;
      }
    } catch (e) { /* not there */ }
    return null;
  }

  // Resolve a character to a file in themes/, or null when there is none.
  async function find(key) {
    const nk = normalise(key);
    if (state.found.has(nk)) return state.found.get(nk);
    await load();
    const names = candidates(key);
    for (const name of names) {
      for (const ext of state.exts) {
        const url = '/themes/' + name + '.' + ext;
        if (await probe(url)) { state.found.set(nk, url); return url; }
      }
    }
    state.found.set(nk, null);
    return null;
  }

  function element() {
    if (!state.audio) {
      state.audio = new Audio();
      state.audio.loop = true;
      state.audio.preload = 'auto';
      state.audio.volume = state.volume;
    }
    return state.audio;
  }

  // Play a character's theme. Returns the url used, or null if the folder has
  // no file for that character (the caller then leaves the game's own music be).
  async function play(key, opts) {
    const url = await find(key);
    if (!url) return null;
    const a = element();
    if (state.playing === url && !a.paused) return url;
    a.src = url;
    a.loop = !(opts && opts.once);
    // optional loop window from themes.json (seconds)
    const ent = (state.manifest.characters || []).find(c =>
      (c.aliases || []).concat([c.key]).some(n => normalise(n) === normalise(key)));
    const ls = ent && ent.loopStart, le = ent && ent.loopEnd;
    if (ls || le) {
      if (a._loopHandler) a.removeEventListener('timeupdate', a._loopHandler);
      a._loopHandler = () => {
        if (le && a.currentTime > le) a.currentTime = ls || 0;
      };
      a.addEventListener('timeupdate', a._loopHandler);
    }
    a.volume = state.muted ? 0 : state.volume;
    state.playing = url;
    try { await a.play(); } catch (e) { /* autoplay blocked until the first click */ }
    return url;
  }

  function stop() {
    if (state.audio) { state.audio.pause(); state.audio.currentTime = 0; }
    state.playing = null;
  }

  function setVolume(v) {
    state.volume = Math.max(0, Math.min(1, v));
    if (state.audio && !state.muted) state.audio.volume = state.volume;
  }

  function setMuted(m) {
    state.muted = !!m;
    if (state.audio) state.audio.volume = state.muted ? 0 : state.volume;
  }

  // Which character key a deck identifier belongs to, if the manifest knows it.
  async function keyForDeck(label) {
    await load();
    const nl = normalise(label);
    for (const c of (state.manifest.characters || [])) {
      if ((c.decks || []).some(d => normalise(d) === nl)) return c.key;
      if (normalise(c.key) === nl) return c.key;
    }
    return null;
  }

  return { load, find, play, stop, setVolume, setMuted, keyForDeck, candidates, state };
})();

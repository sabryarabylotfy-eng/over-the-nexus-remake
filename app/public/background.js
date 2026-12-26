/* Board backgrounds.
 *
 * The board can sit on a piece of art: a still image or a short looping clip,
 * behind everything, filling the window. It is keyed off the same character key
 * the music uses, so an opponent's board follows their theme; a key with no art
 * of its own falls back to default.<ext>, and if there is no default either the
 * board keeps exactly the look it has now - this layer simply stays out of the
 * way. Nothing here invents art: it only shows a file that exists.
 *
 * Where the art goes and what it is called:
 *
 *     themes/bg/<key>.webm | .mp4 | .png | .jpg | .jpeg | .webp
 *     themes/bg/default.<ext>
 *
 * <key> is a character key from themes.json, so jack.webm and jack.png both work
 * and so do the aliases (yusei_fudo, aki). 16:9, 1920x1080 or larger; the layer
 * crops to fill, so the middle of the picture is what stays on screen.
 *
 * Choosing one by hand: add ?bg=<key> to the address once - the choice is
 * remembered - or ?bg=off to turn art off again. window.OVNBg.set('akiza') does
 * the same thing from the console.
 */
const Background = (() => {
  // Video first: a clip says more than a still, and if both exist the clip is
  // what the artist meant.
  const VIDEO_EXTS = ['webm', 'mp4'];
  const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp'];
  const EXTS = VIDEO_EXTS.concat(IMAGE_EXTS);
  const FOLDER = '/themes/bg/';
  const STORE = 'otn.bg';

  const state = {
    layer: null,
    video: null,
    img: null,
    current: null,     // the url on screen
    key: null,         // the key it came from
    cache: new Map(),  // "name.ext" -> url or null
    started: false,
  };

  function normalise(s) {
    return String(s || '').toLowerCase().replace(/\.[a-z0-9]+$/, '')
      .replace(/[^a-z0-9]+/g, '');
  }

  // Every name a file for this key may be called, most specific first: the same
  // list the music uses, so one themes.json entry covers both.
  function names(key) {
    const out = [];
    const push = n => { if (n && !out.includes(n)) out.push(normalise(n)); };
    push(key);
    if (window.Music && Music.candidates) {
      for (const n of Music.candidates(key) || []) push(n);
    }
    return out;
  }

  // Is there a file at this url? A static server answers HEAD cheaply, and a miss
  // is a quiet 404 rather than a broken picture on screen.
  async function exists(url) {
    if (state.cache.has(url)) return state.cache.get(url);
    let ok = false;
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      ok = r.ok;
    } catch (e) {
      ok = false;
    }
    state.cache.set(url, ok ? url : null);
    return ok ? url : null;
  }

  async function find(key) {
    if (window.Music && Music.load) { try { await Music.load(); } catch (e) { /* key alone still works */ } }
    for (const name of names(key)) {
      for (const ext of EXTS) {
        const url = FOLDER + name + '.' + ext;
        if (await exists(url)) return url;
      }
    }
    return null;
  }

  function layer() {
    if (state.layer) return state.layer;
    let el = document.getElementById('board-bg');
    if (!el) {
      el = document.createElement('div');
      el.id = 'board-bg';
      el.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(el, document.body.firstChild);
    }
    state.layer = el;
    return el;
  }

  function clear() {
    const el = layer();
    if (state.video) { state.video.pause(); state.video.removeAttribute('src'); state.video.load(); }
    if (state.img) state.img.remove();
    state.video = null;
    state.img = null;
    el.removeAttribute('data-on');
    el.style.backgroundImage = '';
    state.current = null;
    state.key = null;
  }

  function show(url, key) {
    const el = layer();
    clear();
    const ext = url.slice(url.lastIndexOf('.') + 1).toLowerCase();
    if (VIDEO_EXTS.includes(ext)) {
      const v = document.createElement('video');
      v.muted = true;          // a background must never make a sound
      v.loop = true;
      v.autoplay = true;
      v.playsInline = true;
      v.setAttribute('muted', '');
      v.preload = 'auto';
      v.src = url;
      el.appendChild(v);
      state.video = v;
      // Muted video is allowed to start on its own; if a machine still refuses,
      // the first frame stays on screen, which is a still picture, not a hole.
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      const i = document.createElement('img');
      i.alt = '';
      i.src = url;
      el.appendChild(i);
      state.img = i;
    }
    el.setAttribute('data-on', '1');
    state.current = url;
    state.key = key;
    document.body.dataset.bg = key || '';
    return url;
  }

  // The key the player asked for by hand, if any: ?bg=<key>, ?bg=off, or the last
  // choice remembered in this browser.
  function chosen() {
    let q = null;
    try { q = new URLSearchParams(location.search).get('bg'); } catch (e) { q = null; }
    if (q !== null && q !== '') {
      try { localStorage.setItem(STORE, q); } catch (e) { /* private mode */ }
      return q;
    }
    try { return localStorage.getItem(STORE); } catch (e) { return null; }
  }

  // Show the art for this key. Nothing found means nothing shown, and the board
  // looks exactly as it did before this layer existed.
  async function set(key) {
    const url = await find(key);
    if (url) return show(url, key);
    clear();
    document.body.dataset.bg = 'none';
    return null;
  }

  async function start(key) {
    if (state.started) return null;
    state.started = true;
    layer();
    const manual = chosen();
    if (manual && normalise(manual) === 'off') { clear(); document.body.dataset.bg = 'none'; return null; }
    const wanted = manual || key;
    let url = await find(wanted);
    if (!url && manual) {
      // A remembered key whose art has gone: fall back to the default rather than
      // leaving a stale choice in place.
      url = await find('default');
      if (url) return show(url, 'default');
      clear();
      return null;
    }
    if (!url) url = await find('default');
    if (!url) { clear(); document.body.dataset.bg = 'none'; return null; }
    return show(url, wanted);
  }

  // A clip behind a hidden window is wasted work; it resumes when the game is
  // looked at again.
  document.addEventListener('visibilitychange', () => {
    if (!state.video) return;
    if (document.hidden) state.video.pause();
    else { const p = state.video.play(); if (p && p.catch) p.catch(() => {}); }
  });

  return { start, set, clear, current: () => state.current, key: () => state.key };
})();

window.OVNBg = Background;
window.Background = Background;

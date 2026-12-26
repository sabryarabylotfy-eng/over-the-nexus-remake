/* Resolution setting.
 *
 * The stage renders at the chosen size instead of being a fixed 1920x1080
 * canvas scaled down: the layout inside it is fluid, so at 1024x768 the board
 * keeps its card size and the sidebar folds away rather than everything
 * shrinking. If the window is smaller than the chosen size the stage is scaled
 * down to fit, never up, so the chosen size stays honest.
 *
 * The choice is stored in localStorage under 'ovn.resolution' and read on every
 * page, so it survives a restart.
 */
(function () {
  const KEY = 'ovn.resolution';
  const SIZES = [
    ['fit', 'Fit window', 0, 0],
    ['1024x768', '1024 x 768', 1024, 768],
    ['1280x720', '1280 x 720', 1280, 720],
    ['1280x800', '1280 x 800', 1280, 800],
    ['1366x768', '1366 x 768', 1366, 768],
    ['1600x900', '1600 x 900', 1600, 900],
    ['1920x1080', '1920 x 1080', 1920, 1080],
  ];
  const root = document.documentElement;

  function stored() {
    try { return localStorage.getItem(KEY) || 'fit'; } catch (e) { return 'fit'; }
  }
  function spec(id) { return SIZES.find(s => s[0] === id) || SIZES[0]; }

  function layout() {
    const s = spec(root.dataset.res || 'fit');
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = s[2] || vw, h = s[3] || vh;
    root.style.setProperty('--stage-w', w + 'px');
    root.style.setProperty('--stage-h', h + 'px');
    const k = Math.min(1, vw / w, vh / h);
    root.style.setProperty('--stage-scale', k.toFixed(4));
    root.dataset.wide = w >= 1400 ? '1' : '0';
    root.dataset.short = h <= 800 ? '1' : '0';
  }

  function apply(id) {
    const s = spec(id);
    root.dataset.res = s[0];
    layout();
    document.dispatchEvent(new CustomEvent('ovn:resolution', { detail: s[0] }));
  }

  function set(id) {
    try { localStorage.setItem(KEY, id); } catch (e) {}
    apply(id);
    paint();
  }

  /* ── the panel ─────────────────────────────────────────── */
  let panel = null, button = null;
  const CSS = `
  /* One shape per button. On the board the gear is the page's own round .icon-btn
     and these rules match it exactly; on the deck and story screens, which load
     their own stylesheet, they are what draws the same circle. */
  .corner-btns {
    position: absolute; right: 14px; bottom: 20px; z-index: 40;
    display: flex; gap: 8px;
  }
  .corner-btns .icon-btn {
    width: 32px; height: 32px; border-radius: 50%; cursor: pointer;
    display: grid; place-items: center; font: inherit; font-size: 15px; font-weight: 700;
    color: #d8ecff; background: rgba(10, 22, 38, 0.88);
    border: 1px solid rgba(120, 190, 240, 0.42);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
  }
  .corner-btns .icon-btn:hover {
    color: #041018; background: linear-gradient(120deg, #7ff4ff, #35d0ff); border-color: transparent;
  }
  #res-panel {
    /* Top left, not bottom right: down there it covered the duel log and the
       phase button, and the right column belongs to the log. */
    position: absolute; left: 14px; top: 62px; z-index: 211;
    min-width: 186px; max-height: 62vh; overflow-y: auto;
    padding: 8px; border-radius: 10px;
    background: rgba(10, 18, 32, 0.97); border: 1px solid rgba(120, 200, 255, 0.28);
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.66);
    font: 12px/1.4 'DejaVu Sans', system-ui, 'Segoe UI', sans-serif;
  }
  #res-panel[hidden] { display: none; }
  #res-panel .h {
    color: #8ea6c4; font-size: 9.5px; letter-spacing: 2px; text-transform: uppercase;
    padding: 4px 8px 6px;
  }
  #res-panel button {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    width: 100%; padding: 7px 9px; border: 0; border-radius: 6px; cursor: pointer;
    background: transparent; color: #dceeff; font: inherit; text-align: left;
  }
  #res-panel button:hover { background: rgba(62, 231, 255, 0.14); }
  #res-panel button.on { background: rgba(62, 231, 255, 0.20); color: #fff; }
  #res-panel button .t { color: #6e8aa6; font-size: 10px; }
  #res-panel button.on .t { color: #3ee7ff; }
  `;

  function paint() {
    if (!panel) return;
    const cur = (root.dataset.res || 'fit');
    panel.querySelectorAll('button[data-id]').forEach(b => {
      b.classList.toggle('on', b.dataset.id === cur);
    });
  }

  function build() {
    const stage = document.getElementById('stage') || document.getElementById('deck-stage') || document.body;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    // Never a second button behind the gear: reuse the page's own round gear when
    // it has one, and only build one where the screen has none.
    button = document.getElementById('btn-settings');
    if (!button) {
      let wrap = stage.querySelector('.corner-btns');
      if (!wrap) { wrap = document.createElement('div'); wrap.className = 'corner-btns'; stage.appendChild(wrap); }
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'icon-btn';
      button.id = 'btn-settings';
      button.title = 'Resolution';
      button.textContent = '\u2699';
      wrap.appendChild(button);
    }

    panel = document.createElement('div');
    panel.id = 'res-panel';
    panel.hidden = true;
    panel.innerHTML = '<div class="h">Resolution</div>' + SIZES.map(s =>
      `<button type="button" data-id="${s[0]}">${s[1]}${s[0] === 'fit' ? '<span class="t">window</span>' : '<span class="t">' + s[2] + 'x' + s[3] + '</span>'}</button>`
    ).join('');
    stage.appendChild(panel);

    button.addEventListener('click', e => { e.stopPropagation(); panel.hidden = !panel.hidden; paint(); });
    panel.addEventListener('click', e => {
      const b = e.target.closest('button[data-id]');
      if (!b) return;
      set(b.dataset.id);
      panel.hidden = true;
    });
    document.addEventListener('click', e => {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== button) panel.hidden = true;
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') panel.hidden = true; });
    paint();
  }

  // A page can ask for a size in its URL (?res=1024x768) without saving it, so a
  // link can open the game at a known size.
  (function fromQuery() {
    try {
      const q = new URLSearchParams(location.search).get('res');
      if (q && SIZES.some(x => x[0] === q)) { root.dataset.res = q; layout(); }
    } catch (e) { /* no URLSearchParams */ }
  })();

  window.addEventListener('resize', layout);
  window.OVNRes = { SIZES, stored, set, apply, layout, current: () => spec(root.dataset.res || 'fit') };
  apply(stored());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();

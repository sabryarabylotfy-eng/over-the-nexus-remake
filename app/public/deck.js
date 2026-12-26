// Deck editor.
//
// Card names and stats come from the engine's own card database through /api/cards (the same
// table the duel uses). The 305 preset decks are the game's own, decoded from Data_arc_pac/deck
// *.ydc: an 8-byte header, then main, extra and side, each a u16 count followed by that many
// u16 card ids, converted through bin2/card_intid.bin and bin2/card_pass.bin to card numbers.
// Saving writes the engine's .ydk text, which is the format app/decks/human.ydk already uses.

const TYPE_MONSTER = 0x1, TYPE_SPELL = 0x2, TYPE_TRAP = 0x4;
const TYPE_FUSION = 0x40, TYPE_SYNCHRO = 0x2000, TYPE_XYZ = 0x800000, TYPE_LINK = 0x4000000;
const EXTRA_TYPES = TYPE_FUSION | TYPE_SYNCHRO | TYPE_XYZ | TYPE_LINK;

let CARDS = {};            // code -> {n, t, a, f, l}
let PRESETS = {};          // preset name -> {main, extra, side} (card numbers)
let deck = { main: [], extra: [], side: [] };
let query = '';
let filters = { type: null, extra: false };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const isExtra = (code) => (CARDS[code]?.t & EXTRA_TYPES) !== 0;
const kindOf = (code) => {
  const t = CARDS[code]?.t ?? 0;
  if (t & TYPE_MONSTER) return 'monster';
  if (t & TYPE_SPELL) return 'spell';
  if (t & TYPE_TRAP) return 'trap';
  return 'monster';
};
const countIn = (slot, code) => deck[slot].filter((c) => c === code).length;
const totalIn = (code) => deck.main.concat(deck.extra, deck.side).filter((c) => c === code).length;

function addCard(code, slot) {
  if (!slot) slot = isExtra(code) ? 'extra' : 'main';
  const cap = slot === 'main' ? 60 : 15;
  if (deck[slot].length >= cap) return;
  if (totalIn(code) >= 3) return;
  deck[slot].push(code);
  render();
}

function removeCard(slot, index) {
  deck[slot].splice(index, 1);
  render();
}

function renderPool() {
  const q = query.trim().toLowerCase();
  const codes = Object.keys(CARDS).filter((code) => {
    const c = CARDS[code];
    if (filters.extra && !(c.t & EXTRA_TYPES)) return false;
    if (filters.type && kindOf(code) !== filters.type) return false;
    if (q && !String(c.n).toLowerCase().includes(q)) return false;
    return true;
  });
  codes.sort((a, b) => String(CARDS[a].n).localeCompare(String(CARDS[b].n)));
  const shown = codes.slice(0, 240);
  $('results').innerHTML = shown.map((code) => {
    const c = CARDS[code];
    const owned = totalIn(code) >= 3;
    const kind = kindOf(code);
    const stats = (c.t & TYPE_MONSTER)
      ? `<span>ATK ${c.a ?? 0} / DEF ${c.f ?? 0}</span><span>LV ${c.l ?? 0}</span>`
      : `<span>${kind.toUpperCase()}</span><span></span>`;
    return `<div class="card ${kind}${owned ? ' owned' : ''}" data-code="${code}">
      <div class="nm">${esc(c.n)}</div><div class="mt">${stats}</div></div>`;
  }).join('');
  $('pool-foot').textContent = `${codes.length} cards match · showing ${shown.length} · click a card to add it`;
}

function renderDeck() {
  for (const slot of ['main', 'extra', 'side']) {
    const list = $('list-' + slot);
    const counts = new Map();
    for (const code of deck[slot]) counts.set(code, (counts.get(code) || 0) + 1);
    const rows = [...counts.entries()].sort((a, b) => String(CARDS[a[0]]?.n).localeCompare(String(CARDS[b[0]]?.n)));
    list.innerHTML = rows.map(([code, n]) => {
      const i = deck[slot].indexOf(code);
      return `<div class="row" data-slot="${slot}" data-code="${code}">
        <span class="cnt">${n}×</span>
        <span class="n">${esc(CARDS[code]?.n ?? code)}</span>
        <span class="x" data-remove="${slot}:${i}">×</span></div>`;
    }).join('');
  }
  $('n-main').textContent = deck.main.length;
  $('n-extra').textContent = deck.extra.length;
  $('n-side').textContent = deck.side.length;
  $('c-main').textContent = `${deck.main.length}/40`;
  $('c-extra').textContent = `${deck.extra.length}/15`;
  $('c-side').textContent = `${deck.side.length}/15`;
  const problems = [];
  if (deck.main.length < 40) problems.push(`Main deck is ${deck.main.length}; the game requires 40 or more.`);
  if (deck.main.length > 60) problems.push(`Main deck is ${deck.main.length}; the game allows 60 at most.`);
  if (deck.extra.length > 15) problems.push('Extra deck is over 15.');
  if (deck.side.length > 15) problems.push('Side deck is over 15.');
  const over = [...new Set(deck.main.concat(deck.extra, deck.side))]
    .filter((code) => totalIn(code) > 3);
  if (over.length) problems.push(`More than 3 copies: ${over.map((c) => CARDS[c]?.n ?? c).join(', ')}.`);
  $('verdict').innerHTML = problems.length
    ? problems.map((p) => `<div class="bad">${esc(p)}</div>`).join('')
    : '<div class="ok">Deck is legal: 40–60 main, 15 extra, 15 side, 3 copies at most.</div>';
}

function render() { renderDeck(); renderPool(); }

function ydkText() {
  const lines = ['#created by Over the Nexus rebuilt deck editor', '#main'];
  for (const c of deck.main) lines.push(c);
  lines.push('#extra');
  for (const c of deck.extra) lines.push(c);
  lines.push('!side');
  for (const c of deck.side) lines.push(c);
  return lines.join('\n') + '\n';
}

function loadYdk(text) {
  const out = { main: [], extra: [], side: [] };
  let slot = 'main';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) {
      if (line.toLowerCase() === '#extra') slot = 'extra';
      if (line.toLowerCase() === '#main') slot = 'main';
      continue;
    }
    if (line.startsWith('!side')) { slot = 'side'; continue; }
    const code = line.replace(/^0+/, '');
    if (/^\d+$/.test(line) && CARDS[code]) out[slot].push(code);
  }
  return out;
}

function loadPreset(name) {
  const p = PRESETS[name];
  if (!p) return;
  deck = {
    main: p.main.filter((c) => c && CARDS[c]).map(String),
    extra: p.extra.filter((c) => c && CARDS[c]).map(String),
    side: p.side.filter((c) => c && CARDS[c]).map(String),
  };
  $('deckname').textContent = PRESETS[name].label || name;
  render();
}

async function boot() {
  const [cardsRes, decksRes] = await Promise.all([fetch('/api/cards'), fetch('/decks.json')]);
  CARDS = await cardsRes.json();
  const raw = await decksRes.json();
  PRESETS = raw.decks || {};
  const sel = $('preset');
  for (const name of Object.keys(PRESETS).sort((a, b) => String(PRESETS[a].label || a).localeCompare(String(PRESETS[b].label || b)))) {
    const o = document.createElement('option');
    o.value = name; o.textContent = PRESETS[name].label || name;
    sel.appendChild(o);
  }
  const wanted = new URLSearchParams(location.search).get('deck');
  if (wanted && PRESETS[wanted]) {
    loadPreset(wanted);
  } else {
    const saved = localStorage.getItem('otn-deck');
    if (saved) { try { deck = JSON.parse(saved); } catch (e) { /* start empty */ } }
  }
  render();
}

$('q').addEventListener('input', (e) => { query = e.target.value; renderPool(); });
document.querySelectorAll('.f').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.k, v = b.dataset.v;
  if (k === 'extra') { filters.extra = !filters.extra; b.classList.toggle('on', filters.extra); }
  else {
    const on = filters.type === v;
    filters.type = on ? null : v;
    document.querySelectorAll('.f[data-k="type"]').forEach((x) => x.classList.toggle('on', !on && x === b));
  }
  renderPool();
}));
$('results').addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) addCard(card.dataset.code);
});
$('deck').addEventListener('click', (e) => {
  const x = e.target.closest('[data-remove]');
  if (x) {
    const [slot, i] = x.dataset.remove.split(':');
    removeCard(slot, Number(i));
    return;
  }
  const row = e.target.closest('.row');
  if (row) addCard(row.dataset.code, row.dataset.slot);
});
$('preset').addEventListener('change', (e) => { if (e.target.value) loadPreset(e.target.value); });
function deckFileName() {
  return ($('deckname').textContent.trim() || 'deck').replace(/[^\w.-]+/g, '_') + '.ydk';
}

// Save straight into the decks folder when the browser can write a file the
// user picks (Edge and Chrome can). The picker remembers the folder, so after
// the first save it is one click. Falls back to a normal download.
async function saveDeck() {
  localStorage.setItem('otn-deck', JSON.stringify(deck));
  const text = ydkText();
  const name = deckFileName();
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'Yu-Gi-Oh! deck', accept: { 'text/plain': ['.ydk'] } }],
      });
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      const t = $('c-main').parentElement;
      if (t) { t.dataset.saved = '1'; }
      note('Saved ' + handle.name + ' - pick the app\\decks folder once and it stays chosen.');
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;   // he cancelled
      note('Could not write the file directly; saving it as a download instead.');
    }
  }
  const blob = new Blob([text], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function note(msg) {
  let el = document.getElementById('savenote');
  if (!el) {
    el = document.createElement('div');
    el.id = 'savenote';
    el.style.cssText = 'position:absolute;right:16px;bottom:44px;z-index:80;max-width:520px;' +
      'padding:8px 12px;border-radius:8px;background:rgba(10,18,32,.95);' +
      'border:1px solid rgba(120,200,255,.3);color:#cfe8ff;font-size:12px;line-height:1.45';
    document.getElementById('deck-stage').appendChild(el);
  }
  el.textContent = msg;
  clearTimeout(note._t);
  note._t = setTimeout(() => el.remove(), 9000);
}

$('export').addEventListener('click', saveDeck);
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  deck = loadYdk(await f.text());
  $('deckname').textContent = f.name.replace(/\.ydk$/i, '');
  render();
});
$('clear').addEventListener('click', () => { deck = { main: [], extra: [], side: [] }; render(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') location.href = '/'; });

boot();

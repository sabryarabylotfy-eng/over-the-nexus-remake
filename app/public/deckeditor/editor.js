// Card data comes from the game's own /api/cards: {code: {n,t,a,f,l,d}}.
const $ = (id) => document.getElementById(id);
let db = {}, deck = { main: [], extra: [], side: [] }, matches = [], shown = 0, dirty = false;

const KINDS = [['All types', 0], ['Monster', 1], ['Normal monster', 1 | 0x10], ['Effect monster', 1 | 0x20], ['Ritual monster', 1 | 0x80],
  ['Fusion monster', 1 | 0x40], ['Synchro monster', 1 | 0x2000], ['Tuner', 1 | 0x1000], ['Spell', 2], ['Quick-Play spell', 2 | 0x10000],
  ['Continuous spell', 2 | 0x20000], ['Equip spell', 2 | 0x40000], ['Field spell', 2 | 0x80000], ['Ritual spell', 2 | 0x80],
  ['Trap', 4], ['Continuous trap', 4 | 0x20000], ['Counter trap', 4 | 0x100000]];
$('kind').append(...KINDS.map(([n, v]) => new Option(n, v)));
$('level').append(new Option('All levels', 0), ...Array.from({ length: 12 }, (_, i) => new Option('Level ' + (i + 1), i + 1)));

const line = (c) => (c.t & 1) ? `Level ${c.l & 0xff}, ATK ${c.a < 0 ? '?' : c.a}, DEF ${c.f < 0 ? '?' : c.f}` : (c.t & 2 ? 'Spell' : 'Trap');
const say = (text, bad) => { $('status').textContent = text; $('status').className = bad ? 'bad' : ''; };

function show(code) {
  const c = db[code];
  $('big').style.backgroundImage = `url(/assets/cards/${code}.jpg)`;
  $('iname').textContent = c.n; $('iline').textContent = line(c); $('itext').textContent = c.d || '';
}

function thumb(code, tag) {
  const e = document.createElement(tag);
  e.className = 'card'; e.title = db[code].n; e.textContent = db[code].n;
  const img = new Image(); img.loading = 'lazy'; img.alt = db[code].n;
  img.onerror = () => img.remove(); img.src = `/assets/cards/${code}.jpg`;
  e.append(img);
  return e;
}

function hover(e, code) { e.onmouseenter = e.onfocus = () => show(code); }

function add(code, toSide) {
  const slot = toSide ? 'side' : Rules.isExtra(db[code]) ? 'extra' : 'main';
  const no = Rules.refusal(deck, db, code, slot);
  if (no) return say(no, true);
  deck[slot].push(code); changed();
}

function changed() { dirty = true; render(); }

function render() {
  for (const slot of ['main', 'extra', 'side']) {
    $(slot).replaceChildren(...deck[slot].map((code, i) => {
      const b = thumb(code, 'button'); hover(b, code);
      b.onclick = () => { deck[slot].splice(i, 1); changed(); };
      return b;
    }));
    $('n-' + slot).textContent = deck[slot].length + (slot === 'main' ? ' / 40–60' : ' / 15');
  }
  const p = Rules.problems(deck, db);
  say(p.length ? p.join(' ') : 'Deck is legal. Click a deck card to remove it.', p.length > 0);
  for (const r of $('pool').children) r.classList.toggle('full', Rules.copies(deck, db, r.dataset.code) >= 3);
}

function more() {
  for (const code of matches.slice(shown, shown + 80)) {
    const b = document.createElement('button'), t = document.createElement('span'), n = document.createElement('small');
    b.className = 'line'; b.dataset.code = code; hover(b, code);
    b.classList.toggle('full', Rules.copies(deck, db, code) >= 3);
    n.textContent = line(db[code]); t.append(db[code].n, n); b.append(thumb(code, 'span'), t);
    b.onclick = () => add(code, $('toside').checked);
    b.oncontextmenu = (e) => { e.preventDefault(); add(code, true); };
    $('pool').append(b);
  }
  shown += 80;
}

function filter() {
  const q = $('q').value.trim().toLowerCase(), k = +$('kind').value, lv = +$('level').value;
  matches = Object.keys(db).filter((code) => {
    const c = db[code];
    return c.n.toLowerCase().includes(q) && (c.t & k) === k && (!lv || ((c.t & 1) && (c.l & 0xff) === lv));
  }).sort((a, b) => db[a].n.localeCompare(db[b].n));
  $('count').textContent = `${matches.length} of ${Object.keys(db).length} cards`;
  $('pool').replaceChildren(); $('pool').scrollTop = 0; shown = 0; more();
}

$('pool').onscroll = (e) => { const p = e.target; if (p.scrollTop + p.clientHeight > p.scrollHeight - 300 && shown < matches.length) more(); };
$('q').oninput = $('kind').onchange = $('level').onchange = filter;
$('load').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (dirty && !confirm('Replace the unsaved deck?')) return;
  const r = Rules.parse(await f.text(), db);
  deck = r.deck; $('name').value = f.name.replace(/\.ydk$/i, ''); dirty = false; render();
  if (r.unknown.length) say('Not in the card database, left out: ' + r.unknown.join(', '), true);
  e.target.value = '';
};
// The engine loads its decks from app/decks/<name>.ydk, so Save writes the file
// there through the small local writer the game's launcher starts beside the
// server (tools/decksave). The download stays as the export path, for a machine
// where that writer is not running.
const DECK_WRITER = 'http://127.0.0.1:8788';

$('save').onclick = async () => {
  const p = Rules.problems(deck, db);
  if (p.length) return say('Not saved. ' + p.join(' '), true);
  const base = $('name').value.trim().replace(/\.ydk$/i, '').replace(/\s+/g, '_') || 'deck', text = Rules.write(deck);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(base)) return say('Not saved. Use English letters, digits, dot, dash or underscore in the deck name.', true);
  try {
    const r = await fetch(`${DECK_WRITER}/save?name=${encodeURIComponent(base)}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text });
    const j = await r.json();
    if (!r.ok || !j.ok) throw new Error(j.error || 'HTTP ' + r.status);
    dirty = false;
    return say(`Saved to ${j.file} - the engine loads that file when a duel starts.`);
  } catch (err) {
    say(`The deck writer is not answering (${err.message}), so the deck is exported as a file instead.`, true);
  }
  const name = base + '.ydk';
  try {
    if (window.showSaveFilePicker) {
      const h = await showSaveFilePicker({ suggestedName: name });
      const w = await h.createWritable(); await w.write(text); await w.close();
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click();
    }
    dirty = false; say(`Exported ${name}. Put it in app/decks to play with it.`);
  } catch (err) { if (err.name !== 'AbortError') say('Could not save: ' + err.message, true); }
};
$('clear').onclick = () => { if (confirm('Clear the whole deck?')) { deck = { main: [], extra: [], side: [] }; changed(); } };
onbeforeunload = (e) => { if (dirty) e.preventDefault(); };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.target.matches('input, select')) location.href = '/index.html';
});

(async () => {
  const controls = document.querySelectorAll('header button, #q, select');
  try {
    const r = await fetch('/api/cards');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    db = await r.json(); filter(); render(); dirty = false;
  } catch (e) {
    controls.forEach((x) => { x.disabled = true; });
    say('Card list did not load (' + e.message + '). Open this page through the game.', true);
  }
})();

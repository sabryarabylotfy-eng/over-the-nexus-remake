// Board client: renders the duel view the server sends and turns clicks into
// protocol answers. It knows nothing about the rules; every legal option comes
// from the pending prompt.

const stage = document.getElementById('stage');
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

/* ── character themes ─────────────────────────────────────── */
// The duel opponent is Jack Atlas (see the HUD in index.html). The theme folder
// wins over the game soundtrack: if themes/jack.<ext> exists it plays instead.
// Browsers only allow sound after a gesture, so the first click or key starts it.
const OPPONENT_KEY = 'jack';
let themeStarted = false;
function startTheme() {
  if (themeStarted) return;
  themeStarted = true;
  Music.play(OPPONENT_KEY).then(url => {
    if (!url) console.info('[themes] no file for ' + OPPONENT_KEY + ' in themes/');
  });
}
['pointerdown', 'keydown'].forEach(ev =>
  window.addEventListener(ev, startTheme, { once: true, passive: true }));

// The board's background follows the same key as the music: the opponent's own
// art if themes/bg has it, default.<ext> if it does not, and nothing at all if
// neither exists - in which case the board keeps the look it already has.
if (window.OVNBg) window.OVNBg.start(OPPONENT_KEY);

let cards = {};
let view = null;
let picked = [];       // indices picked for a multi-card prompt
let counterPut = {};    // counters being placed, by candidate index
let orderPick = [];     // indices chosen so far for a sort prompt
let promptKey = '';     // which prompt the picks above belong to

// The engine streams its state continuously, and every message used to empty the
// picks. Any prompt that needs more than one click - order the chain, pick tributes,
// place counters - was cleared before the second click, so it could never be
// answered. The picks are kept while the same prompt stays on screen, and dropped
// only when the prompt itself changes.
function keyOfPending(p) {
  if (!p) return '';
  const ids = (p.cards ?? p.candidates ?? p.list ?? p.options ?? [])
    .map((c) => (c && (c.index ?? c.code)) ?? '?').join(',');
  return [p.kind, p.msg ?? '', p.count ?? '', p.min ?? '', p.max ?? '', ids].join('|');
}
let ws = null;
const zoneMap = new Map();   // "side:loc:seq" -> zone element
const pileMap = new Map();   // "side:kind" -> pile element

/* ── viewport scaling ─────────────────────────────────────── */
function fit() {
  // The stage is laid out at the chosen resolution (res.js) and only scaled
  // down when the window is smaller than it. No fixed-canvas shrinking.
  if (window.OVNRes) window.OVNRes.layout();
}
window.addEventListener('resize', fit);
fit();

/* ── card data helpers ────────────────────────────────────── */
const T = { MONSTER: 1, SPELL: 2, TRAP: 4, NORMAL: 0x10, EFFECT: 0x20, FUSION: 0x40, RITUAL: 0x80, SYNCHRO: 0x2000, XYZ: 0x800000, LINK: 0x4000000 };
const RACES = { 0x1: 'Warrior', 0x2: 'Spellcaster', 0x4: 'Fairy', 0x8: 'Fiend', 0x10: 'Zombie', 0x20: 'Machine', 0x40: 'Aqua', 0x80: 'Pyro', 0x100: 'Rock', 0x200: 'Winged Beast', 0x400: 'Plant', 0x800: 'Insect', 0x1000: 'Thunder', 0x2000: 'Dragon', 0x4000: 'Beast', 0x8000: 'Beast-Warrior', 0x10000: 'Dinosaur', 0x20000: 'Fish', 0x40000: 'Sea Serpent', 0x80000: 'Reptile', 0x100000: 'Psychic', 0x200000: 'Divine-Beast', 0x800000: 'Wyrm', 0x1000000: 'Cyberse' };
const ATTRS = { 0x1: 'EARTH', 0x2: 'WATER', 0x4: 'FIRE', 0x8: 'WIND', 0x10: 'LIGHT', 0x20: 'DARK', 0x40: 'DIVINE' };

function typeClass(t) {
  if (t & T.LINK) return 't-link';
  if (t & T.XYZ) return 't-xyz';
  if (t & T.SYNCHRO) return 't-synchro';
  if (t & T.FUSION) return 't-fusion';
  if (t & T.RITUAL) return 't-ritual';
  if (t & T.TRAP) return 't-trap';
  if (t & T.SPELL) return 't-spell';
  if (t & T.EFFECT) return 't-effect';
  return 't-normal';
}

function typeLine(d) {
  const t = d.t ?? 0;
  const bits = [];
  if (t & T.MONSTER) {
    if (t & T.SYNCHRO) bits.push('Synchro');
    if (t & T.XYZ) bits.push('Xyz');
    if (t & T.FUSION) bits.push('Fusion');
    if (t & T.RITUAL) bits.push('Ritual');
    if (t & T.EFFECT) bits.push('Effect');
    else if (!(t & (T.FUSION | T.RITUAL | T.SYNCHRO | T.XYZ | T.LINK))) bits.push('Normal');
    if (t & 0x1000) bits.push('Tuner');
    return `${ATTRS[d.at] ?? ''} · ${RACES[d.r] ?? ''} · ${bits.join(' ')}`;
  }
  if (t & T.SPELL) {
    const sub = t & 0x20000 ? 'Continuous' : t & 0x10000 ? 'Quick-Play' : t & 0x40000 ? 'Equip' : t & 0x80000 ? 'Field' : t & T.RITUAL ? 'Ritual' : 'Normal';
    return `Spell · ${sub}`;
  }
  if (t & T.TRAP) {
    const sub = t & 0x20000 ? 'Continuous' : t & 0x100000 ? 'Counter' : 'Normal';
    return `Trap · ${sub}`;
  }
  return 'Card';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
}

function cardEl(c, opts = {}) {
  const d = cards[String(c.code)] ?? { n: c.name ?? 'Card', t: 0, a: 0, f: 0, l: 0 };
  const node = el('div', `card ${typeClass(d.t)}${c.faceDown ? ' face-down' : ''}${c.set ? ' is-set' : ''}`);
  const stars = (d.t & (T.MONSTER | T.SPELL | T.TRAP)) === T.MONSTER
    ? `<div class="c-level${(d.t & T.XYZ) ? ' dark' : ''}">${'<i></i>'.repeat(Math.min(d.l ?? 0, 12))}</div>` : '';
  const stats = (d.t & T.MONSTER)
    ? `<div class="c-stats"><span>ATK<b>${c.atk ?? d.a ?? 0}</b></span><span>DEF<b>${c.def ?? d.f ?? 0}</b></span></div>`
    : `<div class="c-stats"><span>${(d.t & T.TRAP) ? 'TRAP' : 'SPELL'}</span><span></span></div>`;
  node.innerHTML = `
    <div class="card-frame">
      <div class="c-name">${escapeHtml(d.n ?? c.name ?? '')}</div>
      <div class="c-art">${c.code ? `<img src="/assets/cards/${c.code}.jpg" alt="">` : ''}${stars}</div>
      <div class="c-type">${escapeHtml(typeLine(d).split(' · ').slice(-1)[0] ?? '')}</div>
      ${stats}
    </div>
    <div class="c-back"></div>`;
  if (c.overlay) node.querySelector('.card-frame')?.appendChild(el('div', 'c-tag', `⬡${c.overlay}`));
  if (c.set) node.querySelector('.card-frame')?.appendChild(el('div', 'c-tag set', 'SET'));
  if (c.code && opts.inspect !== false) node.addEventListener('mouseenter', () => showInspector(c.code, c));
  return node;
}

/* ── the duel view ────────────────────────────────────────────
   The native host sends raw engine state (state, snapshot, log); everything
   the board needs is derived here, so the server stays small. */
const PHASES = { 1: 'Draw Phase', 2: 'Standby Phase', 4: 'Main Phase 1', 8: 'Battle Phase', 16: 'Main Phase 2', 32: 'End Phase' };
const nameOf = (code) => cards[String(code)]?.n ?? `#${code}`;

function describe(descStr) {
  if (descStr == null) return '';
  let v;
  try { v = BigInt(descStr); } catch { return ''; }
  const code = Number(v >> 20n);
  const n = Number(v & 0xFFFFFn);
  if (!code || !n) return '';
  const s = cards[String(code)]?.s;
  return Array.isArray(s) ? (s[n - 1] ?? '') : '';
}

const posFaceDown = (p) => p === 2 || p === 8;
const posDefense = (p) => p === 4 || p === 8;

function sideView(p, mine) {
  if (!p) return null;
  const zone = (c, loc, seq) => {
    if (!c) return null;
    // A field spell is always public and never set: the field zone (loc 8) is
    // face up whatever the position byte says.
    const faceUp = loc === 8 ? true : (c.position & 0x5) !== 0;
    const hidden = !mine && !faceUp;
    return {
      code: hidden ? 0 : c.code,
      name: hidden ? 'Set card' : nameOf(c.code),
      pos: c.position,
      faceDown: hidden,
      set: !hidden && !faceUp,
      defense: posDefense(c.position),
      atk: c.atk ?? null,
      def: c.def ?? null,
      overlay: c.overlay?.length ?? 0,
      loc, seq,
    };
  };
  return {
    lp: p.lp,
    deckCount: p.deckCount,
    extraCount: p.extra?.length ?? 0,
    grave: (p.grave ?? []).map((c) => ({ code: c.code, name: nameOf(c.code) })),
    banished: (p.banished ?? []).map((c) => ({ code: c.code, name: nameOf(c.code) })),
    hand: (p.hand ?? []).map((c, i) => (mine ? { code: c.code, name: nameOf(c.code), seq: i } : { code: 0, name: 'Card', seq: i })),
    handCount: p.hand?.length ?? 0,
    mzone: (p.mzone ?? []).map((c, i) => zone(c, 4, i)),
    szone: (p.szone ?? []).map((c, i) => zone(c, 8, i)),
  };
}

function pendingView(p) {
  const ref = (c, index) => ({
    index, code: c.code ?? 0, name: nameOf(c.code), ctrl: c.ctrl ?? 0, loc: c.loc, seq: c.seq, pos: c.pos,
    atk: cards[String(c.code)]?.a ?? 0, def: cards[String(c.code)]?.f ?? 0,
    desc: c.desc != null ? describe(c.desc) : '',
  });
  switch (p.kind) {
    case 'idle':
      return {
        kind: 'idle', msg: p.msg, hint: p.hint ?? 0,
        summonable: (p.summonable ?? []).map(ref),
        spSummon: (p.spSummon ?? []).map(ref),
        mset: (p.mset ?? []).map(ref),
        sset: (p.sset ?? []).map(ref),
        reposition: (p.reposition ?? []).map(ref),
        activatable: (p.activatable ?? []).map(ref),
        toBattle: !!p.toBattle, toEnd: !!p.toEnd,
      };
    case 'battle':
      return {
        kind: 'battle', msg: p.msg, hint: p.hint ?? 0,
        attackable: (p.attackable ?? []).map(ref),
        activatable: (p.activatable ?? []).map(ref),
        toMain2: !!p.toMain2, toEnd: !!p.toEnd,
      };
    case 'chain':
      return { kind: 'chain', msg: p.msg, hint: p.hint ?? 0, forced: !!p.forced, activatable: (p.activatable ?? []).map(ref) };
    case 'card':
      return { kind: 'card', msg: p.msg, min: p.min ?? 0, max: p.max ?? 1, cancelable: !!p.cancelable, hint: p.hint ?? 0, candidates: (p.candidates ?? []).map(ref) };
    case 'tribute':
      return { kind: 'tribute', msg: p.msg, min: p.min ?? 0, max: p.max ?? 0, cancelable: !!p.cancelable, hint: p.hint ?? 0, candidates: (p.candidates ?? []).map((c, i) => ({ ...ref(c, i), release: c.release ?? 1 })) };
    case 'unselectCard':
      return { kind: 'unselectCard', msg: p.msg, min: p.min ?? 0, max: p.max ?? 0, cancelable: !!p.cancelable, finishable: p.finishable !== false, hint: p.hint ?? 0, candidates: (p.candidates ?? []).map((c, i) => ({ ...ref(c, i), selected: !!c.selected })) };
    case 'sum':
      return { kind: 'sum', msg: p.msg, min: p.min ?? 0, max: p.max ?? 0, greater: !!p.greater, acc: p.acc, hint: p.hint ?? 0, candidates: (p.candidates ?? []).map(ref) };
    case 'position':
      return { kind: 'position', msg: p.msg, hint: p.hint ?? 0, code: p.code, name: nameOf(p.code), positions: p.positions ?? 0 };
    case 'place':
    case 'disfield':
      return { kind: p.kind, msg: p.msg, hint: p.hint ?? 0, count: p.count ?? 1, flag: p.flag ?? 0 };
    case 'option':
      return { kind: 'option', msg: p.msg, hint: p.hint ?? 0, card: p.card?.code ?? 0, options: (p.options ?? []).map((o, i) => ({ index: i, text: describe(o) || `Option ${i + 1}` })) };
    case 'effectYesNo':
      return { kind: 'effectYesNo', msg: p.msg, hint: p.hint ?? 0, card: p.card?.code ?? p.code ?? 0, name: nameOf(p.card?.code ?? p.code), text: describe(p.description) || 'Activate this effect?' };
    case 'yesNo':
      return { kind: 'yesNo', msg: p.msg, hint: p.hint ?? 0, text: describe(p.description) || 'Yes or no?' };
    case 'counter':
      return { kind: 'counter', msg: p.msg, hint: p.hint ?? 0, count: p.count ?? 0, candidates: (p.candidates ?? []).map(ref) };
    // Two prompts the engine can send that had no way to answer them: the duel
    // stopped on a screen with no button. Both are "put these in an order".
    case 'sortCard':
    case 'sortChain':
      return { kind: p.kind, msg: p.msg, hint: p.hint ?? 0,
               cards: (p.cards ?? p.candidates ?? p.chain ?? []).map(ref) };
    default:
      return { kind: p.kind ?? 'other', msg: p.msg, hint: p.hint ?? 0 };
  }
}

function buildView(raw) {
  const st = raw.state ?? {};
  const snap = raw.snapshot ?? [];
  return {
    you: sideView(snap[0], true),
    opp: sideView(snap[1], false),
    turn: st.turn ?? 1,
    turnPlayer: st.turnPlayer ?? 0,
    phase: st.phase ?? 0,
    phaseName: PHASES[st.phase] ?? '',
    chain: (st.chain ?? []).map((l) => ({ code: l.code, name: nameOf(l.code), text: describe(l.desc) || nameOf(l.code), ctrl: l.ctrl })),
    // The prompt is shown whenever the engine asks something. Gating it on the
    // player field (it used to require player === 0) silently killed the whole
    // command path when that field did not mean what we assumed.
    pending: st.pending && !st.ended ? pendingView(st.pending) : null,
    pendingPlayer: st.pending ? st.pending.player : null,
    ended: !!st.ended,
    winner: st.winner ?? null,
    reason: st.reason ?? '',
    log: raw.log ?? [],
    version: raw.version ?? 0,
  };
}

/* ── board skeleton ───────────────────────────────────────── */
const ROWS = [
  ['opp-st', 'opp', 8], ['opp-mz', 'opp', 4], ['you-mz', 'you', 4], ['you-st', 'you', 8],
];

function zoneNode(side, loc, seq) {
  const z = el('div', 'zone vacant');
  z.dataset.side = side; z.dataset.loc = loc; z.dataset.seq = seq;
  z.addEventListener('click', () => onZoneClick(side, loc, seq));
  zoneMap.set(`${side}:${loc}:${seq}`, z);
  return z;
}

function pileNode(side, kind) {
  const p = el('div', `pile-slot ${kind}`);
  p.dataset.side = side; p.dataset.kind = kind;
  p.innerHTML = `<div class="pile-stack"></div><div class="pile-label">${kind.toUpperCase()}</div><div class="pile-count">0</div>`;
  p.addEventListener('click', () => onPileClick(side, kind));
  pileMap.set(`${side}:${kind}`, p);
  return p;
}

function renderBoard() {
  zoneMap.clear(); pileMap.clear();

  // Each half of the board carries its own corner stacks: the field zone above
  // the extra deck on the left, the graveyard above the deck on the right.
  const stack = (id, side, kinds) => {
    const host = document.getElementById(id);
    if (!host) return;
    host.innerHTML = '';
    for (const kind of kinds) {
      if (kind === 'field') {
        const f = zoneNode(side, 8, 5);
        f.classList.add('field');
        f.appendChild(el('div', 'slot-label', 'FIELD'));
        host.appendChild(f);
      } else {
        host.appendChild(pileNode(side, kind));
      }
    }
  };
  // The far player's corner stacks are the near player's rotated 180 degrees:
  // the deck that sits bottom-right for us sits top-left for them, the extra
  // deck that sits bottom-left for us sits top-right for them. Both references
  // that show a deck count (DS 32 near / 30 far, Tag Force 34 near / 37 far)
  // put it there, so the far side is a point mirror, not the same order.
  stack('pc-you-left', 'you', ['field', 'extra']);
  stack('pc-you-right', 'you', ['grave', 'banish', 'deck']);
  stack('pc-opp-left', 'opp', ['deck', 'banish', 'grave']);
  stack('pc-opp-right', 'opp', ['extra', 'field']);

  for (const [id, side, loc] of ROWS) {
    const row = document.getElementById(id);
    row.innerHTML = '';
    for (let s = 0; s < 5; s++) row.appendChild(zoneNode(side, loc, s));
  }
}

/* ── legality ─────────────────────────────────────────────── */
function legalZones() {
  const out = new Map();
  const p = view?.pending;
  if (!p) return out;
  const add = (side, loc, seq, answer) => out.set(`${side}:${loc}:${seq}`, answer);
  if (p.kind === 'place' || p.kind === 'disfield') {
    for (const side of ['you', 'opp']) {
      const base = side === 'you' ? 0 : 16;
      const open = (bit) => !((p.flag >>> bit) & 1);
      const who = side === 'you' ? 0 : 1;
      for (let seq = 0; seq < 5; seq++) if (open(base + seq)) add(side, 4, seq, { player: who, loc: 4, seq });
      for (let seq = 0; seq < 5; seq++) if (open(base + 8 + seq)) add(side, 8, seq, { player: who, loc: 8, seq });
      if (open(base + 5)) add(side, 8, 5, { player: who, loc: 8, seq: 5 });
    }
  }
  return out;
}

function idxOf(list, loc, seq, ctrl) {
  if (!list) return -1;
  return list.findIndex((r) => r.loc === loc && r.seq === seq && (ctrl === undefined || r.ctrl === ctrl));
}

function actionsForHand(i) {
  const p = view?.pending;
  const out = [];
  if (!p) return out;
  const add = (label, hint, answer) => out.push({ label, hint, answer });
  if (p.kind === 'idle') {
    let k = idxOf(p.summonable, 2, i, 0); if (k >= 0) add('Normal Summon', 'Attack Position', { action: 'summon', index: k });
    k = idxOf(p.mset, 2, i, 0); if (k >= 0) add('Set Monster', 'Face-down Defense Position', { action: 'mset', index: k });
    k = idxOf(p.sset, 2, i, 0); if (k >= 0) add('Set Spell / Trap', 'Face-down in the Spell & Trap Zone', { action: 'sset', index: k });
    k = idxOf(p.activatable, 2, i, 0); if (k >= 0) add('Activate', p.activatable[k].desc || '', { action: 'activate', index: k });
  } else if (p.kind === 'battle' || p.kind === 'chain') {
    const k = idxOf(p.activatable, 2, i, 0);
    if (k >= 0) add('Activate', p.activatable[k].desc || '', { action: 'activate', index: k });
  }
  if (p.kind === 'unselectCard') {
    const k = idxOf(p.candidates, 2, i, 0);
    if (k >= 0) add('Select', '', { index: k });
  } else if (['card', 'tribute', 'sum'].includes(p.kind)) {
    const k = idxOf(p.candidates, 2, i, 0);
    if (k >= 0) add('Select', '', { pick: k });
  }
  return out;
}

function actionsForField(side, loc, seq) {
  const p = view?.pending;
  const out = [];
  if (!p) return out;
  const ctrl = side === 'you' ? 0 : 1;
  const add = (label, hint, answer) => out.push({ label, hint, answer });
  if (side !== 'you') {
    if (['card', 'tribute', 'unselectCard', 'sum'].includes(p.kind)) {
      const k = idxOf(p.candidates, loc, seq, ctrl);
      if (k >= 0) add('Select', '', { pick: k });
    }
    return out;
  }
  if (p.kind === 'idle') {
    let k = idxOf(p.reposition, loc, seq, 0); if (k >= 0) add('Change Position', '', { action: 'repos', index: k });
    k = idxOf(p.activatable, loc, seq, 0); if (k >= 0) add('Activate', p.activatable[k].desc || '', { action: 'activate', index: k });
  } else if (p.kind === 'battle') {
    let k = idxOf(p.attackable, loc, seq, 0); if (k >= 0) add('Attack', '', { action: 'attack', index: k });
    k = idxOf(p.activatable, loc, seq, 0); if (k >= 0) add('Activate', p.activatable[k].desc || '', { action: 'activate', index: k });
  } else if (p.kind === 'chain') {
    const k = idxOf(p.activatable, loc, seq, 0);
    if (k >= 0) add('Activate', p.activatable[k].desc || '', { action: 'activate', index: k });
  } else if (p.kind === 'unselectCard') {
    const k = idxOf(p.candidates, loc, seq, 0);
    if (k >= 0) add('Select', '', { index: k });
  } else if (['card', 'tribute', 'sum'].includes(p.kind)) {
    const k = idxOf(p.candidates, loc, seq, 0);
    if (k >= 0) add('Select', '', { pick: k });
  }
  return out;
}

/* ── menu ─────────────────────────────────────────────────── */
const menu = document.getElementById('menu');
function closeMenu() { menu.hidden = true; menu.innerHTML = ''; }

// The stage is centred and may be scaled, so a click's viewport coordinates are
// not the stage's own. Convert before placing anything inside it.
function stagePoint(clientX, clientY) {
  const r = stage.getBoundingClientRect();
  const k = stage.offsetWidth ? r.width / stage.offsetWidth : 1;
  return { x: (clientX - r.left) / (k || 1), y: (clientY - r.top) / (k || 1) };
}

function openMenu(actions, clientX, clientY) {
  if (!actions.length) return;
  const pt = stagePoint(clientX, clientY);
  menu.innerHTML = '';
  for (const a of actions) {
    const b = el('button', '', `${a.label}${a.hint ? `<small>${escapeHtml(a.hint)}</small>` : ''}`);
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeMenu();
      if (a.href) { location.href = a.href; return; }
      if (a.answer.pick !== undefined) pickIndex(a.answer.pick);
      else send(a.answer);
    });
    menu.appendChild(b);
  }
  menu.hidden = false;
  const r = menu.getBoundingClientRect();
  const k = stage.offsetWidth ? stage.getBoundingClientRect().width / stage.offsetWidth : 1;
  const mw = r.width / (k || 1), mh = r.height / (k || 1);
  menu.style.left = `${Math.max(8, Math.min(pt.x, stage.offsetWidth - mw - 12))}px`;
  menu.style.top = `${Math.max(8, Math.min(pt.y - mh - 12, stage.offsetHeight - mh - 12))}px`;
}

function onZoneClick(side, loc, seq) {
  if (!view || view.ended) return;
  const p = view.pending;
  if (!p) return;
  const legal = legalZones().get(`${side}:${loc}:${seq}`);
  if (legal) { send(legal); return; }
  const acts = actionsForField(side, loc, seq);
  const ev = window.event;
  if (acts.length === 1) {
    if (acts[0].answer.pick !== undefined) pickIndex(acts[0].answer.pick);
    else send(acts[0].answer);
    return;
  }
  if (acts.length > 1) openMenu(acts, ev?.clientX ?? 900, ev?.clientY ?? 600);
}

function onHandClick(i, ev) {
  if (!view || view.ended) return;
  const acts = actionsForHand(i);
  // The menu opens on every click, even when the card has a single legal action.
  // It used to play the card straight away in that case, so a click meant to look
  // at the options summoned the monster instead - and a card with nothing legal to
  // do looked like a dead click. Now the click always shows what can be done, and
  // the player chooses from it. A card with no legal action opens nothing, which is
  // what the game itself does; its details are already in the inspector.
  if (acts.length) openMenu(acts, ev?.clientX ?? 900, ev?.clientY ?? 700);
}

function onPileClick(side, kind) {
  const s = side === 'you' ? view?.you : view?.opp;
  if (!s) return;
  if (kind === 'grave' && s.grave.length) {
    const top = s.grave[s.grave.length - 1];
    showInspector(top.code, null);
  }
  if (kind === 'extra' && side === 'you' && view?.pending?.spSummon?.length) {
    openMenu(view.pending.spSummon.map((c, i) => ({ label: `Synchro Summon ${c.name}`, hint: '', answer: { action: 'spsummon', index: i } })), 1200, 900);
  }
}

function pickIndex(index) {
  const p = view.pending;
  if (!p) return;
  if (p.kind === 'unselectCard') { send({ index }); return; }
  const min = p.min ?? 1, max = p.max ?? 1;
  if (max === 1) { picked = []; send({ indices: [index] }); return; }
  const at = picked.indexOf(index);
  if (at >= 0) picked.splice(at, 1);
  else if (picked.length < max) picked.push(index);
  render();
  if (picked.length >= min && picked.length === max) {
    const sel = [...picked];
    picked = [];
    send({ indices: sel });
  }
}

// Every answer goes to the engine and the engine always answers back:
// {"ok":true} when it took the move, {"ok":false,"error":"..."} when it refused.
// That reply used to be dropped on the floor, which is why a refused move looked
// exactly like a dead button. It is now printed, in the prompt card and the log.
let lastEngineReply = '';

// A page cannot write a file, so every event worth keeping is posted to the deck
// writer, which appends it to OverTheNexus.log next to the exe. If the duel breaks
// on a machine we cannot see, that file is the evidence: what the engine said, what
// the board did, and what failed to load.
const DIAG_URL = 'http://127.0.0.1:8788/log';
let diagBroken = false;
function diag(text) {
  if (diagBroken) return;
  try {
    fetch(DIAG_URL, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: String(text).slice(0, 4000),
      keepalive: true,
    }).catch(() => { diagBroken = true; });
  } catch (e) { diagBroken = true; }
}
window.addEventListener('error', (e) => diag(`page error: ${e.message} at ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => diag(`page rejected: ${e.reason && (e.reason.message || e.reason)}`));
diag(`board started at ${location.pathname}${location.search}`);

// In demo mode there is no engine, so nothing may say there is one: a capture of
// the demo has to read as a demo.
const DEMO = /[?&]demo=1/.test(location.search);

function engineSaid(text, bad) {
  if (DEMO) text = text.replace(/^Engine (took|refused|did not answer)/, 'Demo $1')
                      .replace(/^The engine/, 'The demo');
  diag(`engine ${bad ? 'refused' : 'said'}: ${text}`);
  lastEngineReply = text;
  const t = document.getElementById('prompt-text');
  if (t) { t.textContent = text; t.classList.toggle('bad', !!bad); }
  const log = document.getElementById('log');
  if (log) {
    const row = el('div', `l ${bad ? 'system' : 'system'}`, text);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
  }
  console.log('[engine]', text);
}
function send(answer) {
  fetch('/api/respond', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answer }),
  }).then((r) => r.text().then((body) => {
    let ok = r.ok, err = '';
    try {
      const j = JSON.parse(body);
      if (j && j.ok === false) { ok = false; err = j.error || 'refused'; }
    } catch (e) { if (!body) err = `empty reply (HTTP ${r.status})`; }
    if (!ok) engineSaid(`Engine refused the move: ${err || body || r.status}`, true);
    else engineSaid(`Engine took: ${answer.action || (answer.indices ? 'selection' : 'answer')}`, false);
  })).catch((e) => engineSaid(`Engine did not answer: ${e.message}`, true));
  picked = [];
  closeMenu();
}

function restart() {
  fetch('/api/restart', { method: 'POST' }).catch(() => {});
}

/* ── inspector ────────────────────────────────────────────── */
let lastInspected = null;
function showInspector(code, c) {
  const d = cards[String(code)];
  if (d) lastInspected = { code, card: c };
  const box = document.getElementById('inspector');
  if (!d) { box.innerHTML = '<div class="insp-empty">Hover a card to inspect it.</div>'; return; }
  const line = d.t & T.MONSTER
    ? `<div class="insp-line">Level ${d.l ?? 0} · ${escapeHtml(typeLine(d))}</div>`
    : `<div class="insp-line">${escapeHtml(typeLine(d))}</div>`;
  const stats = d.t & T.MONSTER
    ? `<div class="insp-stats"><span>ATK <b>${c?.atk ?? d.a ?? 0}</b></span><span>DEF <b>${c?.def ?? d.f ?? 0}</b></span></div>` : '';
  box.innerHTML = `
    <div class="insp-top">
      <div class="insp-img">${code ? `<img src="/assets/cards/${code}.jpg" alt="">` : ''}</div>
      <div class="insp-meta"><div class="insp-name">${escapeHtml(d.n)}</div>${line}${stats}</div>
    </div>
    <div class="insp-text">${escapeHtml(d.d ?? '')}</div>`;
}

/* ── render ───────────────────────────────────────────────── */

let lastChainKey = '';
let attackTimer = null;
function showAttackBeat(text) {
  const box = document.getElementById('attack-beat');
  if (!box) return;
  const m = text.match(/^(.*?)\s+(attacks)\s+(.*)$/i);
  const who = m ? m[1] : '';
  const what = m ? m[3] : text;
  box.querySelector('.ab-who').textContent = who || 'ATTACK';
  box.querySelector('.ab-what').textContent = what || '';
  box.classList.remove('show');
  void box.offsetWidth;
  box.classList.add('show');
  clearTimeout(attackTimer);
  attackTimer = setTimeout(() => box.classList.remove('show'), 1500);
}

let revealedLog = [];
let logTimer = null;

document.body.classList.add('title-on');

function render() {
  if (!view) return;
  const you = view.you, opp = view.opp;

  const lastLp = { '#hud-opp': opp.lp, '#hud-you': you.lp };
  const setLp = (sel, lp) => {
    const bar = document.querySelector(`${sel} .lp-bar i`);
    const num = document.querySelector(`${sel} .lp-num`);
    const shown = Math.max(0, lp);
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, (shown / 8000) * 100))}%`;
    if (num && num.textContent !== String(shown)) {
      const before = Number(num.textContent || shown);
      num.textContent = shown;
      num.classList.remove('hit'); void num.offsetWidth; num.classList.add('hit');
      const delta = shown - before;
      if (before && delta && Math.abs(delta) <= 8000) {
        // The amount taken (or gained), floating up off the number.
        const floater = document.createElement('span');
        floater.className = delta < 0 ? 'dmg' : 'dmg heal';
        floater.textContent = delta < 0 ? `-${-delta}` : `+${delta}`;
        num.parentElement.appendChild(floater);
        setTimeout(() => floater.remove(), 1100);
      }
    }
  };
  setLp('#hud-opp', opp.lp);
  setLp('#hud-you', you.lp);
  const hc = document.getElementById('opp-handcount');
  if (hc) hc.textContent = `${opp.handCount} IN HAND`;

  // piles
  for (const [side, data] of [['opp', opp], ['you', you]]) {
    const grave = pileMap.get(`${side}:grave`);
    const deck = pileMap.get(`${side}:deck`);
    const extra = pileMap.get(`${side}:extra`);
    if (grave) {
      grave.querySelector('.pile-count').textContent = data.grave.length;
      const top = data.grave[data.grave.length - 1];
      let img = grave.querySelector('.pile-top');
      if (top) {
        if (!img) { img = el('div', 'pile-top'); grave.appendChild(img); }
        img.innerHTML = `<img src="/assets/cards/${top.code}.jpg" alt="">`;
        grave.querySelector('.pile-stack').style.opacity = '0';
      } else if (img) img.remove();
    }
    const banish = pileMap.get(`${side}:banish`);
    if (banish) banish.querySelector('.pile-count').textContent = data.banished.length;
    if (deck) deck.querySelector('.pile-count').textContent = data.deckCount;
    if (extra) extra.querySelector('.pile-count').textContent = data.extraCount;
  }

  // zones
  for (const z of zoneMap.values()) z.classList.remove('legal', 'target');
  for (const [key, z] of zoneMap) {
    const [side, loc, seq] = key.split(':');
    const data = side === 'you' ? you : opp;
    const list = Number(loc) === 4 ? data.mzone : data.szone;
    const c = list[Number(seq)];
    // keep the field label
    const label = z.querySelector('.slot-label');
    z.innerHTML = '';
    if (label) z.appendChild(label);
    z.classList.toggle('vacant', !c);
    if (c) {
      const node = cardEl(c);
      // A monster in defence lies on its side, the way the original lays it: the
      // engine's own position byte says so (4 or 8), and only the monster row
      // follows this rule - a set spell or trap stays upright.
      if (Number(loc) === 4 && c.defense) node.classList.add('def');
      node.addEventListener('click', (ev) => { ev.stopPropagation(); onZoneClick(side, Number(loc), Number(seq)); });
      z.appendChild(node);
    }
  }

  const legal = legalZones();
  for (const key of legal.keys()) zoneMap.get(key)?.classList.add('legal');

  const p = view.pending;
  if (p && ['card', 'tribute', 'unselectCard', 'sum'].includes(p.kind)) {
    for (const [i, cand] of p.candidates.entries()) {
      const z = zoneMap.get(`${cand.ctrl === 0 ? 'you' : 'opp'}:${cand.loc}:${cand.seq}`);
      if (z) {
        z.classList.add('target');
        const card = z.querySelector('.card');
        card?.classList.add('attackable');
        if (picked.includes(i)) card?.classList.add('selected');
      }
    }
  }

  // hands
  const oppHand = document.getElementById('opp-hand');
  oppHand.innerHTML = '';
  for (let i = 0; i < opp.handCount; i++) oppHand.appendChild(cardEl({ code: 0, faceDown: true, name: 'Card' }, { inspect: false }));

  const youHand = document.getElementById('you-hand');
  youHand.innerHTML = '';
  you.hand.forEach((c, i) => {
    const node = cardEl(c);
    if (p && ['card', 'tribute', 'unselectCard', 'sum'].includes(p.kind)) {
      const k = idxOf(p.candidates, 2, i, 0);
      if (k >= 0) { node.classList.add('attackable'); if (picked.includes(k)) node.classList.add('selected'); }
    }
    node.addEventListener('click', (ev) => { ev.stopPropagation(); onHandClick(i, ev); });
    youHand.appendChild(node);
  });

  // turn / phase / chain
  const pbTurn = document.getElementById('pb-turn');
  const pbPhase = document.getElementById('pb-phase');
  if (pbTurn) pbTurn.textContent = `TURN ${view.turn}` + (view.turnPlayer === 0 ? ' · YOURS' : " · JACK'S");
  if (pbPhase) pbPhase.textContent = view.phaseName || '';
  const pbBadge = document.getElementById('pb-badge');
  if (pbBadge) pbBadge.textContent = String(view.turn);
  renderPiles();
  const chain = document.getElementById('chain-strip');
  chain.innerHTML = '';
  const chainKey = view.chain.map((l) => l.code).join(',');
  if (chainKey !== lastChainKey) {
    lastChainKey = chainKey;
    chain.innerHTML = '';
    view.chain.forEach((l, i) => {
      const chip = el('div', 'chain-chip', `CHAIN ${i + 1} · ${escapeHtml(l.name)}`);
      chip.style.animationDelay = `${i * 140}ms`;
      chain.appendChild(chip);
    });
  }

  renderPrompt(p);

  const thinking = document.getElementById('thinking');
  if (thinking) {
    const oppTurn = view.turnPlayer === 1 && !view.ended;
    const catchingUp = revealedLog.length < view.log.length;
    thinking.classList.toggle('on', oppTurn && catchingUp);
    thinking.textContent = oppTurn ? (catchingUp ? 'JACK IS THINKING…' : "JACK'S TURN") : '';
  }

  const log = document.getElementById('log');
  if (log) {
    // Reveal the log one line at a time. The engine resolves an opponent's whole
    // turn in one burst; printing it in one go reads as a jump cut.
    const target = view.log;
    if (target.length < revealedLog.length) {           // a new duel started
      revealedLog = [];
      log.innerHTML = '';
    }
    if (target.length === revealedLog.length && log.childElementCount === revealedLog.length) {
      // nothing new
    } else if (!logTimer) {
      const step = () => {
        if (revealedLog.length >= target.length) { logTimer = null; return; }
        const l = target[revealedLog.length];
        revealedLog.push(l);
        const row = el('div', `l ${l.kind}`, l.text);
        log.appendChild(row);
        log.scrollTop = log.scrollHeight;
        const last = revealedLog[revealedLog.length - 1];
        const isBeat = last.kind === 'summon' || last.kind === 'chain' || last.kind === 'attack' ||
                       last.kind === 'turn' || last.kind === 'system';
        if (last.kind === 'attack') showAttackBeat(last.text);
        logTimer = setTimeout(step, isBeat ? 620 : 200);
      };
      logTimer = setTimeout(step, 0);
    }
  }

  renderResult();
}



/* ── the end of a duel ────────────────────────────────────────
   The engine's state carries `ended`, `winner` and `reason`. winner 0 is the
   player, 1 is the opponent, and anything else - including the field being
   absent - is a draw, which is how a deck-out or a simultaneous burn ends.
   The screen says which of the three it was, the life points it ended on, the
   turn, and the engine's own reason when it sent one. */
let resultKey = '';

// The map starts a duel with the person standing next to him; this is how the
// board knows to send him back there when it is over.
function fromMap() {
  try { return sessionStorage.getItem('ovn.duelFromMap'); } catch (e) { return null; }
}
function renderResult() {
  const banner = document.getElementById('banner');
  if (!banner) return;
  if (!view || !view.ended) { banner.hidden = true; resultKey = ''; return; }
  const w = view.winner;
  const outcome = w === 0 ? 'win' : w === 1 ? 'loss' : 'draw';
  const reason = (view.reason || '').trim();
  const key = `${outcome}|${view.turn}|${view.you?.lp}|${view.opp?.lp}|${reason}`;
  banner.hidden = false;
  if (key === resultKey) return;
  resultKey = key;
  const title = outcome === 'win' ? 'YOU WIN' : outcome === 'loss' ? 'YOU LOSE' : 'DRAW';
  const youLp = view.you ? view.you.lp : 0;
  const oppLp = view.opp ? view.opp.lp : 0;
  banner.innerHTML = `<div class="inner result ${outcome}">
      <h1>${title}</h1>
      <p class="r-line">Life Points <b>${youLp}</b> — <b>${oppLp}</b>${view.turn ? ` · turn ${view.turn}` : ''}</p>
      ${reason ? `<p class="r-reason">${escapeHtml(reason)}</p>` : ''}
      <div class="r-btns">
        <button type="button" class="btn" data-result="rematch">REMATCH</button>
        <button type="button" class="btn ghost" data-result="title">BACK TO TITLE</button>
        ${fromMap() ? '<button type="button" class="btn ghost" data-result="map">BACK TO MAP</button>' : ''}
      </div>
    </div>`;
  banner.querySelector('[data-result="rematch"]').addEventListener('click', (e) => {
    e.stopPropagation();
    banner.hidden = true; resultKey = '';
    restart();
  });
  const mapBtn = banner.querySelector('[data-result="map"]');
  if (mapBtn) mapBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    banner.hidden = true; resultKey = '';
    location.href = '/map.html';
  });
  banner.querySelector('[data-result="title"]').addEventListener('click', (e) => {
    e.stopPropagation();
    banner.hidden = true; resultKey = '';
    const ts = document.getElementById('title-screen');
    if (ts) { ts.hidden = false; document.body.classList.add('title-on'); }
  });
}

const PROMPTS = {
  idle: 'Main Phase — summon, set or activate, then go to battle.',
  battle: 'Battle Phase — pick an attacker, or end the turn.',
  chain: 'A chain is forming — activate a card or pass.',
  card: 'Choose a card.',
  tribute: 'Choose monsters to tribute.',
  unselectCard: 'Choose cards.',
  sum: 'Choose cards to reach the required total.',
  position: 'Choose a battle position.',
  place: 'Choose where the card goes.',
  disfield: 'Choose a zone.',
  option: 'Choose an effect.',
  effectYesNo: 'Activate the effect?',
  yesNo: 'Yes or no?',
  counter: 'Choose counters.',
  sortCard: 'Order the cards.',
  sortChain: 'Order the chain.',
};


/* Pile counts down the right edge, the way the original's board carries them:
   deck, extra, grave and banished for the opponent above and for the player
   below. Numbers only - nothing here is a card we do not have. */
function renderPiles() {
  const rail = document.getElementById('pile-rail');
  if (!rail) return;
  const snap = view.snapshot || [];
  const group = (p, cls) => {
    if (!p) return '';
    const deck = p.deckCount || 0;
    const extra = (p.extra || []).length;
    const grave = (p.grave || []).length;
    const banish = (p.banished || []).length;
    const cell = (n, label, title) =>
      `<div class="pile ${cls}${n ? '' : ' empty'}" title="${title}"><b>${n}</b>${label}</div>`;
    return `<div class="pile-group">${cell(deck, 'DECK', 'Deck')}${cell(extra, 'EXTRA', 'Extra Deck')}`
         + `${cell(grave, 'GRAVE', 'Graveyard')}${cell(banish, 'BAN', 'Banished')}</div>`;
  };
  rail.innerHTML = group(snap[1], 'opp') + group(snap[0], 'you');
}

function renderPrompt(p) {
  const text = document.getElementById('prompt-text');
  const actions = document.getElementById('actions');
  actions.innerHTML = '';
  const addBtn = (label, cls, fn) => {
    const b = el('button', `btn ${cls ?? ''}`, label);
    b.addEventListener('click', fn);
    actions.appendChild(b);
  };

  if (view.ended) { text.textContent = 'The duel is over.'; return; }
  if (!p) {
    text.textContent = view && view.turnPlayer === 0
      ? 'Your move. Click a card in your hand, or a monster you control.'
      : 'Jack is thinking…';
    return;
  }

  let msg = PROMPTS[p.kind] ?? 'Choose.';
  // The pill and the prompt have to agree: the prompt used to say "Main Phase"
  // whatever phase it was, so a Standby turn showed both at once.
  if (p.kind === 'idle') {
    msg = (view.phaseName === 'Main Phase 1' || view.phaseName === 'Main Phase 2')
      ? `${view.phaseName} — summon, set or activate, then go to battle.`
      : `${view.phaseName || 'Your move'} — move on when you are ready.`;
  }
  if (p.kind === 'effectYesNo' || p.kind === 'yesNo') msg = p.text || PROMPTS[p.kind];
  if (p.kind === 'place' && p.count > 1) msg = `Choose ${p.count} zones.`;
  if (['card', 'tribute', 'unselectCard', 'sum'].includes(p.kind)) msg = `${PROMPTS[p.kind]} (${p.min}–${p.max})`;
  // HINT_SELECTMSG values the engine sends for the common choices.
  const HINTS = { 506: 'Choose an attack target.', 501: 'Choose monsters to tribute.', 504: 'Choose a card to discard.', 505: 'Choose a card to send to the Graveyard.', 509: 'Choose a position.' };
  if (HINTS[p.hint]) msg = HINTS[p.hint];
  text.textContent = msg;

  if (p.kind === 'idle') {
    if (p.toBattle) addBtn('BATTLE PHASE', '', () => send({ action: 'battle' }));
    if (p.toEnd) addBtn('END TURN', 'ghost', () => send({ action: 'end' }));
  } else if (p.kind === 'battle') {
    if (p.toMain2) addBtn('MAIN 2', 'ghost', () => send({ action: 'main2' }));
    if (p.toEnd) addBtn('END TURN', '', () => send({ action: 'end' }));
  } else if (p.kind === 'chain') {
    if (!p.forced) addBtn('PASS', 'ghost', () => send({ index: -1 }));
  } else if (p.kind === 'position') {
    if (p.positions & 1) addBtn('ATTACK', '', () => send({ position: 1 }));
    if (p.positions & 4) addBtn('DEFENSE', 'ghost', () => send({ position: 4 }));
    if (p.positions & 8) addBtn('SET', 'ghost', () => send({ position: 8 }));
  } else if (p.kind === 'option') {
    p.options.forEach((o) => addBtn(o.text.slice(0, 40).toUpperCase(), 'ghost', () => send({ option: o.index })));
  } else if (p.kind === 'yesNo' || p.kind === 'effectYesNo') {
    addBtn('YES', '', () => send({ yes: true }));
    addBtn('NO', 'ghost', () => send({ yes: false }));
  } else if (p.kind === 'unselectCard') {
    if (p.finishable !== false) addBtn('CONFIRM', '', () => send({ index: -1 }));
  } else if (p.kind === 'counter') {
    // The engine names the cards that can take counters and how many are left.
    // One click adds one counter; CONFIRM sends the placement.
    const total = p.count || 1;
    const placed = () => Object.values(counterPut).reduce((a, b) => a + b, 0);
    const list = p.candidates ?? [];
    list.forEach((c) => {
      const b = el('button', 'btn ghost', `${c.name || 'CARD'} (${counterPut[c.index] ?? 0})`);
      b.addEventListener('click', () => {
        if (placed() >= total) return;
        counterPut[c.index] = (counterPut[c.index] ?? 0) + 1;
        renderPrompt(p);
      });
      actions.appendChild(b);
    });
    const ok = el('button', 'btn', `CONFIRM (${placed()}/${total})`);
    ok.disabled = placed() !== total;
    ok.addEventListener('click', () => {
      // one candidate: the engine takes a bare number; several: a count per card
      const answer = list.length === 1 ? { counter: counterPut[list[0].index] ?? 0 } : { counter: { ...counterPut } };
      counterPut = {};
      send(answer);
    });
    actions.appendChild(ok);
    if (list.length) addBtn('CLEAR', 'ghost', () => { counterPut = {}; renderPrompt(p); });
  } else if (p.kind === 'sortCard' || p.kind === 'sortChain') {
    // Click the cards in the order the engine should use them, then confirm.
    const list = p.cards ?? [];
    list.forEach((c) => {
      const at = orderPick.indexOf(c.index);
      const b = el('button', 'btn ghost', `${at < 0 ? '' : `${at + 1}. `}${c.name || 'CARD'}`);
      b.addEventListener('click', () => {
        if (at < 0) orderPick.push(c.index); else orderPick.splice(at, 1);
        renderPrompt(p);
      });
      actions.appendChild(b);
    });
    const ok = el('button', 'btn', `CONFIRM (${orderPick.length}/${list.length})`);
    ok.disabled = orderPick.length !== list.length;
    ok.addEventListener('click', () => { const o = [...orderPick]; orderPick = []; send({ order: o }); });
    actions.appendChild(ok);
    if (list.length) addBtn('CLEAR', 'ghost', () => { orderPick = []; renderPrompt(p); });
  } else if (['card', 'tribute', 'sum'].includes(p.kind)) {
    if (p.max > 1) {
      const b = el('button', 'btn', `CONFIRM (${picked.length}/${p.max})`);
      b.disabled = picked.length < (p.min ?? 1);
      b.addEventListener('click', () => { const s = [...picked]; picked = []; send({ indices: s }); });
      actions.appendChild(b);
    }
    if (p.cancelable) addBtn('CANCEL', 'ghost', () => send({ indices: [] }));
  }
}

/* ── boot ─────────────────────────────────────────────────── */
// Wide or narrow is decided by the board's own displayed width, not the
// window's: the stage is sized to the window, so what matters is how much room
// the field ends up with. The wide layout centres a 756px field and floats a
// 246px sidebar on the right edge, so it needs 756 + 2 * 254 = 1264px before the
// sidebar would start eating into the field. Below that the narrow layout wins.
const WIDE_MIN_PX = 1264;
function setWide() {
  const stage = document.getElementById('stage');
  const w = stage ? stage.getBoundingClientRect().width : window.innerWidth;
  document.documentElement.setAttribute('data-wide', w >= WIDE_MIN_PX ? '1' : '0');
}
window.addEventListener('resize', setWide);

async function boot() {
  renderBoard();
  setWide();
  let res;
  try {
    res = await fetch('/api/cards');
    cards = await res.json();
    diag(`card table loaded: ${Object.keys(cards).length} cards`);
  } catch (e) {
    // Without the card table the board cannot draw a single card. Say so on the
    // screen and in the log instead of showing an empty board.
    engineSaid(`The engine did not send its card table: ${e.message}`, true);
    diag(`card table failed: ${e.message}`);
    return;
  }
  const es = new EventSource('/api/events');
  es.onmessage = (ev) => {
    try {
      const nextView = buildView(JSON.parse(ev.data));
      const k = keyOfPending(nextView.pending);
      if (k !== promptKey) { promptKey = k; picked = []; counterPut = {}; orderPick = []; }
      view = nextView;
      streamDrops = 0;
      render();
    } catch (err) {
      // A state the board cannot read is the failure most worth having on disk.
      console.error(err);
      diag(`could not read the engine's state: ${err.message}`);
      engineSaid(`The engine sent a state the board could not read: ${err.message}`, true);
    }
  };
  let streamDrops = 0;
  es.onerror = () => {
    // A single drop is routine (the stream reconnects on its own). Keep the last
    // prompt on screen and only say anything once the link is really gone.
    streamDrops++;
    diag(`duel stream dropped (${streamDrops})`);
    if (streamDrops < 3) return;
    const t = document.getElementById('prompt-text');
    if (t) t.textContent = 'Reconnecting to the duel…';
  };
  const phaseBtn = document.getElementById('phase-btn');
  if (phaseBtn) phaseBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const p = view && view.pending;
    if (p && p.kind === 'idle') {
      if (p.toBattle) { send({ action: 'battle' }); return; }
      if (p.toEnd) { send({ action: 'end' }); return; }
    }
    // In the Battle Phase the next phase is Main Phase 2 when the engine offers
    // it; ending the turn from here skipped it entirely.
    if (p && p.kind === 'battle') {
      if (p.toMain2) { send({ action: 'main2' }); return; }
      if (p.toEnd) { send({ action: 'end' }); return; }
    }
    if (view && view.ended) { engineSaid('The duel is over. Press R to duel again.', true); return; }
    // Never a click that does nothing: say what the engine is waiting for.
    engineSaid(p ? `The engine is asking: ${PROMPTS[p.kind] ?? p.kind}` : 'The engine has not asked for a move yet.', true);
  });
  // The i button used to have no handler at all, so it did nothing. It now brings
  // back the card the inspector last showed - hovering a card sets that - and says
  // so when nothing has been inspected yet.
  const infoBtn = document.getElementById('btn-info');
  if (infoBtn) infoBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (lastInspected) { showInspector(lastInspected.code, lastInspected.card); return; }
    const first = document.querySelector('#you-hand .card img');
    const m = first && first.getAttribute('src') && first.getAttribute('src').match(/\/(\d+)\.jpg/);
    if (m) { showInspector(m[1], null); return; }
    const box = document.getElementById('inspector');
    if (box) box.innerHTML = '<div class="insp-empty">Point at a card, then press i.</div>';
  });
  // The deck editor is reached from here, not by typing its address.
  // Its own button: the gear belongs to the resolution panel (res.js), and
  // sharing it meant one click opened two panels at once.
  const settingsBtn = document.getElementById('btn-deck');
  if (settingsBtn) settingsBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openMenu([{ label: 'Edit deck', hint: 'build a deck and save it for the next duel', href: '/deckeditor/index.html' }], ev.clientX, ev.clientY);
  });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') restart();
    if (e.key === 'Escape') { picked = []; closeMenu(); render(); }
  });
  window.__duel = {
    send,
    get view() { return view; },
    get picked() { return picked; },
    pick(i) { pickIndex(i); },
    inspect(code) { showInspector(code, null); },
  };
}
boot();

/* ── title screen ─────────────────────────────────────────────
   The board is loaded underneath; the title screen covers it until a menu item
   is chosen, the way the original game opens. */
(function titleScreen() {
  const ts = document.getElementById('title-screen');
  if (!ts) return;
  const board = document.getElementById('stage');
  const show = () => { ts.hidden = false; document.body.classList.add('at-title'); };
  const hide = () => { ts.hidden = true; document.body.classList.remove('at-title'); };
  show();
  // a duel started from the map opens straight onto the board
  if (/[?&]duel=1/.test(location.search)) { document.body.classList.remove('title-on'); hide(); }
  // a chapter opened from the map opens straight onto the story, at that chapter
  // (deferred: the story state is declared further down this file)
  if (/[?&]story=\d+/.test(location.search)) {
    document.body.classList.remove('title-on'); hide();
    setTimeout(() => openStory(), 0);
  }
  ts.addEventListener('click', (e) => {
    const b = e.target.closest('.ts-item');
    if (!b) return;
    document.body.classList.remove('title-on');
    if (b.dataset.go === 'story') {
      history.replaceState(null, '', location.pathname);
      openStory();
      return;
    }
    hide();
  });
  document.addEventListener('keydown', (e) => {
    if (ts.hidden) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hide(); }
    if (e.key === 'Escape') hide();
  });
})();

/* ── story, inside this page ─────────────────────────────────
   It used to navigate to /story.html. That is a second document the engine's own
   static server may or may not serve, and on his machine it did not open. The
   story now runs as an overlay in the one page the engine definitely serves, from
   the same story.json the separate page used, so the only thing that can fail is
   the file itself, and that failure is printed. */
let storyData = null, storyCh = 0, storyLine = 0, storyOverlay = null;

function storyArt(src) {
  if (!src) return src;
  if (storyData && storyData.art === 'hd' && src.startsWith('/story/')) {
    return src.replace('/story/', '/story/hd/').replace(/\.png$/, '.webp');
  }
  return src;
}

function storyRender() {
  // The overlay is on screen before story.json has arrived, and its own hint tells the
  // player to click or press space. Doing that during the fetch used to read
  // storyData.chapters off null and throw; the guard is the fix, not a slower fetch.
  if (!storyData || !storyOverlay) return;
  const ch = storyData.chapters[storyCh];
  if (!ch || !ch.lines) return;
  const line = ch.lines[storyLine];
  if (!line) return;
  const bg = storyOverlay.querySelector('.so-bg');
  const bust = storyOverlay.querySelector('.so-bust');
  const box = storyOverlay.querySelector('.so-text');
  const cap = storyOverlay.querySelector('.so-chapter');
  const want = storyArt(ch.background);
  if (bg.getAttribute('src') !== want) bg.src = want;
  cap.textContent = ch.title || '';
  cap.hidden = !ch.title;
  box.textContent = line.text;
  const src = storyArt(ch.portraits && ch.portraits[String(line.speaker)]);
  if (src) { if (bust.getAttribute('src') !== src) bust.src = src; bust.hidden = false; }
  else bust.hidden = true;
}

/* Which map a chapter happens on is in the chapter's own data ("scene"), and the
   order of the chapters is the order the game's own scripts call them in. What the
   game does not tell us in anything readable is what starts a chapter - that is
   compiled into each map's .lzws - so the story never starts by itself. When a
   chapter ends, the story either stays in the same place or goes to the map the
   next chapter names, and the player is put back into the world there rather than
   dropped out of the game. */
function storySeen() {
  try { return new Set(JSON.parse(localStorage.getItem('ovn.story.seen') || '[]')); }
  catch (e) { return new Set(); }
}

function storyMarkSeen(i) {
  try {
    const key = 'ovn.story.seen';
    const seen = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    seen.add(String(i));
    localStorage.setItem(key, JSON.stringify([...seen]));
  } catch (e) {}
}

/* Not every chapter happens in a 3D place. Thirteen of the game's story scenes -
   bik02, car02, dok02 to dok05, man05, man07, man09, man10, skb02, sta05, std03 -
   have a script and a painted background in the ROM but no map mesh at all, so
   the player is only put into the world when the scene they are going to is a
   place that exists. Otherwise the story simply carries on where it is. */
let mapIndex = null;
async function hasMap(scene) {
  if (!mapIndex) {
    try { mapIndex = new Set((await (await fetch('/map/index.json')).json()).maps); }
    catch (e) { mapIndex = new Set(); }
  }
  return !!scene && mapIndex.has(scene);
}

function storyLeave(scene) {
  storyClose();
  if (scene) location.href = '/map.html?map=' + encodeURIComponent(scene);
}

function storyAdvance() {
  if (!storyData || !storyOverlay) return;
  const ch = storyData.chapters[storyCh];
  if (!ch || !ch.lines) return;
  if (storyLine < ch.lines.length - 1) { storyLine++; storyRender(); return; }
  storyMarkSeen(storyCh);
  const next = storyData.chapters[storyCh + 1];
  if (!next) {
    // the story is over: back into the world at this chapter's own place, if it
    // has one, otherwise back to the title
    hasMap(ch.scene).then((ok) => storyLeave(ok ? ch.scene : null));
    return;
  }
  if (next.scene === ch.scene) { storyCh++; storyLine = 0; storyRender(); return; }
  // the next beat happens somewhere else: into the world if that place exists,
  // otherwise the story carries straight on to it
  hasMap(next.scene).then((ok) => {
    if (ok) storyLeave(next.scene);
    else { storyCh++; storyLine = 0; storyRender(); }
  });
}

function storyClose() {
  if (storyOverlay) { storyOverlay.remove(); storyOverlay = null; }
  const ts = document.getElementById('title-screen');
  if (ts) { ts.hidden = false; document.body.classList.add('title-on'); }
}

function openStory() {
  if (storyOverlay) return;
  const ts = document.getElementById('title-screen');
  if (ts) { ts.hidden = true; document.body.classList.remove('title-on'); }
  storyOverlay = el('div', 'story-overlay');
  storyOverlay.innerHTML = '<img class="so-bg" alt=""><div class="so-shade"></div>'
    + '<img class="so-bust" alt=""><div class="so-chapter"></div>'
    + '<div class="so-box"><div class="so-text"></div><div class="so-arrow">▼</div></div>'
    + '<div class="so-hint">click or space to continue · esc for the title</div>';
  document.getElementById('stage').appendChild(storyOverlay);
  // ?story=<index> opens one chapter, which is how the map hands the player into
  // the story. With no index it resumes at the first chapter not yet played, so a
  // player coming back from the title picks up where the story left them.
  const asked = new URLSearchParams(location.search).get('story');
  const firstUnseen = () => {
    const seen = storySeen();
    for (let i = 0; i < storyData.chapters.length; i++) if (!seen.has(String(i))) return i;
    return 0;
  };
  const want = asked === null ? -1 : (parseInt(asked, 10) || 0);
  const load = () => {
    if (storyData) {
      storyCh = want < 0 ? firstUnseen() : Math.min(want, storyData.chapters.length - 1);
      storyLine = 0; storyRender(); return;
    }
    fetch('/story.json').then((r) => {
      if (!r.ok) throw new Error(`story.json: HTTP ${r.status}`);
      return r.json();
    }).then((j) => {
      storyData = j;
      storyCh = want < 0 ? firstUnseen() : Math.min(want, j.chapters.length - 1);
      storyLine = 0; storyRender();
    }).catch((e) => {
      storyOverlay.querySelector('.so-text').textContent =
        `The story file did not load (${e.message}). The duel is behind CONTINUE on the title.`;
    });
  };
  load();
}

document.addEventListener('click', (e) => {
  if (!storyOverlay || !storyData || e.target.closest('.so-hint')) return;
  storyAdvance();
});
document.addEventListener('keydown', (e) => {
  if (!storyOverlay) return;
  if (e.key === 'Escape') { e.preventDefault(); storyClose(); return; }
  if (!storyData) return;
  if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); storyAdvance(); }
});

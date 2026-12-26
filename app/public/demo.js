// Demo mode: the real board, with no engine behind it.
//
// Loaded before app.js and only when the page is opened with ?demo=1. It answers
// the three calls the board makes - the card table, the event stream and a
// reply - from a small built-in state instead of the engine, so the whole board
// can be clicked anywhere, on any machine, with no Windows binary and no engine
// running. The cards in it are real: their ids, names and stats come out of the
// game's own card database (see tools/make_demo_cards.py).
//
// It is a demo and it says so on screen, on every screen, in a bar that cannot
// be missed, so no capture of it can be mistaken for the real duel.
(function () {
  if (!/[?&]demo=1/.test(location.search)) return;

  const realFetch = window.fetch.bind(window);
  let cards = {};
  const cardsReady = realFetch('/demo-cards.json')
    .then((r) => r.json())
    .then((d) => (cards = d.cards || {}));

  // The game's own ids, so every name and number below is the game's.
  const C = {
    quick: '20932152', guld: '41788781', guard: '37101832', mst: '5318639',
    reborn: '83764718', junkw: '60800381', scarecrow: '98427577',
    speed: '9365703', sonic: '36472900', junk: '63977008',
  };

  /* ── the board the demo shows ─────────────────────────────── */
  // You: a synchro in attack, a monster in defence, one set monster, a set trap
  // and a set spell, cards in the grave and banished, and a five-card hand that
  // carries all four cases at once: two moves, one move, two moves of another
  // kind, and a card with nothing legal to do.
  function you() {
    return {
      lp: 6400, deckCount: 30,
      extra: [{ code: C.junkw }],
      grave: [{ code: C.reborn }, { code: C.sonic }],
      banished: [{ code: C.speed }],
      hand: [
        { code: C.quick }, { code: C.guld }, { code: C.mst }, { code: C.speed }, { code: C.sonic },
      ],
      mzone: [
        { code: C.junkw, position: 1, atk: 2300, def: 1300 },
        { code: C.guard, position: 4, atk: 1000, def: 1900 },
        { code: C.guld, position: 8, atk: 1600, def: 1000 },
      ],
      szone: [
        { code: C.scarecrow, position: 8 },
        { code: C.mst, position: 8 },
      ],
    };
  }

  function opp() {
    return {
      lp: 5200, deckCount: 32,
      extra: [{ code: C.junkw }],
      grave: [{ code: C.junk }],
      banished: [],
      hand: [{ code: 0 }, { code: 0 }, { code: 0 }, { code: 0 }, { code: 0 }],
      mzone: [
        { code: C.junk, position: 1, atk: 1300, def: 500 },
        { code: C.sonic, position: 4, atk: 300, def: 300 },
      ],
      szone: [{ code: C.scarecrow, position: 8 }],
    };
  }

  const HAND = (seq) => ({ code: 0, loc: 2, seq, ctrl: 0 });
  function handRef(seq, code) { const r = HAND(seq); r.code = code; return r; }
  const FIELD = (seq, code, loc) => ({ code, loc: loc || 4, seq, ctrl: 0 });

  // Every prompt kind the engine can send, so each one can actually be clicked.
  const PROMPTS = {
    idle: {
      kind: 'idle', msg: 'Your move.', hint: 0,
      summonable: [handRef(0, C.quick), handRef(1, C.guld), handRef(3, C.speed)],
      mset: [handRef(0, C.quick), handRef(3, C.speed)],
      sset: [handRef(2, C.mst)],
      activatable: [handRef(2, C.mst)],
      spSummon: [], reposition: [],
      toBattle: true, toEnd: true,
    },
    battle: {
      kind: 'battle', msg: 'Battle Phase.', hint: 0,
      attackable: [FIELD(0, C.junkw), FIELD(1, C.guard)],
      activatable: [], toMain2: true, toEnd: true,
    },
    chain: {
      kind: 'chain', msg: 'A chain is forming.', hint: 0, forced: false,
      activatable: [FIELD(0, C.scarecrow, 8)],
    },
    card: {
      kind: 'card', msg: 'Choose a card.', hint: 504, min: 1, max: 1, cancelable: true,
      candidates: [handRef(0, C.quick), handRef(1, C.guld), handRef(2, C.mst)],
    },
    tribute: {
      kind: 'tribute', msg: 'Choose monsters to tribute.', hint: 501, min: 1, max: 1, cancelable: false,
      candidates: [FIELD(0, C.junkw), FIELD(1, C.guard)],
    },
    unselectCard: {
      kind: 'unselectCard', msg: 'Choose cards.', hint: 0, min: 1, max: 2, cancelable: true, finishable: true,
      candidates: [FIELD(0, C.junkw), FIELD(1, C.guard), FIELD(2, C.guld)],
    },
    sum: {
      kind: 'sum', msg: 'Choose cards to reach the total.', hint: 0, min: 1, max: 2, greater: false, acc: 0,
      candidates: [FIELD(0, C.junkw), FIELD(1, C.guard)],
    },
    position: {
      kind: 'position', msg: 'Choose a battle position.', hint: 509, code: C.guld, positions: 5,
    },
    place: {
      kind: 'place', msg: 'Choose where the card goes.', hint: 0, count: 1, flag: 0, code: C.junkw,
    },
    disfield: {
      kind: 'disfield', msg: 'Choose a zone.', hint: 0, count: 1, flag: 0,
    },
    option: {
      kind: 'option', msg: 'Choose an effect.', hint: 0, card: C.junkw,
      options: [{ code: 1 }, { code: 2 }],
    },
    effectYesNo: {
      kind: 'effectYesNo', msg: 'Activate the effect?', hint: 0, card: C.junkw,
      description: null,
    },
    yesNo: { kind: 'yesNo', msg: 'Yes or no?', hint: 0, description: null },
    counter: {
      kind: 'counter', msg: 'Choose counters.', hint: 0, count: 2,
      candidates: [FIELD(0, C.junkw), FIELD(1, C.guard)],
    },
    sortCard: {
      kind: 'sortCard', msg: 'Order the cards.', hint: 0,
      cards: [FIELD(0, C.junkw), FIELD(1, C.guard), FIELD(2, C.guld)],
    },
    sortChain: {
      kind: 'sortChain', msg: 'Order the chain.', hint: 0,
      cards: [FIELD(0, C.scarecrow, 8), FIELD(1, C.mst, 8)],
    },
  };

  const ORDER = ['idle', 'battle', 'chain', 'card', 'tribute', 'unselectCard', 'sum',
    'position', 'place', 'disfield', 'option', 'effectYesNo', 'yesNo', 'counter',
    'sortCard', 'sortChain'];

  let current = 'idle';

  function state() {
    const p = PROMPTS[current];
    const phase = current === 'battle' ? 8 : 4;
    return {
      version: Date.now(),
      state: {
        turn: 4, turnPlayer: 0, phase,
        chain: current === 'chain' ? [{ code: C.mst, desc: null, ctrl: 0 }] : [],
        pending: Object.assign({ player: 0 }, p),
        ended: false,
      },
      snapshot: [you(), opp()],
      log: [
        'DEMO - this duel is not real and no engine is connected.',
        'Turn 4 - yours.',
        current === 'battle' ? 'Battle Phase.' : 'Main Phase 1.',
        'The cards, their names and their numbers come from the game\'s own card database.',
      ],
    };
  }

  /* ── what the board talks to ──────────────────────────────── */
  let stream = null;

  function emit() {
    if (!stream || !stream.onmessage) return;
    stream.onmessage({ data: JSON.stringify(state()) });
  }

  window.fetch = function (url, opts) {
    const u = String(url);
    if (u.indexOf('/api/cards') === 0) {
      return Promise.resolve({ ok: true, json: () => cardsReady.then(() => cards) });
    }
    if (u.indexOf('/api/respond') === 0) {
      // The demo answers every move the same way: it took it, and the board
      // moves on. Nothing is judged, because there is no engine to judge it.
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{"ok":true}') });
    }
    if (u.indexOf('/api/restart') === 0) {
      current = 'idle';
      emit();
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    }
    return realFetch(url, opts);
  };

  window.EventSource = function () {
    stream = this;
    this.onmessage = null;
    this.onerror = null;
    this.close = function () {};
    // app.js sets onmessage straight after constructing this, so emit on the
    // next tick rather than inside the constructor.
    setTimeout(() => { banner(); emit(); }, 0);
  };

  /* ── the bar that says this is a demo ─────────────────────── */
  function banner() {
    if (document.getElementById('demo-bar')) return;
    document.title = 'DEMO - Over the Nexus board';
    // Land on the board, not on the title screen: a demo that starts with a
    // menu in front of it is a demo nobody gets to click.
    const ts = document.getElementById('title-screen');
    if (ts) { ts.hidden = true; ts.style.display = 'none'; }
    document.body.classList.remove('title-on');
    const bar = document.createElement('div');
    bar.id = 'demo-bar';
    bar.innerHTML =
      '<div class="demo-say"><b>DEMO</b><span>Not the real game. No engine is running, ' +
      'no duel is being played, and nothing here is saved.</span></div>' +
      '<div class="demo-kinds">' + ORDER.map((k) =>
        `<button type="button" data-kind="${k}">${k}</button>`).join('') + '</div>';
    document.body.appendChild(bar);
    const style = document.createElement('style');
    style.textContent = `
      #demo-bar { position: fixed; left: 0; right: 0; top: 0; z-index: 9999;
        visibility: visible !important;
        display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center;
        padding: 4px 10px; font: 11.5px/1.3 'DejaVu Sans', system-ui, sans-serif;
        color: #1a1200; background: repeating-linear-gradient(135deg,
          #ffd54a 0 14px, #f7c22e 14px 28px);
        border-bottom: 2px solid #7a5a00; }
      #demo-bar .demo-say { display: flex; gap: 8px; align-items: baseline; }
      #demo-bar .demo-say b { font-size: 13px; letter-spacing: 1.5px;
        background: #1a1200; color: #ffd54a; padding: 2px 7px; border-radius: 3px; }
      #demo-bar .demo-kinds { display: flex; flex-wrap: wrap; gap: 4px; margin-left: auto; }
      #demo-bar .demo-kinds button { font: inherit; font-size: 11px; cursor: pointer;
        padding: 2px 7px; border-radius: 4px; color: #1a1200;
        background: rgba(255,255,255,0.55); border: 1px solid rgba(90,66,0,0.5); }
      #demo-bar .demo-kinds button.on { background: #1a1200; color: #ffd54a; }
      /* The stage is absolutely centred, so it cannot be pushed by padding: it
         is moved down by half the bar and shrunk by the share of the window the
         bar takes, so nothing on the board ends up behind the bar. app.js keeps
         its own --stage-scale; these two multiply it. */
      #stage { transform: translate(-50%, calc(-50% + var(--demo-shift, 0px)))
                 scale(calc(var(--stage-scale, 1) * var(--demo-shrink, 1))); }`;
    document.head.appendChild(style);
    bar.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-kind]');
      if (!b) return;
      current = b.dataset.kind;
      paint();
      emit();
    });
    paint();
    fitStage();
    window.addEventListener('resize', fitStage);
  }

  // Keep the whole board under the bar, whatever the window size.
  function fitStage() {
    const bar = document.getElementById('demo-bar');
    if (!bar) return;
    const h = bar.offsetHeight;
    const shrink = Math.max(0.5, (window.innerHeight - h) / window.innerHeight);
    document.documentElement.style.setProperty('--demo-shift', (h / 2) + 'px');
    document.documentElement.style.setProperty('--demo-shrink', String(shrink));
  }

  function paint() {
    document.querySelectorAll('#demo-bar button[data-kind]').forEach((b) => {
      b.classList.toggle('on', b.dataset.kind === current);
    });
  }
})();

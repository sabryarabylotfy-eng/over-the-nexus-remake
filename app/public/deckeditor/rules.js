// Deck rules and .ydk text. No DOM, so node can test it.
(function (root) {
  const MON = 1, TOKEN = 0x4000, EXTRA = 0x40 | 0x2000 | 0x800000 | 0x4000000;
  const MAX = { main: 60, extra: 15, side: 15 };
  const isExtra = (c) => !!(c.t & MON) && !!(c.t & EXTRA);
  const all = (d) => [...d.main, ...d.extra, ...d.side];
  // Copies are counted by name, so two card numbers of one card share the limit.
  const copies = (d, db, code) => all(d).filter((x) => db[x].n === db[code].n).length;

  function refusal(d, db, code, slot) {
    const c = db[code];
    if (c.t & TOKEN) return 'Tokens cannot go in a deck.';
    if (slot === 'main' && isExtra(c)) return c.n + ' belongs in the Extra Deck.';
    if (slot === 'extra' && !isExtra(c)) return c.n + ' cannot go in the Extra Deck.';
    if (copies(d, db, code) >= 3) return 'Already 3 copies of ' + c.n + '.';
    if (d[slot].length >= MAX[slot]) return 'The ' + slot + ' deck is full.';
    return '';
  }

  function problems(d, db) {
    const out = [];
    if (d.main.length < 40) out.push('Main needs at least 40 cards.');
    for (const s in MAX) if (d[s].length > MAX[s]) out.push(s + ' is over ' + MAX[s] + '.');
    for (const n of new Set(all(d).filter((c) => copies(d, db, c) > 3).map((c) => db[c].n))) out.push('Over 3 copies: ' + n + '.');
    return out;
  }

  function parse(text, db) {
    const d = { main: [], extra: [], side: [] }, unknown = [];
    let slot = 'main';
    for (const raw of text.split(/\r?\n/)) {
      const l = raw.trim().toLowerCase();
      if (l === '#main') slot = 'main';
      else if (l === '#extra') slot = 'extra';
      else if (l === '!side') slot = 'side';
      else if (/^\d+$/.test(l)) {
        const code = String(Number(l));
        if (!db[code]) unknown.push(code);
        else d[slot === 'side' ? 'side' : isExtra(db[code]) ? 'extra' : 'main'].push(code);
      }
    }
    return { deck: d, unknown };
  }

  const write = (d) => ['#main', ...d.main, '#extra', ...d.extra, '!side', ...d.side].join('\n') + '\n';
  const api = { isExtra, copies, refusal, problems, parse, write };
  if (typeof module !== 'undefined') module.exports = api; else root.Rules = api;
})(this);

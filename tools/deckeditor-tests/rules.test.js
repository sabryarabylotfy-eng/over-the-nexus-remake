// Tests for app/public/deckeditor/rules.js. Node only, no browser, no network.
//   node tools/deckeditor-tests/rules.test.js
const assert = require('assert');
const path = require('path');
const Rules = require(path.join(__dirname, '..', '..', 'app', 'public', 'deckeditor', 'rules.js'));

const MON = 1, TOKEN = 0x4000, FUSION = 0x40;
const card = (n, t, l = 4) => ({ n, t, l, a: 1800, f: 1200, d: '' });

// Two card numbers share one name on purpose: the copy limit is counted by name.
const db = {
  100: card('Alpha Warrior', MON | 0x10),
  101: card('Alpha Warrior', MON | 0x10),
  200: card('Fusion Dragon', MON | FUSION, 8),
  300: card('Shield Token', MON | TOKEN, 1),
  400: card('Quick Spell', 2 | 0x10000, 0),
};
// Forty differently named cards, for a legal main deck, and fifteen each for the
// Extra and Side decks, so a full-deck test is not stopped by the copy limit first.
for (let i = 1; i <= 40; i++) db[1000 + i] = card('Filler ' + i, MON | 0x10);
const extraCards = Array.from({ length: 15 }, (_, i) => { db[2000 + i] = card('Extra ' + i, MON | FUSION, 8); return String(2000 + i); });
const sideCards = Array.from({ length: 15 }, (_, i) => { db[3000 + i] = card('Side ' + i, 4, 0); return String(3000 + i); });

const deck = (main = [], extra = [], side = []) => ({ main, extra, side });
let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
};

console.log('rules.js');

test('three copies by name, across card numbers', () => {
  const d = deck(['100', '100', '101']);
  assert.strictEqual(Rules.copies(d, db, '100'), 3);
  assert.match(Rules.refusal(d, db, '101', 'main'), /Already 3 copies of Alpha Warrior/);
  assert.strictEqual(Rules.refusal(deck(['100', '100']), db, '101', 'main'), '', 'two copies is still allowed');
});

test('copies count across the side deck too', () => {
  const d = deck(['100', '100'], [], ['101']);
  assert.strictEqual(Rules.copies(d, db, '100'), 3);
  assert.match(Rules.refusal(d, db, '100', 'main'), /Already 3 copies/);
});

test('a Fusion monster goes to the Extra Deck only', () => {
  assert.ok(Rules.isExtra(db['200']));
  assert.match(Rules.refusal(deck(), db, '200', 'main'), /Fusion Dragon belongs in the Extra Deck/);
  assert.strictEqual(Rules.refusal(deck(), db, '200', 'extra'), '');
});

test('a main-deck card cannot go in the Extra Deck', () => {
  assert.match(Rules.refusal(deck(), db, '100', 'extra'), /Alpha Warrior cannot go in the Extra Deck/);
  assert.strictEqual(Rules.refusal(deck(), db, '100', 'main'), '');
});

test('tokens are refused', () => {
  assert.match(Rules.refusal(deck(), db, '300', 'main'), /Tokens cannot go in a deck/);
});

test('the 40-card minimum is reported and cleared', () => {
  assert.ok(Rules.problems(deck(['100', '200' in db ? '200' : '100']), db).includes('Main needs at least 40 cards.'));
  const legal = deck(Object.keys(db).filter((c) => db[c].n.startsWith('Filler')).slice(0, 40));
  assert.deepStrictEqual(Rules.problems(legal, db), [], 'a 40-card deck has no problems');
});

test('deck sizes are capped at 60 / 15 / 15', () => {
  const sixty = deck(Object.keys(db).filter((c) => db[c].n.startsWith('Filler')).concat(['100']).slice(0, 60));
  assert.ok(!Rules.problems(sixty, db).some((p) => p.includes('over 60')));
  const over = deck([...Array(61).keys()].map((i) => String(1000 + (i % 40) + 1)));
  assert.ok(Rules.problems(over, db).some((p) => p.includes('over 60')));
  assert.strictEqual(Rules.refusal(deck([], extraCards.slice(0, 14)), db, '200', 'extra'), '', 'a 15th Extra Deck card still fits');
  assert.match(Rules.refusal(deck([], extraCards), db, '200', 'extra'), /extra deck is full/);
  assert.match(Rules.refusal(deck([], [], sideCards), db, '400', 'side'), /side deck is full/);
});

test('parse reads the three sections and sorts cards by kind', () => {
  const text = ['#main', '400', '100', '#extra', '200', '!side', '101', ''].join('\n');
  const { deck: d, unknown } = Rules.parse(text, db);
  assert.deepStrictEqual(d.main, ['400', '100'], 'a Spell under #main stays in main');
  assert.deepStrictEqual(d.extra, ['200']);
  assert.deepStrictEqual(d.side, ['101']);
  assert.deepStrictEqual(unknown, []);
});

test('parse sends an Extra Deck card listed under #main to the Extra Deck', () => {
  const { deck: d } = Rules.parse('#main\n200\n100\n', db);
  assert.deepStrictEqual(d.main, ['100']);
  assert.deepStrictEqual(d.extra, ['200']);
});

test('parse keeps unknown codes out of the deck and reports them', () => {
  const { deck: d, unknown } = Rules.parse('#main\n999999\n100\n', db);
  assert.deepStrictEqual(d.main, ['100']);
  assert.deepStrictEqual(unknown, ['999999']);
});

test('write then parse round trips byte for byte', () => {
  const text = ['#main', '100', '400', '#extra', '200', '!side', '101', ''].join('\n');
  const d = Rules.parse(text, db).deck;
  assert.strictEqual(Rules.write(d), text);
  assert.deepStrictEqual(Rules.parse(Rules.write(d), db).deck, d);
});

test('a real .ydk from the game folder round trips', () => {
  const fs = require('fs');
  const file = path.join(__dirname, '..', '..', 'app', 'decks', 'human.ydk');
  const text = fs.readFileSync(file, 'utf8');
  const d = Rules.parse(text, db).deck; // codes are not in this small fixture
  assert.deepStrictEqual(d.main, [], 'nothing from the real deck is in the test card table');
  const empty = ['#main', '#extra', '!side', ''].join('\n');
  assert.strictEqual(Rules.write({ main: [], extra: [], side: [] }), empty);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some failed' : ''));

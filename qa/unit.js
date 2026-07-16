/* Engine edge-case unit tests. node qa/unit.js */
'use strict';
var A = require('../engine.js');

var fails = [];
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) fails.push(msg);
}

// --- selling ---
var s = A.newGame(42);
s.lots = [{ kg: 10, type: 'summer', set: false, age: 0 }];
var r = A.sell(s, 'wholesale', 4);
check(r.ok && r.earned === 20, 'wholesale 4kg at £5 = £20 (got £' + r.earned + ')');
check(A.honeyKg(s) === 6, '6kg left (got ' + A.honeyKg(s) + ')');

r = A.sell(s, 'stall', 5);
check(!r.ok, 'stall locked without upgrade');

s.upgrades.stall = true;
A.beginTurn(s);
r = A.sell(s, 'stall', 20);
check(r.ok && r.kg === 6, 'stall clamps to available honey (sold ' + r.kg + 'kg)');

s.lots = [{ kg: 30, type: 'summer', set: false, age: 0 }];
A.beginTurn(s);
r = A.sell(s, 'stall', 30);
check(r.ok && r.kg === A.PRICES.stallCapKg, 'stall clamps to ' + A.PRICES.stallCapKg + 'kg cap (sold ' + r.kg + 'kg)');
r = A.sell(s, 'stall', 5);
check(!r.ok, 'stall sold out for the month after cap');

// set honey
s.lots = [{ kg: 8, type: 'spring', set: true, age: 3 }];
A.beginTurn(s);
r = A.sell(s, 'stall', 8);
check(!r.ok, 'stall refuses set honey');
r = A.sell(s, 'wholesale', 8);
check(r.ok && r.earned === 8 * A.PRICES.setWholesalePerKg, 'set honey wholesales at £' + A.PRICES.setWholesalePerKg + '/kg (got £' + r.earned + ')');

// christmas price
s.turn = A.T.WINTER;
check(A.stallPricePerKg(s) === A.PRICES.stallChristmasPerKg, 'christmas stall price £' + A.PRICES.stallChristmasPerKg);
s.showWonYear = 1;
check(A.stallPricePerKg(s) === A.PRICES.stallChristmasPerKg + 1, 'show win adds £1');

// --- buying ---
s = A.newGame(43);
r = A.buy(s, 'nuc');
check(!r.ok && /empty hive/.test(r.msg), 'nuc blocked without kit');
r = A.buy(s, 'kit');
check(r.ok && s.spareKits === 1, 'kit bought');
r = A.buy(s, 'nuc');
check(r.ok && s.hives.length === 2 && s.spareKits === 0, 'nuc into kit → 2 hives');
s.turn = A.T.OCT;
s.spareKits = 1; s.money = 999;
r = A.buy(s, 'nuc');
check(!r.ok && /late in the year/.test(r.msg), 'no bees sold in autumn');
r = A.buy(s, 'stall');
check(r.ok, 'stall bought');
r = A.buy(s, 'stall');
check(!r.ok && /Already/.test(r.msg), 'no double-buy of upgrades');
s.money = 5;
r = A.buy(s, 'extractor');
check(!r.ok, 'cannot afford → rejected');

// hive cap
s = A.newGame(44);
s.money = 99999;
for (var i = 0; i < 20; i++) { A.buy(s, 'kit'); A.buy(s, 'nuc'); }
check(s.hives.length === A.MAX_HIVES, 'hive cap holds at ' + A.MAX_HIVES + ' (got ' + s.hives.length + ')');

// --- win path ---
s = A.newGame(45);
s.lifetimeKg = 649;
s.lots = [];
var hitWin = false, guard = 0;
while (!hitWin && guard++ < 40) {
  A.beginTurn(s);
  var out = A.advance(s);
  out.events.forEach(function (ev) {
    if (ev.kind === 'win') hitWin = true;
    A.resolve(s, ev, ev.choices.length - 1);
  });
}
check(hitWin, 'win event fires past 650kg lifetime');
check(s.won, 'won flag set');

// --- game over path ---
s = A.newGame(46);
s.hives = [];
s.money = 10;
s.lots = [];
A.beginTurn(s);
var out2 = A.advance(s);
var overEv = out2.events.filter(function (e) { return e.kind === 'over'; })[0];
check(!!overEv, 'game over fires with no bees and no money');
check(s.gameOver, 'gameOver flag set');
var rr = A.resolve(s, overEv, 0);
check(rr.msg === 'restart', 'restart choice returns restart signal');

// --- determinism ---
function run(seed) {
  var st = A.newGame(seed);
  for (var i = 0; i < 30; i++) {
    A.beginTurn(st);
    var o = A.advance(st);
    o.events.forEach(function (ev) { A.resolve(st, ev, ev.choices.length - 1); });
  }
  return JSON.stringify(st);
}
check(run(77) === run(77), 'same seed → identical 30-turn history');

console.log('');
if (fails.length) { console.log('✗ ' + fails.length + ' unit failures'); process.exit(1); }
console.log('✓ all unit tests passed');

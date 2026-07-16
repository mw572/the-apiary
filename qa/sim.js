/* Balance + crash sim for The Apiary engine.
   node qa/sim.js            — run all personas, print stats + assertions
   node qa/sim.js --trace 7  — narrate one sensible game with seed 7 */
'use strict';
var A = require('../engine.js');

function assertFinite(s, seed, where) {
  if (!isFinite(s.money) || s.money < 0) throw new Error('money bad (' + s.money + ') seed ' + seed + ' at ' + where);
  if (!isFinite(A.honeyKg(s))) throw new Error('honey NaN seed ' + seed + ' at ' + where);
  s.hives.forEach(function (h) {
    if (!isFinite(h.strength)) throw new Error('strength NaN seed ' + seed + ' at ' + where);
  });
}

function playTurn(s, persona, trace) {
  A.beginTurn(s);
  var out = A.advance(s);
  if (trace) {
    console.log('\n— Y' + s.year + ' ' + A.TURNS[s.turn] + ' [' + s.weather.label + '] £' + Math.round(s.money) +
      ' | honey ' + A.honeyKg(s) + 'kg | hives ' + s.hives.length + ' | mites ' + s.mites + '%');
    out.report.forEach(function (l) { console.log('   ' + l); });
  }
  // resolve events
  out.events.forEach(function (ev) {
    var idx = persona.choose(s, ev);
    var res = A.resolve(s, ev, idx);
    if (!res.ok) res = A.resolve(s, ev, ev.choices.length - 1); // fall back to last (usually dismiss/risk)
    if (trace) console.log('   ⚑ ' + ev.title + ' → "' + ev.choices[idx] .label + '" — ' + (res.msg || 'ok'));
  });
  persona.act(s, trace);
  return out;
}

// ---------------- personas ----------------
var naive = {
  name: 'naive',
  choose: function (s, ev) { return ev.choices.length - 1; }, // always the free/dismiss option
  act: function (s) {
    var kg = A.honeyKg(s);
    if (kg > 0) A.sell(s, 'wholesale', kg);
  }
};

var sensible = {
  name: 'sensible',
  choose: function (s, ev) {
    // pick by act keyword, prefer paid-good options when affordable
    for (var i = 0; i < ev.choices.length; i++) {
      var c = ev.choices[i], canPay = !c.cost || s.money >= c.cost + 60; // keep £60 float
      if (!canPay) continue;
      if (['split', 'splitBuy', 'super', 'treat', 'feed', 'requeen', 'hiveSwarm', 'hiveSwarmBuy',
           'contract', 'wasps', 'show'].indexOf(c.act) >= 0) return i;
    }
    return ev.choices.length - 1;
  },
  act: function (s, trace) {
    // sell: stall to cap first, then wholesale anything above a 8kg float (keep some for contract)
    if (s.upgrades.stall) {
      var r = A.sell(s, 'stall', 12);
      if (trace && r.ok) console.log('   $ stall: ' + r.msg);
    }
    var keep = s.contract ? 7 : 0;
    var extra = A.honeyKg(s) - keep;
    // hold summer honey for christmas stall? simple: wholesale only if lots are set or > 20kg surplus
    var setKg = 0;
    s.lots.forEach(function (l) { if (l.set) setKg += l.kg; });
    if (setKg > 0) A.sell(s, 'wholesale', setKg);
    else if (extra > 20) A.sell(s, 'wholesale', extra - 20);
    // shop priorities in spring/summer
    var t = s.turn;
    if (!s.upgrades.stall && s.money >= A.UPGRADES.stall.cost + 100) A.buy(s, 'stall');
    if (t >= 0 && t <= 5) {
      if (s.spareKits > 0 && s.money >= A.PRICES.nuc + 150 && t <= 4) A.buy(s, 'nuc');
      if (s.spareKits === 0 && s.money >= A.PRICES.kit + A.PRICES.nuc + 150 && s.hives.length < A.MAX_HIVES) A.buy(s, 'kit');
    }
    if (!s.upgrades.bait && s.money >= 200) A.buy(s, 'bait');
    if (!s.upgrades.extractor && s.money >= A.UPGRADES.extractor.cost + 200) A.buy(s, 'extractor');
    if (!s.upgrades.queens && s.money >= A.UPGRADES.queens.cost + 250) A.buy(s, 'queens');
    if (!s.upgrades.forage && s.money >= A.UPGRADES.forage.cost + 250) A.buy(s, 'forage');
    if (!s.upgrades.wax && s.money >= A.UPGRADES.wax.cost + 300) A.buy(s, 'wax');
    // supers on strong hives before swarm season
    if (t >= 0 && t <= 2) {
      s.hives.forEach(function (h) {
        if (!h.supered && h.strength >= 60 && s.money >= A.PRICES.superAdd + 80) A.buy(s, 'super', h.id);
      });
    }
    // requeen old queens in spring
    s.hives.forEach(function (h) {
      if (h.oldQueen && s.money >= A.PRICES.requeen + 100) A.buy(s, 'requeen', h.id);
    });
  }
};

var randomBot = {
  name: 'random',
  _r: 1,
  choose: function (s, ev) {
    this._r = (this._r * 48271) % 2147483647;
    return this._r % ev.choices.length;
  },
  act: function (s) {
    this._r = (this._r * 48271) % 2147483647;
    if (this._r % 3 === 0) A.sell(s, 'wholesale', 5);
    if (this._r % 4 === 0) A.sell(s, 'stall', 5);
    if (this._r % 5 === 0) A.buy(s, ['kit', 'nuc', 'stall', 'bait', 'extractor'][this._r % 5]);
  }
};

// ---------------- runners ----------------
function runGame(persona, seed, maxYears, trace) {
  var s = A.newGame(seed);
  var masterYear = 0;
  while (s.year <= maxYears && !s.gameOver) {
    playTurn(s, persona, trace);
    assertFinite(s, seed, 'Y' + s.year + 'T' + s.turn);
    if (!masterYear && s.rankIdx === A.RANKS.length - 1) masterYear = s.year;
  }
  return {
    gameOver: s.gameOver, masterYear: masterYear, endYear: s.year,
    hives: s.hives.length, money: Math.round(s.money),
    lifetimeKg: Math.round(s.lifetimeKg), rank: A.RANKS[s.rankIdx].name,
    survivedY1: s.gameOver ? s.year > 2 : true
  };
}

function stats(name, results) {
  var n = results.length;
  var over = results.filter(function (r) { return r.gameOver; }).length;
  var mastered = results.filter(function (r) { return r.masterYear > 0; });
  var years = mastered.map(function (r) { return r.masterYear; }).sort(function (a, b) { return a - b; });
  var medYear = years.length ? years[Math.floor(years.length / 2)] : null;
  var avgMoney = Math.round(results.reduce(function (a, r) { return a + r.money; }, 0) / n);
  var avgHives = Math.round(results.reduce(function (a, r) { return a + r.hives; }, 0) / n * 10) / 10;
  var avgKg = Math.round(results.reduce(function (a, r) { return a + r.lifetimeKg; }, 0) / n);
  var y1 = results.filter(function (r) { return r.survivedY1; }).length;
  console.log(name.padEnd(10) +
    ' games:' + n +
    '  gameOver:' + (100 * over / n).toFixed(0) + '%' +
    '  survivedY1:' + (100 * y1 / n).toFixed(0) + '%' +
    '  mastered:' + (100 * mastered.length / n).toFixed(0) + '%' +
    (medYear ? ' (median Y' + medYear + ')' : '') +
    '  avg £' + avgMoney + ' | ' + avgHives + ' hives | ' + avgKg + 'kg');
  return { over: over / n, y1: y1 / n, mastered: mastered.length / n, medYear: medYear, avgMoney: avgMoney };
}

// ---------------- main ----------------
var traceIdx = process.argv.indexOf('--trace');
if (traceIdx >= 0) {
  var seed = parseInt(process.argv[traceIdx + 1] || '7', 10);
  var r = runGame(sensible, seed, 12, true);
  console.log('\nRESULT', JSON.stringify(r));
  process.exit(0);
}

var N = 400;
var res = {};
[naive, sensible, randomBot].forEach(function (p) {
  var rs = [];
  for (var i = 0; i < N; i++) rs.push(runGame(p, 1000 + i, 15, false));
  res[p.name] = stats(p.name, rs);
});

// ---------------- assertions ----------------
var fails = [];
function check(cond, msg) { if (!cond) fails.push(msg); }

check(res.sensible.mastered >= 0.85, 'sensible bot should reach Master ≥85% of runs (got ' + (100 * res.sensible.mastered).toFixed(0) + '%)');
check(res.sensible.medYear && res.sensible.medYear >= 4 && res.sensible.medYear <= 10,
  'sensible median Master year should be 4–10 (got ' + res.sensible.medYear + ')');
check(res.sensible.over <= 0.05, 'sensible bot should almost never game over (got ' + (100 * res.sensible.over).toFixed(0) + '%)');
check(res.naive.y1 >= 0.55, 'naive bot should usually survive year 1 (got ' + (100 * res.naive.y1).toFixed(0) + '%)');
check(res.naive.mastered <= 0.3, 'naive bot should rarely master (got ' + (100 * res.naive.mastered).toFixed(0) + '%)');
check(res.sensible.avgMoney < 60000, 'economy should not explode (sensible avg £' + res.sensible.avgMoney + ')');

if (fails.length) {
  console.log('\n✗ BALANCE FAILURES:');
  fails.forEach(function (f) { console.log('  - ' + f); });
  process.exit(1);
} else {
  console.log('\n✓ all balance assertions passed (' + N * 3 + ' games, no crashes, no NaN)');
}

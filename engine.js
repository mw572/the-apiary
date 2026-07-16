/* The Apiary — game engine. Pure logic, no DOM.
   Loads in the browser (window.Apiary) and in Node (module.exports) for QA sims. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Apiary = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- calendar ----------
  var TURNS = ['March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'Winter'];
  var T = { MAR: 0, APR: 1, MAY: 2, JUN: 3, JUL: 4, AUG: 5, SEP: 6, OCT: 7, WINTER: 8 };

  // kg gathered per month by a strength-100 colony in average weather
  var BASE_FLOW = [0.5, 6, 9, 3, 9, 5, 2, 0, 0];

  var FLOW_LABEL = [
    'First flights. Willow and crocus pollen coming in.',
    'The oilseed rape is turning the fields yellow. The spring flow is on.',
    'Peak spring flow. Hawthorn and OSR everywhere.',
    'The June gap. Not much flowering between the flows.',
    'The main flow. Bramble, clover and lime.',
    'The flow tails off. Last of the summer nectar.',
    'Ivy trickle. The bees are winding down.',
    'Nothing to gather. Time to get them ready for winter.',
    'The apiary sleeps. Cluster season.'
  ];

  var WEATHER = [
    { id: 'fine',  label: 'Fine',   icon: 'sun',   mult: 1.15 },
    { id: 'mixed', label: 'Mixed',  icon: 'cloud', mult: 0.9 },
    { id: 'wet',   label: 'Wet',    icon: 'rain',  mult: 0.55 }
  ];
  // weather odds [fine, mixed, wet] per turn
  var WEATHER_ODDS = [
    [0.25, 0.5, 0.25], [0.35, 0.45, 0.2], [0.4, 0.45, 0.15],
    [0.35, 0.45, 0.2], [0.45, 0.4, 0.15], [0.4, 0.45, 0.15],
    [0.3, 0.45, 0.25], [0.25, 0.45, 0.3], [0.33, 0.34, 0.33]
  ];

  // ---------- economy ----------
  var PRICES = {
    nuc: 180,          // colony of bees, needs an empty hive kit
    kit: 140,          // empty hive kit (box, frames, stand)
    superAdd: 40,      // per-hive, one-off
    treatPerHive: 12,  // autumn varroa treatment
    feedPerHive: 10,   // winter feed, per hive
    requeen: 45,
    waspTraps: 8,
    showEntry: 10,
    wholesalePerKg: 5,
    setWholesalePerKg: 3, // crystallised spring honey
    stallBasePerKg: 11,
    stallChristmasPerKg: 14,
    stallCapKg: 12     // per turn
  };

  var UPGRADES = {
    stall:     { name: 'Market stall',    cost: 140, desc: 'Sell up to 12kg a month at £11–14/kg instead of £5 wholesale.' },
    extractor: { name: 'Honey extractor', cost: 220, desc: 'Spin the crop out properly. +15% honey from every hive.' },
    queens:    { name: 'Better queens',   cost: 160, desc: 'Calmer, stronger stock. Hives grow past 100 strength and swarm less.' },
    forage:    { name: 'Forage planting', cost: 260, desc: 'Plant the field margins. +15% honey from every hive.' },
    bait:      { name: 'Bait hive',       cost: 40,  desc: 'An empty box in a tree. Passing swarms may move in — free bees.' },
    wax:       { name: 'Wax press',       cost: 180, desc: 'Candles from the cappings. +10% cash on every harvest.' }
  };

  var MAX_HIVES = 12;
  var RUNNING_COST_PER_HIVE = 18; // charged each March: paint, fuel, association, wear

  var RANKS = [
    { kg: 0,   name: 'Apprentice' },
    { kg: 25,  name: 'Beekeeper' },
    { kg: 75,  name: 'Improver' },
    { kg: 200, name: 'Sideliner' },
    { kg: 400, name: 'Bee Farmer' },
    { kg: 650, name: 'Master Apiarist' }
  ];

  var HIVE_NAMES = ['Rose', 'Bramble', 'Clover', 'Ivy', 'Hawthorn', 'Willow', 'Poppy', 'Thistle',
    'Foxglove', 'Meadow', 'Orchard', 'Heather', 'Gorse', 'Elder', 'Linden', 'Campion'];

  // ---------- rng (mulberry32, seed lives in state so saves stay deterministic) ----------
  function rng(state) {
    state.rngState = (state.rngState + 0x6D2B79F5) | 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(state, arr) { return arr[Math.floor(rng(state) * arr.length)]; }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function round1(v) { return Math.round(v * 10) / 10; }

  // ---------- state ----------
  function newGame(seed) {
    var s = {
      v: 1,
      seed: seed == null ? Math.floor(Math.random() * 1e9) : seed,
      rngState: 0,
      year: 1,
      turn: T.MAR,
      money: 600,
      lots: [],            // { kg, type: 'spring'|'summer', set: false, age: 0 }
      lifetimeKg: 0,
      lifetimeEarned: 0,
      mites: 12,           // apiary-wide, 0..100
      treatedThisYear: false,
      fedThisWinter: false,
      spareKits: 0,
      nextHiveId: 1,
      hives: [],
      upgrades: { stall: false, extractor: false, queens: false, forage: false, bait: false, wax: false },
      contract: null,      // { kgPerTurn, perKg, missed }
      contractOffered: false,
      showWonYear: 0,      // honey show win: permanent +£1 stall price
      weather: WEATHER[1],
      rankIdx: 0,
      won: false,
      gameOver: false,
      turnCount: 0,
      log: []
    };
    s.rngState = s.seed | 0;
    addHive(s, 50, 0);
    return s;
  }

  function addHive(s, strength, queenYears) {
    var h = {
      id: s.nextHiveId++,
      name: HIVE_NAMES[(s.nextHiveId - 2) % HIVE_NAMES.length],
      strength: strength,
      supered: false,
      queenYears: queenYears || 0,
      oldQueen: false
    };
    s.hives.push(h);
    return h;
  }

  function strengthCap(s) { return s.upgrades.queens ? 110 : 100; }

  function rankFor(kg) {
    var idx = 0;
    for (var i = 0; i < RANKS.length; i++) if (kg >= RANKS[i].kg) idx = i;
    return idx;
  }

  function honeyKg(s) {
    var t = 0;
    for (var i = 0; i < s.lots.length; i++) t += s.lots[i].kg;
    return round1(t);
  }

  function apiaryValue(s) {
    return Math.round(s.money + honeyKg(s) * 5 + s.hives.length * 300 + s.spareKits * 100);
  }

  // ---------- turn advance ----------
  // Returns { report: [lines], events: [event objects] }. UI must resolve events before next advance.
  function advance(s) {
    if (s.gameOver) return { report: ['The apiary is gone.'], events: [] };
    var report = [];
    var events = [];
    s.turnCount++;

    // move calendar
    s.turn++;
    if (s.turn > T.WINTER) { s.turn = T.MAR; s.year++; }
    var t = s.turn;

    // weather roll
    var odds = WEATHER_ODDS[t];
    var r = rng(s), w = r < odds[0] ? 0 : r < odds[0] + odds[1] ? 1 : 2;
    s.weather = WEATHER[w];

    if (t === T.MAR) {
      // winter resolution happens on entering March
      resolveWinter(s, report, events);
      // annual running costs: kit wear, fuel, association subs
      if (s.turnCount > 1 && s.hives.length) {
        var costs = Math.min(s.money, RUNNING_COST_PER_HIVE * s.hives.length);
        if (costs > 0) {
          s.money = Math.round(s.money - costs);
          report.push('Spring running costs — paint, fuel, subs: £' + Math.round(costs) + '.');
        }
      }
    }

    // age honey lots; spring honey sets after sitting 2 turns
    for (var i = 0; i < s.lots.length; i++) {
      var lot = s.lots[i];
      lot.age++;
      if (lot.type === 'spring' && !lot.set && lot.age >= 2) {
        lot.set = true;
        report.push('Your spring crop has set solid in the buckets. Wholesale only now, at half price.');
      }
    }

    // forage: gather honey
    var gathered = 0;
    if (BASE_FLOW[t] > 0 && s.hives.length) {
      var mult = s.weather.mult;
      if (s.upgrades.extractor) mult *= 1.15;
      if (s.upgrades.forage) mult *= 1.15;
      if (s.mites >= 60) mult *= 0.85;
      for (var j = 0; j < s.hives.length; j++) {
        var h = s.hives[j];
        var kg = BASE_FLOW[t] * (h.strength / 100) * mult;
        if (h.supered) kg *= 1.25;
        if (h.oldQueen) kg *= 0.7;
        gathered += kg;
      }
      gathered = round1(gathered);
      if (gathered > 0) {
        s.lots.push({ kg: gathered, type: t <= T.MAY ? 'spring' : 'summer', set: false, age: 0 });
        s.lifetimeKg = round1(s.lifetimeKg + gathered);
        report.push('The bees brought in ' + gathered + 'kg of honey.');
      }
    }

    // colony strength drift
    for (var k = 0; k < s.hives.length; k++) {
      var hv = s.hives[k];
      var grow = 0;
      if (t >= T.MAR && t <= T.AUG) grow = 12 * s.weather.mult;
      else if (t === T.SEP || t === T.OCT) grow = -5;
      if (s.mites >= 60) grow -= 6;
      if (hv.oldQueen) grow = Math.min(grow, 2);
      hv.strength = clamp(Math.round(hv.strength + grow), 5, strengthCap(s));
    }

    // mites drift
    if (t >= T.MAY && t <= T.SEP) s.mites = clamp(s.mites + 9, 0, 100);
    else if (t === T.MAR || t === T.APR || t === T.OCT) s.mites = clamp(s.mites + 4, 0, 100);
    if (t === T.MAR) s.treatedThisYear = false;

    // queen aging happens over winter (in resolveWinter)

    // contract auto-fulfilment
    if (s.contract && t !== T.WINTER) {
      var need = s.contract.kgPerTurn;
      if (honeyKg(s) >= need) {
        removeHoney(s, need, true);
        var pay = Math.round(need * s.contract.perKg);
        s.money += pay; s.lifetimeEarned += pay;
        report.push('Café contract: ' + need + 'kg delivered, £' + pay + ' in.');
      } else {
        s.contract.missed++;
        report.push('You could not fill the café order this month. (' + s.contract.missed + '/2 misses)');
        if (s.contract.missed >= 2) {
          s.contract = null;
          report.push('The café has cancelled the contract.');
        }
      }
    }

    // scheduled + random events
    makeEvents(s, events, report);

    // rank check
    var newRank = rankFor(s.lifetimeKg);
    if (newRank > s.rankIdx) {
      s.rankIdx = newRank;
      events.push({
        id: 'rank', kind: 'rank', title: RANKS[newRank].name,
        text: 'Your lifetime crop stands at ' + Math.round(s.lifetimeKg) + 'kg. The association now calls you ' + RANKS[newRank].name + '.',
        choices: [{ label: 'Carry on', act: 'dismiss' }]
      });
      if (RANKS[newRank].name === 'Master Apiarist' && !s.won) {
        s.won = true;
        events.push({
          id: 'win', kind: 'win', title: 'Master Apiarist',
          text: 'From one small colony to ' + s.hives.length + (s.hives.length === 1 ? ' hive' : ' hives') + ' and ' + Math.round(s.lifetimeKg) + 'kg of honey. The craft is yours. The apiary carries on for as long as you want to keep it.',
          choices: [{ label: 'Keep beekeeping', act: 'dismiss' }]
        });
      }
    }

    // game over check
    checkGameOver(s, events);

    return { report: report, events: events };
  }

  function resolveWinter(s, report, events) {
    if (s.turnCount <= 1) return; // first March of a new game
    var lost = [];
    for (var i = s.hives.length - 1; i >= 0; i--) {
      var h = s.hives[i];
      var survive = 0.95;
      if (!s.fedThisWinter) survive -= 0.22;
      if (s.mites > 50) survive -= (s.mites - 50) / 100; // up to -0.5
      if (h.strength < 40) survive -= 0.15;
      survive = clamp(survive, 0.2, 0.98);
      if (rng(s) > survive) {
        lost.push(h.name);
        s.hives.splice(i, 1);
        s.spareKits++; // the kit survives
      } else {
        h.strength = clamp(Math.round(h.strength * 0.75), 20, 100);
        h.queenYears++;
        if (h.queenYears >= 3 && !h.oldQueen && rng(s) < 0.6) h.oldQueen = true;
      }
    }
    s.mites = clamp(Math.round(s.mites * 0.5), 5, 100); // broodless winter knocks mites back
    if (lost.length) {
      events.push({
        id: 'winterloss', kind: 'bad', title: 'Winter losses',
        text: 'You lift the roofs in March and find ' + (lost.length === 1 ? lost[0] + ' dead' : lost.join(' and ') + ' dead') +
          '. ' + (s.fedThisWinter ? '' : 'They went in light on stores. ') + (s.mites > 50 ? 'The mite load did the rest. ' : '') +
          'The kit is cleaned and stacked — an empty hive, ready for new bees.',
        choices: [{ label: 'A hard lesson', act: 'dismiss' }]
      });
    } else if (s.hives.length) {
      report.push('Every colony came through the winter. They are flying.');
    }
    // old queen notices
    for (var q = 0; q < s.hives.length; q++) {
      if (s.hives[q].oldQueen) {
        events.push(requeenEvent(s.hives[q]));
        break; // one nag per spring
      }
    }
    s.fedThisWinter = false;
  }

  function requeenEvent(h) {
    return {
      id: 'requeen:' + h.id, kind: 'choice', title: 'Failing queen — ' + h.name,
      text: h.name + '’s queen is ' + h.queenYears + ' years old and her laying is patchy. The colony is drifting. A young mated queen costs £' + PRICES.requeen + '.',
      choices: [
        { label: 'Requeen — £' + PRICES.requeen, act: 'requeen', hiveId: h.id, cost: PRICES.requeen },
        { label: 'Let her fade', act: 'dismiss' }
      ]
    };
  }

  function makeEvents(s, events, report) {
    var t = s.turn;

    // --- swarm season ---
    if (t >= T.MAY && t <= T.JUL) {
      for (var i = 0; i < s.hives.length; i++) {
        var h = s.hives[i];
        var chance = 0.30;
        if (h.supered) chance = 0.12;
        if (s.upgrades.queens) chance -= 0.08;
        if (h.strength < 75) chance = 0;
        if (chance > 0 && rng(s) < chance) {
          var choices = [];
          if (s.hives.length >= MAX_HIVES) {
            // no room to split — only manage or risk it
          } else if (s.spareKits > 0) {
            choices.push({ label: 'Split her — free, uses a spare hive', act: 'split', hiveId: h.id });
          } else {
            choices.push({ label: 'Split her (no spare hive — buy kit £' + PRICES.kit + ')', act: 'splitBuy', hiveId: h.id, cost: PRICES.kit });
          }
          if (!h.supered) choices.push({ label: 'Add a super — £' + PRICES.superAdd, act: 'super', hiveId: h.id, cost: PRICES.superAdd });
          choices.push({ label: 'Risk it', act: 'swarmRisk', hiveId: h.id });
          events.push({
            id: 'swarm:' + h.id + ':' + s.turnCount, kind: 'urgent', title: h.name + ' wants to swarm',
            text: h.name + ' is boiling over — queen cells on the bottom bars. Act now or half the bees leave with the old queen.',
            choices: choices
          });
          break; // one swarm drama per turn is plenty
        }
      }
      // bait hive catch
      if (s.upgrades.bait && s.hives.length < MAX_HIVES && rng(s) < 0.25) {
        if (s.spareKits > 0) {
          events.push({
            id: 'bait:' + s.turnCount, kind: 'good', title: 'The bait hive is humming',
            text: 'A passing swarm has moved into your bait box. Free bees — hive them into a spare kit?',
            choices: [
              { label: 'Hive them — free colony', act: 'hiveSwarm' },
              { label: 'Let them go', act: 'dismiss' }
            ]
          });
        } else {
          events.push({
            id: 'bait:' + s.turnCount, kind: 'good', title: 'The bait hive is humming',
            text: 'A swarm has moved into your bait box, but you have no spare hive to put them in. Buy a kit now or they will abscond.',
            choices: [
              { label: 'Buy kit & hive them — £' + PRICES.kit, act: 'hiveSwarmBuy', cost: PRICES.kit },
              { label: 'Let them go', act: 'dismiss' }
            ]
          });
        }
      }
    }

    // --- autumn management windows ---
    if (t === T.SEP && !s.treatedThisYear && s.hives.length) {
      var cost = PRICES.treatPerHive * s.hives.length;
      events.push({
        id: 'treat:' + s.year, kind: 'choice', title: 'Varroa treatment window',
        text: 'Mite load is at ' + s.mites + '%. Treat now, after the harvest, and the winter bees are reared clean. £' + PRICES.treatPerHive + ' a hive (£' + cost + ').',
        choices: [
          { label: 'Treat the apiary — £' + cost, act: 'treat', cost: cost },
          { label: 'They look fine to me', act: 'dismiss' }
        ]
      });
    }
    if (t === T.OCT && s.hives.length) {
      var fcost = PRICES.feedPerHive * s.hives.length;
      events.push({
        id: 'feed:' + s.year, kind: 'choice', title: 'Winter feed',
        text: 'The hives feel light. A feed of heavy syrup now sees them through to spring. £' + PRICES.feedPerHive + ' a hive (£' + fcost + ').',
        choices: [
          { label: 'Feed them up — £' + fcost, act: 'feed', cost: fcost },
          { label: 'They have enough', act: 'dismiss' }
        ]
      });
    }

    // --- contract offer ---
    if (!s.contract && !s.contractOffered && s.rankIdx >= 2 && t >= T.APR && t <= T.AUG) {
      s.contractOffered = true;
      events.push({
        id: 'contract:' + s.year, kind: 'choice', title: 'The village café calls',
        text: 'The café wants local honey on every table: 6kg a month at £9/kg, paid on delivery. Miss two orders and the deal is off.',
        choices: [
          { label: 'Shake on it', act: 'contract' },
          { label: 'Not this year', act: 'dismissContract' }
        ]
      });
    }

    // --- honey show ---
    if (t === T.AUG && honeyKg(s) >= 5 && rng(s) < 0.7) {
      events.push({
        id: 'show:' + s.year, kind: 'choice', title: 'The county honey show',
        text: 'Entries close this week. £' + PRICES.showEntry + ' to enter a jar. A first prize does wonders for your stall prices.',
        choices: [
          { label: 'Enter a jar — £' + PRICES.showEntry, act: 'show', cost: PRICES.showEntry },
          { label: 'Skip it', act: 'dismiss' }
        ]
      });
    }

    // --- wasps ---
    if (t === T.SEP && s.hives.length && rng(s) < 0.4) {
      var weakest = s.hives[0];
      for (var wI = 1; wI < s.hives.length; wI++) if (s.hives[wI].strength < weakest.strength) weakest = s.hives[wI];
      events.push({
        id: 'wasps:' + s.year, kind: 'choice', title: 'Wasps at ' + weakest.name,
        text: 'Wasps are working the entrance of ' + weakest.name + ', your weakest colony. Traps and a reduced entrance would see them off.',
        choices: [
          { label: 'Set traps — £' + PRICES.waspTraps, act: 'wasps', cost: PRICES.waspTraps },
          { label: 'Bees can fight', act: 'waspsRisk', hiveId: weakest.id }
        ]
      });
    }

    // mite warning (no choice, just a flag in the report)
    if (s.mites >= 60 && t !== T.WINTER) {
      report.push('Mite load ' + s.mites + '% — the colonies are suffering for it.');
    }
  }

  function checkGameOver(s, events) {
    if (s.hives.length > 0 || s.gameOver) return;
    var cheapest = s.spareKits > 0 ? PRICES.nuc : PRICES.nuc + PRICES.kit;
    var worth = s.money + honeyKg(s) * PRICES.wholesalePerKg;
    if (worth < cheapest) {
      s.gameOver = true;
      events.push({
        id: 'over', kind: 'over', title: 'The apiary falls silent',
        text: 'No bees, and not enough left to buy more. Year ' + s.year + ', ' + Math.round(s.lifetimeKg) + 'kg of honey lifetime. Every beekeeper loses an apiary once. Start again — you know things now.',
        choices: [{ label: 'Start over', act: 'restart' }]
      });
    }
  }

  // ---------- event resolution ----------
  function resolve(s, ev, choiceIdx) {
    var c = ev.choices[choiceIdx];
    if (!c) return { ok: false, msg: 'No such choice.' };
    if (c.cost && s.money < c.cost) return { ok: false, msg: 'Not enough money.' };
    if (c.cost) s.money -= c.cost;
    var h = c.hiveId ? findHive(s, c.hiveId) : null;
    var msg = '';

    switch (c.act) {
      case 'dismiss': msg = ''; break;
      case 'dismissContract': msg = ''; break; // stays declined for the year; re-offered next year via contractOffered reset
      case 'restart': msg = 'restart'; break;
      case 'requeen':
        if (h) { h.queenYears = 0; h.oldQueen = false; msg = h.name + ' has a young queen. The colony will pick right up.'; }
        break;
      case 'split':
      case 'splitBuy':
        if (c.act === 'split') s.spareKits--;
        if (h) {
          h.strength = clamp(h.strength - 30, 20, 110);
          var nh = addHive(s, 45, 0);
          msg = 'You split ' + h.name + '. The new colony — ' + nh.name + ' — is settling in. Two hives where there was one.';
        }
        break;
      case 'super':
        if (h) { h.supered = true; msg = 'Super on ' + h.name + '. Room to work, and +25% honey from her now on.'; }
        break;
      case 'swarmRisk':
        if (h) {
          if (rng(s) < 0.55) {
            h.strength = clamp(h.strength - 40, 10, 110);
            if (s.upgrades.bait && s.spareKits > 0 && s.hives.length < MAX_HIVES && rng(s) < 0.5) {
              s.spareKits--;
              var caught = addHive(s, 40, 0);
              msg = h.name + ' swarmed — but the swarm went straight into your bait hive. Rehived as ' + caught.name + '. Luck of the devil.';
            } else {
              msg = 'The swarm left. ' + h.name + ' is half the colony she was.';
            }
          } else {
            msg = 'The cells came to nothing. ' + h.name + ' held together — this time.';
          }
        }
        break;
      case 'hiveSwarm':
        s.spareKits--;
        var b1 = addHive(s, 40, 0);
        msg = 'Hived. ' + b1.name + ' joins the apiary — a free colony.';
        break;
      case 'hiveSwarmBuy':
        var b2 = addHive(s, 40, 0);
        msg = 'Hived into the new kit. ' + b2.name + ' joins the apiary.';
        break;
      case 'treat':
        s.mites = 8; s.treatedThisYear = true;
        msg = 'Strips in every brood box. The mite drop is ugly — which means it is working.';
        break;
      case 'feed':
        s.fedThisWinter = true;
        msg = 'Feeders on, syrup down. The hives are heavy going into winter.';
        break;
      case 'contract':
        s.contract = { kgPerTurn: 6, perKg: 9, missed: 0 };
        msg = 'Deal. 6kg to the café every month, £54 on delivery. Keep the buckets full.';
        break;
      case 'show':
        if (rng(s) < 0.4) {
          s.showWonYear = s.year; s.money += 60; s.lifetimeEarned += 60;
          msg = 'First prize! £60 and a card on the stall. Your honey sells for £1/kg more from now on.';
        } else {
          msg = 'Highly commended. No rosette, but the judge liked the colour.';
        }
        break;
      case 'wasps':
        msg = 'Traps out, entrance down to a finger-width. The wasps give up.';
        break;
      case 'waspsRisk':
        if (h && rng(s) < 0.5) {
          h.strength = clamp(h.strength - 15, 5, 110);
          msg = 'The wasps got in. ' + h.name + ' lost brood and stores before they were done.';
        } else {
          msg = (h ? h.name : 'The colony') + ' fought them off at the door.';
        }
        break;
      default:
        msg = '';
    }
    checkGameOver(s, []); // may flip after a costly choice
    return { ok: true, msg: msg };
  }

  function findHive(s, id) {
    for (var i = 0; i < s.hives.length; i++) if (s.hives[i].id === id) return s.hives[i];
    return null;
  }

  // ---------- selling ----------
  function stallPricePerKg(s) {
    var p = s.turn === T.WINTER ? PRICES.stallChristmasPerKg : PRICES.stallBasePerKg;
    if (s.showWonYear) p += 1;
    return p;
  }

  // sell up to kg. channel: 'wholesale' | 'stall'. Returns £ earned.
  function sell(s, channel, kg) {
    var avail = honeyKg(s);
    kg = Math.min(kg, avail);
    if (kg <= 0) return { ok: false, earned: 0, msg: 'Nothing in the buckets.' };
    var earned = 0;
    if (channel === 'stall') {
      if (!s.upgrades.stall) return { ok: false, earned: 0, msg: 'No stall yet.' };
      var cap = PRICES.stallCapKg - (s.stallSoldThisTurn || 0);
      if (cap <= 0) return { ok: false, earned: 0, msg: 'The stall has sold out for this month.' };
      kg = Math.min(kg, cap);
      // stall shoppers won't take set honey
      var liquid = 0;
      for (var i = 0; i < s.lots.length; i++) if (!s.lots[i].set) liquid += s.lots[i].kg;
      kg = Math.min(kg, round1(liquid));
      if (kg <= 0) return { ok: false, earned: 0, msg: 'Only set honey left — wholesale will still take it.' };
      earned = Math.round(kg * stallPricePerKg(s));
      s.stallSoldThisTurn = round1((s.stallSoldThisTurn || 0) + kg);
      removeHoney(s, kg, true); // liquid first
    } else {
      // wholesale: set honey at half price
      var plan = takeHoney(s, kg);
      earned = Math.round(plan.liquid * PRICES.wholesalePerKg + plan.set * PRICES.setWholesalePerKg);
    }
    s.money += earned; s.lifetimeEarned += earned;
    return { ok: true, earned: earned, kg: kg, msg: 'Sold ' + round1(kg) + 'kg for £' + earned + '.' };
  }

  // remove kg of honey, liquid lots first if liquidFirst
  function removeHoney(s, kg, liquidFirst) {
    var order = s.lots.slice().sort(function (a, b) {
      if (liquidFirst) return (a.set === b.set) ? b.age - a.age : (a.set ? 1 : -1);
      return b.age - a.age;
    });
    var left = kg;
    for (var i = 0; i < order.length && left > 0.01; i++) {
      var take = Math.min(order[i].kg, left);
      order[i].kg = round1(order[i].kg - take);
      left -= take;
    }
    s.lots = s.lots.filter(function (l) { return l.kg > 0.05; });
  }

  // remove kg preferring set lots first (dump the bad stock at wholesale), report split
  function takeHoney(s, kg) {
    var setSold = 0, liqSold = 0, left = kg;
    var order = s.lots.slice().sort(function (a, b) { return (a.set === b.set) ? b.age - a.age : (a.set ? -1 : 1); });
    for (var i = 0; i < order.length && left > 0.01; i++) {
      var take = Math.min(order[i].kg, left);
      order[i].kg = round1(order[i].kg - take);
      if (order[i].set) setSold += take; else liqSold += take;
      left -= take;
    }
    s.lots = s.lots.filter(function (l) { return l.kg > 0.05; });
    return { set: round1(setSold), liquid: round1(liqSold) };
  }

  // ---------- shop ----------
  function buy(s, what, hiveId) {
    switch (what) {
      case 'nuc': {
        if (s.hives.length >= MAX_HIVES) return { ok: false, msg: 'The apiary is full — ' + MAX_HIVES + ' hives is all the site can carry.' };
        if (s.spareKits < 1) return { ok: false, msg: 'You need an empty hive first (buy a kit).' };
        if (s.money < PRICES.nuc) return { ok: false, msg: 'Not enough money.' };
        if (s.turn === T.WINTER || s.turn >= T.SEP) return { ok: false, msg: 'No one sells bees this late in the year. Spring and summer only.' };
        s.money -= PRICES.nuc; s.spareKits--;
        var h = addHive(s, 40, 0);
        return { ok: true, msg: h.name + ' arrives — a nucleus colony, small but laying well.' };
      }
      case 'kit': {
        if (s.money < PRICES.kit) return { ok: false, msg: 'Not enough money.' };
        s.money -= PRICES.kit; s.spareKits++;
        return { ok: true, msg: 'A flat-pack hive, built up and painted. Ready for bees.' };
      }
      case 'super': {
        var hv = findHive(s, hiveId);
        if (!hv) return { ok: false, msg: 'No such hive.' };
        if (hv.supered) return { ok: false, msg: hv.name + ' already has a super on.' };
        if (s.money < PRICES.superAdd) return { ok: false, msg: 'Not enough money.' };
        s.money -= PRICES.superAdd; hv.supered = true;
        return { ok: true, msg: 'Super on ' + hv.name + '. +25% honey and less swarming.' };
      }
      case 'treat': {
        if (!s.hives.length) return { ok: false, msg: 'No hives to treat.' };
        var cost = PRICES.treatPerHive * s.hives.length;
        if (s.money < cost) return { ok: false, msg: 'Not enough money.' };
        s.money -= cost; s.mites = 8; s.treatedThisYear = true;
        return { ok: true, msg: 'Apiary treated. Mite load knocked right back.' };
      }
      case 'requeen': {
        var rq = findHive(s, hiveId);
        if (!rq) return { ok: false, msg: 'No such hive.' };
        if (!rq.oldQueen && rq.queenYears < 2) return { ok: false, msg: rq.name + '’s queen is young and laying well.' };
        if (s.money < PRICES.requeen) return { ok: false, msg: 'Not enough money.' };
        s.money -= PRICES.requeen; rq.queenYears = 0; rq.oldQueen = false;
        return { ok: true, msg: rq.name + ' has a young queen heading her now.' };
      }
      default: {
        var up = UPGRADES[what];
        if (!up) return { ok: false, msg: 'Unknown purchase.' };
        if (s.upgrades[what]) return { ok: false, msg: 'Already owned.' };
        if (s.money < up.cost) return { ok: false, msg: 'Not enough money.' };
        s.money -= up.cost; s.upgrades[what] = true;
        return { ok: true, msg: up.name + ' — bought.' };
      }
    }
  }

  // reset per-turn counters (UI calls at the start of each turn)
  function beginTurn(s) {
    s.stallSoldThisTurn = 0;
    if (s.turn === T.MAR) s.contractOffered = false;
  }

  return {
    TURNS: TURNS, T: T, PRICES: PRICES, UPGRADES: UPGRADES, RANKS: RANKS, MAX_HIVES: MAX_HIVES,
    FLOW_LABEL: FLOW_LABEL, BASE_FLOW: BASE_FLOW,
    newGame: newGame, advance: advance, resolve: resolve, sell: sell, buy: buy,
    beginTurn: beginTurn, honeyKg: honeyKg, stallPricePerKg: stallPricePerKg,
    rankFor: rankFor, apiaryValue: apiaryValue, strengthCap: strengthCap
  };
}));

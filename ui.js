/* The Apiary — UI layer. Talks to Apiary (engine.js), owns the DOM. */
(function () {
  'use strict';
  var A = window.Apiary;
  var SAVE_KEY = 'apiary-save-v1';

  var G = null;            // engine state
  var queue = [];          // unresolved events
  var lastReport = [];     // last turn's report lines
  var hintStep = 0;        // tutorial progress
  var lastMoney = 0, lastHoney = 0;

  var $ = function (id) { return document.getElementById(id); };
  var headerEl = $('header'), mainEl = $('main');
  var sheetEl = $('sheet'), sheetVeil = $('sheet-veil'), sheetTitle = $('sheet-title'), sheetBody = $('sheet-body');
  var modalVeil = $('modal-veil'), eventcard = $('eventcard');
  var toastEl = $('toast');

  function buzz(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms || 8); } catch (e) {} } }

  function esc(str) {
    return String(str).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  // ---------- persistence ----------
  function save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ g: G, queue: queue, lastReport: lastReport, hintStep: hintStep }));
    } catch (e) {}
  }
  function load() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      if (!d || !d.g || d.g.v !== 1) return false;
      G = d.g; queue = d.queue || []; lastReport = d.lastReport || []; hintStep = d.hintStep || 0;
      return true;
    } catch (e) { return false; }
  }
  function wipe() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }

  // ---------- toast ----------
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2400);
  }

  // ---------- header ----------
  function weatherIcon() {
    if (G.turn === A.T.WINTER) return 'i-snow';
    return { fine: 'i-sun', mixed: 'i-cloud', wet: 'i-rain' }[G.weather.id] || 'i-cloud';
  }

  function rankLine() {
    var r = A.RANKS[G.rankIdx].name;
    var next = A.RANKS[G.rankIdx + 1];
    if (!next) return r;
    return r + ' · ' + Math.round(G.lifetimeKg) + ' / ' + next.kg + 'kg';
  }

  function renderHeader() {
    var kg = A.honeyKg(G);
    headerEl.innerHTML =
      '<div class="masthead">' +
        '<div class="rank">' + esc(rankLine()) + '</div>' +
        '<div class="weather"><svg viewBox="0 0 32 32"><use href="#' + weatherIcon() + '"/></svg>' +
          esc(G.turn === A.T.WINTER ? 'Cold' : G.weather.label) + '</div>' +
        '<button class="menubtn" id="btn-menu" aria-label="Menu">☰</button>' +
      '</div>' +
      '<div class="datebar">' + esc(A.TURNS[G.turn]) + ' — Year ' + G.year + '</div>' +
      '<div class="pills">' +
        '<div class="pill" id="pill-money"><svg viewBox="0 0 32 32"><use href="#i-coin"/></svg>£' + Math.round(G.money) + '</div>' +
        '<div class="pill" id="pill-honey"><svg viewBox="0 0 32 32"><use href="#i-honey"/></svg>' + kg + '<span class="sub">kg</span></div>' +
      '</div>' +
      '<div class="mitebar-wrap">Varroa' +
        '<div class="mitebar"><i style="width:' + G.mites + '%; background:' + miteColor() + '"></i></div>' +
        '<span>' + G.mites + '%</span>' +
      '</div>';
    if (G.money !== lastMoney) bump('pill-money');
    if (kg !== lastHoney) bump('pill-honey');
    lastMoney = G.money; lastHoney = kg;
    $('btn-menu').onclick = openMenu;
  }

  function miteColor() {
    return G.mites >= 60 ? 'var(--bad)' : G.mites >= 35 ? 'var(--warn)' : 'var(--ok)';
  }

  function bump(id) {
    var el = $(id);
    if (!el) return;
    el.classList.add('bump');
    setTimeout(function () { el.classList.remove('bump'); }, 180);
  }

  // ---------- hive art ----------
  function hiveSvg(h) {
    var boxes = h.supered ? 2 : 1;
    var y = 8, parts = '';
    parts += '<polygon points="8,' + (y + 8) + ' 29,' + y + ' 50,' + (y + 8) + '" fill="#7a5418" stroke="#2a1c0a" stroke-width="1.5"/>';
    y += 8;
    if (boxes === 2) {
      parts += '<rect x="12" y="' + y + '" width="34" height="11" fill="#e6d8b4" stroke="#2a1c0a" stroke-width="1.5"/>';
      y += 11;
    }
    parts += '<rect x="10" y="' + y + '" width="38" height="17" fill="#d9c89a" stroke="#2a1c0a" stroke-width="1.5"/>';
    parts += '<rect x="24" y="' + (y + 12) + '" width="10" height="3" rx="1.5" fill="#2a1c0a"/>';
    y += 17;
    parts += '<rect x="14" y="' + y + '" width="30" height="4" fill="#8a7855" stroke="#2a1c0a" stroke-width="1.2"/>';
    parts += '<path d="M17 ' + (y + 4) + ' l-3 6 M41 ' + (y + 4) + ' l3 6" stroke="#2a1c0a" stroke-width="2"/>';
    return '<svg class="hive" viewBox="0 0 58 64">' + parts + '</svg>';
  }

  function strengthColor(v) {
    return v >= 65 ? 'var(--ok)' : v >= 35 ? 'var(--warn)' : 'var(--bad)';
  }

  // ---------- main area ----------
  function renderMain() {
    var html = '';
    html += '<div class="flavour">' + esc(A.FLOW_LABEL[G.turn]) + '</div>';

    var hint = hintText();
    if (hint) html += '<div class="hint">' + hint + '</div>';

    if (lastReport.length) {
      html += '<div class="notebook">';
      lastReport.forEach(function (l) {
        var warn = /set solid|Mite load|could not fill|cancelled/.test(l);
        html += '<div class="' + (warn ? 'warnline' : '') + '">' + esc(l) + '</div>';
      });
      html += '</div>';
    }

    html += '<div class="grid">';
    G.hives.forEach(function (h) {
      var badge = h.oldQueen ? '<div class="badge">old queen</div>' : '';
      html += '<div class="hivecard" data-hive="' + h.id + '">' + badge + hiveSvg(h) +
        '<div class="hname">' + esc(h.name) + '</div>' +
        '<div class="sbar"><i style="width:' + Math.min(100, h.strength) + '%; background:' + strengthColor(h.strength) + '"></i></div>' +
        '</div>';
    });
    for (var i = 0; i < G.spareKits; i++) {
      html += '<div class="hivecard ghost" data-ghost="1">' +
        '<svg class="hive" viewBox="0 0 58 64" opacity="0.55"><polygon points="8,16 29,8 50,16" fill="none" stroke="#8a7855" stroke-width="1.5"/><rect x="10" y="16" width="38" height="17" fill="none" stroke="#8a7855" stroke-width="1.5" stroke-dasharray="4 3"/><rect x="14" y="33" width="30" height="4" fill="none" stroke="#8a7855" stroke-width="1.2"/></svg>' +
        '<div class="hname">empty hive</div>' +
        '<div class="sbar"></div></div>';
    }
    html += '</div>';

    // ledger + meadow
    var next = A.RANKS[G.rankIdx + 1];
    html += '<div class="ledger">Lifetime crop ' + Math.round(G.lifetimeKg) + 'kg · worth £' + A.apiaryValue(G) +
      (next ? '<br>' + esc(next.name) + ' at ' + next.kg + 'kg' : '<br>Master Apiarist') + '</div>';
    html += '<div class="meadow"><svg viewBox="0 0 340 46">' +
      '<path d="M0 40 h340" stroke="#8a7855" stroke-width="1.2"/>' +
      '<g stroke="#5a6a3a" stroke-width="1.6" fill="none">' +
        '<path d="M28 40 q-2 -8 -6 -11 M28 40 q1 -9 5 -13 M28 40 q-4 -5 -9 -6"/>' +
        '<path d="M96 40 q-2 -7 -5 -9 M96 40 q2 -8 5 -11"/>' +
        '<path d="M175 40 q-2 -8 -6 -11 M175 40 q1 -9 5 -13"/>' +
        '<path d="M248 40 q-2 -7 -5 -9 M248 40 q2 -8 5 -11 M248 40 q-4 -5 -8 -6"/>' +
        '<path d="M316 40 q-2 -8 -6 -11 M316 40 q1 -9 4 -12"/>' +
      '</g>' +
      '<g>' +
        '<circle cx="60" cy="24" r="4.5" fill="#b03f24" opacity="0.8"/><circle cx="60" cy="24" r="1.8" fill="#f0d99a"/><path d="M60 28 v12" stroke="#5a6a3a" stroke-width="1.4"/>' +
        '<circle cx="214" cy="20" r="4.5" fill="#c9a227" opacity="0.85"/><circle cx="214" cy="20" r="1.8" fill="#7a5418"/><path d="M214 24 v16" stroke="#5a6a3a" stroke-width="1.4"/>' +
        '<circle cx="290" cy="26" r="4" fill="#fffdf5" opacity="0.9" stroke="#8a7855" stroke-width="0.8"/><circle cx="290" cy="26" r="1.6" fill="#c9a227"/><path d="M290 30 v10" stroke="#5a6a3a" stroke-width="1.4"/>' +
      '</g>' +
      '<g transform="translate(134 12)"><ellipse cx="0" cy="0" rx="3" ry="2.2" fill="#c9a227" stroke="#2a1c0a" stroke-width="0.7"/><path d="M-1.4 -1.8 a2 1.4 0 1 1 0.2 -0.1 M1 -2 a2 1.4 0 1 1 0.2 -0.1" fill="#fffdf5" opacity="0.85"/><path d="M-1.2 -1.4 v2.8 M0.6 -1.6 v3" stroke="#2a1c0a" stroke-width="0.6"/></g>' +
      '</svg></div>';
    mainEl.innerHTML = html;

    mainEl.querySelectorAll('.hivecard[data-hive]').forEach(function (el) {
      el.onclick = function () { buzz(); openHiveSheet(parseInt(el.getAttribute('data-hive'), 10)); };
    });
    mainEl.querySelectorAll('.hivecard[data-ghost]').forEach(function (el) {
      el.onclick = function () { buzz(); openShop(); toast('An empty hive — buy a nucleus of bees in the shop.'); };
    });
  }

  function hintText() {
    if (hintStep === 0) return 'This is your apiary — one colony, £600, early spring. Tap <b>NEXT</b> to let a month pass.';
    if (hintStep === 1) return 'The bees are gathering. Honey piles up in the store — sell it at the <b>MARKET</b>.';
    if (hintStep === 2) return 'The <b>SHOP</b> has upgrades and more bees. Watch the varroa bar — treat before autumn, feed before winter.';
    return null;
  }

  function renderNextBtn() {
    var nt = G.turn + 1 > A.T.WINTER ? A.T.MAR : G.turn + 1;
    var btn = $('btn-next');
    if (G.gameOver) {
      btn.innerHTML = '<span class="nx">The end</span>';
    } else {
      btn.innerHTML = '<span class="nx">Next ▸</span><span class="nm">' + esc(A.TURNS[nt]) + '</span>';
    }
    btn.disabled = G.gameOver && queue.length === 0;
  }

  function render() {
    renderHeader();
    renderMain();
    renderNextBtn();
  }

  // ---------- turn flow ----------
  function nextTurn() {
    if (queue.length) { showEvent(); return; }
    if (G.gameOver) return;
    buzz(12);
    A.beginTurn(G);
    var out = A.advance(G);
    lastReport = out.report;
    queue = out.events.slice();
    if (hintStep < 3) hintStep++;
    render();
    save();
    if (queue.length) showEvent();
  }

  // ---------- events ----------
  function showEvent() {
    var ev = queue[0];
    if (!ev) { closeModal(); return; }
    var kindLabel = { urgent: 'Urgent', good: 'Good news', rank: 'The association', win: 'The craft', over: 'The end', choice: 'Decision', bad: 'March inspection' }[ev.kind] || 'Decision';
    var medal = (ev.kind === 'rank' || ev.kind === 'win') ? '<div class="medal"><svg viewBox="0 0 32 32"><use href="#i-medal"/></svg></div>' : '';
    var html = '<div class="ekind">' + esc(kindLabel) + '</div>' + medal +
      '<h3>' + esc(ev.title) + '</h3><p>' + esc(ev.text) + '</p><div class="choices">';
    ev.choices.forEach(function (c, i) {
      var cls = (i === ev.choices.length - 1 && ev.choices.length > 1) ? ' class="secondary"' : '';
      html += '<button' + cls + ' data-i="' + i + '">' + esc(c.label) + '</button>';
    });
    html += '</div>';
    eventcard.innerHTML = html;
    eventcard.className = 'eventcard k-' + (ev.kind || 'choice');
    eventcard.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { chooseEvent(parseInt(b.getAttribute('data-i'), 10)); };
    });
    modalVeil.classList.add('open');
    renderNextBtn();
  }

  function chooseEvent(i) {
    var ev = queue[0];
    if (ev.choices[i] && ev.choices[i].act === 'menuRestart') {
      queue[0] = {
        id: 'confirm', kind: 'urgent', title: 'Burn it down?',
        text: 'This wipes the save and starts from one colony again. No way back.',
        choices: [
          { label: 'Keep my apiary', act: 'dismiss' },
          { label: 'Start over', act: 'restart' }
        ]
      };
      showEvent();
      return;
    }
    var res = A.resolve(G, ev, i);
    if (!res.ok) { toast(res.msg); return; }
    buzz();
    queue.shift();
    if (res.msg === 'restart') {
      wipe();
      startNew();
      closeModal();
      return;
    }
    if (res.msg) toast(res.msg);
    render();
    save();
    if (queue.length) showEvent();
    else closeModal();
  }

  function closeModal() { modalVeil.classList.remove('open'); renderNextBtn(); }

  // ---------- sheets ----------
  function openSheet(title) {
    sheetTitle.textContent = title;
    sheetEl.classList.add('open');
    sheetVeil.classList.add('open');
  }
  function closeSheet() {
    sheetEl.classList.remove('open');
    sheetVeil.classList.remove('open');
  }
  sheetVeil.onclick = closeSheet;

  // ---------- market ----------
  function honeySplit() {
    var liquid = 0, set = 0;
    G.lots.forEach(function (l) { if (l.set) set += l.kg; else liquid += l.kg; });
    return { liquid: Math.round(liquid * 10) / 10, set: Math.round(set * 10) / 10 };
  }

  function openMarket() {
    var sp = honeySplit();
    var stallPx = A.stallPricePerKg(G);
    var stallLeft = Math.max(0, A.PRICES.stallCapKg - (G.stallSoldThisTurn || 0));
    var html = '<div class="stockline">In the store: <b>' + (sp.liquid + sp.set).toFixed(1) + 'kg</b>' +
      (sp.set > 0 ? ' — <span class="setwarn">' + sp.set + 'kg set solid (wholesale only, £' + A.PRICES.setWholesalePerKg + '/kg)</span>' : '') +
      '</div>';

    if (G.upgrades.stall) {
      html += '<div class="sellgroup"><div class="chead"><span><b>Market stall</b> · ' + stallLeft + 'kg left this month</span>' +
        '<span class="px">£' + stallPx + '/kg</span></div>' +
        '<div class="sellbtns"><button class="buybtn" data-sell="stall:5">Sell 5kg</button>' +
        '<button class="buybtn" data-sell="stall:max">Sell max</button></div></div>';
      if (G.turn === A.T.WINTER) html += '<div class="stockline">Christmas trade — the stall pays top price this month.</div>';
    } else {
      html += '<div class="sellgroup"><div class="chead"><span><b>Market stall</b></span><span class="px">locked</span></div>' +
        '<p style="font-size:13px;color:var(--ink-soft)">Buy the stall in the shop to sell at £' + A.PRICES.stallBasePerKg + '–' + A.PRICES.stallChristmasPerKg + '/kg.</p></div>';
    }

    html += '<div class="sellgroup"><div class="chead"><span><b>Wholesale</b> · any amount</span>' +
      '<span class="px">£' + A.PRICES.wholesalePerKg + '/kg</span></div>' +
      '<div class="sellbtns"><button class="buybtn" data-sell="wholesale:5">Sell 5kg</button>' +
      '<button class="buybtn" data-sell="wholesale:all">Sell all</button></div></div>';

    if (G.contract) {
      html += '<div class="stockline">Café contract: ' + G.contract.kgPerTurn + 'kg a month at £' + G.contract.perKg +
        '/kg, delivered automatically. Missed ' + G.contract.missed + '/2.</div>';
    }

    sheetBody.innerHTML = html;
    sheetBody.querySelectorAll('[data-sell]').forEach(function (b) {
      b.onclick = function () {
        var parts = b.getAttribute('data-sell').split(':');
        var kg = parts[1] === 'all' ? A.honeyKg(G) : parts[1] === 'max' ? A.PRICES.stallCapKg : parseFloat(parts[1]);
        var r = A.sell(G, parts[0], kg);
        toast(r.msg);
        if (r.ok) { buzz(); renderHeader(); save(); openMarket(); }
      };
    });
    openSheet('The Market');
  }

  // ---------- shop ----------
  function shopRow(name, desc, btnLabel, disabled, owned, key) {
    return '<div class="shoprow"><div class="info"><b>' + name + '</b><p>' + desc + '</p></div>' +
      '<button class="buybtn' + (owned ? ' owned' : '') + '" data-buy="' + key + '"' +
      ((disabled || owned) ? ' disabled' : '') + '>' + (owned ? 'Owned' : btnLabel) + '</button></div>';
  }

  function openShop() {
    var html = '';
    var bees = G.turn >= A.T.SEP;
    html += shopRow('Nucleus colony', 'A small colony with a young queen. Needs an empty hive.' + (bees ? ' <i>Sold spring–summer only.</i>' : ''),
      '£' + A.PRICES.nuc, bees || G.spareKits < 1 || G.money < A.PRICES.nuc || G.hives.length >= A.MAX_HIVES, false, 'nuc');
    html += shopRow('Hive kit', 'Boxes, frames, stand. You have ' + G.spareKits + ' spare. Site holds ' + A.MAX_HIVES + ' hives.',
      '£' + A.PRICES.kit, G.money < A.PRICES.kit, false, 'kit');
    html += shopRow('Varroa treatment', 'Mite load is at ' + G.mites + '%. Treat the whole apiary now.',
      '£' + (A.PRICES.treatPerHive * Math.max(1, G.hives.length)), !G.hives.length || G.money < A.PRICES.treatPerHive * G.hives.length, false, 'treat');

    Object.keys(A.UPGRADES).forEach(function (k) {
      var u = A.UPGRADES[k];
      html += shopRow(u.name, u.desc, '£' + u.cost, G.money < u.cost, G.upgrades[k], k);
    });

    sheetBody.innerHTML = html;
    sheetBody.querySelectorAll('[data-buy]').forEach(function (b) {
      b.onclick = function () {
        var r = A.buy(G, b.getAttribute('data-buy'));
        toast(r.msg);
        if (r.ok) { buzz(); renderHeader(); renderMain(); save(); openShop(); }
      };
    });
    openSheet('The Shop');
  }

  // ---------- hive sheet ----------
  function openHiveSheet(id) {
    var h = null;
    G.hives.forEach(function (x) { if (x.id === id) h = x; });
    if (!h) return;
    var qtext = h.oldQueen ? 'Her queen is old and failing — the colony is drifting.' :
      h.queenYears === 0 ? 'A young queen, laying well.' :
      'Queen in her ' + (h.queenYears + 1) + (h.queenYears === 1 ? 'nd' : h.queenYears === 2 ? 'rd' : 'th') + ' year.';
    var html = '<div style="text-align:center">' + hiveSvg(h) + '</div>' +
      '<div class="stockline">Strength <b>' + h.strength + '</b> / ' + A.strengthCap(G) + '</div>' +
      '<div class="sbar" style="height:8px;border:1px solid var(--ink-soft);border-radius:4px;overflow:hidden;background:var(--paper-dim);margin:0 40px 12px">' +
      '<i style="display:block;height:100%;width:' + Math.min(100, h.strength) + '%;background:' + strengthColor(h.strength) + '"></i></div>' +
      '<p style="text-align:center;font-size:14px;color:var(--ink-soft);margin-bottom:14px">' + qtext +
      (h.supered ? '<br>Super on — +25% honey, less likely to swarm.' : '') + '</p>';

    html += '<div class="shoprow"><div class="info"><b>Add a super</b><p>An extra box of frames. +25% honey and less swarming.</p></div>' +
      '<button class="buybtn" data-h="super"' + ((h.supered || G.money < A.PRICES.superAdd) ? ' disabled' : '') + '>' +
      (h.supered ? 'On' : '£' + A.PRICES.superAdd) + '</button></div>';
    var canRq = h.oldQueen || h.queenYears >= 2;
    html += '<div class="shoprow"><div class="info"><b>Requeen</b><p>A young mated queen. Resets the colony’s clock.</p></div>' +
      '<button class="buybtn" data-h="requeen"' + ((!canRq || G.money < A.PRICES.requeen) ? ' disabled' : '') + '>£' + A.PRICES.requeen + '</button></div>';

    sheetBody.innerHTML = html;
    sheetBody.querySelectorAll('[data-h]').forEach(function (b) {
      b.onclick = function () {
        var r = A.buy(G, b.getAttribute('data-h'), h.id);
        toast(r.msg);
        if (r.ok) { buzz(); renderHeader(); renderMain(); save(); openHiveSheet(h.id); }
      };
    });
    openSheet(h.name);
  }

  // ---------- menu ----------
  function openMenu() {
    queue.unshift({
      id: 'menu', kind: 'choice', title: 'The Apiary',
      text: 'Year ' + G.year + ' · ' + A.RANKS[G.rankIdx].name + ' · ' + Math.round(G.lifetimeKg) + 'kg lifetime · apiary worth £' + A.apiaryValue(G) + '.',
      choices: [
        { label: 'Back to the bees', act: 'dismiss' },
        { label: 'Start a new game', act: 'menuRestart' }
      ]
    });
    showEvent();
  }

  // ---------- boot ----------
  function startNew() {
    G = A.newGame();
    queue = [];
    lastReport = ['The bees arrived this morning — one nucleus colony, humming in the sun.'];
    hintStep = 0;
    lastMoney = G.money; lastHoney = 0;
    render();
    save();
  }

  $('btn-next').onclick = nextTurn;
  $('btn-market').onclick = function () { buzz(); openMarket(); };
  $('btn-shop').onclick = function () { buzz(); openShop(); };

  var hasSave = load();
  if (hasSave) {
    $('btn-continue').style.display = '';
    render();
  }
  $('btn-continue').onclick = function () {
    $('title').classList.add('hidden');
    render();
    if (queue.length) showEvent();
  };
  $('btn-new').onclick = function () {
    if (hasSave) {
      $('title').classList.add('hidden');
      wipe();
      startNew();
    } else {
      $('title').classList.add('hidden');
      startNew();
    }
  };
})();

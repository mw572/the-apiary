/* Playwright browser test for The Apiary.
   NODE_PATH=<apiarist qa node_modules> node qa/browser.js
   Serves nothing itself — expects http://localhost:8642 already running. */
'use strict';
var { chromium, devices } = require('playwright');
var fs = require('fs');
var path = require('path');

var BASE = process.env.APIARY_URL || 'http://localhost:8642/';
var SHOTS = path.join(__dirname, 'shots');
if (!fs.existsSync(SHOTS)) fs.mkdirSync(SHOTS, { recursive: true });

var failures = [];
function check(cond, msg) {
  if (cond) console.log('  ✓ ' + msg);
  else { console.log('  ✗ ' + msg); failures.push(msg); }
}

(async function () {
  var browser = await chromium.launch();
  var iphone = devices['iPhone 13'];
  var ctx = await browser.newContext(Object.assign({}, iphone, { hasTouch: true }));
  var page = await ctx.newPage();

  var jsErrors = [];
  page.on('pageerror', function (e) { jsErrors.push(String(e)); });
  page.on('console', function (m) { if (m.type() === 'error') jsErrors.push(m.text()); });

  console.log('— title screen');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(SHOTS, '01-title.png') });
  check(await page.isVisible('#title h1'), 'title visible');
  check((await page.textContent('#title h1')).trim() === 'The Apiary', 'title text correct');

  console.log('— new game');
  await page.tap('#btn-new');
  await page.waitForTimeout(400);
  check(await page.isVisible('#header .datebar'), 'header rendered');
  var date = await page.textContent('#header .datebar');
  check(/March — Year 1/.test(date), 'starts March Year 1 (got "' + date + '")');
  var money = await page.textContent('#pill-money');
  check(/£600/.test(money), 'starts with £600 (got "' + money + '")');
  check((await page.locator('.hivecard[data-hive]').count()) === 1, 'one hive card');
  await page.screenshot({ path: path.join(SHOTS, '02-start.png') });

  console.log('— layout checks');
  var overflow = await page.evaluate(function () {
    return document.scrollingElement.scrollWidth - window.innerWidth;
  });
  check(overflow <= 0, 'no horizontal overflow (' + overflow + 'px)');
  var btnBox = await page.locator('#btn-next').boundingBox();
  check(btnBox && btnBox.height >= 44, 'next button tap target ≥44px (' + Math.round(btnBox.height) + 'px)');

  console.log('— market & shop sheets');
  await page.tap('#btn-market');
  await page.waitForTimeout(350);
  check(await page.isVisible('#sheet.open'), 'market sheet opens');
  await page.screenshot({ path: path.join(SHOTS, '03-market.png') });
  await page.tap('#sheet-veil', { position: { x: 10, y: 60 } });
  await page.waitForTimeout(350);
  check(!(await page.isVisible('#sheet.open')), 'market sheet closes');
  await page.tap('#btn-shop');
  await page.waitForTimeout(350);
  var rows = await page.locator('.shoprow').count();
  check(rows >= 8, 'shop has ' + rows + ' rows (kit, nuc, treat + 6 upgrades)');
  await page.screenshot({ path: path.join(SHOTS, '04-shop.png') });
  await page.tap('#sheet-veil', { position: { x: 10, y: 60 } });
  await page.waitForTimeout(350);

  console.log('— hive sheet');
  await page.tap('.hivecard[data-hive]');
  await page.waitForTimeout(350);
  check(await page.isVisible('#sheet.open'), 'hive sheet opens');
  check(/Strength/.test(await page.textContent('#sheet-body')), 'hive sheet shows strength');
  await page.screenshot({ path: path.join(SHOTS, '05-hive.png') });
  await page.tap('#sheet-veil', { position: { x: 10, y: 60 } });
  await page.waitForTimeout(350);

  // ---------- autoplay 4 years ----------
  console.log('— autoplay 4 years (sensible bot via real taps)');
  var eventShot = false, turns = 0;
  async function resolveModals() {
    for (var guard = 0; guard < 10; guard++) {
      if (!(await page.isVisible('.modal-veil.open'))) return;
      if (!eventShot) {
        await page.screenshot({ path: path.join(SHOTS, '06-event.png') });
        eventShot = true;
      }
      // choose the first enabled, primary choice; fall back to last
      var btns = page.locator('.eventcard .choices button');
      var n = await btns.count();
      var clicked = false;
      for (var i = 0; i < n; i++) {
        var label = await btns.nth(i).textContent();
        var costMatch = label.match(/£(\d+)/);
        var moneyNow = await page.evaluate(function () {
          return parseInt(document.getElementById('pill-money').textContent.replace(/[^0-9]/g, ''), 10);
        });
        if (costMatch && parseInt(costMatch[1], 10) > moneyNow - 40) continue;
        if (/Risk it|Let her fade|They look fine|They have enough|Skip it|Let them go|Not this year|Bees can fight/.test(label) && i < n - 1) continue;
        await btns.nth(i).tap();
        clicked = true;
        break;
      }
      if (!clicked) await btns.nth(n - 1).tap();
      await page.waitForTimeout(250);
    }
  }
  async function sellAll() {
    await page.tap('#btn-market');
    await page.waitForTimeout(300);
    var stallMax = page.locator('[data-sell="stall:max"]');
    if (await stallMax.count()) { await stallMax.tap(); await page.waitForTimeout(200); }
    var wsAll = page.locator('[data-sell="wholesale:all"]');
    if (await wsAll.count()) { await wsAll.tap(); await page.waitForTimeout(200); }
    await page.tap('#sheet-veil', { position: { x: 10, y: 60 } });
    await page.waitForTimeout(300);
  }
  async function shopSmart() {
    await page.tap('#btn-shop');
    await page.waitForTimeout(300);
    var keys = ['stall', 'kit', 'nuc', 'bait', 'extractor', 'queens'];
    for (var i = 0; i < keys.length; i++) {
      var b = page.locator('[data-buy="' + keys[i] + '"]:not([disabled])');
      if (await b.count()) { await b.first().tap(); await page.waitForTimeout(200); break; }
    }
    await page.tap('#sheet-veil', { position: { x: 10, y: 60 } });
    await page.waitForTimeout(300);
  }

  for (var t = 0; t < 36; t++) {
    await page.tap('#btn-next');
    await page.waitForTimeout(350);
    await resolveModals();
    turns++;
    var st = await page.evaluate(function () { return document.querySelector('.datebar').textContent; });
    if (/September|October/.test(st)) await sellAll();
    if (/April|May|June/.test(st)) { await sellAll(); await shopSmart(); }
    if (t === 17) await page.screenshot({ path: path.join(SHOTS, '07-year2.png') });
  }
  var endState = await page.evaluate(function () {
    var raw = localStorage.getItem('apiary-save-v1');
    var d = JSON.parse(raw);
    return { year: d.g.year, money: Math.round(d.g.money), hives: d.g.hives.length, kg: d.g.lifetimeKg, rank: d.g.rankIdx, gameOver: d.g.gameOver };
  });
  console.log('  autoplay end state: ' + JSON.stringify(endState));
  check(endState.year >= 4, 'reached year 4+ in 36 turns (year ' + endState.year + ')');
  check(!endState.gameOver, 'bot survived');
  check(endState.hives >= 1, 'has hives (' + endState.hives + ')');
  check(endState.kg > 30, 'harvested honey over the years (' + endState.kg + 'kg)');
  check(jsErrors.length === 0, 'no JS console errors (' + jsErrors.length + ')');
  if (jsErrors.length) console.log('   errors: ' + jsErrors.slice(0, 5).join(' | '));
  await page.screenshot({ path: path.join(SHOTS, '08-endgame.png') });

  console.log('— save / reload');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  check(await page.isVisible('#btn-continue'), 'continue button appears after reload');
  await page.tap('#btn-continue');
  await page.waitForTimeout(400);
  var dateAfter = await page.textContent('#header .datebar');
  check(new RegExp('Year ' + endState.year).test(dateAfter), 'state restored (got "' + dateAfter + '")');

  console.log('— new game wipes cleanly');
  await page.evaluate(function () { localStorage.removeItem('apiary-save-v1'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  check(!(await page.isVisible('#btn-continue')), 'no continue button without save');

  await browser.close();

  console.log('');
  if (failures.length) {
    console.log('✗ ' + failures.length + ' FAILURES');
    process.exit(1);
  }
  console.log('✓ all browser checks passed (' + turns + ' turns played)');
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });

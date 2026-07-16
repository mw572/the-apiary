/* UI edge-case tests: win, game over, menu restart, christmas market, set honey.
   NODE_PATH=<apiarist qa node_modules> node qa/browser-edge.js */
'use strict';
var { chromium, devices } = require('playwright');
var fs = require('fs');
var path = require('path');

var BASE = process.env.APIARY_URL || 'http://localhost:8642/';
var SHOTS = path.join(__dirname, 'shots');
if (!fs.existsSync(SHOTS)) fs.mkdirSync(SHOTS, { recursive: true });

var failures = [];
function check(cond, msg) {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failures.push(msg);
}

(async function () {
  var browser = await chromium.launch();
  var ctx = await browser.newContext(Object.assign({}, devices['iPhone 13'], { hasTouch: true }));
  var page = await ctx.newPage();
  var jsErrors = [];
  page.on('pageerror', function (e) { jsErrors.push(String(e)); });
  page.on('console', function (m) { if (m.type() === 'error') jsErrors.push(m.text()); });

  // helper: start fresh game, mutate save, reload, continue
  async function withState(mutator) {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(function () { localStorage.removeItem('apiary-save-v1'); });
    await page.reload({ waitUntil: 'networkidle' });
    await page.tap('#btn-new');
    await page.waitForTimeout(300);
    await page.evaluate(mutator);
    await page.reload({ waitUntil: 'networkidle' });
    await page.tap('#btn-continue');
    await page.waitForTimeout(300);
  }

  console.log('— win path (UI)');
  await withState(function () {
    var d = JSON.parse(localStorage.getItem('apiary-save-v1'));
    d.g.lifetimeKg = 649;
    d.g.turn = 3; // june so flow gathers the last kg
    d.g.hives[0].strength = 90;
    localStorage.setItem('apiary-save-v1', JSON.stringify(d));
  });
  await page.tap('#btn-next');
  await page.waitForTimeout(500);
  var sawWin = false;
  for (var g = 0; g < 8; g++) {
    if (!(await page.isVisible('.modal-veil.open'))) break;
    var title = await page.textContent('.eventcard h3');
    if (/Master Apiarist/.test(title)) {
      sawWin = true;
      if ((await page.locator('.eventcard.k-win').count()) > 0) {
        await page.screenshot({ path: path.join(SHOTS, '09-win.png') });
      }
    }
    await page.tap('.eventcard .choices button');
    await page.waitForTimeout(300);
  }
  check(sawWin, 'win / rank-up modal shown at 650kg');

  console.log('— game over → restart (UI)');
  await withState(function () {
    var d = JSON.parse(localStorage.getItem('apiary-save-v1'));
    d.g.hives = [];
    d.g.money = 10;
    d.g.lots = [];
    localStorage.setItem('apiary-save-v1', JSON.stringify(d));
  });
  await page.tap('#btn-next');
  await page.waitForTimeout(500);
  check(await page.isVisible('.modal-veil.open'), 'game over modal appears');
  var overTitle = await page.textContent('.eventcard h3');
  check(/falls silent/.test(overTitle), 'game over card correct (got "' + overTitle + '")');
  await page.screenshot({ path: path.join(SHOTS, '10-gameover.png') });
  await page.tap('.eventcard .choices button'); // Start over
  await page.waitForTimeout(400);
  var dateAfter = await page.textContent('#header .datebar');
  check(/March — Year 1/.test(dateAfter), 'restart returns to March Year 1 (got "' + dateAfter + '")');
  var moneyAfter = await page.textContent('#pill-money');
  check(/£600/.test(moneyAfter), 'restart resets money to £600');

  console.log('— menu restart confirm');
  await page.tap('#btn-menu');
  await page.waitForTimeout(300);
  check(await page.isVisible('.modal-veil.open'), 'menu opens');
  var menuBtns = page.locator('.eventcard .choices button');
  await menuBtns.nth(1).tap(); // Start a new game
  await page.waitForTimeout(300);
  var confTitle = await page.textContent('.eventcard h3');
  check(/Burn it down/.test(confTitle), 'confirm card shown');
  await page.tap('.eventcard .choices button'); // Keep my apiary
  await page.waitForTimeout(300);
  check(!(await page.isVisible('.modal-veil.open')), 'cancel keeps playing');

  console.log('— christmas market + set honey');
  await withState(function () {
    var d = JSON.parse(localStorage.getItem('apiary-save-v1'));
    d.g.turn = 8; // winter
    d.g.upgrades.stall = true;
    d.g.lots = [
      { kg: 10, type: 'summer', set: false, age: 1 },
      { kg: 6, type: 'spring', set: true, age: 4 }
    ];
    localStorage.setItem('apiary-save-v1', JSON.stringify(d));
  });
  await page.tap('#btn-market');
  await page.waitForTimeout(400);
  var body = await page.textContent('#sheet-body');
  check(/£14\/kg/.test(body), 'christmas stall price shown (£14/kg)');
  check(/set solid/.test(body), 'set honey warning shown');
  check(/Christmas trade/.test(body), 'christmas note shown');
  await page.screenshot({ path: path.join(SHOTS, '11-christmas.png') });
  var moneyBefore = await page.evaluate(function () {
    return parseInt(document.getElementById('pill-money').textContent.replace(/[^0-9]/g, ''), 10);
  });
  await page.tap('[data-sell="stall:max"]');
  await page.waitForTimeout(300);
  var moneyAfter2 = await page.evaluate(function () {
    return parseInt(document.getElementById('pill-money').textContent.replace(/[^0-9]/g, ''), 10);
  });
  check(moneyAfter2 - moneyBefore === 140, 'christmas stall sale: 10kg liquid × £14 = £140 (got +£' + (moneyAfter2 - moneyBefore) + ')');

  console.log('— tiny screen (iPhone SE)');
  var ctx2 = await browser.newContext(Object.assign({}, devices['iPhone SE'], { hasTouch: true }));
  var p2 = await ctx2.newPage();
  p2.on('pageerror', function (e) { jsErrors.push('SE: ' + String(e)); });
  await p2.goto(BASE, { waitUntil: 'networkidle' });
  await p2.tap('#btn-new');
  await p2.waitForTimeout(300);
  var ovf = await p2.evaluate(function () {
    return document.scrollingElement.scrollWidth - window.innerWidth;
  });
  check(ovf <= 0, 'no horizontal overflow on 375px (' + ovf + 'px)');
  await p2.tap('#btn-next');
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: path.join(SHOTS, '12-iphone-se.png') });
  await ctx2.close();

  check(jsErrors.length === 0, 'no JS errors across edge tests (' + jsErrors.length + ')');
  if (jsErrors.length) console.log('   ' + jsErrors.slice(0, 5).join('\n   '));

  await browser.close();
  console.log('');
  if (failures.length) { console.log('✗ ' + failures.length + ' FAILURES'); process.exit(1); }
  console.log('✓ all edge-case browser checks passed');
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });

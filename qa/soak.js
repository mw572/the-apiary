/* Soak test: 100 turns of a neglectful player in the real UI.
   Dismisses every event, never treats, never feeds, never sells.
   Exercises winter-loss cards, game over and restart under worst play.
   NODE_PATH=<apiarist qa node_modules> node qa/soak.js */
'use strict';
var { chromium, devices } = require('playwright');

var BASE = process.env.APIARY_URL || 'http://localhost:8642/';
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

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.evaluate(function () { localStorage.removeItem('apiary-save-v1'); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.tap('#btn-new');
  await page.waitForTimeout(300);

  var gameOvers = 0, sawWinterLoss = false, turns = 0;
  for (var t = 0; t < 100; t++) {
    await page.tap('#btn-next');
    await page.waitForTimeout(160);
    for (var g = 0; g < 12; g++) {
      if (!(await page.isVisible('.modal-veil.open'))) break;
      var title = await page.textContent('.eventcard h3');
      if (/Winter losses/.test(title)) sawWinterLoss = true;
      if (/falls silent/.test(title)) gameOvers++;
      // always the last (free/dismiss/restart) choice
      var btns = page.locator('.eventcard .choices button');
      await btns.nth((await btns.count()) - 1).tap();
      await page.waitForTimeout(160);
    }
    turns++;
  }

  var st = await page.evaluate(function () {
    var d = JSON.parse(localStorage.getItem('apiary-save-v1'));
    return { year: d.g.year, hives: d.g.hives.length, money: Math.round(d.g.money), over: d.g.gameOver };
  });
  console.log('  soak end: ' + JSON.stringify(st) + ' | gameOvers survived: ' + gameOvers);
  check(turns === 100, 'played 100 turns without stalling');
  check(sawWinterLoss || gameOvers > 0 || st.year >= 8, 'neglect had consequences (winter losses or game over)');
  check(!st.over, 'not stuck on a dead game (restart worked)');
  check(jsErrors.length === 0, 'no JS errors in 100-turn soak (' + jsErrors.length + ')');
  if (jsErrors.length) console.log('   ' + jsErrors.slice(0, 5).join('\n   '));

  await browser.close();
  console.log('');
  if (failures.length) { console.log('✗ ' + failures.length + ' FAILURES'); process.exit(1); }
  console.log('✓ soak passed');
})().catch(function (e) { console.error('FATAL', e); process.exit(1); });

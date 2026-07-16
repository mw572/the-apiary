# The Apiary

A little game of bees and business — the casual, mobile-first sibling of
[The Apiarist](https://mw572.github.io/the-apiarist/). One small colony,
£600, early spring. Make it a living.

Where The Apiarist simulates the craft frame by frame, The Apiary plays the
year at business level: each tap is a month, honey piles up in season, and
the decisions are the big ones — sell wholesale or hold for the Christmas
stall, split the boiling colony or risk the swarm, treat the mites now or
gamble the winter.

## Play

**[mw572.github.io/the-apiary](https://mw572.github.io/the-apiary/)**

Best on a phone. Progress saves automatically in your browser.

## How it plays

- **A year is 9 turns** — March to October, then one winter turn.
- **Hives gather honey** by season and strength. Spring crop sets solid if
  you sit on it; Christmas pays top price if you can hold stock that long.
- **Events are one-tap calls**: swarms, wasps, the county honey show, a café
  contract, failing queens, the varroa treatment window, winter feed.
- **Skip the autumn jobs and March will tell you what it cost you.**
- Ranks climb with your lifetime crop: Apprentice → Beekeeper → Improver →
  Sideliner → Bee Farmer → **Master Apiarist** (650kg) — then endless mode.

## Tech

Plain HTML, CSS and vanilla JavaScript. Zero dependencies, no build step —
clone and open `index.html`. The engine (`engine.js`) is pure logic and runs
headless in Node for testing.

## QA

```
node qa/unit.js      # engine edge cases
node qa/sim.js       # 1,200 simulated games, balance assertions
node qa/browser.js   # Playwright: full playthrough on iPhone viewport
node qa/browser-edge.js  # win/lose/restart/market edge cases
```

Browser tests expect `python3 -m http.server 8642` in the repo root and
Playwright on NODE_PATH.

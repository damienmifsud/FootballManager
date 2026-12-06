// Captures the design system's icons for scripts/public-site/convert.mjs (see
// its first lines for the steps), as the canvas's own Icon component draws
// them: the exported canvas, served at http://localhost:8765, loads the design
// system and each icon is drawn once. Needs Playwright and a Chromium it can launch.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2];
const BASE = process.env.CANVAS_URL || 'http://localhost:8765';
// Every icon the canvas's pages and phones use (convert.mjs checks it has them all).
const ICONS = ['apple', 'bar-chart', 'cake', 'calendar', 'calendar-days', 'check', 'chevron-left', 'chevron-right', 'clipboard-list', 'clock', 'home', 'map-pin', 'plus', 'send', 'shield-check', 'sparkles', 'trophy', 'users', 'x'];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(`${BASE}/Main.dc.html`, { waitUntil: 'networkidle' });
  const icons = await p.evaluate(async (names) => {
    const Icon = window.OlympicFCTeamHubDesignSystem_40e7e1.Icon;
    const res = {};
    for (const n of names) {
      const d = document.createElement('div'); document.body.appendChild(d);
      const root = window.ReactDOM.createRoot(d);
      root.render(window.React.createElement(Icon, { name: n, size: 20 }));
      await new Promise((r) => setTimeout(r, 50));
      res[n] = d.innerHTML; root.unmount(); d.remove();
    }
    return res;
  }, ICONS);
  fs.writeFileSync(OUT, JSON.stringify({ icons }));
  for (const [k, v] of Object.entries(icons)) console.log(k, v.length);
  await b.close();
})();

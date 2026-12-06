// Captures the design canvas's phones for scripts/public-site/convert.mjs (see
// its first lines for the steps). Renders each page of the exported canvas,
// served at http://localhost:8765, through the canvas's own runtime, and
// records every phone in its opening state, in the order the page has them,
// and the design system's icons as its own Icon component draws them.
// Needs Playwright and a Chromium it can launch.
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2];
const BASE = process.env.CANVAS_URL || 'http://localhost:8765';
const PAGES = ['Main', 'Club', 'Team', 'Coach', 'Manager', 'Parent', 'Player'];
const ICONS = ['check','plus','users','trophy','sparkles','calendar-days','clipboard-list','clock','shield-check','bar-chart','send','x','cake','apple','map-pin'];
(async () => {
  const b = await chromium.launch();
  const out = { phones: {}, icons: {} };
  for (const name of PAGES) {
    const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
    await p.goto(`${BASE}/${name}.dc.html`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(2500);
    out.phones[name] = await p.evaluate(() => {
      const hosts = [...document.querySelectorAll('[data-sc-name]')].filter((h) => { const up = h.parentElement.closest('[data-sc-name]'); return up && !up.parentElement.closest('[data-sc-name]'); });
      // Where each scrolled part of a phone sits as it opens (a planner opens at
      // its lineup): kept on the element, for components/site/Phone.jsx to restore.
      for (const h of hosts) for (const el of h.querySelectorAll('*')) {
        if (el.scrollTop > 0) el.setAttribute('data-scroll-top', String(Math.round(el.scrollTop)));
        if (el.scrollLeft > 0) el.setAttribute('data-scroll-left', String(Math.round(el.scrollLeft)));
      }
      return hosts.map((h) => ({ name: h.dataset.scName, html: h.innerHTML }));
    });
    if (name === 'Main') {
      out.icons = await p.evaluate(async (names) => {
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
    }
    await p.close();
  }
  fs.writeFileSync(OUT, JSON.stringify(out));
  for (const [k, v] of Object.entries(out.phones)) console.log(k, v.map((x) => x.name + ':' + x.html.length).join(' '));
  for (const [k, v] of Object.entries(out.icons)) console.log(k, v.slice(0, 160));
  await b.close();
})();

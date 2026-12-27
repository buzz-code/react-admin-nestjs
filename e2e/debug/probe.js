// Temporary CI probe: load /login and print browser console, page errors and failed requests.
const { chromium } = require('@playwright/test');
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  const p = await b.newPage();
  const t0 = Date.now();
  const ts = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  p.on('console', m => console.log(ts(), 'console', m.type(), m.text().slice(0, 400)));
  p.on('pageerror', e => console.log(ts(), 'pageerror', e.stack?.slice(0, 1500)));
  p.on('requestfailed', r => console.log(ts(), 'requestfailed', r.url(), r.failure()?.errorText));
  p.on('response', r => { if (r.status() >= 400) console.log(ts(), 'http', r.status(), r.url()); });
  p.on('framenavigated', f => { if (f === p.mainFrame()) console.log(ts(), 'navigated', f.url()); });
  await p.goto('http://localhost:3000/login').catch(e => console.log('goto', e.message));
  try { await p.waitForSelector('input[name="username"]', { timeout: 90000 }); console.log(ts(), 'LOGIN FORM OK'); }
  catch { console.log(ts(), 'NO LOGIN FORM'); console.log((await p.content()).slice(0, 3000)); }
  await b.close();
})();

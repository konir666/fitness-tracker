// Gemeinsame Hilfen: kleiner Webserver wie GitHub Pages (unter /fitness-tracker/),
// Headless Chrome im Handyformat und eine nachgebaute GitHub-API.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']) if (fs.existsSync(p)) return p;
  throw new Error('Kein Chrome gefunden. CHROME_PATH setzen.');
}

function startServer(root = ROOT) {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (!u.startsWith('/fitness-tracker/')) { res.writeHead(404); return res.end(); }
    let f = path.join(root, u.slice('/fitness-tracker/'.length) || 'index.html');
    if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
    fs.readFile(f, (err, body) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Cache-Control': 'max-age=600' });
      res.end(body);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/fitness-tracker/` })));
}

async function launch() {
  return puppeteer.launch({ executablePath: chromePath(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
}

// Neue Seite im Handyformat. Sammelt JS-Fehler, bestätigt Dialoge automatisch,
// und beantwortet Aufrufe an api.github.com aus einem Speicher im Test.
async function openPage(browser, url, { github } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  if (github) {
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      if (!r.url().startsWith('https://api.github.com')) return r.continue();
      const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,PUT' };
      if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: H });
      if (r.method() === 'GET') {
        if (github.file == null) return r.respond({ status: 404, headers: H, body: '{}' });
        return r.respond({ status: 200, headers: H, contentType: 'application/json',
          body: JSON.stringify({ sha: 'sha' + github.puts, size: github.file.length, content: Buffer.from(github.file).toString('base64') }) });
      }
      if (r.method() === 'PUT') {
        github.puts++;
        github.file = Buffer.from(JSON.parse(r.postData()).content, 'base64').toString();
        return r.respond({ status: 200, headers: H, contentType: 'application/json', body: '{}' });
      }
      r.respond({ status: 405, headers: H });
    });
  }
  await page.goto(url, { waitUntil: 'networkidle0' });
  return page;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Klickt per JS (zuverlässiger als Koordinaten, z. B. wenn etwas unter der Navigation liegt)
const click = (page, sel) => page.$eval(sel, (e) => e.click());
const clickText = (page, scope, text) => page.evaluate((s, t) => {
  const b = [...document.querySelectorAll(s)].find((x) => x.textContent.trim().startsWith(t));
  if (!b) throw new Error(`Knopf „${t}“ nicht gefunden`);
  b.click();
}, scope, text);
const setInput = (page, sel, value) => page.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, String(value));
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null);

// Legt per UI Gerät + Übung an und startet ein Training
async function startTrainingWith(page, device = 'Beinpresse', exercise = 'Sitzend') {
  await click(page, '#start-session'); await wait(150);
  await setInput(page, '#sheet-body input', device);
  await clickText(page, '#sheet-body button', 'Gerät anlegen'); await wait(150);
  await setInput(page, '#sheet-body input', exercise);
  await clickText(page, '#sheet-body button', 'Übung anlegen'); await wait(150);
}

module.exports = { ROOT, startServer, launch, openPage, wait, click, clickText, setInput, visible, startTrainingWith };

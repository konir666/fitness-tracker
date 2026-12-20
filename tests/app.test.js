// Automatische Tests der App. Lokal: cd tests && npm install && npm test
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, startServer, launch, openPage, wait, click, clickText, setInput, visible, startTrainingWith } = require('./helpers');

let srv, browser, page;
before(async () => { srv = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); srv?.server.close(); });
beforeEach(async () => {
  // Jeder Test startet mit leerem Speicher in einem eigenen Browser-Kontext
  const ctx = await browser.createBrowserContext();
  browser.__ctx = ctx;
});
afterEach(async () => {
  if (page) assert.deepEqual(page.errors, [], 'Keine JavaScript-Fehler');
  await browser.__ctx?.close(); page = null;
});
const open = async (opts) => (page = await openPage(browser.__ctx, srv.url, opts));

/* ---------- Versionierung ---------- */

test('Version steht überall gleich (version.js, sw.js, index.html, CHANGELOG)', () => {
  const v = fs.readFileSync(path.join(ROOT, 'version.js'), 'utf8').match(/APP_VERSION = '([\d.]+)'/)[1];
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.ok(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes(`'ft-${v}'`), 'sw.js VERSION');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const f of ['style.css', 'version.js', 'app.js']) assert.ok(html.includes(`${f}?v=${v}`), `index.html ${f}?v=${v}`);
  assert.ok(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').includes(`## ${v}`), 'CHANGELOG-Eintrag');
});

/* ---------- Start & Training ---------- */

test('App startet mit Startbildschirm und Versionsanzeige', async () => {
  await open();
  assert.ok(await visible(page, '#start-session'), '„Neues Training starten“ sichtbar');
  const v = await page.evaluate(() => APP_VERSION);
  assert.equal(await page.$eval('#version-start', (e) => e.textContent), `Version ${v}`);
});

test('Training: starten, Sätze speichern, beenden, im Verlauf gruppiert', async () => {
  await open();
  await startTrainingWith(page);
  assert.ok(await visible(page, '#t-session'), 'Leiste „Training läuft“');
  await click(page, '#save-set'); await wait(50);
  await click(page, '[data-step="weight"][data-d="1"]');
  await click(page, '#save-set'); await wait(50);
  assert.match(await page.$eval('#t-session-stats', (e) => e.textContent), /2 Sätze/);
  assert.equal(await page.$$eval('#today-chips .chip', (c) => c.length), 2);

  await click(page, '#end-session'); await wait(200);
  assert.ok(await visible(page, '#view-history'), 'nach Beenden im Verlauf');
  const head = await page.$eval('#history-list .day-head', (e) => e.textContent);
  assert.match(head, /2 Sätze/);
  assert.match(head, /min/);
  assert.equal(await page.$eval('#history-list .day-head', (e) => e.getAttribute('aria-expanded')), 'true', 'neuestes Training offen');

  const data = await page.evaluate(() => data);
  const sid = data.sessions[0].id;
  assert.ok(data.sessions[0].endedAt, 'Training hat Ende');
  assert.ok(data.sets.every((s) => s.sessionId === sid), 'Sätze gehören zum Training');
  assert.deepEqual(data.sets.map((s) => s.weight), [20, 22.5]);
});

test('Training ohne Sätze wird beim Beenden verworfen', async () => {
  await open();
  await startTrainingWith(page);
  await click(page, '#end-session'); await wait(150);
  assert.ok(await visible(page, '#start-session'));
  assert.equal(await page.evaluate(() => alive(data.sessions).length), 0);
});

test('Vergessenes Training wird nach 4 Stunden automatisch beendet', async () => {
  await open();
  await page.evaluate(() => {
    const old = new Date(Date.now() - 6 * 3600e3).toISOString();
    localStorage.setItem('ft-data', JSON.stringify({ version: 1, devices: [{ id: 'd', name: 'B' }], exercises: [{ id: 'e', deviceId: 'd', name: 'S', target: 12 }],
      sessions: [{ id: 's', startedAt: old, endedAt: null }],
      sets: [{ id: 'x', sessionId: 's', ts: old, deviceId: 'd', exerciseId: 'e', device: 'B', exercise: 'S', target: 12, reps: 12, weight: 50 }] }));
    localStorage.setItem('ft-ui', JSON.stringify({ deviceId: 'd', exerciseId: 'e', wstep: 2.5, sessionId: 's' }));
  });
  await page.reload({ waitUntil: 'networkidle0' });
  assert.ok(await visible(page, '#start-session'), 'Startbildschirm statt laufendem Training');
  assert.ok(await page.evaluate(() => data.sessions[0].endedAt === data.sets[0].ts), 'Ende = letzter Satz');
});

/* ---------- Übungen: Vorgaben ---------- */

test('Soll-Werte und Einstellung werden bei der Übung gepflegt und im Training nur angezeigt', async () => {
  await open();
  await startTrainingWith(page);
  await click(page, '.tabs button[data-view="manage"]'); await wait(100);
  await page.evaluate(() => [...document.querySelectorAll('#manage-list .item')].find((b) => b.textContent.includes('Sitzend')).click()); await wait(100);
  const ins = await page.$$('#sheet-body input');
  await ins[1].evaluate((e) => { e.value = '4'; });   // Sätze
  await ins[2].evaluate((e) => { e.value = '10'; });  // Wdh.
  await ins[3].evaluate((e) => { e.value = '62.5'; }); // kg
  await click(page, '#sheet-body button.setup'); await wait(100);
  await page.$$eval('#sheet-body .setup-row input', (i) => { i[1].value = '4'; i[1].dispatchEvent(new Event('input')); });
  await clickText(page, '#sheet-body button', 'Speichern'); await wait(150);
  await clickText(page, '#sheet-body button', 'Speichern'); await wait(150);

  const ex = await page.evaluate(() => data.exercises[0]);
  assert.equal(ex.targetSets, 4);
  assert.equal(ex.target, 10);
  assert.equal(ex.targetWeight, 62.5);
  assert.deepEqual(ex.setup, [{ name: 'Sitz', value: '4' }]);

  await click(page, '.tabs button[data-view="training"]'); await wait(100);
  assert.equal(await page.$eval('#setup-box', (e) => e.tagName), 'DIV', 'Vorgabe ist nicht klickbar');
  assert.match(await page.$eval('#setup-vals', (e) => e.textContent), /Sitz\s*4/);
  assert.match(await page.$eval('#target-hint', (e) => e.textContent), /Soll 4 × 10/);
  assert.match(await page.$eval('#last-hint', (e) => e.textContent), /Soll 62,5 kg/);
  assert.equal(await page.$('#target'), null, 'kein Soll-Eingabefeld im Training');
});

test('Anzahl Sätze: „Satz x von y“ und Meldung, wenn alle geschafft', async () => {
  await open();
  await startTrainingWith(page);
  const kicker = () => page.$eval('#t-kicker', (e) => e.textContent);
  assert.match(await kicker(), /^Satz 1 von 3/, 'Standard 3 Sätze');
  await click(page, '#save-set'); await wait(50);
  assert.match(await kicker(), /^Satz 2 von 3/);
  assert.match(await page.$eval('#toast', (e) => e.textContent), /Satz 1 von 3 gespeichert/);
  await click(page, '#save-set'); await click(page, '#save-set'); await wait(50);
  assert.match(await kicker(), /^Alle 3 Sätze geschafft/);
  assert.match(await page.$eval('#toast', (e) => e.textContent), /Übung geschafft/);
  assert.equal(await page.evaluate(() => data.sets[0].targetSets), 3, 'Soll-Sätze im Satz gespeichert');
});

/* ---------- Sync mit GitHub ---------- */

test('Sync: erster Upload und Zusammenführen mit Daten von einem anderen Gerät', async () => {
  const github = { file: null, puts: 0 };
  await open({ github });
  await page.evaluate(() => localStorage.setItem('ft-settings', JSON.stringify({ token: 'test', repo: 'konir666/fitness-data', path: 'data.json' })));
  await page.reload({ waitUntil: 'networkidle0' });
  await startTrainingWith(page);
  await click(page, '#save-set');
  await wait(2500); // Sync läuft 1,5 s nach dem Speichern
  assert.ok(github.puts >= 1, 'Datei wurde hochgeladen');
  const remote = JSON.parse(github.file);
  assert.equal(remote.sets.length, 1);
  assert.equal(remote.sessions.length, 1);

  // anderes Gerät fügt einen Satz hinzu
  const other = { ...remote.sets[0], id: 'other', reps: 8, updatedAt: new Date().toISOString() };
  remote.sets.push(other); github.file = JSON.stringify(remote);
  const putsBefore = github.puts;
  await page.evaluate(() => sync(true)); await wait(500);
  assert.equal(await page.evaluate(() => alive(data.sets).length), 2, 'fremder Satz übernommen');
  assert.equal(github.puts, putsBefore, 'kein unnötiger Upload');
  assert.match(await page.$eval('#sync-badge', (e) => e.textContent), /Gesichert/);
});

/* ---------- Offline & alte Daten ---------- */

test('App lädt offline aus dem Cache', async () => {
  await open();
  await wait(800);
  await page.reload({ waitUntil: 'networkidle0' });
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'Service Worker aktiv');
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded' }); await wait(500);
  assert.ok(await visible(page, '#start-session'), 'Startbildschirm offline sichtbar');
  await page.setOfflineMode(false);
});

test('Verlauf: Trainings auf- und zuklappen, nur das neueste anfangs offen', async () => {
  await open();
  await page.evaluate(() => {
    const mk = (id, sid, ts) => ({ id, sessionId: sid, ts, deviceId: 'd', exerciseId: 'e', device: 'B', exercise: 'S', target: 12, reps: 12, weight: 50 });
    localStorage.setItem('ft-data', JSON.stringify({ version: 1, devices: [{ id: 'd', name: 'B' }], exercises: [{ id: 'e', deviceId: 'd', name: 'S', target: 12 }],
      sessions: [{ id: 's1', startedAt: '2026-12-18T17:00:00Z', endedAt: '2026-12-18T18:00:00Z' }, { id: 's2', startedAt: '2026-12-19T17:00:00Z', endedAt: '2026-12-19T18:00:00Z' }],
      sets: [mk('a', 's1', '2026-12-18T17:10:00Z'), mk('b', 's1', '2026-12-18T17:20:00Z'), mk('c', 's2', '2026-12-19T17:10:00Z')] }));
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await click(page, '.tabs button[data-view="history"]'); await wait(100);
  const state = () => page.$$eval('#history-list .day', (d) => d.map((x) => [x.querySelector('.day-head').getAttribute('aria-expanded'), x.querySelectorAll('.item').length]));
  assert.deepEqual(await state(), [['true', 1], ['false', 0]], 'neuestes offen, älteres zu');
  await page.$$eval('#history-list .day-head', (h) => h[1].click()); await wait(50);
  assert.deepEqual(await state(), [['true', 1], ['true', 2]], 'älteres aufgeklappt');
  await page.$$eval('#history-list .day-head', (h) => h[0].click()); await wait(50);
  assert.deepEqual(await state(), [['false', 0], ['true', 2]], 'neuestes zugeklappt');
});

test('Alte Daten ohne Trainings und Soll-Gewicht funktionieren weiter', async () => {
  await open();
  await page.evaluate(() => {
    localStorage.setItem('ft-data', JSON.stringify({ version: 1, devices: [{ id: 'd1', name: 'Beinpresse' }],
      exercises: [{ id: 'e1', deviceId: 'd1', name: 'Sitzend', target: 12 }],
      sets: [{ id: 'old', ts: '2026-12-18T17:00:00Z', deviceId: 'd1', exerciseId: 'e1', device: 'Beinpresse', exercise: 'Sitzend', target: 12, reps: 12, weight: 50 }] }));
    localStorage.setItem('ft-ui', JSON.stringify({ deviceId: 'd1', exerciseId: 'e1', wstep: 2.5 }));
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await click(page, '#start-session'); await wait(150);
  assert.equal(await page.$eval('#weight', (e) => e.value), '50', 'letztes Gewicht vorausgefüllt');
  await click(page, '.tabs button[data-view="history"]'); await wait(100);
  assert.match(await page.$eval('#history-list', (e) => e.textContent), /ohne Training/);
});

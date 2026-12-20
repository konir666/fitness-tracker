'use strict';

/* ---------- Speicher ---------- */
const LS_DATA = 'ft-data', LS_SET = 'ft-settings', LS_UI = 'ft-ui';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const empty = () => ({ version: 1, devices: [], exercises: [], sets: [], sessions: [] });

let data = Object.assign(empty(), load(LS_DATA, {}));
let settings = Object.assign({ token: '', repo: 'konir666/fitness-data', path: 'data.json' }, load(LS_SET, {}));
let ui = Object.assign({ deviceId: null, exerciseId: null, wstep: 2.5, sessionId: null }, load(LS_UI, {}));
let dirty = localStorage.getItem('ft-dirty') === '1';

const saveData = (markDirty = true) => {
  localStorage.setItem(LS_DATA, JSON.stringify(data));
  if (markDirty) { dirty = true; localStorage.setItem('ft-dirty', '1'); scheduleSync(); }
};
const saveUi = () => localStorage.setItem(LS_UI, JSON.stringify(ui));
const saveSettings = () => localStorage.setItem(LS_SET, JSON.stringify(settings));

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => new Date().toISOString();
const alive = (arr) => arr.filter((x) => !x.deleted);
const byId = (arr, id) => arr.find((x) => x.id === id && !x.deleted);
const touch = (o) => { o.updatedAt = now(); return o; };

/* ---------- DOM-Helfer ---------- */
const $ = (s) => document.querySelector(s);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const fmtNum = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 1800);
}

/* ---------- Navigation ---------- */
let view = 'training';
function show(v) {
  view = v;
  for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== 'view-' + v;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('active', b.dataset.view === v);
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

/* ---------- Bottom-Sheet ---------- */
function openSheet(title, ...content) {
  $('#sheet-title').textContent = title;
  $('#sheet-body').replaceChildren(...content.flat());
  $('#sheet').hidden = $('#sheet-bg').hidden = false;
}
function closeSheet() { $('#sheet').hidden = $('#sheet-bg').hidden = true; }
$('#sheet-close').addEventListener('click', closeSheet);
$('#sheet-bg').addEventListener('click', closeSheet);

function field(label, attrs) {
  const input = h('input', attrs);
  return { el: h('label', { class: 'field' }, label, input), input };
}

/* ---------- Training ---------- */
const reps = $('#reps'), weight = $('#weight');

function setsFor(exId) { return alive(data.sets).filter((s) => s.exerciseId === exId).sort((a, b) => a.ts.localeCompare(b.ts)); }
const isToday = (iso) => new Date(iso).toDateString() === new Date().toDateString();
const setupList = (setup) => (setup || []).filter((x) => x.name);
const setupTags = (setup) => { const l = setupList(setup); return l.length ? l.map((x) => h('span', { class: 'tag' }, x.name + ' ', h('b', {}, x.value))) : [h('span', { class: 'none' }, 'Sitz, Arme … festlegen')]; };
const sollText = (e) => `${e.targetSets ?? 3} × ${e.target ?? 12}${e.targetWeight != null ? ' · ' + fmtNum(e.targetWeight) + ' kg' : ''}`;
const setupText = (setup) => setupList(setup).map((x) => `${x.name} ${x.value}`).join(' · ');

function prefill() {
  const ex = byId(data.exercises, ui.exerciseId);
  if (!ex) return;
  const prev = setsFor(ex.id).at(-1);
  reps.value = ex.target ?? 12;
  weight.value = ex.targetWeight ?? (prev ? prev.weight : (weight.value || 20));
}

/* ---------- Training-Session ---------- */
const activeSession = () => { const s = byId(data.sessions, ui.sessionId); return s && !s.endedAt ? s : null; };
const sessionSets = (sid) => alive(data.sets).filter((x) => x.sessionId === sid).sort((a, b) => a.ts.localeCompare(b.ts));
const volume = (list) => list.reduce((a, s) => a + s.reps * s.weight, 0);
const fmtDur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`; };
const nSets = (n) => `${n} ${n === 1 ? 'Satz' : 'Sätze'}`;
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

function startSession() {
  const s = touch({ id: uid(), startedAt: now(), endedAt: null });
  data.sessions.push(s); ui.sessionId = s.id; saveUi(); saveData(); prefill(); render();
  if (!byId(data.exercises, ui.exerciseId)) pickDevice();
}
function endSession(auto = false) {
  const s = activeSession(); if (!s) return;
  const list = sessionSets(s.id);
  if (!list.length) s.deleted = true;
  s.endedAt = auto && list.length ? list.at(-1).ts : now();
  touch(s); ui.sessionId = null; saveUi(); saveData();
  if (!auto) { toast(list.length ? `Training beendet · ${nSets(list.length)} · ${fmtDur(new Date(s.endedAt) - new Date(s.startedAt))}` : 'Training verworfen (keine Sätze)'); show(list.length ? 'history' : 'training'); }
}
// Vergessen zu beenden? Nach 4 Stunden ohne neuen Satz automatisch abschließen.
function autoEnd() {
  const s = activeSession(); if (!s) return;
  const last = sessionSets(s.id).at(-1)?.ts ?? s.startedAt;
  if (Date.now() - new Date(last) > 4 * 3600e3) endSession(true);
}
$('#start-session').addEventListener('click', startSession);
$('#end-session').addEventListener('click', () => {
  const n = sessionSets(ui.sessionId).length;
  if (confirm(n ? `Training mit ${n} Sätzen beenden?` : 'Training ohne Sätze beenden?')) endSession();
});
setInterval(() => { if (view === 'training' && activeSession()) renderSessionBar(); }, 30000);

function renderSessionBar() {
  const s = activeSession(); if (!s) return;
  const list = sessionSets(s.id);
  $('#t-session-stats').textContent = `${fmtDur(Date.now() - new Date(s.startedAt))} · ${nSets(list.length)} · ${fmtNum(volume(list))} kg`;
}

function renderTraining() {
  const sess = activeSession();
  $('#t-start').hidden = !!sess; $('#t-active').hidden = $('#t-session').hidden = !sess;
  if (!sess) {
    const last = alive(data.sessions).filter((x) => x.endedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const n = last ? sessionSets(last.id).length : 0;
    $('#t-kicker').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#t-title').textContent = 'Bereit?';
    $('#t-start-last').textContent = last ? `Letztes Training: ${new Date(last.startedAt).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} · ${nSets(n)}` : 'Starte dein erstes Training. Alle Sätze bis „Beenden“ landen gesammelt im Verlauf.';
    return;
  }
  renderSessionBar();
  const dev = byId(data.devices, ui.deviceId);
  const ex = byId(data.exercises, ui.exerciseId);
  $('#pick-device').replaceChildren(h('small', {}, 'Gerät'), dev ? dev.name : 'wählen');
  $('#pick-exercise').replaceChildren(h('small', {}, 'Übung'), ex ? ex.name : 'wählen');
  const today = ex ? sessionSets(sess.id).filter((s) => s.exerciseId === ex.id) : [];
  $('#t-title').textContent = ex ? ex.name : 'Übung wählen';
  const nSoll = ex?.targetSets ?? 3;
  $('#t-kicker').textContent = !ex ? 'Training' : (today.length >= nSoll ? `Alle ${nSoll} Sätze geschafft` : `Satz ${today.length + 1} von ${nSoll}`) + (dev ? ' · ' + dev.name : '');
  const prev = ex && setsFor(ex.id).at(-1);
  const tw = ex?.targetWeight;
  $('#target-hint').textContent = ex ? `· Soll ${nSoll} × ${ex.target ?? 12}` : '';
  $('#last-hint').textContent = [tw != null ? `· Soll ${fmtNum(tw)} kg` : '', prev ? `· zuletzt ${fmtNum(prev.weight)} kg × ${prev.reps}` : ''].filter(Boolean).join(' ');
  $('#setup-box').hidden = !ex;
  if (ex) {
    const list = setupList(ex.setup);
    $('#setup-vals').replaceChildren(...(list.length
      ? list.map((x) => h('span', { class: 'tag' }, x.name + ' ', h('b', {}, x.value)))
      : [h('span', { class: 'none' }, 'Keine Einstellung. Unter „Übungen“ festlegen.')]));
  }
  $('#today-chips').replaceChildren(...today.map((s, i) => h('span', { class: 'chip' }, `S${i + 1}  ${s.reps} × ${fmtNum(s.weight)}`)));
  document.querySelectorAll('#wstep button').forEach((b) => b.classList.toggle('on', num(b.dataset.v) === ui.wstep));
}

document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
  const d = num(b.dataset.d);
  const inp = { reps, weight }[b.dataset.step];
  const step = b.dataset.step === 'weight' ? ui.wstep : 1;
  inp.value = fmtNum(Math.max(0, num(inp.value) + d * step)).replace(',', '.');
  if (navigator.vibrate) navigator.vibrate(8);
}));
document.querySelectorAll('#wstep button').forEach((b) => b.addEventListener('click', () => { ui.wstep = num(b.dataset.v); saveUi(); renderTraining(); }));
[reps, weight].forEach((i) => i.addEventListener('focus', () => i.select()));

$('#save-set').addEventListener('click', () => {
  const ex = byId(data.exercises, ui.exerciseId);
  if (!ex) { pickExercise(); return; }
  if (!activeSession()) { const s = touch({ id: uid(), startedAt: now(), endedAt: null }); data.sessions.push(s); ui.sessionId = s.id; saveUi(); }
  const dev = byId(data.devices, ex.deviceId);
  data.sets.push(touch({
    id: uid(), ts: now(), sessionId: ui.sessionId, deviceId: ex.deviceId, exerciseId: ex.id,
    device: dev?.name ?? '', exercise: ex.name,
    target: ex.target ?? 12, targetSets: ex.targetSets ?? 3, targetWeight: ex.targetWeight, reps: Math.round(num(reps.value)), weight: num(weight.value),
    setup: setupList(ex.setup).map((x) => ({ ...x })),
  }));
  saveData();
  if (navigator.vibrate) navigator.vibrate(30);
  const done = sessionSets(ui.sessionId).filter((s) => s.exerciseId === ex.id).length, nSoll = ex.targetSets ?? 3;
  toast(done === nSoll ? `Übung geschafft: alle ${nSoll} Sätze` : `Satz ${done} von ${nSoll} gespeichert`);
  renderTraining();
});

function pickDevice() {
  const list = alive(data.devices).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const f = field('Neues Gerät', { placeholder: 'z. B. Beinpresse', autocomplete: 'off' });
  openSheet('Gerät wählen',
    list.length ? list.map((d) => h('button', { class: 'opt' + (d.id === ui.deviceId ? ' on' : ''), onclick: () => selectDevice(d.id) }, d.name,
      h('span', { class: 'sub' }, `${alive(data.exercises).filter((e) => e.deviceId === d.id).length} Übungen`))) : h('div', { class: 'note' }, 'Noch keine Geräte. Leg dein erstes an:'),
    f.el,
    h('button', { class: 'primary secondary', onclick: () => {
      const name = f.input.value.trim(); if (!name) return f.input.focus();
      const d = touch({ id: uid(), name }); data.devices.push(d); saveData(); selectDevice(d.id);
    } }, 'Gerät anlegen'));
}
function selectDevice(id) {
  ui.deviceId = id;
  const exs = alive(data.exercises).filter((e) => e.deviceId === id);
  if (!exs.some((e) => e.id === ui.exerciseId)) ui.exerciseId = exs.length === 1 ? exs[0].id : null;
  saveUi(); closeSheet(); prefill(); render();
  if (!ui.exerciseId) pickExercise();
}
function pickExercise() {
  if (!byId(data.devices, ui.deviceId)) return pickDevice();
  const list = alive(data.exercises).filter((e) => e.deviceId === ui.deviceId).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const f = field('Neue Übung', { placeholder: 'z. B. Sitzend', autocomplete: 'off' });
  const n = field('Sätze', { type: 'number', inputmode: 'numeric', value: '3' });
  const t = field('Wdh.', { type: 'number', inputmode: 'numeric', value: '12' });
  const w = field('kg', { type: 'number', inputmode: 'decimal', step: '0.5', placeholder: 'opt.' });
  openSheet('Übung wählen',
    list.map((e) => h('button', { class: 'opt' + (e.id === ui.exerciseId ? ' on' : ''), onclick: () => selectExercise(e.id) }, e.name, h('span', { class: 'sub' }, sollText(e)))),
    f.el, h('div', { class: 'group-label' }, 'Soll'), h('div', { class: 'grid3' }, n.el, t.el, w.el),
    h('div', { class: 'note' }, 'Einstellungen wie Sitz oder Arme legst du danach unter „Übungen“ fest.'),
    h('button', { class: 'primary secondary', onclick: () => {
      const name = f.input.value.trim(); if (!name) return f.input.focus();
      const e = touch({ id: uid(), deviceId: ui.deviceId, name, targetSets: Math.round(num(n.input.value)) || 3, target: Math.round(num(t.input.value)) || 12, ...(w.input.value !== '' ? { targetWeight: num(w.input.value) } : {}) });
      data.exercises.push(e); saveData(); selectExercise(e.id);
    } }, 'Übung anlegen'));
}
function selectExercise(id) { ui.exerciseId = id; saveUi(); closeSheet(); prefill(); render(); }
$('#pick-device').addEventListener('click', pickDevice);
$('#pick-exercise').addEventListener('click', pickExercise);

/* ---------- Geräte-Einstellung (Sitz, Arme …) ---------- */
function editSetup(ex, after) {
  let rows = setupList(ex.setup).map((x) => ({ ...x }));
  if (!rows.length) rows.push({ name: 'Sitz', value: '' });
  const box = h('div', { class: 'list' });
  const draw = () => box.replaceChildren(...rows.map((r, i) => {
    const n = field(i ? '' : 'Was', { value: r.name, placeholder: 'z. B. Sitz', autocomplete: 'off' });
    const v = field(i ? '' : 'Stufe', { value: r.value, placeholder: 'z. B. 4', autocomplete: 'off' });
    n.input.addEventListener('input', () => (r.name = n.input.value));
    v.input.addEventListener('input', () => (r.value = v.input.value));
    return h('div', { class: 'setup-row' }, n.el, v.el,
      h('button', { class: 'del', 'aria-label': 'Zeile entfernen', onclick: () => { rows.splice(i, 1); draw(); } }, '✕'));
  }));
  const add = (name = '') => { rows.push({ name, value: '' }); draw(); const ins = box.querySelectorAll('input'); ins[ins.length - (name ? 1 : 2)]?.focus(); };
  draw();
  openSheet(`Einstellung: ${ex.name}`,
    h('div', { class: 'note' }, 'Wie das Gerät für diese Übung eingestellt ist. Wird bei jedem Satz mitgespeichert.'),
    box,
    h('div', { class: 'quick' }, ['Sitz', 'Rückenlehne', 'Arme', 'Beine', 'Polster', 'Griff'].map((q) => h('button', { onclick: () => add(q) }, '+ ' + q)),
      h('button', { onclick: () => add() }, '+ Eigene')),
    h('button', { class: 'primary', onclick: () => {
      ex.setup = rows.map((r) => ({ name: r.name.trim(), value: r.value.trim() })).filter((r) => r.name);
      touch(ex); saveData(); closeSheet(); render(); toast('Einstellung gespeichert');
      if (after) after();
    } }, 'Speichern'));
}

/* ---------- Verlauf ---------- */
// Auf-/zugeklappte Trainings im Verlauf (Standard: nur das neueste offen)
const histOpen = new Map();
function renderHistory() {
  const sets = alive(data.sets).sort((a, b) => b.ts.localeCompare(a.ts));
  const box = $('#history-list');
  if (!sets.length) return box.replaceChildren(h('div', { class: 'empty' }, 'Noch keine Sätze gespeichert.'));
  // Gruppen: ein Training (Session) oder, bei älteren Sätzen ohne Training, ein Tag
  const groups = new Map();
  for (const s of sets) {
    const k = s.sessionId && byId(data.sessions, s.sessionId) ? 's:' + s.sessionId : 'd:' + new Date(s.ts).toDateString();
    if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s);
  }
  box.replaceChildren(...[...groups.entries()].map(([k, list], gi) => {
    const d = new Date(list[0].ts);
    const sess = k.startsWith('s:') ? byId(data.sessions, k.slice(2)) : null;
    const date = d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    const when = sess ? (sess.endedAt ? `${fmtTime(sess.startedAt)}–${fmtTime(sess.endedAt)} · ${fmtDur(new Date(sess.endedAt) - new Date(sess.startedAt))}` : `seit ${fmtTime(sess.startedAt)} · läuft`) : 'ohne Training';
    const open = histOpen.has(k) ? histOpen.get(k) : gi === 0;
    return h('div', { class: 'day' + (open ? ' open' : '') },
      h('button', { class: 'day-head', 'aria-expanded': String(open), onclick: () => { histOpen.set(k, !open); renderHistory(); } },
        h('div', { class: 'sess-title' }, date, h('small', {}, when)),
        h('span', { class: 'day-sum' }, `${nSets(list.length)} · ${fmtNum(volume(list))} kg`, h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))),
      !open ? null : list.map((s) => h('button', { class: 'item', onclick: () => editSet(s) },
        h('div', {}, `${s.device ? s.device + ' · ' : ''}${s.exercise}`, h('div', { class: 'sub' }, new Date(s.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + (setupText(s.setup) ? ' · ' + setupText(s.setup) : ''))),
        h('div', { class: 'val' + (s.reps < s.target ? ' miss' : '') }, `${s.reps}/${s.target} × ${fmtNum(s.weight)} kg`))));
  }));
}
function editSet(s) {
  const r = field('Ist', { type: 'number', inputmode: 'numeric', value: s.reps });
  const t = field('Soll', { type: 'number', inputmode: 'numeric', value: s.target });
  const w = field('Gewicht (kg)', { type: 'number', inputmode: 'decimal', step: '0.5', value: s.weight });
  openSheet(`${s.exercise} bearbeiten`,
    h('div', { class: 'grid2' }, r.el, t.el), w.el,
    h('button', { class: 'primary', onclick: () => {
      Object.assign(s, { reps: Math.round(num(r.input.value)), target: Math.round(num(t.input.value)), weight: num(w.input.value) });
      touch(s); saveData(); closeSheet(); render(); toast('Gespeichert');
    } }, 'Speichern'),
    h('button', { class: 'primary danger', onclick: () => { if (confirm('Satz löschen?')) { s.deleted = true; touch(s); saveData(); closeSheet(); render(); toast('Gelöscht'); } } }, 'Satz löschen'));
}

/* ---------- Übungen verwalten ---------- */
function renderManage() {
  const devs = alive(data.devices).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const box = $('#manage-list');
  if (!devs.length) return box.replaceChildren(h('div', { class: 'empty' }, 'Noch keine Geräte. Leg unten dein erstes Gerät an.'));
  box.replaceChildren(...devs.map((d) => h('div', { class: 'day' },
    h('button', { class: 'item day-head', onclick: () => editDevice(d) }, d.name, h('span', {}, 'bearbeiten')),
    alive(data.exercises).filter((e) => e.deviceId === d.id).sort((a, b) => a.name.localeCompare(b.name, 'de'))
      .map((e) => h('button', { class: 'item', onclick: () => editExercise(e) }, h('div', {}, e.name, setupText(e.setup) ? h('div', { class: 'sub' }, setupText(e.setup)) : null), h('span', { class: 'sub' }, sollText(e)))),
    h('button', { class: 'item accent', onclick: () => { ui.deviceId = d.id; saveUi(); pickExercise(); } }, '+ Übung hinzufügen'))));
}
function editDevice(d) {
  const f = field('Name', { value: d.name });
  openSheet('Gerät bearbeiten', f.el,
    h('button', { class: 'primary', onclick: () => { const n = f.input.value.trim(); if (!n) return; d.name = n; touch(d); saveData(); closeSheet(); render(); } }, 'Speichern'),
    h('button', { class: 'primary danger', onclick: () => {
      if (!confirm(`„${d.name}“ und seine Übungen löschen? Gespeicherte Sätze bleiben im Verlauf.`)) return;
      d.deleted = true; touch(d);
      data.exercises.filter((e) => e.deviceId === d.id).forEach((e) => { e.deleted = true; touch(e); });
      saveData(); closeSheet(); render();
    } }, 'Gerät löschen'));
}
function editExercise(e) {
  const f = field('Name', { value: e.name });
  const n = field('Sätze', { type: 'number', inputmode: 'numeric', value: e.targetSets ?? 3 });
  const t = field('Wdh.', { type: 'number', inputmode: 'numeric', value: e.target ?? 12 });
  const w = field('kg', { type: 'number', inputmode: 'decimal', step: '0.5', value: e.targetWeight ?? '', placeholder: 'opt.' });
  const apply = () => {
    const nm = f.input.value.trim(); if (!nm) { f.input.focus(); return false; }
    e.name = nm; e.targetSets = Math.max(1, Math.round(num(n.input.value)) || 3); e.target = Math.round(num(t.input.value)) || 12;
    if (w.input.value === '') delete e.targetWeight; else e.targetWeight = num(w.input.value);
    touch(e); saveData(); return true;
  };
  openSheet('Übung bearbeiten', f.el, h('div', { class: 'group-label' }, 'Soll'), h('div', { class: 'grid3' }, n.el, t.el, w.el),
    h('div', { class: 'group-label' }, 'Einstellung am Gerät'),
    h('button', { class: 'setup', onclick: () => { if (apply()) editSetup(e, () => editExercise(e)); } },
      h('span', { class: 'setup-vals' }, ...setupTags(e.setup)), h('span', { class: 'setup-edit' }, 'ändern')),
    h('button', { class: 'primary', onclick: () => { if (apply()) { closeSheet(); render(); } } }, 'Speichern'),
    h('button', { class: 'primary danger', onclick: () => { if (!confirm(`„${e.name}“ löschen?`)) return; e.deleted = true; touch(e); saveData(); closeSheet(); render(); } }, 'Übung löschen'));
}
$('#add-device').addEventListener('click', pickDevice);

/* ---------- Einstellungen ---------- */
function openSettings() {
  const tok = field('GitHub-Token', { type: 'password', value: settings.token, placeholder: 'github_pat_…', autocomplete: 'off' });
  const repo = field('Daten-Repo', { value: settings.repo, autocomplete: 'off' });
  const path = field('Datei', { value: settings.path, autocomplete: 'off' });
  const status = h('div', { class: 'note' }, syncText());
  openSheet('Einstellungen',
    h('div', { class: 'note' }, 'Deine Sätze werden auf dem Handy gespeichert und mit einer JSON-Datei in deinem privaten GitHub-Repo abgeglichen. Dafür brauchst du einen „Fine-grained token“, der nur Zugriff auf das Daten-Repo hat (Repository permissions → Contents: Read and write). ',
      h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Token erstellen')),
    tok.el, repo.el, path.el, status,
    h('div', { class: 'note' }, `App-Version ${APP_VERSION}`),
    h('button', { class: 'primary', onclick: async () => {
      settings = { token: tok.input.value.trim(), repo: repo.input.value.trim(), path: path.input.value.trim() || 'data.json' };
      saveSettings(); status.textContent = 'Synchronisiere …';
      await sync(true); status.textContent = syncText();
    } }, 'Speichern & synchronisieren'),
    h('button', { class: 'primary secondary', onclick: exportData }, 'Daten als Datei exportieren'));
}
$('#open-settings').addEventListener('click', openSettings);
$('#sync-badge').addEventListener('click', () => (settings.token ? sync(true) : openSettings()));

function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  h('a', { href: url, download: `fitness-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- GitHub-Sync ---------- */
let syncState = { status: 'idle', at: localStorage.getItem('ft-synced-at'), error: '' };
function syncText() {
  if (!settings.token) return 'Kein Token: Daten liegen nur auf diesem Handy.';
  if (syncState.status === 'busy') return 'Synchronisiere …';
  if (syncState.status === 'error') return 'Fehler: ' + syncState.error;
  if (!navigator.onLine) return 'Offline: wird später hochgeladen.';
  return syncState.at ? `Zuletzt synchronisiert: ${new Date(syncState.at).toLocaleString('de-DE')}` : 'Noch nicht synchronisiert.';
}
function renderBadge() {
  const b = $('#sync-badge');
  b.className = 'icon-btn';
  if (!settings.token) { b.textContent = 'Nur lokal'; b.classList.add('warn'); }
  else if (syncState.status === 'busy') b.textContent = 'Sync …';
  else if (syncState.status === 'error') { b.textContent = 'Sync-Fehler'; b.classList.add('warn'); }
  else if (dirty) { b.textContent = navigator.onLine ? 'Ausstehend' : 'Offline'; b.classList.add('warn'); }
  else { b.textContent = 'Gesichert ✓'; b.classList.add('ok'); }
}

const b64enc = (str) => { const bytes = new TextEncoder().encode(str); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

function merge(a, b) {
  const out = empty();
  for (const key of ['devices', 'exercises', 'sets', 'sessions']) {
    const m = new Map();
    for (const x of [...(a[key] || []), ...(b[key] || [])]) {
      const cur = m.get(x.id);
      if (!cur || (x.updatedAt || '') > (cur.updatedAt || '')) m.set(x.id, x);
    }
    out[key] = [...m.values()];
  }
  out.sets.sort((x, y) => x.ts.localeCompare(y.ts));
  return out;
}

async function gh(method, url, body) {
  const res = await fetch('https://api.github.com/repos/' + settings.repo + url, {
    method, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + settings.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) { const e = new Error(res.status === 401 ? 'Token ungültig' : res.status === 403 ? 'Kein Zugriff (Token-Rechte prüfen)' : `GitHub ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}

let syncing = null, syncTimer;
function scheduleSync() { renderBadge(); clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), 1500); }

async function sync(manual = false) {
  if (!settings.token || !settings.repo) { renderBadge(); if (manual) openSettings(); return; }
  if (!navigator.onLine) { renderBadge(); if (manual) toast('Offline – später erneut'); return; }
  if (syncing) return syncing;
  syncing = (async () => {
    syncState.status = 'busy'; renderBadge();
    const path = '/contents/' + settings.path.split('/').map(encodeURIComponent).join('/');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const file = await gh('GET', path);
        let remote = empty(), sha;
        if (file) {
          sha = file.sha;
          let content = file.content;
          if (!content && file.size > 0) content = (await gh('GET', '/git/blobs/' + file.sha)).content;
          if (content) remote = Object.assign(empty(), JSON.parse(b64dec(content)));
        }
        const merged = merge(data, remote);
        const text = JSON.stringify(merged, null, 1);
        data = merged; saveData(false);
        if (file && text === JSON.stringify(merge(remote, empty()), null, 1)) break; // nichts Neues
        try {
          const n = alive(merged.sets).length;
          await gh('PUT', path, { message: `Training aktualisiert (${n} Sätze)`, content: b64enc(text + '\n'), ...(sha ? { sha } : {}) });
          break;
        } catch (e) { if (e.status === 409 || e.status === 422) continue; throw e; }
      }
      dirty = false; localStorage.setItem('ft-dirty', '0');
      syncState = { status: 'ok', at: now(), error: '' }; localStorage.setItem('ft-synced-at', syncState.at);
      if (manual) toast('Synchronisiert');
    } catch (e) {
      syncState.status = 'error'; syncState.error = e.message || 'Netzwerkfehler';
      if (manual) toast('Sync fehlgeschlagen: ' + syncState.error);
    } finally { syncing = null; render(); }
  })();
  return syncing;
}
window.addEventListener('online', () => sync());
window.addEventListener('offline', renderBadge);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { autoEnd(); render(); sync(); } });

/* ---------- Start ---------- */
function render() {
  renderBadge();
  if (view === 'training') renderTraining();
  else if (view === 'history') renderHistory();
  else renderManage();
}
/* ---------- Version ---------- */
document.querySelectorAll('.version').forEach((el) => (el.textContent = `Version ${APP_VERSION}`));
(function versionCheck() {
  const seen = localStorage.getItem('ft-version');
  if (seen && seen !== APP_VERSION) setTimeout(() => toast(`Aktualisiert auf Version ${APP_VERSION}`), 400);
  localStorage.setItem('ft-version', APP_VERSION);
})();

autoEnd();
prefill();
render();
sync();
if ('serviceWorker' in navigator) {
  // Updates schnell holen: sw.js nie aus dem Browsercache, bei jedem Öffnen nachsehen,
  // und sobald eine neue Version aktiv ist, einmal neu laden.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}

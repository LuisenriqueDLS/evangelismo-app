'use strict';
/* Ministerio de Evangelismo · Revival Youth
   App estática (sin compilar) conectada a Supabase. */
const C = window.APP_CONFIG;
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
const $app = document.getElementById('app');

/* ---------- constantes ---------- */
const STEPS = ['Escuela de nuevos creyentes', 'Bautismo', 'Con mentor', 'Instituto de liderazgo', 'Retiro de liberación', 'Comenzó a servir'];
const STEP_DONE = {
  'Escuela de nuevos creyentes': 'Esta alma ya pasó por la Escuela de nuevos creyentes.',
  'Bautismo': 'Esta alma ya se bautizó.',
  'Con mentor': 'Esta alma ya tiene mentor.',
  'Instituto de liderazgo': 'Esta alma ya pasó por el Instituto de liderazgo.',
  'Retiro de liberación': 'Esta alma ya fue al Retiro de liberación.',
  'Comenzó a servir': 'Esta alma ya comenzó a servir.'
};
const TEST_TYPES = ['Sanidad', 'Liberación', 'Milagro', 'Palabra de ciencia', 'Palabra de sabiduría', 'Señal'];
const LEVELS = ['Nueva', 'Contactada', 'Visita confirmada', 'Visitó la iglesia', 'En la visión'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// Verde / azul / amarillo / rojo: contacto, conexión, afirmación
const TH = [[75, 50, 25], [60, 40, 20], [50, 30, 15]];
const PIN_MSG = {
  bad: 'PIN incorrecto. Inténtalo de nuevo.',
  locked: 'Demasiados intentos. Espera 15 minutos o pídele ayuda al administrador.',
  nopin: 'Todavía no tienes PIN. Pídeselo al administrador.',
  not_yours: 'Esa alma no está asignada a ti.'
};

/* ---------- utilidades ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const todayRD = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysSince = (iso) => Math.round((Date.parse(todayRD() + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 864e5);
const fmt = (iso) => iso ? `${+iso.slice(8, 10)} ${MES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '—';
const fmt12 = (t) => { if (!t) return '—'; const [h, m] = t.split(':'); const n = +h; return `${n % 12 || 12}:${m} ${n < 12 ? 'a. m.' : 'p. m.'}`; };
const digits = (s) => String(s || '').replace(/\D/g, '');
const pc = (a, b) => b ? Math.round(a * 100 / b) : 0;
const stage = (s) => s.current_step || LEVELS[s.level];
const errText = (e) => (e && (e.message || e.error_description)) || 'Ocurrió un error. Inténtalo de nuevo.';

function histText(h) {
  const act = h.activity ? ' al ' + h.activity : '';
  const note = h.comment ? ' — ' + h.comment : '';
  switch (h.kind) {
    case 'registro': return 'Registrada en el evangelismo';
    case 'llamada': case 'whatsapp': {
      const k = h.kind === 'llamada' ? 'Llamada' : 'WhatsApp';
      return h.confirmed ? `${k}: confirmó visita${act} el ${fmt(h.planned_for)}${note}` : `${k}: no confirmó visita${note}`;
    }
    case 'visita': return 'Visita: asistió' + act + note;
    case 'paso': return 'Paso en la visión: ' + h.step + note;
    default: return h.comment || h.kind;
  }
}

/* ---------- estado ---------- */
const S = { view: 'home', toast: '', picker: null, modal: null, f: {}, busy: false, done: null, loading: true };
const P = { teams: [], outings: [], activities: [], members: [], member: null, pin: '', souls: null, soul: null, detail: null, unlocked: false, dup: null, err: '' };
const T = {
  loaded: false, user: null, me: null, isAdmin: false, ledTeam: null, denied: false, tab: 'stats', period: 90,
  viewTeam: '', teamFilter: '', stage: '', evOpen: '', teams: [], members: [], souls: [], visits: {}, stepsBy: {},
  tests: [], acts: [], outings: [], conf: [], loginMsg: ''
};
const isStaffRoute = () => location.hash.startsWith('#/panel');

function render() {
  const a = document.activeElement;
  const id = a && a.id, pos = a && a.selectionStart;
  try { $app.innerHTML = layout(); } catch (e) { console.error(e); $app.innerHTML = `<main class="wrap"><div class="alert">Error al mostrar la pantalla: ${esc(e.message)}</div></main>`; return; }
  if (id) { const e = document.getElementById(id); if (e) { e.focus(); try { e.setSelectionRange(pos, pos); } catch (_) { /* select/date */ } } }
}
const toast = (m) => { S.toast = m; render(); };

/* ---------- piezas de interfaz ---------- */
const chip = (label, on, act, arg, cls = '') => `<button type="button" class="chip ${cls} ${on ? 'on' : ''}" data-act="${act}" data-arg="${esc(arg)}">${esc(label)}</button>`;
const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
const field = (label, key, attrs = '') => `<label class="lab">${label}<input class="inp" id="f_${key}" data-f="${key}" value="${esc(S.f[key] || '')}" ${attrs}></label>`;
const area = (label, key, ph = '') => `<label class="lab">${label}<textarea class="inp" id="f_${key}" data-f="${key}" placeholder="${esc(ph)}">${esc(S.f[key] || '')}</textarea></label>`;
const tierOf = (p, has) => !has ? { tag: 'Sin datos', bg: '#e5e5e5', fg: '#333', bar: '#bbb' }
  : p >= 75 ? { tag: 'Excelente', bg: '#15803d', fg: '#fff', bar: '#15803d' }
  : p >= 50 ? { tag: 'Bueno', bg: '#1d4ed8', fg: '#fff', bar: '#1d4ed8' }
  : p >= 25 ? { tag: 'Regular', bg: '#facc15', fg: '#040404', bar: '#facc15' }
  : { tag: 'Bajo', bg: '#b91c1c', fg: '#fff', bar: '#b91c1c' };
function rate(a, b, th) {
  if (b < 5) return { txt: 'Pocos datos', sub: `${a} de ${b}`, bg: '#e5e5e5', fg: '#333', rank: -1 };
  const q = pc(a, b); const r = q >= th[0] ? 0 : q >= th[1] ? 1 : q >= th[2] ? 2 : 3;
  const c = [['#15803d', '#fff'], ['#1d4ed8', '#fff'], ['#facc15', '#040404'], ['#b91c1c', '#fff']][r];
  return { txt: q + '%', sub: `${a} de ${b}`, bg: c[0], fg: c[1], rank: r };
}
const rateCell = (r) => `<td><div class="ratecell"><span class="tag" style="background:${r.bg};color:${r.fg};font-size:13px">${esc(r.txt)}</span><span class="muted" style="font-size:12px">${esc(r.sub)}</span></div></td>`;
const timeline = (items) => items.map((h, i) => `<div class="tl"><div class="dot"><i></i><u class="${i === items.length - 1 ? 'end' : ''}"></u></div><div class="txt"><b>${esc(fmt(h.date))}</b><span>${esc(histText(h))}</span></div></div>`).join('');
const testBlocks = (list) => list.map((t) => `<div class="test"><b>${esc(fmt(t.date))} · ${esc(t.type)}</b><span>${esc(t.body)}</span></div>`).join('');
const dayChip = (o, first) => `<div class="row" style="flex-wrap:nowrap"><div class="date ${first ? 'first' : ''}"><b>${esc(o.outing_date.slice(8, 10))}</b><span>${MES[+o.outing_date.slice(5, 7) - 1]}</span></div><div><b>${esc(o.place)}</b><div class="muted">${fmt(o.outing_date)} · ${fmt12(o.outing_time)}${first ? ' · Próxima' : ''}</div></div></div>`;

function layout() {
  const staff = isStaffRoute();
  const head = `<header class="top"><a class="brand" href="#/"><img src="assets/logo.webp" alt="Revival Youth"><span>Ministerio de Evangelismo</span></a>
  <nav><a class="pill ${staff ? '' : 'on'}" href="#/">Evangelista</a><a class="pill ${staff ? 'on' : ''}" href="#/panel">Líderes y admin</a></nav></header>`;
  const t = S.toast ? `<div class="toast" role="status"><span>${esc(S.toast)}</span><button class="ghost" data-act="closeToast">Cerrar</button></div>` : '';
  const body = S.loading ? '<main class="wrap"><p class="muted">Cargando…</p></main>' : (staff ? staffView() : portalView());
  return head + t + body + pickerView() + modalView() + dupView();
}

function pickerView() {
  if (!S.picker) return '';
  return `<div class="overlay"><div class="modal" role="dialog"><div class="row between"><h3>${esc(S.picker.title)}</h3><button class="ghost" data-act="closePicker">Cancelar</button></div>
  ${S.picker.items.map((it, i) => `<button class="ghost soulbtn" data-act="pickItem" data-arg="${i}">${esc(it.label)}</button>`).join('')}</div></div>`;
}
function dupView() {
  if (!P.dup || isStaffRoute()) return '';
  return `<div class="overlay"><div class="modal" role="alertdialog"><span class="tag" style="background:#facc15;align-self:flex-start;padding:6px 12px;font-size:13px">Posible alma repetida</span>
  <h3 style="font-size:22px">Ese teléfono ya está registrado</h3>
  <p style="margin:0;color:#444;line-height:1.5">Esta persona podría estar registrada desde el ${esc(fmt(P.dup.registered_on))}, asignada a ${esc(P.dup.owner_name)}${P.dup.team_id ? ' (' + esc(P.dup.team_id) + ')' : ''}. Verifica antes de guardar para no duplicarla.</p>
  <button class="btn" data-act="dupCancel">Revisar el número</button><button class="ghost" data-act="dupForce">Es otra persona, registrar igual</button></div></div>`;
}

/* =====================================================================
   PORTAL DEL EVANGELISTA
   ===================================================================== */
function portalView() {
  if (P.err) return `<main class="wrap"><div class="alert">${esc(P.err)}</div><button class="btn" data-act="reload">Reintentar</button></main>`;
  switch (S.view) {
    case 'reg': return regView();
    case 'seg': return segView();
    case 'done': return doneView();
    default: return homeView();
  }
}
function homeView() {
  const outs = P.outings.slice(0, 4).map((o, i) => dayChip(o, i === 0)).join('') || '<span class="muted">No hay salidas programadas todavía.</span>';
  return `<main class="wrap"><div><div class="muted">Portal del evangelista · sin usuario ni contraseña</div><h1>¿Qué vas a hacer hoy?</h1></div>
  <button class="big solid" data-act="start" data-arg="reg"><svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/></svg><span><b>Registrar nuevas almas</b><span>Persona que acabas de evangelizar</span></span></button>
  <button class="big line" data-act="start" data-arg="seg"><svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#040404" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/></svg><span><b>Actualizar seguimiento</b><span>Llamada, WhatsApp, visita o paso en la visión</span></span></button>
  <div class="card"><h2>Próximas salidas programadas</h2>${outs}</div></main>`;
}
function teamAndMember(withPin) {
  const m = P.member;
  return `<div class="card"><b>1. Elige tu equipo</b><div class="grid3">${P.teams.map((t) => chip(t, S.f.team === t, 'pickTeam', t, 'team')).join('')}</div>
  ${S.f.team ? `<label class="lab"><b>2. Selecciona tu nombre</b><select class="inp" id="f_memberId" data-f="memberId" data-change="chooseMember">${opt('', P.members.length ? 'Elige tu nombre' : 'Este equipo no tiene integrantes', S.f.memberId || '')}${P.members.map((x) => opt(x.id, x.full_name, S.f.memberId)).join('')}</select></label>` : ''}</div>`;
}
function testimonyFields() {
  return `<div style="font-size:14px;font-weight:500">¿Hay un testimonio?</div>
  <div class="grid2">${chip('No', (S.f.hasTest || 'no') === 'no', 'setf', 'hasTest|no')}${chip('Sí, hay testimonio', S.f.hasTest === 'si', 'setf', 'hasTest|si')}</div>
  ${S.f.hasTest === 'si' ? `<label class="lab">Tipo de testimonio *<select class="inp" id="f_testType" data-f="testType"><option value="">Elige el tipo</option>${TEST_TYPES.map((x) => opt(x, x, S.f.testType)).join('')}</select></label>${area('Describe el testimonio *', 'testimonio', '¿Qué hizo Dios en la vida de esta persona?')}` : ''}`;
}
function regView() {
  const m = P.member;
  let form = '';
  if (m) {
    const first = P.outings[0];
    const oid = S.f.outingId === undefined ? (first ? first.id : '__otro') : S.f.outingId;
    form = `<div class="card"><b>3. Lugar de hoy</b>
    <select class="inp" id="f_outingId" data-f="outingId" data-live>${P.outings.map((o) => opt(o.id, `${o.place} · ${fmt(o.outing_date)}`, oid)).join('')}${opt('__otro', 'Otro lugar…', oid)}</select>
    ${oid === '__otro' ? field('Escribe el lugar', 'place', 'placeholder="Ej. Parque Mirador Sur"') : ''}
    <b style="margin-top:6px">4. Datos del alma</b>
    ${field('Nombre completo *', 'nombre', 'placeholder="Ej. José Martínez" autocomplete="off"')}
    ${field('Teléfono *', 'tel', 'type="tel" inputmode="tel" placeholder="809-000-0000"')}
    ${field('Correo electrónico (opcional)', 'correo', 'type="email" placeholder="nombre@correo.com"')}
    ${field('Dirección residencial', 'dir', 'placeholder="Calle, número, sector"')}
    <div style="font-size:14px;font-weight:500">¿Confesó a Jesús? *</div>
    <div class="grid2">${chip('Sí, confesó', S.f.confeso === 'si', 'setf', 'confeso|si')}${chip('Todavía no', S.f.confeso === 'no', 'setf', 'confeso|no')}</div>
    ${testimonyFields()}
    <button class="btn" data-act="saveSoul" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Guardando…' : 'Guardar alma'}</button></div>`;
  }
  return `<main class="wrap"><div><button class="ghost" data-act="goHome">← Volver</button></div><h1>Registrar nueva alma</h1>${teamAndMember()}${form}</main>`;
}
function confirmedGroups(souls) {
  const g = {};
  souls.filter((s) => s.confirmed_for && s.confirmed_for >= todayRD()).forEach((s) => {
    const k = s.confirmed_for + '|' + (s.confirmed_activity || 'Actividad');
    (g[k] = g[k] || { title: `${s.confirmed_activity || 'Actividad'} · ${fmt(s.confirmed_for)}`, items: [] }).items.push(s);
  });
  return Object.keys(g).sort().map((k) => g[k]);
}
function segView() {
  const m = P.member;
  let body = '';
  if (m && !P.unlocked) {
    body = `<div class="card"><label class="lab"><b>3. Escribe tu PIN de 4 dígitos</b><input class="inp" id="f_pin" data-f="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••" value="${esc(S.f.pin || '')}" style="text-align:center;letter-spacing:.5em;font-size:22px"></label>
    ${P.msg ? `<div class="alert" role="alert">${esc(P.msg)}</div>` : ''}
    <button class="btn" data-act="checkPin" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Verificando…' : 'Ver mis almas'}</button>
    <div class="muted">¿Se te olvidó el PIN? Pídeselo al administrador.</div></div>`;
  } else if (m && P.unlocked && !P.soul) {
    const q = norm(S.f.q).trim();
    const list = P.souls.filter((s) => !q || norm(s.full_name).includes(q));
    const groups = confirmedGroups(P.souls);
    const total = groups.reduce((t, g) => t + g.items.length, 0);
    body = `<div class="card edge"><div class="row" style="align-items:baseline"><span style="font:600 42px 'Space Grotesk',system-ui,sans-serif">${total}</span><b>almas confirmadas para lo que viene</b></div>
    ${groups.map((g) => `<div class="info" style="display:flex;flex-direction:column;gap:6px"><div class="row between"><b>${esc(g.title)}</b><b>${g.items.length}</b></div>${g.items.map((s) => `<span>${esc(s.full_name)} · ${esc(s.phone)}</span>`).join('')}</div>`).join('')}</div>
    <div class="card"><label class="lab"><b>3. Busca el alma</b><input class="inp" id="f_q" data-f="q" data-live value="${esc(S.f.q || '')}" placeholder="Escribe parte del nombre" autocomplete="off"></label>
    <div class="muted">${P.souls.length} ${P.souls.length === 1 ? 'alma asignada a ti' : 'almas asignadas a ti'}</div>
    ${!list.length ? '<div class="alert">No hay almas registradas bajo ese nombre en tu lista.</div>' : ''}
    ${list.map((s) => `<button class="ghost soulbtn" data-act="openMySoul" data-arg="${esc(s.id)}"><b>${esc(s.full_name)}</b><span class="muted">${esc(stage(s))}</span></button>`).join('')}</div>`;
  } else if (m && P.soul) {
    body = soulCard();
  }
  return `<main class="wrap"><div><button class="ghost" data-act="goHome">← Volver</button></div><h1>Actualizar seguimiento</h1>${P.soul ? '' : teamAndMember()}${body}</main>`;
}
function soulCard() {
  const s = P.soul, d = P.detail || { history: [], testimonies: [] };
  const a = S.f.action;
  const done = s.steps || [];
  let form = '';
  if (a === 'llamada' || a === 'whatsapp') {
    form = area('Comentario', 'comentario', '¿Cómo te fue? ¿Alguna petición de oración?')
      + `<div class="grid2">${chip('Confirmó visita', S.f.confirm === 'si', 'setf', 'confirm|si')}${chip('No confirmó visita', S.f.confirm === 'no', 'setf', 'confirm|no')}</div>`
      + (S.f.confirm === 'si' ? activityFields('¿A qué servicio va a venir?') : '');
  } else if (a === 'visita') {
    form = activityFields('¿A qué servicio asistió y en qué fecha? (la confirmada u otra)') + area('Comentario (opcional)', 'comentario');
  } else if (a === 'paso') {
    const rep = S.f.step && done.includes(S.f.step);
    form = `<label class="lab">Paso en la visión<select class="inp" id="f_step" data-f="step" data-live><option value="">Elige el paso</option>${STEPS.map((p) => opt(p, done.includes(p) ? p + '  ✓ Completado' : p, S.f.step)).join('')}</select></label>
    ${rep ? `<div class="alert" role="alert">${esc(STEP_DONE[S.f.step])}</div>` : ''}${area('Comentario', 'comentario')}`;
  }
  return `<div class="card"><div class="row between"><h2 style="font-size:22px">${esc(s.full_name)}</h2><button class="ghost" data-act="closeSoul">Otra alma</button></div>
  <div class="info"><span>Teléfono</span><span>${esc(s.phone)}</span><span>Correo</span><span style="overflow-wrap:anywhere">${esc(s.email || '—')}</span><span>Dirección</span><span>${esc(s.address || '—')}</span><span>Evangelizada</span><span>${esc(s.place)}, ${esc(fmt(s.evangelized_on))}</span><span>Etapa actual</span><b>${esc(stage(s))}</b></div>
  <b>Historial</b>${timeline(d.history)}
  ${d.testimonies.length ? '<b>Testimonios</b>' + testBlocks(d.testimonies) : ''}
  <b>4. ¿Qué vas a actualizar?</b>
  <div class="grid2">${chip('Llamada', a === 'llamada', 'setAction', 'llamada')}${chip('WhatsApp', a === 'whatsapp', 'setAction', 'whatsapp')}${chip('Visita', a === 'visita', 'setAction', 'visita')}${chip('Paso nuevo en la visión', a === 'paso', 'setAction', 'paso')}</div>
  ${form}
  ${a ? testimonyFields() + `<button class="btn" data-act="saveFollowup" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Guardando…' : 'Guardar seguimiento'}</button>` : ''}</div>`;
}
function activityFields(question) {
  const acts = P.activities;
  const sel = S.f.activity || (acts[0] ? acts[0].id : '');
  return `<div style="font-size:14px;font-weight:500">${esc(question)}</div>
  <div class="grid2">${acts.map((x) => chip(x.name, sel === x.id, 'setf', 'activity|' + x.id)).join('')}</div>
  <label class="lab">Fecha<input class="inp" type="date" id="f_fecha" data-f="fecha" value="${esc(S.f.fecha || todayRD())}"></label>`;
}
function doneView() {
  const d = S.done;
  return `<main class="wrap"><div class="card center"><div class="check"><svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
  <h1 style="font-size:28px">${esc(d.title)}</h1><p style="margin:0;color:#444;line-height:1.5">${esc(d.text)}</p>
  <p class="muted" style="font-style:italic;margin:0">Habrá gozo en el cielo por un pecador que se arrepiente. (Lucas 15:7)</p>
  <button class="btn" style="align-self:stretch" data-act="again" data-arg="${d.again}">${esc(d.againLabel)}</button><button class="ghost" style="align-self:stretch" data-act="goHome">Volver al inicio</button></div></main>`;
}

/* =====================================================================
   PANEL DE LÍDERES Y ADMINISTRADOR
   ===================================================================== */
const memberById = (id) => T.members.find((m) => m.id === id);
const scopeTeam = () => T.isAdmin ? T.viewTeam : T.ledTeam;
const scoped = () => { const t = scopeTeam(); return T.souls.filter((s) => !t || (memberById(s.owner_id) || {}).team_id === t); };
const inPeriod = (list) => { const lim = addDays(todayRD(), -T.period); return list.filter((s) => s.evangelized_on >= lim); };

function calc(list) {
  const n = list.length;
  const c = list.filter((s) => s.level >= 1).length;
  const v = list.filter((s) => s.level >= 3).length;
  const p = list.filter((s) => s.level >= 4).length;
  const base = list.filter((s) => s.level >= 3 && daysSince(T.visits[s.id] || s.evangelized_on) > 30);
  const done = base.filter((s) => s.level >= 4).length;
  const cs = [rate(c, n, TH[0]), rate(v, c, TH[1]), rate(done, base.length, TH[2])];
  const worst = Math.max(...cs.map((x) => x.rank));
  const names = ['Contacto', 'Conexión', 'Afirmación'];
  const help = worst < 0 ? 'Pocos datos todavía' : worst <= 1 ? 'Sin alertas' : names[cs.findIndex((x) => x.rank === worst)];
  return { n, c, v, p, cs, help };
}

function staffView() {
  if (!T.user) return loginView();
  if (T.err) return `<main class="wrap"><div class="card"><h2>No se pudieron cargar los datos</h2><div class="alert" role="alert">${esc(T.err)}</div><button class="btn" data-act="retryStaff">Reintentar</button><button class="ghost" data-act="logout">Cerrar sesión</button></div></main>`;
  if (!T.loaded) return `<main class="wrap"><p class="muted">Cargando datos… ${T.pending && T.pending.length ? 'Esperando: ' + esc(T.pending.join(', ')) : ''}</p></main>`;
  if (T.denied) return `<main class="wrap"><div class="card"><h2>Tu usuario todavía no tiene permisos</h2><p class="muted">${T.claim === 'unconfirmed' ? 'Tu correo todavía no está confirmado. Abre el mensaje que te enviamos, confirma y vuelve a entrar.' : T.claim === 'not_invited' ? 'Tu cuenta (' + esc(T.user.email) + ') existe, pero el administrador todavía no ha registrado este correo en tu ficha.' : T.me ? 'Tu ficha existe, pero todavía no eres líder de ningún equipo. Pídele al administrador que te asigne como líder en la pestaña Equipos.' : 'Tu cuenta (' + esc(T.user.email) + ') no está enlazada a un integrante.'}</p><button class="ghost" data-act="logout">Cerrar sesión</button></div></main>`;
  const tabs = T.isAdmin ? [['stats', 'Métricas'], ['teams', 'Equipos'], ['evs', 'Evangelismos'], ['conf', 'Confirmadas'], ['souls', 'Almas'], ['members', 'Integrantes'], ['cal', 'Calendario']]
    : [['stats', 'Métricas'], ['evs', 'Evangelismos'], ['conf', 'Confirmadas'], ['souls', 'Almas de mi equipo'], ['cal', 'Calendario']];
  const title = T.isAdmin ? (T.viewTeam ? 'Equipo ' + T.viewTeam : 'Ministerio completo') : 'Equipo ' + T.ledTeam;
  const who = T.isAdmin ? 'Administrador · acceso a todo' : (T.me.full_name + ' · líder, solo ve su equipo');
  const viewing = T.isAdmin && T.viewTeam && !['teams', 'members', 'cal'].includes(T.tab)
    ? `<div class="row between card dark" style="padding:12px 16px;flex-direction:row"><span style="font-size:14px">Viendo solo el equipo ${esc(T.viewTeam)} · Líder: ${esc(leaderName(T.viewTeam))}</span><button class="ghost" data-act="exitTeam">Ver todo el ministerio</button></div>` : '';
  const views = { stats: statsView, teams: teamsView, evs: evsView, conf: confView, souls: soulsView, members: membersView, cal: calView };
  return `<main class="wrap wide"><div class="row between"><div><div class="muted">${esc(who)}</div><h1>${esc(title)}</h1></div><button class="ghost" data-act="logout">Cerrar sesión</button></div>
  <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${T.tab === k ? 'on' : ''}" data-act="tab" data-arg="${k}">${l}</button>`).join('')}</div>${viewing}${views[T.tab]()}</main>`;
}
function loginView() {
  const su = S.f.mode === 'signup';
  return `<main class="wrap" style="max-width:420px;padding-top:56px"><div class="card" style="padding:28px"><h1 style="font-size:26px">${su ? 'Crear mi cuenta' : 'Acceso de líderes y administrador'}</h1>
  ${su ? '<div class="muted">Usa el mismo correo que le diste al administrador. La contraseña debe tener al menos 6 caracteres.</div>' : ''}
  ${field('Correo electrónico', 'email', 'type="email" autocomplete="username"')}
  <label class="lab">Contraseña<input class="inp" id="f_password" data-f="password" type="password" autocomplete="${su ? 'new-password' : 'current-password'}" value="${esc(S.f.password || '')}"></label>
  ${T.loginMsg ? `<div class="${T.loginOk ? 'okmsg' : 'alert'}" role="alert">${esc(T.loginMsg)}</div>` : ''}
  <button class="btn" data-act="${su ? 'signup' : 'login'}" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Un momento…' : su ? 'Crear mi cuenta' : 'Entrar'}</button>
  <button class="ghost" data-act="toggleMode">${su ? 'Ya tengo cuenta' : 'Crear mi cuenta'}</button></div></main>`;
}
const leaderName = (team) => { const t = T.teams.find((x) => x.id === team); const m = t && memberById(t.leader_id); return m ? m.full_name : 'sin asignar'; };

function statsView() {
  const all = scoped();
  const list = inPeriod(all);
  const k = calc(list);
  const periodBtns = [[7, '7 días'], [30, '30 días'], [90, '3 meses'], [365, '1 año']].map(([d, l]) => `<button class="ghost" style="${T.period === d ? 'background:#040404;color:#fff;border-color:#040404' : ''}" data-act="period" data-arg="${d}">${l}</button>`).join('');
  const card = (label, v, sub, tier, extra = '') => `<div class="card ${extra}"><div class="muted">${label}</div><div class="n kpi" style="font:600 42px 'Space Grotesk',system-ui,sans-serif">${v}</div><div class="row"><span class="tag" style="background:${tier.bg};color:${tier.fg}">${tier.tag}</span><span class="muted" style="font-size:13px">${sub}</span></div></div>`;
  const stepCnt = STEPS.map((p) => ({ p, c: list.filter((s) => (T.stepsBy[s.id] || []).includes(p)).length }));
  const vision = `<button class="card kpi edge" data-act="toggleVision" style="cursor:pointer"><span class="muted">Con paso en la visión</span><span class="n">${k.p}</span><span class="row"><span class="tag" style="background:${tierOf(pc(k.p, k.n), k.n > 0).bg};color:${tierOf(pc(k.p, k.n), k.n > 0).fg}">${tierOf(pc(k.p, k.n), k.n > 0).tag}</span><span class="muted" style="font-size:13px">${pc(k.p, k.n)}% de las almas</span></span><span style="font-size:13px;font-weight:600;text-decoration:underline">${T.vision ? 'Ocultar desglose' : 'Ver desglose'}</span></button>`;
  const visionBox = T.vision ? `<div class="card edge"><div class="row between"><h2>Desglose de los pasos en la visión</h2><button class="ghost" data-act="toggleVision">Cerrar</button></div><div class="muted">${k.p} ${k.p === 1 ? 'alma con algún paso' : 'almas con algún paso'} en este periodo. Un alma puede contar en varios pasos.</div>
  ${stepCnt.map((x) => `<div><div class="row between" style="font-size:14px"><span style="font-weight:500">${esc(x.p)}</span><span><b>${x.c}</b> · ${pc(x.c, k.p)}%</span></div><div class="bar"><i style="width:${pc(x.c, k.p)}%;background:#040404"></i></div></div>`).join('')}</div>` : '';
  const note = '<div class="muted" style="line-height:1.5">Contacto = contactadas ÷ registradas. Conexión = visitaron ÷ contactadas. Afirmación = con algún paso en la visión ÷ visitaron hace más de 30 días. Con menos de 5 almas en la base de un indicador sale "Pocos datos".</div>';
  const row = (name, extra, l) => { const c = calc(l); return `<tr><th scope="row">${esc(name)}</th>${extra}<td>${c.n}</td>${c.cs.map(rateCell).join('')}<td style="font-size:13px;font-weight:600">${esc(c.help)}</td></tr>`; };
  const teamTable = (T.isAdmin && !T.viewTeam) ? `<div class="card"><h2>Rendimiento por equipo</h2>${note}<div class="tableBox"><table class="t"><thead><tr><th>Equipo</th><th>Almas</th><th>1. Contacto</th><th>2. Conexión</th><th>3. Afirmación</th><th>Ayudar con</th></tr></thead><tbody>
  ${T.teams.map((t) => row(t.id, '', list.filter((s) => (memberById(s.owner_id) || {}).team_id === t.id))).join('')}</tbody></table></div></div>` : '';
  const scope = scopeTeam();
  const mems = T.members.filter((m) => !scope || m.team_id === scope);
  const rows = mems.map((m) => ({ m, l: list.filter((s) => s.owner_id === m.id) })).sort((a, b) => b.l.length - a.l.length);
  const memTable = `<div class="card"><h2>${T.isAdmin ? 'Rendimiento por evangelista' : 'Rendimiento de mis evangelistas'}</h2>${T.isAdmin && T.viewTeam ? note : ''}<div class="tableBox"><table class="t"><thead><tr><th>Evangelista</th><th>Equipo</th><th>Almas</th><th>1. Contacto</th><th>2. Conexión</th><th>3. Afirmación</th><th>Ayudar con</th></tr></thead><tbody>
  ${rows.map((r) => row(r.m.full_name, `<td>${esc(r.m.team_id || '—')}</td>`, r.l)).join('')}</tbody></table></div></div>`;
  return `<div class="row"><span class="muted">Periodo</span>${periodBtns}</div>
  <div class="kpis">${card('Almas evangelizadas', k.n, 'en el periodo', { tag: 'Total', bg: '#040404', fg: '#fff' })}${card('Contactadas', k.c, pc(k.c, k.n) + '% de las almas', tierOf(pc(k.c, k.n), k.n > 0))}${card('Visitaron la iglesia', k.v, pc(k.v, k.n) + '% de las almas', tierOf(pc(k.v, k.n), k.n > 0))}${vision}</div>
  ${visionBox}
  <div class="legend"><span><i style="background:#15803d"></i>Excelente 75% o más</span><span><i style="background:#1d4ed8"></i>Bueno 50–74%</span><span><i style="background:#facc15"></i>Regular 25–49%</span><span><i style="background:#b91c1c"></i>Bajo, menos de 25%</span></div>
  ${teamTable}${memTable}`;
}
function teamsView() {
  return `<div class="grid-auto">${T.teams.map((t) => {
    const ms = T.members.filter((m) => m.team_id === t.id);
    const l = T.souls.filter((s) => (memberById(s.owner_id) || {}).team_id === t.id);
    const c = calc(l);
    const tr = tierOf(pc(c.c, c.n), c.n > 0);
    return `<div class="card"><div class="row between"><h2 style="font-size:26px">${esc(t.id)}</h2><span class="tag" style="background:${tr.bg};color:${tr.fg}">${tr.tag}</span></div>
    <div class="muted">${ms.length} integrantes · ${l.length} almas · ${c.n ? pc(c.c, c.n) + '% de seguimiento' : '—'}</div>
    <label class="lab">Líder del equipo<select class="inp" data-change="setLeader" data-arg="${esc(t.id)}">${opt('', 'Sin líder asignado', t.leader_id || '')}${ms.map((m) => opt(m.id, m.full_name, t.leader_id)).join('')}</select></label>
    <button class="btn" data-act="openTeam" data-arg="${esc(t.id)}">Ver equipo</button></div>`;
  }).join('')}</div>${T.members.some((m) => !m.team_id) ? '<p class="muted">Para elegir un líder, primero asigna el integrante a ese equipo en la pestaña Integrantes.</p>' : ''}`;
}
function evsView() {
  const g = {};
  scoped().forEach((s) => { const k = s.evangelized_on + '|' + s.place; (g[k] = g[k] || []).push(s); });
  const keys = Object.keys(g).sort().reverse();
  if (!keys.length) return '<div class="card muted">Todavía no hay evangelismos registrados.</div>';
  return `<div class="muted">Toca un evangelismo para ver quiénes confesaron a Jesús y los testimonios.</div>` + keys.map((k) => {
    const l = g[k], yes = l.filter((s) => s.confessed), no = l.filter((s) => !s.confessed);
    const tests = T.tests.filter((t) => l.some((s) => s.id === t.soul_id));
    const open = T.evOpen === k;
    const names = (arr) => arr.length ? arr.map((s) => `<button class="ghost" style="text-align:left" data-act="openSoul" data-arg="${esc(s.id)}">${esc(s.full_name)}</button>`).join('') : '<span class="muted">Nadie en este evangelismo.</span>';
    return `<div class="card"><button data-act="toggleEv" data-arg="${esc(k)}" style="border:none;background:transparent;padding:0;min-height:56px;cursor:pointer;text-align:left;color:#040404;font-family:Inter,system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between">
    <span><b style="font:600 19px 'Space Grotesk',system-ui,sans-serif;display:block">${esc(l[0].place)}</b><span class="muted">${esc(fmt(l[0].evangelized_on))}</span></span>
    <span class="row" style="font-size:13px;font-weight:600"><span class="tag" style="background:#040404;color:#fff;padding:8px 12px">${l.length} datos tomados</span><span class="tag" style="background:#15803d;color:#fff;padding:8px 12px">${yes.length} confesaron</span><span class="tag" style="background:#1d4ed8;color:#fff;padding:8px 12px">${new Set(tests.map((t) => t.soul_id)).size} con testimonio</span><span>${open ? '▴' : '▾'}</span></span></button>
    ${open ? `<div class="grid-auto" style="border-top:1px solid #ececec;padding-top:16px"><div class="row" style="flex-direction:column;align-items:stretch"><b>Confesaron a Jesús</b>${names(yes)}</div><div class="row" style="flex-direction:column;align-items:stretch"><b>No confesaron todavía</b>${names(no)}</div><div class="row" style="flex-direction:column;align-items:stretch"><b>Testimonios</b>${tests.length ? tests.map((t) => `<div class="info" style="display:flex;flex-direction:column;gap:4px"><b>${esc((T.souls.find((s) => s.id === t.soul_id) || {}).full_name || '')} · ${esc(t.type)}</b><span style="color:#040404">${esc(t.body)}</span></div>`).join('') : '<span class="muted">Sin testimonios por ahora.</span>'}</div></div>` : ''}</div>`;
  }).join('');
}
function confView() {
  const g = {};
  T.conf.filter((c) => { const t = scopeTeam(); return !t || c.team_id === t; }).forEach((c) => {
    const k = c.confirmed_for + '|' + (c.activity || 'Actividad');
    (g[k] = g[k] || { title: `${c.activity || 'Actividad'} · ${fmt(c.confirmed_for)}`, items: [] }).items.push(c);
  });
  const keys = Object.keys(g).sort();
  const total = keys.reduce((t, k) => t + g[k].items.length, 0);
  return `<div class="card dark"><div class="row" style="align-items:baseline"><span style="font:600 48px 'Space Grotesk',system-ui,sans-serif">${total}</span><span>almas confirmadas para los próximos servicios${T.isAdmin && !T.viewTeam ? ', en todo el ministerio' : ', en el equipo'}</span></div></div>
  ${!keys.length ? '<div class="card muted">Todavía no hay almas confirmadas. Aparecerán aquí cuando un evangelista marque "Confirmó visita".</div>' : ''}
  <div class="grid-auto">${keys.map((k) => `<div class="card"><div class="row between"><h2>${esc(g[k].title)}</h2><span class="tag" style="background:#1d4ed8;color:#fff;font-size:15px;padding:8px 14px">${g[k].items.length}</span></div>
  ${g[k].items.map((c) => `<button class="ghost" style="text-align:left;padding:10px 12px;display:flex;flex-direction:column;align-items:flex-start;gap:2px" data-act="openSoul" data-arg="${esc(c.soul_id)}"><b>${esc(c.full_name)}</b><span class="muted" style="font-weight:400">${esc(c.phone)} · ${esc(c.owner_name)}${c.team_id ? ' (' + esc(c.team_id) + ')' : ''}</span></button>`).join('')}</div>`).join('')}</div>`;
}
function filteredSouls() {
  const q = norm(S.f.pq).trim();
  const stages = T.stage;
  return scoped().filter((s) => {
    const o = memberById(s.owner_id) || {};
    if (T.isAdmin && !T.viewTeam && T.teamFilter && o.team_id !== T.teamFilter) return false;
    if (stages && (stages === 'En la visión (cualquier paso)' ? s.level < 4 : stage(s) !== stages)) return false;
    return !q || norm(s.full_name + ' ' + (o.full_name || '')).includes(q);
  }).sort((a, b) => b.evangelized_on.localeCompare(a.evangelized_on));
}
function soulsView() {
  const list = filteredSouls();
  const stageOpts = ['', 'Nueva', 'Contactada', 'Visita confirmada', 'Visitó la iglesia', 'En la visión (cualquier paso)', ...STEPS];
  return `<div class="card"><div class="row">
  <input class="inp" id="f_pq" data-f="pq" data-live aria-label="Buscar alma o evangelista" placeholder="Buscar alma o evangelista" value="${esc(S.f.pq || '')}" style="flex:1 1 240px;width:auto">
  ${T.isAdmin && !T.viewTeam ? `<select class="inp" style="width:auto" data-change="teamFilter" aria-label="Equipo">${opt('', 'Todos los equipos', T.teamFilter)}${T.teams.map((t) => opt(t.id, t.id, T.teamFilter)).join('')}</select>` : ''}
  <select class="inp" style="width:auto" data-change="stageFilter" aria-label="Etapa">${stageOpts.map((x) => opt(x, x || 'Todas las etapas', T.stage)).join('')}</select>
  <button class="btn" data-act="download">Descargar registros</button></div>
  <div class="muted">${list.length} ${list.length === 1 ? 'alma' : 'almas'}. Toca el nombre de un alma para ver su historial.</div>
  <div class="tableBox"><table class="t" style="min-width:900px"><thead><tr><th>Alma</th><th>Teléfono</th><th>Equipo</th><th>Lugar de evangelismo</th><th>Etapa</th><th>Registrada</th><th>Asignada a</th></tr></thead><tbody>
  ${list.slice(0, 300).map((s) => { const o = memberById(s.owner_id) || {}; return `<tr><th scope="row"><button class="ghost" style="text-align:left;font-weight:600;text-decoration:underline;width:100%" data-act="openSoul" data-arg="${esc(s.id)}">${esc(s.full_name)}</button></th><td>${esc(s.phone)}</td><td>${esc(o.team_id || '—')}</td><td>${esc(s.place)}</td><td>${esc(stage(s))}</td><td>${esc(fmt(s.evangelized_on))}</td><td>${esc(o.full_name || '—')}</td></tr>`; }).join('')}</tbody></table></div>
  ${list.length > 300 ? '<div class="muted">Se muestran las primeras 300. Usa los filtros o descarga el archivo para verlas todas.</div>' : ''}</div>`;
}
function membersView() {
  const dias = (m) => daysSince(m.joined_on);
  return `<div class="card"><div class="row between"><h2>Integrantes del ministerio</h2><button class="btn" data-act="openMember" data-arg="">+ Registrar evangelista</button></div>
  <div class="tableBox"><table class="t" style="min-width:640px"><thead><tr><th>Integrante</th><th>Celular</th><th>Equipo</th><th>En la iglesia</th><th>Última actualización</th><th></th></tr></thead><tbody>
  ${T.members.map((m) => `<tr><th scope="row">${esc(m.full_name)}${m.role === 'admin' ? ' <span class="tag" style="background:#040404;color:#fff">Admin</span>' : ''}</th><td>${esc(m.phone || '—')}</td><td>${esc(m.team_id || 'Sin equipo')}</td><td>${dias(m)} días</td><td>${esc(fmt((m.updated_at || '').slice(0, 10)))}</td><td><button class="ghost" data-act="openMember" data-arg="${esc(m.id)}">Ficha</button></td></tr>`).join('')}</tbody></table></div></div>`;
}
function timeOptions(sel) {
  let o = '';
  for (let h = 5; h <= 22; h++) for (const m of ['00', '30']) { const v = `${String(h).padStart(2, '0')}:${m}`; o += opt(v, fmt12(v), sel); }
  return o;
}
function calView() {
  const outs = T.outings;
  const up = outs.filter((o) => o.outing_date >= todayRD());
  const past = outs.filter((o) => o.outing_date < todayRD()).slice(-5).reverse();
  const list = (arr, first) => arr.map((o, i) => `<div class="row">${dayChip(o, first && i === 0)}${T.isAdmin ? `<button class="ghost" style="margin-left:auto" data-act="delOuting" data-arg="${esc(o.id)}">Quitar</button>` : ''}</div>`).join('');
  const add = T.isAdmin ? `<div class="side"><div class="card"><h2>Programar salida</h2>
    <label class="lab">Fecha<input class="inp" type="date" id="f_o_date" data-f="o_date" value="${esc(S.f.o_date || '')}"></label>
    <label class="lab">Hora<select class="inp" id="f_o_time" data-f="o_time">${timeOptions(S.f.o_time || '16:00')}</select></label>
    ${field('Lugar', 'o_place', 'placeholder="Ej. Parque Mirador Sur"')}
    <button class="btn" data-act="addOuting">Agregar al calendario</button></div>
    <div class="card" style="margin-top:16px"><h2>Servicios y actividades</h2><div class="muted">Opciones que ven los evangelistas al confirmar una visita.</div>
    ${T.acts.map((a) => `<div class="row between"><span>${esc(a.name)}</span><button class="ghost" data-act="toggleAct" data-arg="${esc(a.id)}">${a.active ? 'Desactivar' : 'Activar'}</button></div>`).join('')}
    ${field('Nueva actividad', 'a_name', 'placeholder="Ej. Noche de oración"')}<button class="ghost" data-act="addAct">Agregar actividad</button></div></div>` : '';
  return `<div class="cols"><div class="grow card"><h2>Salidas programadas</h2>${list(up, true) || '<span class="muted">No hay salidas programadas.</span>'}${past.length ? '<b>Anteriores</b>' + list(past, false) : ''}</div>${add}</div>`;
}

function modalView() {
  const m = S.modal;
  if (!m || !isStaffRoute()) return '';
  if (m.type === 'soul') {
    const s = T.souls.find((x) => x.id === m.id);
    if (!s) return '';
    const o = memberById(s.owner_id) || {};
    const peers = T.members.filter((x) => x.id !== s.owner_id && (T.isAdmin || x.team_id === o.team_id));
    return `<div class="overlay"><div class="modal" role="dialog"><div class="row between"><h2 style="font-size:24px">${esc(s.full_name)}</h2><button class="ghost" data-act="closeModal">Cerrar</button></div>
    <div class="info"><span>Teléfono</span><span>${esc(s.phone)}</span><span>Correo</span><span style="overflow-wrap:anywhere">${esc(s.email || '—')}</span><span>Dirección</span><span>${esc(s.address || '—')}</span><span>Evangelismo</span><span>${esc(s.place)}, ${esc(fmt(s.evangelized_on))}</span><span>Asignada a</span><span>${esc(o.full_name || '—')}${o.team_id ? ' (' + esc(o.team_id) + ')' : ''}</span><span>Confesó a Jesús</span><span>${s.confessed ? 'Sí' : 'Todavía no'}</span><span>Etapa actual</span><b>${esc(stage(s))}</b></div>
    <h3>Historial de seguimiento</h3>${m.hist ? timeline(m.hist) : '<span class="muted">Cargando…</span>'}
    <h3>Testimonios</h3>${m.tests ? (m.tests.length ? testBlocks(m.tests) : '<span class="muted">Esta alma todavía no tiene testimonios.</span>') : ''}
    <h3>Reasignar</h3><div class="row"><select class="inp" id="f_reassign" data-f="reassign" style="flex:1 1 200px;width:auto"><option value="">Elige un integrante</option>${peers.map((x) => opt(x.id, x.full_name + (T.isAdmin && x.team_id ? ' (' + x.team_id + ')' : ''), S.f.reassign)).join('')}</select><button class="btn" data-act="reassign" data-arg="${esc(s.id)}">Reasignar</button></div></div></div>`;
  }
  if (m.type === 'member') {
    const ed = !!m.id;
    return `<div class="overlay"><div class="modal" role="dialog"><div class="row between"><h2>${ed ? 'Ficha del integrante' : 'Registrar evangelista'}</h2><button class="ghost" data-act="closeModal">Cerrar</button></div>
    ${ed ? `<div class="card dark" style="padding:16px"><div class="row" style="align-items:baseline"><span style="font:600 40px 'Space Grotesk',system-ui,sans-serif">${daysSince(S.f.m_joined || todayRD())}</span><span style="font-size:14px">días en la iglesia</span></div></div>` : ''}
    ${field('Nombre completo *', 'm_name')}${field('Celular', 'm_phone', 'type="tel"')}
    <label class="lab">Fecha de registro en la iglesia<input class="inp" type="date" id="f_m_joined" data-f="m_joined" data-live value="${esc(S.f.m_joined || '')}"></label>
    ${field('Mentores', 'm_mentors')}${field('Ministerios en los que sirve', 'm_min')}
    <label class="lab">Equipo<select class="inp" id="f_m_team" data-f="m_team"><option value="">Sin equipo</option>${T.teams.map((t) => opt(t.id, t.id, S.f.m_team)).join('')}</select></label>
    <label class="lab">${ed ? 'Nuevo PIN de seguimiento (déjalo vacío para no cambiarlo)' : 'PIN de seguimiento (4 dígitos) *'}<input class="inp" id="f_m_pin" data-f="m_pin" inputmode="numeric" maxlength="4" value="${esc(S.f.m_pin || '')}" placeholder="Ej. 4827"></label>
    <label class="lab">Correo de acceso (solo para líderes y administrador)<input class="inp" id="f_m_email" data-f="m_email" type="email" value="${esc(S.f.m_email || '')}" placeholder="correo@ejemplo.com"></label>
    <div class="muted">Con este correo la persona entra a "Líderes y admin" → "Crear mi cuenta" y queda enlazada sola.</div>
    ${ed ? `<div class="muted">Última actualización: ${esc(fmt((m.updated || '').slice(0, 10)))}</div>` : ''}
    ${m.err ? `<div class="alert" role="alert">${esc(m.err)}</div>` : ''}
    <button class="btn" data-act="saveMember" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Guardando…' : 'Guardar'}</button></div></div>`;
  }
  return '';
}

/* =====================================================================
   ACCIONES
   ===================================================================== */
const resetFlow = () => { Object.assign(P, { member: null, members: [], pin: '', souls: null, soul: null, detail: null, unlocked: false, dup: null, msg: '' }); S.f = {}; S.toast = ''; };
const clearForm = (keys) => keys.forEach((k) => { delete S.f[k]; });

const actions = {
  closeToast() { S.toast = ''; render(); },
  closePicker() { S.picker = null; render(); },
  pickItem(i) { const it = S.picker.items[+i]; S.picker = null; render(); it.run(); },
  reload() { location.reload(); },
  goHome() { resetFlow(); S.view = 'home'; S.done = null; render(); },
  start(v) { resetFlow(); S.view = v; render(); },
  again(v) {
    const m = P.member, team = S.f.team, memberId = S.f.memberId, pin = P.pin;
    S.done = null; S.view = v;
    if (v === 'reg') { clearForm(['nombre', 'tel', 'correo', 'dir', 'confeso', 'hasTest', 'testType', 'testimonio']); }
    else { P.soul = null; P.detail = null; Object.assign(S.f, { q: '' }); }
    render();
  },
  setf(arg) { const [k, ...v] = arg.split('|'); S.f[k] = v.join('|'); S.toast = ''; render(); },
  async pickTeam(t) {
    S.f.team = t; S.f.memberId = ''; P.member = null; P.unlocked = false; P.souls = null; P.soul = null; P.members = []; render();
    const { data } = await sb.rpc('portal_members', { p_team: t });
    P.members = data || []; render();
  },
  chooseMember(_, el) {
    S.f.memberId = el.value; P.member = P.members.find((m) => m.id === el.value) || null;
    P.unlocked = false; P.souls = null; P.soul = null; P.msg = ''; S.f.pin = ''; render();
  },
  async saveSoul(arg, el, force) {
    const f = S.f; if (S.busy) return;
    if (!(f.nombre || '').trim()) return toast('Falta el nombre del alma.');
    if (digits(f.tel).length < 10) return toast('Escribe el teléfono completo, con 10 dígitos.');
    if (!f.confeso) return toast('Indica si la persona confesó a Jesús.');
    const first = P.outings[0];
    const oid = f.outingId === undefined ? (first ? first.id : '__otro') : f.outingId;
    const outing = P.outings.find((o) => o.id === oid);
    const place = outing ? outing.place : (f.place || '').trim();
    if (!place) return toast('Escribe el lugar de hoy.');
    const withTest = f.hasTest === 'si';
    if (withTest && !f.testType) return toast('Elige el tipo de testimonio.');
    if (withTest && !(f.testimonio || '').trim()) return toast('Describe el testimonio o marca "No".');
    S.busy = true; S.toast = ''; render();
    try {
      if (!force) {
        const d = await sb.rpc('portal_check_phone', { p_phone: f.tel });
        if (d.error) throw d.error;
        if (d.data && d.data.length) { P.dup = d.data[0]; S.busy = false; render(); return; }
      }
      const { data, error } = await sb.rpc('portal_register_soul', {
        p_member: P.member.id, p_name: f.nombre, p_phone: f.tel, p_email: f.correo || null, p_address: f.dir || null,
        p_place: place, p_outing: outing ? outing.id : null, p_confessed: f.confeso === 'si',
        p_testimony_type: withTest ? f.testType : null, p_testimony: withTest ? f.testimonio : null
      });
      if (error) throw error;
      if (data.status !== 'ok') { S.busy = false; return toast('No se pudo guardar: ' + (data.detail || data.status)); }
      P.dup = null; S.busy = false;
      S.done = { title: '¡Alma registrada!', text: f.nombre.trim() + ' ya está en tu lista para darle seguimiento.', again: 'reg', againLabel: 'Registrar otra alma' };
      S.view = 'done'; render();
    } catch (e) { S.busy = false; toast(errText(e)); }
  },
  dupCancel() { P.dup = null; render(); },
  dupForce() { P.dup = null; actions.saveSoul(null, null, true); },
  async checkPin() {
    if (S.busy) return;
    const pin = (S.f.pin || '').trim();
    if (!/^\d{4}$/.test(pin)) { P.msg = 'El PIN tiene 4 dígitos.'; return render(); }
    S.busy = true; P.msg = ''; render();
    const { data, error } = await sb.rpc('portal_my_souls', { p_member: P.member.id, p_pin: pin });
    S.busy = false;
    if (error) { P.msg = errText(error); return render(); }
    if (data.status !== 'ok') { P.msg = PIN_MSG[data.status] || 'No se pudo verificar el PIN.'; S.f.pin = ''; return render(); }
    P.pin = pin; P.souls = data.souls; P.unlocked = true; S.f.pin = ''; S.f.q = ''; render();
  },
  async openMySoul(id) {
    const { data, error } = await sb.rpc('portal_soul_detail', { p_member: P.member.id, p_pin: P.pin, p_soul: id });
    if (error || data.status !== 'ok') return toast(error ? errText(error) : (PIN_MSG[data.status] || 'No se pudo abrir el alma.'));
    P.soul = P.souls.find((s) => s.id === id); P.detail = data;
    clearForm(['action', 'confirm', 'activity', 'fecha', 'step', 'comentario', 'hasTest', 'testType', 'testimonio']); render();
  },
  closeSoul() { P.soul = null; P.detail = null; render(); },
  setAction(a) { S.f.action = a; clearForm(['confirm', 'activity', 'fecha', 'step', 'comentario']); S.toast = ''; render(); },
  async saveFollowup() {
    const f = S.f; if (S.busy) return;
    const a = f.action, s = P.soul;
    const withTest = f.hasTest === 'si';
    const args = { p_member: P.member.id, p_pin: P.pin, p_soul: s.id, p_kind: a, p_comment: (f.comentario || '').trim() || null };
    if (a === 'llamada' || a === 'whatsapp') {
      if (!f.confirm) return toast('Indica si confirmó o no confirmó visita.');
      args.p_confirmed = f.confirm === 'si';
      if (args.p_confirmed) { args.p_activity = f.activity || (P.activities[0] && P.activities[0].id); args.p_date = f.fecha || todayRD(); }
    } else if (a === 'visita') {
      args.p_activity = f.activity || (P.activities[0] && P.activities[0].id) || null; args.p_date = f.fecha || todayRD();
    } else if (a === 'paso') {
      if (!f.step) return toast('Elige el paso en la visión.');
      if ((s.steps || []).includes(f.step)) return toast(STEP_DONE[f.step]);
      args.p_step = f.step;
    }
    if (withTest && !f.testType) return toast('Elige el tipo de testimonio.');
    if (withTest && !(f.testimonio || '').trim()) return toast('Describe el testimonio o marca "No".');
    if (withTest) { args.p_testimony_type = f.testType; args.p_testimony = f.testimonio; }
    S.busy = true; S.toast = ''; render();
    try {
      const { data, error } = await sb.rpc('portal_add_followup', args);
      if (error) throw error;
      S.busy = false;
      if (data.status === 'step_repeated') return toast(STEP_DONE[data.step] || 'Ese paso ya fue registrado.');
      if (data.status !== 'ok') return toast(PIN_MSG[data.status] || ('No se pudo guardar: ' + (data.detail || data.status)));
      const r = await sb.rpc('portal_my_souls', { p_member: P.member.id, p_pin: P.pin });
      if (r.data && r.data.status === 'ok') P.souls = r.data.souls;
      S.done = { title: '¡Seguimiento guardado!', text: s.full_name + ' — seguimiento actualizado.', again: 'seg', againLabel: 'Actualizar otra alma' };
      S.view = 'done'; render();
    } catch (e) { S.busy = false; toast(errText(e)); }
  },

  /* ---------- panel ---------- */
  toggleMode() { S.f.mode = S.f.mode === 'signup' ? '' : 'signup'; T.loginMsg = ''; T.loginOk = false; render(); },
  async signup() {
    if (S.busy) return;
    const email = (S.f.email || '').trim();
    if (!email) { T.loginMsg = 'Escribe tu correo.'; T.loginOk = false; return render(); }
    if ((S.f.password || '').length < 6) { T.loginMsg = 'La contraseña debe tener al menos 6 caracteres.'; T.loginOk = false; return render(); }
    S.busy = true; T.loginMsg = ''; render();
    const { data, error } = await sb.auth.signUp({ email, password: S.f.password });
    S.busy = false;
    if (error) { T.loginMsg = /registered|already/i.test(error.message) ? 'Ese correo ya tiene cuenta. Usa "Ya tengo cuenta".' : errText(error); T.loginOk = false; return render(); }
    S.f.password = '';
    if (data.session) { S.f.mode = ''; return loadStaff(); }
    S.f.mode = ''; T.loginOk = true; T.loginMsg = 'Cuenta creada. Te enviamos un correo para confirmarla; ábrelo, confirma y luego inicia sesión aquí.'; render();
  },
  async login() {
    if (S.busy) return;
    S.busy = true; T.loginMsg = ''; render();
    const { error } = await sb.auth.signInWithPassword({ email: (S.f.email || '').trim(), password: S.f.password || '' });
    S.busy = false; T.loginOk = false;
    if (error) { T.loginMsg = /confirm/i.test(error.message) ? 'Primero confirma tu correo: te enviamos un mensaje al crear la cuenta.' : 'Correo o contraseña incorrectos.'; return render(); }
    S.f.password = ''; await loadStaff();
  },
  async logout() { await sb.auth.signOut(); Object.assign(T, { user: null, me: null, loaded: false, denied: false, souls: [], members: [] }); render(); },
  retryStaff() { return retryStaff(); },
  tab(t) { T.tab = t; S.toast = ''; render(); },
  period(d) { T.period = +d; render(); },
  toggleVision() { T.vision = !T.vision; render(); },
  openTeam(t) { T.viewTeam = t; T.tab = 'stats'; T.stage = ''; T.teamFilter = ''; T.evOpen = ''; render(); },
  exitTeam() { T.viewTeam = ''; T.evOpen = ''; render(); },
  toggleEv(k) { T.evOpen = T.evOpen === k ? '' : k; render(); },
  teamFilter(_, el) { T.teamFilter = el.value; render(); },
  stageFilter(_, el) { T.stage = el.value; render(); },
  async setLeader(team, el) {
    const { error } = await sb.from('teams').update({ leader_id: el.value || null }).eq('id', team);
    if (error) return toast(errText(error));
    await loadStaffData(); toast('Líder del ' + team + ' actualizado.');
  },
  download() {
    const rows = filteredSouls();
    const head = ['Alma', 'Teléfono', 'Correo', 'Dirección', 'Equipo', 'Lugar de evangelismo', 'Fecha', 'Confesó', 'Etapa', 'Asignada a'];
    const body = rows.map((s) => { const o = memberById(s.owner_id) || {}; return [s.full_name, s.phone, s.email || '', s.address || '', o.team_id || '', s.place, s.evangelized_on, s.confessed ? 'Sí' : 'No', stage(s), o.full_name || '']; });
    const csv = '\ufeff' + [head, ...body].map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = 'almas.csv'; a.click();
    toast(rows.length + ' registros descargados (se abre con Excel).');
  },
  async openSoul(id) {
    S.modal = { type: 'soul', id, hist: null, tests: null }; S.f.reassign = ''; render();
    const [f, t] = await Promise.all([
      sb.from('followups').select('*, activities(name)').eq('soul_id', id).order('occurred_on').order('created_at'),
      sb.from('testimonies').select('*').eq('soul_id', id).order('created_on')
    ]);
    if (!S.modal || S.modal.id !== id) return;
    S.modal.hist = (f.data || []).map((h) => ({ date: h.occurred_on, kind: h.kind, comment: h.comment, confirmed: h.confirmed, planned_for: h.planned_for, step: h.step, activity: h.activities && h.activities.name }));
    S.modal.tests = (t.data || []).map((x) => ({ date: x.created_on, type: x.type, body: x.body }));
    render();
  },
  closeModal() { S.modal = null; render(); },
  async reassign(id) {
    if (!S.f.reassign) return toast('Elige a quién reasignar el alma.');
    const { error } = await sb.rpc('reassign_soul', { p_soul: id, p_new_owner: S.f.reassign });
    if (error) return toast(errText(error));
    S.modal = null; await loadStaffData(); toast('Alma reasignada.');
  },
  openMember(id) {
    const m = id ? T.members.find((x) => x.id === id) : null;
    Object.assign(S.f, { m_name: m ? m.full_name : '', m_phone: m ? m.phone || '' : '', m_joined: m ? m.joined_on : todayRD(), m_mentors: m ? m.mentors || '' : '', m_min: m ? m.ministries || '' : '', m_team: m ? m.team_id || '' : '', m_pin: '', m_email: m ? m.invited_email || '' : '' });
    S.modal = { type: 'member', id: id || null, updated: m && m.updated_at, err: '' }; S.modal.updated = m ? m.updated_at : ''; render();
  },
  async saveMember() {
    const f = S.f, mo = S.modal; if (S.busy) return;
    const fail = (e) => { S.busy = false; mo.err = e; render(); };
    if (!(f.m_name || '').trim()) return fail('Escribe el nombre completo.');
    if (!mo.id && !/^\d{4}$/.test(f.m_pin || '')) return fail('El PIN debe tener 4 dígitos.');
    if (f.m_pin && !/^\d{4}$/.test(f.m_pin)) return fail('El PIN debe tener 4 dígitos.');
    S.busy = true; mo.err = ''; render();
    const row = { full_name: f.m_name.trim(), phone: f.m_phone || null, joined_on: f.m_joined || todayRD(), mentors: f.m_mentors || null, ministries: f.m_min || null, team_id: f.m_team || null, invited_email: (f.m_email || '').trim().toLowerCase() || null, updated_at: new Date().toISOString() };
    let id = mo.id, r;
    if (id) r = await sb.from('members').update(row).eq('id', id);
    else { r = await sb.from('members').insert(row).select('id').single(); id = r.data && r.data.id; }
    if (r.error) return fail(errText(r.error));
    if (f.m_pin) { const p = await sb.rpc('admin_set_pin', { p_member: id, p_pin: f.m_pin }); if (p.error) return fail('La ficha se guardó, pero el PIN no: ' + errText(p.error)); }
    if ((f.m_email || '').trim()) await sb.rpc('admin_link_auth_user', { p_member: id, p_email: f.m_email.trim() }); // si ya tiene cuenta, la enlaza; si no, se enlaza al crearla
    S.busy = false; S.modal = null; await loadStaffData(); toast('Ficha guardada.');
  },
  async addOuting() {
    if (!S.f.o_date || !(S.f.o_place || '').trim()) return toast('Pon la fecha y el lugar de la salida.');
    const { error } = await sb.from('outings').insert({ outing_date: S.f.o_date, outing_time: S.f.o_time || '16:00', place: S.f.o_place.trim() });
    if (error) return toast(errText(error));
    clearForm(['o_place']); await loadStaffData(); toast('Salida agregada. Ya la ven los evangelistas en su portal.');
  },
  async delOuting(id) { const { error } = await sb.from('outings').delete().eq('id', id); if (error) return toast(errText(error)); await loadStaffData(); render(); },
  async addAct() {
    if (!(S.f.a_name || '').trim()) return toast('Escribe el nombre de la actividad.');
    const { error } = await sb.from('activities').insert({ name: S.f.a_name.trim() });
    if (error) return toast(errText(error));
    clearForm(['a_name']); await loadStaffData(); toast('Actividad agregada.');
  },
  async toggleAct(id) {
    const a = T.acts.find((x) => x.id === id);
    const { error } = await sb.from('activities').update({ active: !a.active }).eq('id', id);
    if (error) return toast(errText(error)); await loadStaffData(); render();
  }
};

/* ---------- carga de datos del panel ---------- */
async function fetchAll(build) {
  let out = [], from = 0;
  for (;;) { const { data, error } = await build(from, from + 999); if (error) throw error; out = out.concat(data || []); if (!data || data.length < 1000) break; from += 1000; }
  return out;
}
const withTimeout = (p, label, ms = 20000) => Promise.race([Promise.resolve(p), new Promise((_, rej) => setTimeout(() => rej(new Error('Tiempo agotado esperando: ' + label)), ms))]);
function track(label, p) {
  T.pending = (T.pending || []).concat(label);
  const done = () => { T.pending = (T.pending || []).filter((x) => x !== label); if (!T.loaded) render(); };
  return withTimeout(p, label).then((r) => { done(); return r; }, (e) => { done(); throw e; });
}
const must = (r) => { if (r.error) throw r.error; return r.data || []; };
async function loadStaffData() {
  try {
    T.err = ''; T.pending = [];
    const [teams, members, souls, fu, tests, acts, outs, conf] = await Promise.all([
      track('equipos', sb.from('teams').select('*').order('id').then(must)),
      track('integrantes', fetchAll((a, b) => sb.from('members').select('*').order('full_name').range(a, b))),
      track('almas', fetchAll((a, b) => sb.from('souls').select('*').order('created_at').range(a, b))),
      track('seguimiento', fetchAll((a, b) => sb.from('followups').select('soul_id,kind,step,occurred_on').in('kind', ['visita', 'paso']).order('created_at').range(a, b))),
      track('testimonios', fetchAll((a, b) => sb.from('testimonies').select('*').order('created_on').range(a, b))),
      track('actividades', sb.from('activities').select('*').order('name').then(must)),
      track('salidas', sb.from('outings').select('*').order('outing_date').order('outing_time').then(must)),
      track('confirmadas', sb.from('v_confirmed').select('*').order('confirmed_for').then(must))
    ]);
    Object.assign(T, { teams, members, souls, tests, acts, outings: outs, conf, visits: {}, stepsBy: {} });
    fu.forEach((x) => {
      if (x.kind === 'visita') { if (!T.visits[x.soul_id] || x.occurred_on < T.visits[x.soul_id]) T.visits[x.soul_id] = x.occurred_on; }
      else (T.stepsBy[x.soul_id] = T.stepsBy[x.soul_id] || []).push(x.step);
    });
    const me = T.me;
    T.ledTeam = me ? (teams.find((t) => t.leader_id === me.id) || {}).id || null : null;
    T.loaded = true; T.denied = !(T.isAdmin || T.ledTeam);
  } catch (e) { console.error('loadStaffData', e); T.err = errText(e); T.loaded = false; }
  render();
}
async function loadStaff() {
  try {
    T.err = ''; T.pending = ['sesión'];
    const { data: { session } } = await withTimeout(sb.auth.getSession(), 'sesión');
    if (!session) { T.user = null; T.loaded = false; T.pending = []; return render(); }
    T.user = session.user; T.loaded = false; render();
    T.pending = ['tu perfil'];
    const r = await withTimeout(sb.from('members').select('*').eq('auth_user_id', session.user.id).maybeSingle(), 'tu perfil');
    if (r.error) throw r.error;
    let me = r.data; T.claim = '';
    if (!me) {
      const c = await withTimeout(sb.rpc('claim_member'), 'enlace de tu cuenta');
      T.claim = c.data && c.data.status;
      if (T.claim === 'claimed') { const r2 = await sb.from('members').select('*').eq('auth_user_id', session.user.id).maybeSingle(); me = r2.data; }
    }
    T.me = me; T.isAdmin = !!(me && me.role === 'admin');
    await loadStaffData();
    if (!T.isAdmin && T.tab === 'teams') T.tab = 'stats';
  } catch (e) { console.error('loadStaff', e); T.err = errText(e); T.loaded = false; render(); }
}
async function retryStaff() { if (T.user) { await loadStaff(); } }

/* ---------- eventos ---------- */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  try { await actions[el.dataset.act](el.dataset.arg, el); } catch (err) { S.busy = false; toast(errText(err)); }
});
document.addEventListener('input', (e) => {
  const el = e.target; if (!el.dataset || !el.dataset.f) return;
  S.f[el.dataset.f] = el.value;
  if (el.dataset.live !== undefined) render();
});
document.addEventListener('change', async (e) => {
  const el = e.target; if (!el.dataset || !el.dataset.change) return;
  try { await actions[el.dataset.change](el.dataset.arg, el); } catch (err) { toast(errText(err)); }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.dataset) return;
  if (e.target.id === 'f_pin') actions.checkPin();
  if (e.target.id === 'f_password') actions.login();
});
window.addEventListener('hashchange', () => { S.toast = ''; S.modal = null; if (isStaffRoute() && !T.user) loadStaff(); render(); });

/* ---------- arranque ---------- */
(async function init() {
  try {
    const [t, o, a] = await Promise.all([sb.rpc('portal_teams'), sb.rpc('portal_outings'), sb.rpc('portal_activities')]);
    if (t.error || o.error || a.error) P.err = 'No se pudo conectar con la base de datos. Revisa tu internet e inténtalo otra vez.';
    P.teams = (t.data || []).map((x) => x.id); P.outings = o.data || []; P.activities = a.data || [];
  } catch (e) { P.err = 'No se pudo conectar con la base de datos.'; }
  S.loading = false; render();
  if (isStaffRoute()) loadStaff();
})();

(function () {
  const L = window.Logic, S = window.Store;
  const nf = new Intl.NumberFormat('es-ES');
  const n = v => (v === null || v === undefined) ? '—' : nf.format(v);
  const eur = v => nf.format(Math.round(v || 0)) + ' €';
  const pad = x => String(x).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayStr = () => ymd(new Date());
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  const st = {
    readings: {}, settings: { iniciales: {}, reales: {} }, tl: null,
    date: todayStr(), tab: 'dia', live: false, user: null,
    name: (() => { try { return localStorage.getItem('lav_name') || ''; } catch (e) { return ''; } })(), names: {}, myId: null, openNotes: new Set(), mon: null,
  };
  const recompute = () => { st.tl = L.buildTimeline(st.readings, st.settings); };

  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
  }

  // ---------------- arranque ----------------
  async function boot() {
    S.on(onStoreEvent);
    try { await S.init(); }
    catch (e) { $('#app').innerHTML = `<div class="login"><div class="logo">💧</div><h1>Lavaderos</h1><p>${esc(e.message || e)}</p></div>`; return; }
    if (S.mode === 'claude') { st.readonly = (await S.canWrite()) === false; st.myId = await S.myId(); st.user = await S.user(); st.name = st.myId || st.user || ''; return loadData(); }
    const sess = await S.session();
    if (!sess) return renderLogin();
    if (S.mode === 'online') { const nm = await S.myName(); if (!nm) return askName(); st.name = nm; }
    else if (!st.name) return renderLogin();
    st.user = await S.user();
    await loadData();
  }
  async function loadData() {
    $('#app').innerHTML = '<div class="boot">Cargando datos…</div>';
    try {
      const d = await S.load();
      st.readings = d.readings; st.settings = { iniciales: {}, reales: {}, ...d.settings };
      // aplicar cambios aún no enviados (sin cobertura)
      for (const j of S.pendingRows()) {
        if (j.op === 'del') { if (st.readings[j.fecha]) delete st.readings[j.fecha][j.maquina]; }
        else (st.readings[j.row.fecha] = st.readings[j.row.fecha] || {})[j.row.maquina] = j.row;
      }
    } catch (e) {
      $('#app').innerHTML = `<div class="login"><h1>Sin conexión</h1><p>${esc(e.message || e)}</p><button class="btn" onclick="location.reload()">Reintentar</button></div>`;
      return;
    }
    recompute(); S.subscribe(); render();
    startResync();
  }

  // Volver a pedir todo a Supabase: al volver a la app, al recuperar cobertura y cada 2 minutos.
  // El directo avisa de cada cambio, pero si el móvil estaba bloqueado o sin red se pierden avisos.
  const dirty = {}; // casillas que se están escribiendo ahora mismo y aún no se han enviado
  let resyncing = false, resyncStarted = false;
  async function resync() {
    if (resyncing || document.visibilityState === 'hidden') return;
    resyncing = true;
    try {
      await S.flush();
      const d = await S.load();
      const readings = d.readings;
      for (const j of S.pendingRows()) {
        if (j.op === 'del') { if (readings[j.fecha]) delete readings[j.fecha][j.maquina]; }
        else (readings[j.row.fecha] = readings[j.row.fecha] || {})[j.row.maquina] = j.row;
      }
      for (const k in dirty) { const r = dirty[k]; if (r.borrar) { if (readings[r.fecha]) delete readings[r.fecha][r.maquina]; } else (readings[r.fecha] = readings[r.fecha] || {})[r.maquina] = r; }
      st.readings = readings; st.settings = { iniciales: {}, reales: {}, ...d.settings };
      recompute();
      if (st.tab === 'dia') refreshDay(); else if (st.tab === 'mes') renderMain();
      st.lastSync = new Date();
    } catch (e) { /* sin red: se reintenta en la próxima vuelta */ }
    finally { resyncing = false; }
  }
  function startResync() {
    if (resyncStarted) return; resyncStarted = true;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (!st.live) S.subscribe(); resync(); } });
    window.addEventListener('online', () => { S.subscribe(); resync(); });
    window.addEventListener('pageshow', e => { if (e.persisted) resync(); });
    setInterval(resync, 120000);
  }

  function onStoreEvent(type, p) {
    if (type === 'live') { st.live = p; const el = $('.live'); if (el) { el.classList.toggle('on', p); $('.live span').textContent = p ? 'En directo' : 'Conectando'; } return; }
    if (type === 'pending') { renderPend(); return; }
    if (type === 'readonly') { if (!st.readonly) { st.readonly = true; if (st.tab === 'dia') renderMain(); } return; }
    if (type === 'error') { renderPend(); return; }
    if (type === 'reading') {
      if (p.eventType === 'DELETE') { const o = p.old || {}; if (st.readings[o.fecha]) delete st.readings[o.fecha][o.maquina]; }
      else { const r = p.new; (st.readings[r.fecha] = st.readings[r.fecha] || {})[r.maquina] = r; }
    } else if (type === 'day') {
      if (p.lines === null) delete st.readings[p.fecha];
      else {
        // conservar lo que aún no se ha enviado desde este móvil
        const mine = {}; for (const j of S.pendingRows()) if (j.row && j.row.fecha === p.fecha) mine[j.row.maquina] = j.row;
        st.readings[p.fecha] = { ...p.lines, ...mine };
        for (const j of S.pendingRows()) if (j.op === 'del' && j.fecha === p.fecha) delete st.readings[p.fecha][j.maquina];
      }
    } else if (type === 'settings') st.settings = { iniciales: {}, reales: {}, ...p };
    recompute();
    if (st.tab === 'dia') refreshDay(); else if (st.tab === 'mes') renderMain();
  }

  // ---------------- login ----------------
  // Entrar con nombre o con correo. El nombre lo resuelve Supabase (función "entrar"):
  // la primera vez se entra con el correo y la app pregunta el nombre, que queda guardado en el usuario.
  const cap = t => t.replace(/(^|\s)\S/g, c => c.toUpperCase());
  function renderLogin() {
    const demo = S.mode === 'demo';
    let last = ''; try { last = localStorage.getItem('lav_last_user') || ''; } catch (e) {}
    $('#app').innerHTML = `
      <div class="login">
        <div class="logo">💧</div>
        <h1>Lavaderos</h1>
        <p>Control diario de contadores</p>
        ${demo ? '<div class="banner">Modo prueba: los datos se guardan solo en este móvil. Para compartirlos hay que configurar Supabase.</div>' : ''}
        <form id="lform" autocomplete="on">
        <label class="field"><span>${demo ? 'Tu nombre' : 'Nombre o correo'}</span><input id="luser" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(last || st.name)}" placeholder="${demo ? 'Ej. Raquel' : 'Ej. Raquel o raquel@correo.com'}"></label>
        ${demo ? '' : '<label class="field"><span>Contraseña</span><input id="lpass" name="password" type="password" autocomplete="current-password"></label>'}
        <div class="err" id="lerr"></div>
        <button class="btn" id="lgo" type="submit">Entrar</button>
        ${demo ? '' : '<p class="help" style="margin-top:14px">La primera vez entra con tu correo. Después podrás entrar solo con tu nombre.</p>'}
        </form>
      </div>`;
    $('#lform').onsubmit = async ev => {
      ev.preventDefault();
      const u = $('#luser').value.trim();
      if (!u) { $('#lerr').textContent = demo ? 'Escribe tu nombre.' : 'Escribe tu nombre o tu correo.'; return; }
      $('#lgo').disabled = true; $('#lerr').textContent = '';
      try {
        if (demo) await S.login(u);
        else if (u.includes('@')) await S.login(u.toLowerCase(), $('#lpass').value);
        else await S.loginNombre(u, $('#lpass').value);
        try { localStorage.setItem('lav_last_user', u); } catch (e) {}
        if (demo) { st.name = cap(u); try { localStorage.setItem('lav_name', st.name); } catch (e) {} st.user = await S.user(); return loadData(); }
        const nm = await S.myName();
        if (!nm) return askName();
        st.name = nm; try { localStorage.setItem('lav_name', nm); } catch (e) {}
        st.user = await S.user(); await loadData();
      } catch (e) { const msg = String(e.message || e); $('#lerr').textContent = /fetch|network/i.test(msg) ? 'Sin conexión con el servidor. Revisa la cobertura.' : /invalid login/i.test(msg) ? 'Usuario o contraseña incorrectos.' : msg; $('#lgo').disabled = false; }
    };
  }
  // Solo la primera vez: guardar el nombre en el usuario de Supabase (vale para todos sus móviles)
  function askName() {
    $('#app').innerHTML = `
      <div class="login">
        <div class="logo">👋</div>
        <h1>¿Cómo te llamas?</h1>
        <p>Con este nombre podrás entrar la próxima vez, y firmará lo que apuntes.</p>
        <form id="nform"><label class="field"><span>Tu nombre</span><input id="nname" autocomplete="given-name" placeholder="Ej. Raquel"></label>
        <div class="err" id="nerr"></div><button class="btn" id="ngo" type="submit">Guardar</button></form>
      </div>`;
    $('#nname').focus();
    $('#nform').onsubmit = async ev => {
      ev.preventDefault();
      const nm = cap($('#nname').value.trim().replace(/\s+/g, ' '));
      if (!nm) { $('#nerr').textContent = 'Escribe tu nombre.'; return; }
      $('#ngo').disabled = true;
      try {
        await S.setMyName(nm);
        st.name = nm; try { localStorage.setItem('lav_name', nm); localStorage.setItem('lav_last_user', nm); } catch (e) {}
        st.user = await S.user(); await loadData();
      } catch (e) { $('#nerr').textContent = 'No se pudo guardar: ' + (e.message || e); $('#ngo').disabled = false; }
    };
  }

  // ---------------- estructura ----------------
  const ICONS = {
    dia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/><path d="M8 15l2.5 2.5L16 13"/></svg>',
    mes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    excel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13l4 5M13 13l-4 5"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  };
  function render() {
    $('#app').innerHTML = `
      <header class="top">
        <div class="top-row">
          <div class="brand">Lavaderos<small>${esc(st.settings.estacion || 'Control diario de contadores')}</small></div>
          <span class="pend" id="pend" hidden></span>
          <button class="helpbtn" id="helpbtn" aria-label="Cómo se usa">?</button>
          <div class="live ${st.live ? 'on' : ''}"><i class="dot"></i><span>${st.live ? 'En directo' : 'Conectando'}</span></div>
        </div>
        <div id="datebar"></div>
      </header>
      <main id="main"></main>
      <nav class="tabs">
        ${[['dia', 'Día'], ['mes', 'Mes'], ['excel', 'Excel'], ['ajustes', 'Ajustes']].map(([k, t]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${ICONS[k]}${t}</button>`).join('')}
      </nav>`;
    $$('.tabs button').forEach(b => b.onclick = () => { st.tab = b.dataset.tab; $$('.tabs button').forEach(x => x.classList.toggle('on', x === b)); renderMain(); window.scrollTo(0, 0); });
    $('#helpbtn').onclick = () => { st.tab = 'ayuda'; $$('.tabs button').forEach(x => x.classList.remove('on')); renderMain(); window.scrollTo(0, 0); };
    renderPend();
    let seen = false; try { seen = localStorage.getItem('lav_help_seen') === '1'; } catch (e) {}
    if (!seen) { st.tab = 'ayuda'; $$('.tabs button').forEach(x => x.classList.remove('on')); try { localStorage.setItem('lav_help_seen', '1'); } catch (e) {} }
    renderMain();
  }
  function renderPend() {
    const el = $('#pend'); if (!el) return;
    const c = S.pendingCount(); el.hidden = !c; el.textContent = c + ' sin enviar';
  }
  function renderDatebar() {
    const db = $('#datebar');
    if (st.tab !== 'dia') { db.innerHTML = ''; return; }
    const d = parse(st.date);
    const label = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
    db.innerHTML = `<div class="datebar">
      <button class="arrow" data-d="-1" aria-label="Día anterior">‹</button>
      <label class="when">${esc(label)}<input type="date" value="${st.date}" aria-label="Elegir fecha"></label>
      <button class="arrow" data-d="1" aria-label="Día siguiente">›</button>
      ${st.date !== todayStr() ? '<button class="today">Hoy</button>' : ''}
    </div>`;
    $$('.arrow', db).forEach(b => b.onclick = () => { const x = parse(st.date); x.setDate(x.getDate() + +b.dataset.d); go(ymd(x)); });
    $('input', db).onchange = e => e.target.value && go(e.target.value);
    const t = $('.today', db); if (t) t.onclick = () => go(todayStr());
  }
  function go(date) { st.date = date; st.openNotes.clear(); renderMain(); window.scrollTo(0, 0); }
  function renderMain() {
    renderDatebar();
    ({ dia: renderDay, mes: renderMonth, excel: renderExcel, ajustes: renderSettings, ayuda: renderHelp })[st.tab]();
  }

  // ---------------- DÍA ----------------
  function renderDay() {
    const v = L.dayView(st.readings, st.settings, st.tl, st.date);
    const weekend = L.weekendOrain(st.readings, st.settings, st.tl, st.date);
    const missingIni = L.LINES.some(l => v.lines[l.id].ini === null);
    let html = `
      <section class="hero">
        <div class="hero-summary">
          <div class="hero-total"><span>Total recaudado</span><b class="num" id="h-total">${eur(v.tot.total)}</b></div>
          <div class="hero-total"><span>Total efectivo</span><b class="num" id="h-efectivo">${eur(v.tot.efectivo)}</b></div>
          <div class="hero-total"><span>Total tarjeta</span><b class="num" id="h-tarjeta">${eur(v.tot.tarjeta)}</b></div>
        </div>
        <div class="chips">
          <div class="chip"><b class="num" id="h-tuneles">${eur(v.tot.tuneles)}</b><span>Total túneles</span></div>
          <div class="chip"><b class="num" id="h-efectivo-boxes">${eur(v.tot.efectivoBoxes)}</b><span>Efec. boxes</span></div>
          <div class="chip"><b class="num" id="h-efectivo-aspiradores">${eur(v.tot.efectivoAspiradores)}</b><span>Efec. aspiradores</span></div>
          <div class="chip"><b class="num" id="h-bayetas">${eur(v.tot.bayetas)}</b><span>Total bayetas</span></div>
          <div class="chip"><b class="num" id="h-orain-boxes">${eur(v.tot.orainBoxes)}</b><span>ORAIN boxes</span><small class="chip-acc" id="h-orain-boxes-weekend" ${weekend ? '' : 'hidden'}>Acumulado vie–dom: ${eur(weekend?.boxes)}</small></div>
          <div class="chip"><b class="num" id="h-orain-aspiradores">${eur(v.tot.orainAspiradores)}</b><span>ORAIN aspiradores</span><small class="chip-acc" id="h-orain-aspiradores-weekend" ${weekend ? '' : 'hidden'}>Acumulado vie–dom: ${eur(weekend?.aspiradores)}</small></div>
        </div>
        <div class="progress"><div class="bar"><i id="h-bar" style="width:${100 * v.tot.filled / v.tot.lines}%"></i></div>
          <div class="txt"><span id="h-prog">${v.tot.filled} de ${v.tot.lines} contadores</span><span id="h-warn">${v.tot.warnings ? '⚠ ' + v.tot.warnings + ' por revisar' : ''}</span></div></div>
      </section>`;
    if (st.readonly) html += `<div class="banner" style="margin-top:12px;background:var(--badbg);color:#8A1F1F"><b>Solo puedes mirar, no guardar.</b> Tu acceso a esta app es de lectura. Pide a quien te la compartió que te invite con tu correo como <b>Editor</b> (botón Compartir).</div>`;
    if (missingIni) html += `<div class="banner" style="margin-top:12px">Faltan contadores de partida. Ve a <b>Ajustes</b> y apunta el contador inicial de cada máquina (solo la primera vez).</div>`;
    for (const [g, title] of L.GROUPS) {
      html += `<div class="sec">${title}</div>`;
      for (const m of L.MACHINES.filter(x => x.grp === g)) html += machineCard(m, v);
    }
    $('#main').innerHTML = html;
    if (st.readonly) $$('#main input, #main textarea, #main .step button').forEach(i => i.disabled = true);
    bindDay();
  }
  function machineCard(m, v) {
    const ab = m.id.startsWith('A') ? m.id.slice(1) : m.id === 'BAY' ? 'B' : m.id.startsWith('B') ? m.id.slice(1) : m.id;
    let h = `<article class="mcard" data-m="${m.id}">
      <div class="mhead"><div class="micon ${m.grp}">${ab}</div>
        <div class="mname">${m.name}<small>${m.byPasos ? 'Se apuntan los PASOS del día' : 'Apunta el contador final'}</small></div>
        <div class="mtot num" data-mt="${m.id}"></div><div class="state" data-ms="${m.id}">✓</div></div>`;
    for (const l of m.lines) {
      const x = v.lines[l.id];
      const tag = `<span class="ltag">${m.grp === 'tuneles' ? 'Prog. ' + l.short : l.label}${l.orain ? '<span class="pill card">ORAIN</span>' : ''}${l.kind === 'tarjeta' && l.asp ? '<span class="pill card">TARJETA</span>' : ''}</span>`;
      const val = l.byPasos ? (x.raw.pasos ?? '') : (x.raw.final ?? '');
      h += `<div class="line" data-l="${l.id}">
        <div>${tag}<div class="lsub num" data-sub="${l.id}"></div></div>
        <input class="inp ${val !== '' ? 'filled' : ''}" data-in="${l.id}" data-f="${l.byPasos ? 'pasos' : 'final'}" inputmode="numeric" pattern="[0-9]*" enterkeyhint="next" autocomplete="off" placeholder="${l.byPasos ? 'Pasos' : 'Final'}" value="${esc(val)}">
        <div class="res" data-res="${l.id}"></div>`;
      if (!l.asp && !l.orain) {
        h += `<div class="extra"><span class="mini">Pruebas</span>
          <div class="step"><button data-pm="-1" data-l="${l.id}" aria-label="Menos pruebas">−</button><input data-pr="${l.id}" inputmode="numeric" pattern="[0-9]*" value="${esc(x.raw.pruebas ?? '')}" placeholder="0"><button data-pm="1" data-l="${l.id}" aria-label="Más pruebas">+</button></div>
          <span class="mini" data-ventas="${l.id}"></span>
          <button class="notebtn ${x.obs ? 'has' : ''}" data-nb="${l.id}" aria-label="Añadir nota">${x.obs ? '✎ Nota' : '✎'}</button></div>`;
      } else if (l.orain) {
        h += `<div class="extra"><span class="auto">Pruebas = pasos (automático)</span><button class="notebtn ${x.obs ? 'has' : ''}" data-nb="${l.id}" aria-label="Añadir nota">${x.obs ? '✎ Nota' : '✎'}</button></div>`;
      }
      if (st.openNotes.has(l.id) || x.obs) h += `<textarea class="note" data-note="${l.id}" placeholder="Observaciones" ${st.openNotes.has(l.id) || x.obs ? '' : 'hidden'}>${esc(x.obs)}</textarea>`;
      h += `<div class="warn" data-w="${l.id}" hidden></div><div class="who" data-who="${l.id}"></div></div>`;
    }
    if (m.lines.length > 1 && m.grp !== 'tuneles') h += `<div class="mfoot" data-mf="${m.id}"></div>`;
    return h + '</article>';
  }
  function refreshDay() {
    if (st.tab !== 'dia' || !$('#h-total')) return;
    const v = L.dayView(st.readings, st.settings, st.tl, st.date);
    const weekend = L.weekendOrain(st.readings, st.settings, st.tl, st.date);
    const needNames = new Set();
    for (const [id, key] of [['total','total'],['efectivo','efectivo'],['tarjeta','tarjeta'],['tuneles','tuneles'],['efectivo-boxes','efectivoBoxes'],['efectivo-aspiradores','efectivoAspiradores'],['bayetas','bayetas'],['orain-boxes','orainBoxes'],['orain-aspiradores','orainAspiradores']]) $('#h-' + id).textContent = eur(v.tot[key]);
    for (const [id, key] of [['orain-boxes-weekend', 'boxes'], ['orain-aspiradores-weekend', 'aspiradores']]) {
      const el = $('#h-' + id);
      el.hidden = !weekend;
      if (weekend) el.textContent = 'Acumulado vie–dom: ' + eur(weekend[key]);
    }
    $('#h-bar').style.width = (100 * v.tot.filled / v.tot.lines) + '%';
    $('#h-prog').textContent = `${v.tot.filled} de ${v.tot.lines} contadores`;
    $('#h-warn').textContent = v.tot.warnings ? '⚠ ' + v.tot.warnings + ' por revisar' : '';
    for (const m of L.MACHINES) {
      let tot = 0, filled = 0, bad = 0, efe = 0, tar = 0;
      for (const l of m.lines) {
        const x = v.lines[l.id];
        if (x.pasos !== null) filled++;
        if (x.pasos !== null && !x.warn) { tot += x.eur; if (l.kind === 'tarjeta') tar += x.eur; else efe += x.eur; }
        if (x.warn) bad++;
        $(`[data-sub="${l.id}"]`).textContent = l.byPasos
          ? `Inicial ${n(x.ini)}${x.final !== null ? ' → final ' + n(x.final) : ''}`
          : `Inicial ${n(x.ini)}${x.adjusted ? ' (ajustado)' : ''}`;
        const res = $(`[data-res="${l.id}"]`);
        res.classList.toggle('neg', !!x.warn);
        res.innerHTML = x.pasos === null ? '<b style="color:#C2C8D3">—</b><span>pasos</span>' : `<b>${x.pasos > 0 ? '+' : ''}${n(x.pasos)}</b><span>${eur(x.eur)}</span>`;
        const inp = $(`[data-in="${l.id}"]`);
        const raw = l.byPasos ? (x.raw.pasos ?? '') : (x.raw.final ?? '');
        if (document.activeElement !== inp) inp.value = raw;
        inp.classList.toggle('filled', String(inp.value) !== '');
        inp.classList.toggle('err', !!x.warn);
        const pr = $(`[data-pr="${l.id}"]`);
        if (pr && document.activeElement !== pr) pr.value = x.raw.pruebas ?? '';
        const ve = $(`[data-ventas="${l.id}"]`);
        if (ve) ve.textContent = x.pasos === null ? '' : `Ventas TPV ${n(x.ventas)}`;
        const w = $(`[data-w="${l.id}"]`); w.hidden = !x.warn; w.textContent = x.warn ? '⚠ ' + x.warn : '';
        const who = $(`[data-who="${l.id}"]`);
        const at = x.at ? new Date(x.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';
        const byName = S.mode === 'claude' ? (st.names[x.by] ?? '') : x.by;
        if (S.mode === 'claude' && x.by && !(x.by in st.names)) needNames.add(x.by);
        who.textContent = x.by ? `${byName || (x.by === st.myId ? 'Tú' : 'Alguien')}${at ? ' · ' + at : ''}` : '';
        const nb = $(`[data-nb="${l.id}"]`); if (nb) { nb.classList.toggle('has', !!x.obs); nb.textContent = x.obs ? '✎ Nota' : '✎'; }
        const note = $(`[data-note="${l.id}"]`); if (note && document.activeElement !== note) note.value = x.obs;
      }
      $(`[data-mt="${m.id}"]`).innerHTML = filled ? `${eur(tot)}<small>${filled}/${m.lines.length}</small>` : `<small>${m.lines.length} contador${m.lines.length > 1 ? 'es' : ''}</small>`;
      const s = $(`[data-ms="${m.id}"]`);
      s.className = 'state ' + (bad ? 'bad' : filled === m.lines.length ? 'ok' : filled ? 'part' : '');
      s.textContent = bad ? '!' : '✓';
      const mf = $(`[data-mf="${m.id}"]`);
      if (mf) mf.innerHTML = `<span>Efectivo/fichas <b>${eur(efe)}</b></span><span>Tarjeta <b>${eur(tar)}</b></span>`;
    }
    if (needNames.size) { const ids = [...needNames]; ids.forEach(i => st.names[i] = ''); S.names(ids).then(o => { Object.assign(st.names, o); refreshDay(); }); }
  }

  // Guardado: local al instante, servidor con pequeña espera
  const timers = {};
  function setField(lineId, field, value) {
    const day = (st.readings[st.date] = st.readings[st.date] || {});
    const cur = { ...(day[lineId] || { fecha: st.date, maquina: lineId }) };
    cur[field] = value;
    cur.updated_by = st.name; cur.updated_at = new Date().toISOString();
    const empty = ['final', 'pasos', 'pruebas'].every(k => cur[k] === null || cur[k] === undefined || cur[k] === '') && !cur.obs;
    if (empty) delete day[lineId]; else day[lineId] = cur;
    recompute(); refreshDay();
    clearTimeout(timers[lineId]);
    dirty[st.date + '|' + lineId] = empty ? { fecha: st.date, maquina: lineId, borrar: true } : cur;
    const dkey = st.date + '|' + lineId;
    timers[lineId] = setTimeout(() => {
      delete dirty[dkey];
      if (empty) S.queueDelete(st.date, lineId);
      else S.queueSave({ fecha: cur.fecha, maquina: lineId, inicial: cur.inicial ?? null, final: cur.final ?? null, pasos: cur.pasos ?? null, pruebas: cur.pruebas ?? null, obs: cur.obs || null, updated_by: cur.updated_by, updated_at: cur.updated_at });
    }, 700);
  }
  const digits = s => { const d = String(s).replace(/\D/g, ''); return d === '' ? null : parseInt(d, 10); };
  function bindDay() {
    refreshDay();
    const main = $('#main');
    main.oninput = e => {
      const t = e.target;
      if (t.dataset.in) { const clean = String(t.value).replace(/\D/g, ''); if (clean !== t.value) t.value = clean; setField(t.dataset.in, t.dataset.f, digits(clean)); }
      else if (t.dataset.pr) { const clean = String(t.value).replace(/\D/g, ''); if (clean !== t.value) t.value = clean; setField(t.dataset.pr, 'pruebas', digits(clean)); }
      else if (t.dataset.note) setField(t.dataset.note, 'obs', t.value);
    };
    main.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pm) {
        const id = b.dataset.l; const cur = (st.readings[st.date]?.[id]?.pruebas) || 0;
        setField(id, 'pruebas', Math.max(0, cur + +b.dataset.pm) || null);
      } else if (b.dataset.nb) {
        const id = b.dataset.nb; let note = $(`[data-note="${id}"]`);
        if (!note) {
          note = document.createElement('textarea'); note.className = 'note'; note.dataset.note = id; note.placeholder = 'Observaciones';
          $(`[data-w="${id}"]`).before(note);
        }
        st.openNotes.add(id); note.hidden = false; note.focus();
      }
    };
    main.onkeydown = e => { // "Siguiente" salta a la próxima casilla
      if (e.key === 'Enter' && e.target.dataset.in) {
        e.preventDefault(); const all = $$('[data-in]'); const i = all.indexOf(e.target);
        if (all[i + 1]) all[i + 1].focus(); else e.target.blur();
      }
    };
  }

  // ---------------- MES ----------------
  function renderMonth() {
    const d = parse(st.date);
    if (!st.mon) st.mon = [d.getFullYear(), d.getMonth()];
    const [y, m] = st.mon;
    const mv = L.monthView(st.readings, st.settings, st.tl, y, m);
    const first = (new Date(y, m, 1).getDay() + 6) % 7;
    let cal = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<div class="wd">${x}</div>`).join('') + '<div></div>'.repeat(first);
    for (const day of mv.days) {
      const t = day.tot; const cls = t.filled === t.lines ? 'ok' : t.filled ? 'part' : '';
      cal += `<button class="dcell ${cls} ${day.date === st.date ? 'sel' : ''} ${day.date === todayStr() ? 'today' : ''}" data-go="${day.date}">${t.warnings ? '<i class="wdot"></i>' : ''}${day.d}<small>${t.filled ? eur(t.total) : ''}</small></button>`;
    }
    const title = new Date(y, m, 1).toLocaleDateString('es-ES', { month: 'long' }).replace(/^./, c => c.toUpperCase()) + ' ' + y;
    let prod = '<table class="ptab"><tr><th>Producto</th><th>Contador acumulado</th><th>Pasos</th><th>Euros</th></tr>';
    for (const mc of L.MACHINES) {
      // En aspiradores el contador acumulado incluye monedas, fichas y tarjeta ORAIN.
      const sc = mc.lines.reduce((a, l) => a + (mv.per[l.id].contador || 0), 0);
      const sp = mc.lines.reduce((a, l) => a + mv.per[l.id].pasos, 0), se = mc.lines.reduce((a, l) => a + mv.per[l.id].eur, 0);
      prod += `<tr class="mrow"><td>${mc.name}</td><td class="r">${n(sc)}</td><td class="r">${n(sp)}</td><td class="r">${eur(se)}</td></tr>`;
      if (mc.lines.length > 1) for (const l of mc.lines) prod += `<tr><td>&nbsp;&nbsp;${mc.grp === 'tuneles' ? 'Programa ' + l.short : l.label}</td><td class="r">${n(mv.per[l.id].contador)}</td><td class="r">${n(mv.per[l.id].pasos)}</td><td class="r">${eur(mv.per[l.id].eur)}</td></tr>`;
    }
    prod += '</table>';
    $('#main').innerHTML = `
      <section class="cal">
        <div class="calhead"><button data-mm="-1">‹</button><b>${title}</b><button data-mm="1">›</button></div>
        <div class="grid7">${cal}</div>
        <div class="legend"><span><i style="background:var(--okbg);border:1px solid #9fd8b5"></i>Completo</span><span><i style="background:var(--warnbg);border:1px solid #f0cf7a"></i>A medias</span><span><i style="background:var(--bad);border-radius:50%"></i>Por revisar</span></div>
      </section>
      <section class="card"><h3>Total del mes</h3><div class="kv">
        <span>Túneles</span><b>${eur(mv.tot.tuneles)}</b><span>Boxes</span><b>${eur(mv.tot.boxes)}</b><span>Aspiradores</span><b>${eur(mv.tot.aspiradores)}</b>
        <span>Efectivo</span><b>${eur(mv.tot.efectivo)}</b><span>Fichas</span><b>${eur(mv.tot.fichas)}</b><span>Tarjeta (ORAIN)</span><b>${eur(mv.tot.tarjeta)}</b>
        <span class="t">TOTAL</span><b class="t">${eur(mv.tot.total)}</b></div></section>
      <section class="card"><h3>Por producto</h3>${prod}</section>`;
    $$('[data-mm]').forEach(b => b.onclick = () => { let [yy, mm] = st.mon; mm += +b.dataset.mm; if (mm < 0) { mm = 11; yy--; } if (mm > 11) { mm = 0; yy++; } st.mon = [yy, mm]; renderMonth(); });
    $$('[data-go]').forEach(b => b.onclick = () => { st.date = b.dataset.go; st.tab = 'dia'; render(); window.scrollTo(0, 0); });
  }

  // ---------------- EXCEL ----------------
  function renderExcel() {
    const years = new Set([new Date().getFullYear()]);
    Object.keys(st.readings).forEach(k => years.add(+k.slice(0, 4)));
    const ys = [...years].sort((a, b) => b - a);
    $('#main').innerHTML = `
      <section class="card" style="margin-top:0">
        <h3>Descargar Excel</h3>
        <p class="help">Genera el Excel del año con la plantilla de siempre (todos los meses, totales y resumen) y los datos apuntados hasta ahora. Se puede descargar las veces que quieras.</p>
        <label class="field"><span>Año</span><select id="xy">${ys.map(y => `<option>${y}</option>`).join('')}</select></label>
        <button class="btn acc" id="xgo">⬇ Descargar Excel</button>
        <p class="help" id="xmsg" style="margin-top:12px"></p>
      </section>
      <section class="card"><h3>Importar un Excel</h3>
        <p class="help">Sube el Excel de control diario que ya tengáis (por ejemplo el de este año) y sus datos pasan a la app. Si un día ya tiene datos en la app, se sustituyen las máquinas que vengan en el Excel.</p>
        <label class="btn ghost" style="cursor:pointer">📂 Elegir Excel<input type="file" id="imp-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
        <div id="imp-res"></div>
      </section>
      <section class="card"><h3>Para tener en cuenta</h3><p class="help">Ábrelo con Excel (ordenador o app de Excel del móvil): los cálculos se hacen al abrirlo. En la vista previa del móvil pueden salir casillas vacías.</p></section>`;
    $('#imp-file').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const box = $('#imp-res'); box.innerHTML = '<p class="help">Leyendo el Excel…</p>';
      let r;
      try { r = await window.Importer.parseWorkbook({ JSZip: window.JSZip, data: await f.arrayBuffer(), Logic: L }); }
      catch (err) { box.innerHTML = `<p class="err">No se pudo leer: ${esc(err.message || err)}</p>`; return; }
      const st2 = r.stats;
      if (!st2.days) { box.innerHTML = '<p class="err">No he encontrado contadores apuntados en ese Excel.</p>'; return; }
      const fmt = d => parse(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
      const already = Object.keys(r.days).filter(d => st.readings[d] && Object.keys(st.readings[d]).length).length;
      box.innerHTML = `<div class="kv" style="margin:12px 0">
          <span>Año</span><b>${r.year}</b>
          <span>Días con datos</span><b>${st2.days}</b>
          <span>Desde / hasta</span><b>${fmt(st2.first)} – ${fmt(st2.last)}</b>
          <span>Contadores</span><b>${nf.format(st2.lines)}</b>
          ${st2.overrides ? `<span>Iniciales corregidos a mano</span><b>${st2.overrides}</b>` : ''}
          ${already ? `<span>Días que ya estaban en la app</span><b>${already}</b>` : ''}
        </div>
        ${st2.unknown.length ? `<p class="help">Se ignoran: ${esc(st2.unknown.join(', '))}.</p>` : ''}
        <button class="btn acc" id="imp-go">Importar ${st2.days} días</button>
        <p class="help" id="imp-msg" style="margin-top:10px"></p>`;
      $('#imp-go').onclick = async () => {
        const b = $('#imp-go'); b.disabled = true;
        try {
          const merged = {};
          for (const d in r.days) {
            merged[d] = { ...(st.readings[d] || {}) };
            for (const k in r.days[d]) merged[d][k] = { ...r.days[d][k], updated_by: st.name, updated_at: new Date().toISOString() };
          }
          await S.putDays(merged, (i, t) => { b.textContent = `Importando… ${Math.round(100 * i / t)}%`; });
          // contadores de partida: solo se rellenan los que falten
          const ns = { ...st.settings, iniciales: { ...(st.settings.iniciales || {}) }, reales: { ...(st.settings.reales || {}) } };
          let ch = false;
          for (const k in r.iniciales) if (ns.iniciales[k] === undefined || ns.iniciales[k] === null) { ns.iniciales[k] = r.iniciales[k]; ch = true; }
          for (const k in r.reales) if (ns.reales[k] === undefined || ns.reales[k] === null) { ns.reales[k] = r.reales[k]; ch = true; }
          if (ch) { await S.saveSettings(ns); st.settings = ns; }
          Object.assign(st.readings, merged); recompute();
          b.textContent = '✓ Importado'; $('#imp-msg').textContent = 'Listo. Ya puedes verlo en Día y Mes.';
          toast('Excel importado');
        } catch (err) { b.disabled = false; b.textContent = 'Reintentar'; $('#imp-msg').textContent = 'Error al importar: ' + (err.message || err.code || err); }
      };
    };
    $('#xgo').onclick = async () => {
      const b = $('#xgo'); b.disabled = true; b.textContent = 'Generando…'; $('#xmsg').textContent = '';
      try {
        const year = +$('#xy').value;
        let tpl;
        try { const r = await fetch('plantilla.xlsx', { cache: 'no-cache' }); if (!r.ok) throw 0; tpl = await r.arrayBuffer(); }
        catch (e) { const t = await (await fetch('plantilla.b64.txt', { cache: 'no-cache' })).text(); tpl = Uint8Array.from(atob(t.trim()), c => c.charCodeAt(0)).buffer; }
        const { data, skipped } = await window.Exporter.exportYear({ JSZip: window.JSZip, template: tpl, year, readings: st.readings, settings: st.settings, Logic: L });
        const name = `Lavaderos_${year}_${todayStr()}.xlsx`;
        const file = new File([data], name, { type: data.type });
        if (S.download) { await S.download(name, data); }
        else if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
          try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name !== 'AbortError') throw e; }
        } else {
          const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = name; document.body.appendChild(a); a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        }
        $('#xmsg').textContent = 'Listo: ' + name + (skipped.length ? `. Aviso: el 29 de febrero no cabe en la plantilla y no se ha incluido.` : '');
      } catch (e) { $('#xmsg').textContent = e && e.code === 'declined' ? 'Descarga cancelada.' : 'No se pudo generar: ' + (e.message || e.code || e); }
      b.disabled = false; b.textContent = '⬇ Descargar Excel';
    };
  }

  // ---------------- AJUSTES ----------------
  function renderSettings() {
    const s = st.settings;
    let ini = '';
    for (const m of L.MACHINES) for (const l of m.lines) ini += `<div class="inirow"><span>${m.name} · ${m.grp === 'tuneles' ? l.short : l.label}</span><input data-ini="${l.id}" inputmode="numeric" pattern="[0-9]*" value="${esc(s.iniciales?.[l.id] ?? '')}" placeholder="0"></div>`;
    let real = '';
    for (const l of L.LINES.filter(x => x.coin)) real += `<div class="inirow"><span>${L.MACHINES.find(m => m.id === l.machine).name}</span><input data-real="${l.id}" inputmode="numeric" pattern="[0-9]*" value="${esc(s.reales?.[l.id] ?? '')}" placeholder="0"></div>`;
    $('#main').innerHTML = `
      ${S.mode === 'demo' ? '<div class="banner">Modo prueba: los datos se guardan solo en este móvil.</div>' : ''}
      <section class="card" style="margin-top:0"><h3>Estación</h3>
        <label class="field"><span>Estación de servicio</span><input id="s-est" value="${esc(s.estacion || '')}" placeholder="E1216 Almassora"></label>
        <label class="field"><span>Equipo</span><input id="s-eq" value="${esc(s.equipo || '')}"></label>
      </section>
      <section class="card"><h3>Contadores de partida</h3>
        <p class="help">Solo la primera vez: el número que marca cada contador antes de empezar a usar la app. Desde ahí, cada día se encadena solo con el anterior.</p>${ini}</section>
      <section class="card"><h3>Contador real de aspiradores</h3><p class="help">Valor de partida del "contador real" (monedas).</p>${real}</section>
      <div style="margin-top:14px"><button class="btn" id="s-save">Guardar ajustes</button></div>
      ${S.mode === 'claude' ? `<section class="card"><h3>Quién apunta</h3><p class="help">Cada dato queda firmado con tu cuenta de Claude${st.user ? ' (' + esc(st.user) + ')' : ''}.</p></section>` : `<section class="card"><h3>Sesión</h3><p class="help">Apuntas como <b>${esc(st.name)}</b>${st.user && S.mode !== 'demo' ? ' · ' + esc(st.user) : ''}.</p>
        ${S.mode === 'online' ? `<label class="field"><span>Tu nombre (para entrar sin correo)</span><input id="s-me" value="${esc(st.name)}"></label><button class="btn ghost" id="s-me-go" style="margin-bottom:10px">Guardar mi nombre</button>` : ''}
        <button class="btn ghost" id="s-out">Cerrar sesión</button></section>`}`;
    $('#s-save').onclick = async () => {
      const ns = { ...s, estacion: $('#s-est').value.trim(), equipo: $('#s-eq').value.trim(), iniciales: {}, reales: {} };
      $$('[data-ini]').forEach(i => { const v = digits(i.value); if (v !== null) ns.iniciales[i.dataset.ini] = v; });
      $$('[data-real]').forEach(i => { const v = digits(i.value); if (v !== null) ns.reales[i.dataset.real] = v; });
      try { await S.saveSettings(ns); st.settings = ns; recompute(); toast('Ajustes guardados'); render(); }
      catch (e) { toast('No se pudo guardar: ' + (e.message || e)); }
    };
    if ($('#s-me-go')) $('#s-me-go').onclick = async () => {
      const nm = cap($('#s-me').value.trim().replace(/\s+/g, ' ')); if (!nm) return;
      try { await S.setMyName(nm); st.name = nm; try { localStorage.setItem('lav_name', nm); localStorage.setItem('lav_last_user', nm); } catch (e) {} toast('Nombre guardado'); }
      catch (e) { toast('No se pudo guardar: ' + (e.message || e)); }
    };
    if ($('#s-out')) $('#s-out').onclick = async () => { await S.logout(); try { localStorage.removeItem('lav_name'); } catch (e) {} st.name = ''; renderLogin(); };
  }

  // ---------------- AYUDA ----------------
  function renderHelp() {
    const step = (nn, t, body) => `<div class="hstep"><div class="hnum">${nn}</div><div><b>${t}</b><p>${body}</p></div></div>`;
    $('#main').innerHTML = `
      <section class="hero"><div class="lbl">Guía rápida</div><div class="big" style="font-size:26px">Cómo se usa</div>
        <p style="margin:0;opacity:.9;font-size:14px">Se apunta una vez al día. Todo lo demás lo calcula la app y lo ven todas al momento.</p></section>

      <div class="sec">Solo la primera vez</div>
      <section class="card" style="margin-top:0">
        ${step(1, 'Pon la app en la pantalla de inicio', 'iPhone: botón <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>. Android: menú <b>⋮</b> → <b>Añadir a pantalla de inicio</b>.')}
        ${step(2, 'Contadores de partida', 'En <b>Ajustes</b>, apunta lo que marca hoy cada contador (túneles, boxes, aspiradores y bayetas) y pulsa <b>Guardar</b>. Solo se hace una vez.')}
      </section>

      <div class="sec">Cada día</div>
      <section class="card" style="margin-top:0">
        ${step(1, 'Elige el día', 'Arriba, con las flechas ‹ › o tocando la fecha. Por defecto sale hoy.')}
        ${step(2, 'Escribe el contador final', 'En la casilla <span class="hin">amarilla</span> de cada máquina. Los pasos y los euros salen solos a la derecha.')}
        ${step(3, 'Pruebas', 'En túneles y boxes, con los botones <b>−</b> y <b>+</b>. En las filas ORAIN (tarjeta) se ponen solas.')}
        ${step(4, 'Aspirador 1 es distinto', 'Aquí se escriben los <b>PASOS del día</b>, no el contador. La app calcula el contador final.')}
        ${step(5, 'Nota', 'Con el botón ✎ puedes dejar una observación (por ejemplo, una avería).')}
        <p class="help" style="margin:6px 0 0">No hay botón de guardar: se guarda solo mientras escribes.</p>
      </section>

      <div class="sec">Qué significan los colores</div>
      <section class="card" style="margin-top:0"><div class="kv" style="grid-template-columns:auto 1fr;align-items:center">
        <span class="state ok">✓</span><span>Máquina completa</span>
        <span class="state part"></span><span>Faltan contadores</span>
        <span class="state bad">!</span><span>Hay que revisar: final menor que el de ayer, más pruebas que pasos o un número exagerado. No suma hasta corregirlo.</span>
        <span class="live on" style="background:#1F3864;color:#fff"><i class="dot"></i></span><span>Conectada y en directo</span>
        <span class="pend">1</span><span>Datos sin enviar (sin cobertura). Se envían solos al volver la conexión.</span>
      </div></section>

      <div class="sec">Ver y sacar datos</div>
      <section class="card" style="margin-top:0">
        ${step('📅', 'Mes', 'Calendario: verde = día completo, amarillo = a medias, punto rojo = revisar. Toca un día para abrirlo. Debajo, los totales por producto.')}
        ${step('⬇', 'Excel', 'Elige el año y pulsa <b>Descargar Excel</b>. Sale la plantilla de siempre rellenada. Ábrelo con Excel para que haga las cuentas.')}
        ${step('⬆', 'Importar', 'En la misma pestaña, <b>Importar un Excel</b> pasa a la app los datos de un Excel que ya tengáis (por ejemplo, el de este año).')}
      </section>
      <div style="margin-top:14px"><button class="btn" id="h-go">Empezar</button></div>`;
    $('#h-go').onclick = () => { st.tab = 'dia'; render(); };
  }

  boot();
})();

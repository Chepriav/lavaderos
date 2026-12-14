// Lógica de contadores: misma regla que la plantilla Excel.
(function (root) {
  // off = fila dentro del bloque de cada día en la plantilla (0..17 máquinas, 0..14 aspiradores)
  const MACHINES = [
    { id: 'TB', name: 'Túnel blanco', grp: 'tuneles', lines: [
      { id: 'tb4', label: 'Programa 4 €', short: '4 €', pvp: 4, off: 0 },
      { id: 'tb6', label: 'Programa 6 €', short: '6 €', pvp: 6, off: 1 },
      { id: 'tb8', label: 'Programa 8 €', short: '8 €', pvp: 8, off: 2 }] },
    { id: 'TV', name: 'Túnel verde', grp: 'tuneles', lines: [
      { id: 'tv4', label: 'Programa 4 €', short: '4 €', pvp: 4, off: 5 },
      { id: 'tv6', label: 'Programa 6 €', short: '6 €', pvp: 6, off: 6 },
      { id: 'tv8', label: 'Programa 8 €', short: '8 €', pvp: 8, off: 7 }] },
  ];
  for (let n = 1; n <= 4; n++) MACHINES.push({ id: 'B' + n, name: 'Box ' + n, grp: 'boxes', lines: [
    { id: 'b' + n, label: 'Monedas', short: 'Monedas', pvp: 1, off: 8 + 2 * n },
    { id: 'b' + n + 'o', label: 'Tarjeta', short: 'ORAIN', pvp: 1, off: 9 + 2 * n, orain: true }] });
  // Aspiradores: el 1 se apunta por PASOS (final = inicial + pasos). El 4 no existe.
  const ASP = { 1: [0, 1, null], 2: [2, 3, 10], 3: [4, 5, 11], 5: [6, 7, 12], 6: [8, 9, 13] };
  for (const n of [1, 2, 3, 5, 6]) {
    const [m, f, t] = ASP[n], byPasos = n === 1;
    const lines = [
      { id: 'a' + n, label: 'Monedas', short: 'Monedas', pvp: 1, off: m, asp: true, coin: true, byPasos, kind: 'efectivo' },
      { id: 'a' + n + 'f', label: 'Fichas', short: 'Fichas', pvp: 1, off: f, asp: true, byPasos, kind: 'fichas' }];
    if (t !== null) lines.push({ id: 'a' + n + 't', label: 'Tarjeta ORAIN', short: 'Tarjeta', pvp: 1, off: t, asp: true, kind: 'tarjeta' });
    MACHINES.push({ id: 'A' + n, name: 'Aspirador ' + n, grp: 'aspiradores', byPasos, lines });
  }
  MACHINES.push({ id: 'BAY', name: 'Bayetas', grp: 'aspiradores', lines: [
    { id: 'bay', label: 'Bayetas', short: 'Bayetas', pvp: 1, off: 14, asp: true, kind: 'efectivo' }] });

  const LINES = [];
  for (const m of MACHINES) for (const l of m.lines) {
    l.machine = m.id; l.grp = m.grp;
    if (!l.kind) l.kind = l.orain ? 'tarjeta' : 'efectivo';
    LINES.push(l);
  }
  const LINE = Object.fromEntries(LINES.map(l => [l.id, l]));
  const GROUPS = [['tuneles', 'Túneles'], ['boxes', 'Boxes'], ['aspiradores', 'Aspiradores']];

  const iso = d => d.toISOString().slice(0, 10);
  const num = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : +v;

  // readings: { 'YYYY-MM-DD': { lineId: {final, pasos, pruebas, obs, updated_by, updated_at} } }
  function buildTimeline(readings, settings) {
    const ini = (settings && settings.iniciales) || {};
    const real0 = (settings && settings.reales) || {};
    const dates = Object.keys(readings).sort();
    const tl = {};
    for (const l of LINES) {
      let last = num(ini[l.id]), real = num(real0[l.id]) || 0;
      const rows = [];
      for (const d of dates) {
        const r = readings[d][l.id];
        if (!r) continue;
        let final = null, pasos = 0;
        const base = num(r.inicial) !== null ? num(r.inicial) : last; // inicial ajustado a mano
        if (l.byPasos) {
          const p = num(r.pasos);
          if (p !== null) { pasos = p; final = (base || 0) + p; }
        } else {
          final = num(r.final);
          if (final !== null) pasos = final - (base || 0);
        }
        if (final === null) continue;
        const iniDay = base;
        last = final; real += pasos;
        rows.push({ d, ini: iniDay, final, pasos, real });
      }
      tl[l.id] = { start: num(ini[l.id]), real0: num(real0[l.id]) || 0, rows };
    }
    return tl;
  }
  // Último contador antes de la fecha (exclusiva)
  function before(tl, lineId, date) {
    const t = tl[lineId]; let res = { final: t.start, real: t.real0 };
    for (const r of t.rows) { if (r.d >= date) break; res = { final: r.final, real: r.real }; }
    return res;
  }

  function dayView(readings, settings, tl, date) {
    const day = readings[date] || {};
    const out = {}; const tot = { tuneles: 0, boxes: 0, aspiradores: 0, efectivo: 0, fichas: 0, tarjeta: 0, total: 0, efectivoBoxes: 0, efectivoAspiradores: 0, bayetas: 0, orainBoxes: 0, orainAspiradores: 0, filled: 0, lines: LINES.length, warnings: 0 };
    for (const l of LINES) {
      const r = day[l.id] || {};
      const prev = before(tl, l.id, date);
      const ini = num(r.inicial) ?? prev.final;
      const adjusted = num(r.inicial) !== null && num(r.inicial) !== prev.final;
      let final = null, pasos = null, pruebas = 0, ventas = 0, warn = null;
      if (l.byPasos) {
        const p = num(r.pasos);
        if (p !== null) { pasos = p; final = (ini || 0) + p; }
      } else {
        final = num(r.final);
        if (final !== null) { pasos = final - (ini || 0); if (ini !== null && final < ini) warn = 'El final es menor que el inicial'; }
      }
      if (pasos !== null && pasos < 0 && !warn) warn = 'Pasos negativos';
      if (pasos !== null && pasos > 3000 && !warn) warn = '¿Seguro? Son muchísimos pasos para un día';
      if (!l.asp) {
        pruebas = l.orain ? (pasos || 0) : (num(r.pruebas) || 0);
        ventas = (pasos || 0) - pruebas;
        if (!l.orain && pruebas > (pasos || 0) && pasos !== null) warn = warn || 'Más pruebas que pasos';
      } else ventas = pasos || 0;
      const eurContador = (pasos || 0) * l.pvp;
      const eur = l.orain ? eurContador : ventas * l.pvp;
      const real = l.coin ? prev.real + (pasos || 0) : null;
      out[l.id] = { ini, adjusted, final, pasos, pruebas, ventas, eur, eurContador, real, warn, obs: r.obs || '', raw: r, by: r.updated_by, at: r.updated_at };
      if (pasos !== null) tot.filled++;
      if (pasos !== null && !warn) {
        // Las fichas se registran como contador, pero no son recaudación.
        if (l.kind === 'fichas') tot.fichas += eur;
        else {
          tot[l.grp] += eur; tot[l.kind] += eur; tot.total += eur;
          if (l.id === 'bay') tot.bayetas += eur;
          else if (l.kind === 'efectivo' && l.grp === 'boxes') tot.efectivoBoxes += eur;
          else if (l.kind === 'efectivo' && l.grp === 'aspiradores') tot.efectivoAspiradores += eur;
          else if (l.kind === 'tarjeta' && l.grp === 'boxes') tot.orainBoxes += eur;
          else if (l.kind === 'tarjeta' && l.grp === 'aspiradores') tot.orainAspiradores += eur;
        }
      }
      if (warn) tot.warnings++;
    }
    return { lines: out, tot };
  }


  // Acumulado ORAIN del viernes al domingo, visible únicamente en domingo.
  function weekendOrain(readings, settings, tl, date) {
    const [y, m, d] = date.split('-').map(Number);
    const sunday = new Date(y, m - 1, d);
    if (sunday.getDay() !== 0) return null;
    const total = { boxes: 0, aspiradores: 0 };
    for (let offset = 2; offset >= 0; offset--) {
      const day = new Date(y, m - 1, d - offset);
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const { tot } = dayView(readings, settings, tl, key);
      total.boxes += tot.orainBoxes;
      total.aspiradores += tot.orainAspiradores;
    }
    return total;
  }

  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function monthView(readings, settings, tl, y, m) {
    const nd = daysInMonth(y, m), days = [], per = {};
    for (const l of LINES) per[l.id] = { contador: null, pasos: 0, eur: 0, pruebas: 0 };
    const tot = { tuneles: 0, boxes: 0, aspiradores: 0, efectivo: 0, fichas: 0, tarjeta: 0, total: 0 };
    for (let d = 1; d <= nd; d++) {
      const date = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const v = dayView(readings, settings, tl, date);
      days.push({ date, d, tot: v.tot });
      for (const l of LINES) { const x = v.lines[l.id]; if (x.pasos !== null && !x.warn) { per[l.id].contador = x.final; per[l.id].pasos += x.pasos; per[l.id].eur += x.eur; per[l.id].pruebas += x.pruebas; } }
      for (const k in tot) tot[k] += v.tot[k];
    }
    return { days, per, tot };
  }

  const api = { MACHINES, LINES, LINE, GROUPS, buildTimeline, before, dayView, monthView, weekendOrain, daysInMonth, iso, num };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);

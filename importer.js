// Importa un Excel de control diario (plantilla nueva u hoja antigua) a lecturas de la app.
// Detecta máquinas por su nombre (columnas C/D y N/O), no por posición, así vale para meses con filas movidas.
(function (root) {
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  function parseShared(xml) {
    if (!xml) return [];
    const out = []; const re = /<si>([\s\S]*?)<\/si>/g; let m;
    while ((m = re.exec(xml))) out.push(unesc((m[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
    return out;
  }
  // Devuelve { "F8": {v, f} } con valor en caché (número o texto) y si es fórmula
  function parseSheet(xml, shared) {
    const cells = {}; const re = /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let m;
    while ((m = re.exec(xml))) {
      const inner = m[3] || ''; const t = (/ t="([^"]+)"/.exec(m[2]) || [])[1];
      const fm = /<f[^>]*>([\s\S]*?)<\/f>/.exec(inner); const f = /<f[ >\/]/.test(inner);
      let v = null; const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
      if (t === 'inlineStr') { const im = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g); v = im ? unesc(im.map(x => x.replace(/<[^>]+>/g, '')).join('')) : null; }
      else if (vm) {
        if (t === 's') v = shared[+vm[1]] ?? null;
        else if (t === 'str' || t === 'e') v = unesc(vm[1]);
        else if (t === 'b') v = vm[1] === '1';
        else v = +vm[1];
      }
      if (v !== null || f) cells[m[1]] = { v, f, ft: fm ? unesc(fm[1]) : '' };
    }
    return cells;
  }
  const num = c => (c && typeof c.v === 'number' && isFinite(c.v)) ? c.v : null;
  const typed = c => c && !c.f && typeof c.v === 'number' ? c.v : null;
  // Valor de la casilla: lo escrito o, si es fórmula, su resultado guardado
  const val = c => num(c);

  // idx = posición de la fila entre las de la misma máquina en ese día (por si el precio está vacío o a 0)
  function machineLine(C, D, idx) {
    const c = norm(C), d = norm(D);
    let m;
    if (c.startsWith('TUNEL BLANCO') || c.startsWith('TUNEL VERDE')) {
      let p = parseFloat(String(D ?? '').replace(',', '.'));
      if (![4, 6, 8].includes(p)) p = [4, 6, 8][idx];
      if (p) return (c.includes('BLANCO') ? 'tb' : 'tv') + p;
      return null;
    }
    if ((m = /^BOX (\d)/.exec(c))) {
      const orain = d.startsWith('ORAIN') || (!(parseFloat(d) > 0) && idx === 1);
      return 'b' + m[1] + (orain ? 'o' : '');
    }
    return null;
  }
  function aspLine(N, O) {
    const n = norm(N), o = norm(O);
    if (n.startsWith('BAYETA')) return 'bay';
    const m = /^ASPIRADOR (\d)/.exec(n); if (!m || m[1] === '4') return null;
    if (o === 'FICHA' || o === 'FICHAS') return 'a' + m[1] + 'f';
    if (o === 'TARJETA' || o.startsWith('ORAIN')) return 'a' + m[1] + 't';
    return 'a' + m[1];
  }

  async function readWorkbook({ JSZip, data, Logic, yearHint }) {
    const zip = await JSZip.loadAsync(data);
    const wb = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const sharedF = zip.file('xl/sharedStrings.xml');
    const shared = parseShared(sharedF ? await sharedF.async('string') : '');
    const sheets = [...wb.matchAll(/<sheet [^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)].map(m => ({ name: unesc(m[1]), rid: m[2] }));
    const target = rid => {
      const m = new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"|<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels);
      const t = m[1] || m[2]; return t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
    };
    const valid = new Set(Logic.LINES.map(l => l.id));
    const L = Object.fromEntries(Logic.LINES.map(l => [l.id, l]));
    const readings = {}; const firstSeen = {}; const warnings = []; const unknown = new Set();
    let year = yearHint || null;
    const monthSheets = [];
    for (const s of sheets) {
      const mi = MONTHS.indexOf(norm(s.name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
      if (mi >= 0) monthSheets.push({ ...s, mi });
    }
    if (!monthSheets.length) throw new Error('No encuentro hojas de meses (Enero, Febrero…) en ese Excel.');
    const parsed = {}, byName = {};
    for (const s of monthSheets) { parsed[s.mi] = parseSheet(await zip.file(target(s.rid)).async('string'), shared); byName[norm(s.name)] = parsed[s.mi]; }
    // Etiquetas copiadas con fórmula (=C8, =Enero!C8) sin resultado guardado: se sigue la referencia
    const label = (cells, ref, depth = 0) => {
      const c = cells[ref]; if (!c) return null;
      if (c.v !== null && c.v !== undefined && c.v !== '') return c.v;
      if (!c.f || depth > 40) return null;
      const m = /^\+?(?:'?([^'!]+)'?!)?\$?([A-Z]+)\$?(\d+)$/.exec(c.ft.replace(/^=/, '').trim());
      if (!m) return null;
      const target = m[1] ? byName[norm(m[1])] : cells; if (!target) return null;
      return label(target, m[2] + m[3], depth + 1);
    };
    if (!year && parsed[0]) { const g = num(parsed[0]['G5']); if (g && g > 30000 && g < 80000) year = new Date(Date.UTC(1899, 11, 30) + g * 86400000).getUTCFullYear(); }
    if (!year) year = new Date().getFullYear();

    const put = (date, id, field, val, extra) => {
      const day = (readings[date] = readings[date] || {});
      const r = (day[id] = day[id] || { fecha: date, maquina: id });
      r[field] = val; Object.assign(r, extra || {});
    };
    for (const s of monthSheets) {
      const cells = parsed[s.mi]; const nd = Logic.daysInMonth(year, s.mi);
      const cv = ref => cells[ref];
      // máquinas, bloque de cada día
      for (let d = 1; d <= nd; d++) {
        const b = 8 + 31 * (d - 1); const date = `${year}-${String(s.mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const seen = {};
        for (let r = b; r < b + 30; r++) {
          const Cv = label(cells, 'C' + r); if (Cv === null) continue;
          const key = norm(Cv); const idx = seen[key] = (seen[key] ?? -1) + 1;
          const id = machineLine(Cv, label(cells, 'D' + r), idx);
          if (!id || !valid.has(id)) { if (typeof Cv === 'string' && Cv.trim() && val(cv('F' + r)) !== null) unknown.add(Cv.trim()); continue; }
          const fin = val(cv('F' + r));
          if (fin === null) continue;
          put(date, id, 'final', fin, { _e: num(cv('E' + r)) });
          const pr = val(cv('J' + r)); if (!L[id].orain && pr !== null && pr > 0) put(date, id, 'pruebas', pr);
          const k = cv('K' + r); if (k && typeof k.v === 'string' && k.v.trim() && !k.f) put(date, id, 'obs', k.v.trim());
          if (!firstSeen[id] || date < firstSeen[id].date) firstSeen[id] = { date, ini: num(cv('E' + r)) };
        }
      }
      // aspiradores: el bloque empieza en "ASPIRADOR 1"; el día sale de su fila
      let cur = null;
      for (let r = 8; r <= 967; r++) {
        const Nv = label(cells, 'N' + r); const n = Nv !== null ? norm(Nv) : '';
        if (!n) { cur = null; continue; }
        if (n.startsWith('ASPIRADOR 1')) {
          const prevN = label(cells, 'N' + (r - 1));
          if (prevN === null || !norm(prevN).startsWith('ASPIRADOR 1')) cur = { day: Math.round((r - 8) / 31) + 1 };
        }
        if (!cur) continue;
        const d = cur.day; if (d < 1 || d > nd) continue;
        const date = `${year}-${String(s.mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const id = aspLine(Nv, label(cells, 'O' + r));
        if (!id && /ASPIRADOR 4/.test(n)) unknown.add('Aspirador 4'); if (!id || !valid.has(id)) continue;
        const l = L[id]; const P = num(cv('P' + r)), Qc = cv('Q' + r), Rc = cv('R' + r);
        let done = false;
        const qIsSum = Qc && Qc.f && new RegExp('R\\$?' + r + '\\b').test(Qc.ft); // plantilla nueva: Q = P + R
        if (l.byPasos) {
          const rp = typed(Rc); const q = val(Qc);
          if (rp !== null) { put(date, id, 'pasos', rp, { _e: P }); done = true; }
          else if (!qIsSum && q !== null && P !== null) { put(date, id, 'pasos', Math.max(0, q - P), { _e: P }); done = true; }
        } else {
          const q = val(Qc);
          if (q !== null && !qIsSum) { put(date, id, 'final', q, { _e: P }); done = true; }
        }
        if (done && (!firstSeen[id] || date < firstSeen[id].date)) {
          const S = num(cv('S' + r)); const p = l.byPasos ? (typed(Rc) ?? Math.max(0, (val(Qc) ?? 0) - (P ?? 0))) : ((val(Qc) ?? 0) - (P ?? 0));
          firstSeen[id] = { date, ini: P, real: l.coin && S !== null ? S - p : null };
        }
      }
    }
    if (readings[`${year}-02-29`] && Logic.daysInMonth(year, 1) < 29) delete readings[`${year}-02-29`];
    const dates = Object.keys(readings).sort();
    // Donde el Excel tenía un contador inicial distinto del final del día anterior, se guarda como ajuste
    const last = {};
    for (const d of dates) for (const id in readings[d]) {
      const r = readings[d][id]; const e = r._e; delete r._e;
      if (id in last && e !== null && e !== undefined && e !== last[id]) r.inicial = e;
      const base = r.inicial ?? (id in last ? last[id] : e);
      last[id] = L[id].byPasos ? (base ?? 0) + (r.pasos ?? 0) : r.final;
    }
    let count = 0; for (const d of dates) count += Object.keys(readings[d]).length;
    const iniciales = {}, reales = {};
    for (const id in firstSeen) { if (firstSeen[id].ini !== null && firstSeen[id].ini !== undefined) iniciales[id] = firstSeen[id].ini; if (firstSeen[id].real !== null && firstSeen[id].real !== undefined) reales[id] = firstSeen[id].real; }
    return { year, readings, dates, count, iniciales, reales, warnings, unknown: [...unknown] };
  }

  // Forma que usa la pantalla de importar
  async function parseWorkbook(opts) {
    const r = await readWorkbook(opts);
    let overrides = 0; for (const d of r.dates) for (const k in r.readings[d]) if (r.readings[d][k].inicial !== undefined) overrides++;
    return { year: r.year, days: r.readings, iniciales: r.iniciales, reales: r.reales,
      stats: { days: r.dates.length, first: r.dates[0], last: r.dates[r.dates.length - 1], lines: r.count, overrides, unknown: r.unknown } };
  }
  const api = { readWorkbook, parseWorkbook };
  if (typeof module !== 'undefined') module.exports = api; else root.Importer = api;
})(this);

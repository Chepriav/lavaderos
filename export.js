// Rellena la plantilla Excel (xlsx) tocando solo las casillas de entrada.
// Fórmulas, formato, protección y logo quedan tal cual.
(function (root) {
  const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colNum = c => c.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);

  function sheetEditor(xml) {
    const i0 = xml.indexOf('<sheetData'), i1 = xml.indexOf('</sheetData>');
    const head = xml.slice(0, i0), tail = xml.slice(i1);
    const body = xml.slice(i0, i1);
    const open = body.slice(0, body.indexOf('>') + 1);
    const rest = body.slice(open.length);
    const parts = rest.split(/(?=<row )/).filter(p => p.length);
    const idx = new Map();
    parts.forEach((p, i) => { const m = /^<row r="(\d+)"/.exec(p); if (m) idx.set(+m[1], i); });
    function set(ref, value) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref); const r = +m[2];
      let i = idx.get(r);
      if (i === undefined) { // fila inexistente: se crea en orden
        const nums = [...idx.keys()].sort((a, b) => a - b); let pos = parts.length;
        for (const n of nums) if (n > r) { pos = idx.get(n); break; }
        parts.splice(pos, 0, `<row r="${r}"></row>`);
        idx.clear(); parts.forEach((p, j) => { const mm = /^<row r="(\d+)"/.exec(p); if (mm) idx.set(+mm[1], j); });
        i = idx.get(r);
      }
      let row = parts[i];
      if (/^<row [^>]*\/>/.test(row)) row = row.replace(/\/>/, '></row>');
      const re = new RegExp(`<c r="${ref}"(?=[ >/])([^>]*?)(/>|>[\\s\\S]*?</c>)`);
      const cm = re.exec(row);
      const sAttr = cm ? ((/ s="\d+"/.exec(cm[1]) || [''])[0]) : '';
      let cell;
      if (value === null || value === undefined || value === '') cell = `<c r="${ref}"${sAttr}/>`;
      else if (typeof value === 'number') cell = `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
      else cell = `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
      if (cm) row = row.slice(0, cm.index) + cell + row.slice(cm.index + cm[0].length);
      else {
        const col = colNum(m[1]); const cre = /<c r="([A-Z]+)\d+"/g; let at = row.lastIndexOf('</row>'), x;
        while ((x = cre.exec(row))) if (colNum(x[1]) > col) { at = x.index; break; }
        row = row.slice(0, at) + cell + row.slice(at);
      }
      parts[i] = row;
    }
    function toString() {
      // Sin valores en caché: Excel recalcula al abrir y nadie ve números viejos.
      const out = parts.join('').replace(/(<\/f>)<v>[^<]*<\/v>/g, '$1');
      return head + open + out + tail;
    }
    return { set, toString };
  }

  async function exportYear({ JSZip, template, year, readings, settings, Logic, outType }) {
    const zip = await JSZip.loadAsync(template);
    const wbXml = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const path = name => {
      const rid = new RegExp(`<sheet [^>]*name="${name}"[^>]*r:id="([^"]+)"`).exec(wbXml)[1];
      let t = new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"|<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels);
      t = t[1] || t[2];
      return t.startsWith('/') ? t.slice(1) : 'xl/' + t;
    };
    const tl = Logic.buildTimeline(readings, settings);
    const skipped = [];
    const jan1 = `${year}-01-01`;
    for (let mi = 0; mi < 12; mi++) {
      const p = path(MONTHS[mi]);
      const ed = sheetEditor(await zip.file(p).async('string'));
      if (mi === 0) {
        ed.set('G3', settings.estacion || '');
        ed.set('G4', settings.equipo || '');
        ed.set('G5', (Date.UTC(year, 0, 1) - Date.UTC(1899, 11, 30)) / 86400000);
        // Contadores de partida del año (día 1 de enero)
        const v1 = Logic.dayView(readings, settings, tl, jan1).lines;
        for (const l of Logic.LINES) {
          const prev = Logic.before(tl, l.id, jan1);
          const r = 8 + l.off;
          ed.set((l.asp ? 'P' : 'E') + r, v1[l.id].ini);
          if (l.coin) ed.set('S' + r, prev.real === null ? null : prev.real + (v1[l.id].pasos || 0));
        }
      }
      const nd = Logic.daysInMonth(year, mi);
      for (let d = 1; d <= nd; d++) {
        const date = `${year}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const day = readings[date];
        if (!day) continue;
        if (mi === 1 && d === 29) { skipped.push(date); continue; }
        const b = 8 + 31 * (d - 1);
        for (const l of Logic.LINES) {
          const r = day[l.id]; if (!r) continue;
          const row = b + l.off;
          if (r.inicial !== null && r.inicial !== undefined && !(mi === 0 && d === 1)) ed.set((l.asp ? 'P' : 'E') + row, +r.inicial);
          if (!l.asp) {
            if (r.final !== null && r.final !== undefined) ed.set('F' + row, +r.final);
            if (!l.orain && r.pruebas !== null && r.pruebas !== undefined && r.pruebas !== '') ed.set('J' + row, +r.pruebas);
            if (r.obs) ed.set('K' + row, r.obs);
          } else if (l.byPasos) {
            if (r.pasos !== null && r.pasos !== undefined) ed.set('R' + row, +r.pasos);
          } else if (r.final !== null && r.final !== undefined) ed.set('Q' + row, +r.final);
        }
      }
      zip.file(p, ed.toString());
    }
    zip.file('xl/workbook.xml', wbXml.replace(/fullCalcOnLoad="0"/, 'fullCalcOnLoad="1"'));
    const data = await zip.generateAsync({ type: outType || 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    return { data, skipped };
  }

  const api = { exportYear, MONTHS };
  if (typeof module !== 'undefined') module.exports = api; else root.Exporter = api;
})(this);

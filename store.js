// Datos compartidos: Supabase (en directo) o modo demo en este móvil si no hay configuración.
(function (root) {
  const cfg = root.APP_CONFIG || {};
  const listeners = new Set();
  const emit = (type, payload) => listeners.forEach(f => f(type, payload));
  const PENDING = 'lav_pending_v1';
  const pending = () => { try { return JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch (e) { return []; } };
  const setPending = a => { try { localStorage.setItem(PENDING, JSON.stringify(a)); } catch (e) {} emit('pending', a.length); };

  function rowsToReadings(rows) {
    const out = {};
    for (const r of rows) (out[r.fecha] = out[r.fecha] || {})[r.maquina] = r;
    return out;
  }

  // ---------- Supabase ----------
  function supa() {
    const sb = root.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true } });
    let channel = null;
    const api = {
      mode: 'online',
      async session() { const { data } = await sb.auth.getSession(); return data.session; },
      async login(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; },
      // Entrar con nombre: lo resuelve la función "entrar" en Supabase, sin enviar correos a la página
      async loginNombre(nombre, password) {
        const { data, error } = await sb.functions.invoke('entrar', { body: { nombre, password } });
        if (error) {
          let msg = 'Usuario o contraseña incorrectos';
          try { const b = await error.context.json(); if (b && b.error) msg = b.error; } catch (e) { if (/fetch|network/i.test(String(error.message))) msg = 'Sin conexión con el servidor. Revisa la cobertura.'; }
          throw new Error(msg);
        }
        const { error: e2 } = await sb.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
        if (e2) throw e2;
      },
      async myName() { const s = await api.session(); const m = (s && s.user.user_metadata) || {}; return m.nombre || ''; },
      async setMyName(nombre) { const { error } = await sb.auth.updateUser({ data: { nombre } }); if (error) throw error; },
      async logout() { await sb.auth.signOut(); },
      async user() { const s = await api.session(); return s ? s.user.email : null; },
      async load() {
        const rows = []; const page = 1000;
        for (let from = 0; ; from += page) {
          const { data, error } = await sb.from('lecturas').select('*').order('fecha').range(from, from + page - 1);
          if (error) throw error;
          rows.push(...data); if (data.length < page) break;
        }
        const { data: aj, error: e2 } = await sb.from('ajustes').select('*').eq('id', 1).maybeSingle();
        if (e2) throw e2;
        return { readings: rowsToReadings(rows), settings: aj || { id: 1, iniciales: {}, reales: {} } };
      },
      async save(row) {
        const { error } = await sb.from('lecturas').upsert(row, { onConflict: 'fecha,maquina' });
        if (error) throw error;
      },
      async remove(fecha, maquina) {
        const { error } = await sb.from('lecturas').delete().eq('fecha', fecha).eq('maquina', maquina);
        if (error) throw error;
      },
      async putDays(map, onProgress) {
        const rows = []; for (const d in map) for (const k in map[d]) rows.push({ fecha: d, maquina: k, final: null, pasos: null, pruebas: null, obs: null, inicial: null, ...map[d][k] });
        for (let i = 0; i < rows.length; i += 500) {
          const { error } = await sb.from('lecturas').upsert(rows.slice(i, i + 500), { onConflict: 'fecha,maquina' });
          if (error) throw error; onProgress && onProgress(Math.min(i + 500, rows.length), rows.length);
        }
      },
      async saveSettings(s) {
        const { error } = await sb.from('ajustes').upsert({ ...s, id: 1, updated_at: new Date().toISOString() });
        if (error) throw error;
      },
      subscribe() {
        if (channel) sb.removeChannel(channel);
        channel = sb.channel('lavaderos')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'lecturas' }, p => emit('reading', p))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ajustes' }, p => emit('settings', p.new))
          .subscribe(st => emit('live', st === 'SUBSCRIBED'));
      },
      async myId() { return null; }, async names() { return {}; },
    };
    return api;
  }

  // ---------- Demo (solo este navegador) ----------
  function demo() {
    const K = 'lav_demo_v1';
    const bc = 'BroadcastChannel' in root ? new BroadcastChannel('lav_demo') : null;
    const get = () => { try { return JSON.parse(localStorage.getItem(K)) || { rows: {}, settings: { id: 1, iniciales: {}, reales: {} } }; } catch (e) { return { rows: {}, settings: { id: 1, iniciales: {}, reales: {} } }; } };
    const put = db => localStorage.setItem(K, JSON.stringify(db));
    if (bc) bc.onmessage = e => emit(e.data.type, e.data.payload);
    const api = {
      mode: 'demo',
      async session() { return localStorage.getItem('lav_demo_user') ? { user: { email: localStorage.getItem('lav_demo_user') } } : null; },
      async login(email) { localStorage.setItem('lav_demo_user', email || 'demo'); },
      async logout() { localStorage.removeItem('lav_demo_user'); },
      async user() { return localStorage.getItem('lav_demo_user'); },
      async load() { const db = get(); return { readings: rowsToReadings(Object.values(db.rows)), settings: db.settings }; },
      async save(row) { const db = get(); db.rows[row.fecha + '|' + row.maquina] = row; put(db); bc && bc.postMessage({ type: 'reading', payload: { eventType: 'UPDATE', new: row } }); },
      async remove(fecha, maquina) { const db = get(); delete db.rows[fecha + '|' + maquina]; put(db); bc && bc.postMessage({ type: 'reading', payload: { eventType: 'DELETE', old: { fecha, maquina } } }); },
      async putDays(map, onProgress) { const db = get(); for (const d in map) for (const k in map[d]) db.rows[d + '|' + k] = map[d][k]; put(db); onProgress && onProgress(1, 1); },
      async saveSettings(s) { const db = get(); db.settings = { ...s, id: 1 }; put(db); bc && bc.postMessage({ type: 'settings', payload: db.settings }); },
      subscribe() { setTimeout(() => emit('live', true), 50); },
      async myId() { return null; }, async names() { return {}; },
    };
    return api;
  }


  // ---------- Claude (página publicada en claude.ai: datos compartidos de la página) ----------
  function claudeBackend(db, user) {
    const days = db.collection('dias');
    const cfgDoc = db.doc('config/ajustes');
    let me = null, unsub = [];
    const clean = lines => { const o = {}; for (const k in (lines || {})) if (lines[k]) o[k] = lines[k]; return o; };
    const api = {
      mode: 'claude',
      async session() { return { user: {} }; },
      async login() {}, async logout() {},
      async user() { if (!me && user) me = await user.me(); return me ? (me.name || '') : ''; },
      async myId() { if (!me && user) me = await user.me(); return me ? me.id : null; },
      async canWrite() { try { return user ? await user.can('data.write') : null; } catch (e) { return null; } },
      async names(ids) {
        if (!user || !ids.length) return {};
        const ps = await user.profiles(ids); const o = {};
        for (const id of ids) o[id] = (ps[id] && ps[id].name) || '';
        return o;
      },
      async load() {
        const [snap, aj] = await Promise.all([days.get(), cfgDoc.get()]);
        const readings = {};
        for (const d of snap.docs) { const v = d.data(); readings[d.id] = clean(v.lines); }
        return { readings, settings: aj.exists ? aj.data() : { iniciales: {}, reales: {} } };
      },
      async save(row) {
        const ref = days.doc(row.fecha); const body = { lines: { [row.maquina]: row } };
        try { await ref.update(body); }
        catch (e) {
          if (e.code !== 'invalid_argument') throw e;
          const g = await ref.get();
          if (g.exists) await ref.update(body); else await ref.set({ fecha: row.fecha, ...body });
        }
      },
      async remove(fecha, maquina) {
        try { await days.doc(fecha).update({ lines: { [maquina]: null } }); }
        catch (e) { if (e.code !== 'invalid_argument') throw e; }
      },
      async saveSettings(s) { const c = JSON.parse(JSON.stringify(s)); await cfgDoc.set(c); },
      async putDays(map, onProgress) {
        const dates = Object.keys(map).sort(); let i = 0;
        for (const d of dates) {
          for (let tries = 0; ; tries++) {
            try { await days.doc(d).set({ fecha: d, lines: JSON.parse(JSON.stringify(map[d])) }); break; }
            catch (e) { if ((e.code === 'resource_exhausted' || e.code === 'unavailable') && tries < 6) await new Promise(r => setTimeout(r, 1500 * (tries + 1))); else throw e; }
          }
          onProgress && onProgress(++i, dates.length);
        }
      },
      subscribe() {
        unsub.forEach(f => f()); unsub = [];
        let t = setTimeout(() => emit('live', false), 10000);
        unsub.push(days.onSnapshot(snap => {
          if (!snap.metadata.fromCache) { clearTimeout(t); emit('live', true); }
          for (const ch of snap.docChanges()) {
            if (ch.type === 'removed') emit('day', { fecha: ch.doc.id, lines: null });
            else emit('day', { fecha: ch.doc.id, lines: clean(ch.doc.data().lines) });
          }
        }, () => { clearTimeout(t); emit('live', false); }));
        unsub.push(cfgDoc.onSnapshot(d => { if (d.exists) emit('settings', d.data()); }, () => {}));
      },
      async download(filename, blob) {
        const dl = await root.claude.use('downloads');
        if (!dl) throw new Error('Esta vista no permite descargar archivos. Abre la página en el navegador.');
        await dl.save({ filename, data: blob });
      },
    };
    return api;
  }

  let impl = null;
  async function choose() {
    if (cfg.supabaseUrl && cfg.supabaseKey && root.supabase) return supa();
    if (root.claude && typeof root.claude.use === 'function') {
      const [db, user] = await Promise.all([root.claude.use('db'), root.claude.use('user')]);
      if (db) return claudeBackend(db, user);
      const e = new Error('Inicia sesión en Claude para ver y apuntar los datos compartidos.'); e.noDb = true; throw e;
    }
    return demo();
  }

  // Guardado con cola: si no hay cobertura, se guarda en el móvil y se reintenta.
  let flushing = false;
  async function flush() {
    if (flushing) return; flushing = true;
    try {
      let q = pending();
      while (q.length) {
        const job = q[0];
        try {
          if (!impl) break;
          if (job.op === 'del') await impl.remove(job.fecha, job.maquina); else await impl.save(job.row);
          q = pending().slice(1); setPending(q);
        } catch (e) { emit('error', e); if (e && e.code === 'invalid_argument' && impl && impl.mode === 'claude') emit('readonly', true); break; }
      }
    } finally { flushing = false; }
  }
  root.addEventListener && root.addEventListener('online', flush);
  setInterval(flush, 15000);

  const Store = {
    async init() { impl = await choose(); Object.assign(Store, impl); setTimeout(flush, 500); return impl.mode; },
    on: f => listeners.add(f),
    pendingCount: () => pending().length,
    queueSave(row) { const q = pending().filter(j => !(j.row && j.row.fecha === row.fecha && j.row.maquina === row.maquina)); q.push({ op: 'save', row }); setPending(q); return flush(); },
    queueDelete(fecha, maquina) { const q = pending().filter(j => !(j.row && j.row.fecha === fecha && j.row.maquina === maquina)); q.push({ op: 'del', fecha, maquina }); setPending(q); return flush(); },
    pendingRows: () => pending(),
    flush,
  };
  root.Store = Store;
})(this);

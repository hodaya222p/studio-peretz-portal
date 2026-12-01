/* Studio Peretz portal · live data inside a page bundle (plan 2026-11-23-portal-pros-and-boq-sending).
   The page itself is a snapshot; this script makes the parts listed here real:
   - professionals (pt.pros) load from and save to the table project_pros, for the client and the studio.
   The page says which projects it holds: window.CP_MAP = { <page project id>: <portal folder> }.
   It reuses the session the portal home page keeps in this browser (same origin). Without a session
   (a local preview) nothing is saved and the professionals screen says so. */
(() => {
  const MAP = window.CP_MAP || {};
  const pids = Object.keys(MAP);
  if (!pids.length) return;
  const scope = location.pathname.includes('/p/') ? location.pathname.slice(0, location.pathname.indexOf('/p/') + 1) : null;
  const live = { on: false, ids: {}, sb: null };       // ids: page project id -> Supabase project uuid
  window.CP_LIVE = live;

  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  const proj = pid => (typeof projects !== 'undefined' ? projects : []).find(x => x.id === pid);
  const say = t => { try { toast(t) } catch (e) {} };
  const redraw = () => { try { render() } catch (e) {} };
  const FIELDS = ['name', 'phone', 'email', 'addr'];

  // professionals screen: one quiet line when the page cannot save
  const hookView = () => {
    if (typeof window.vPros !== 'function' || window.vPros.cpWrapped) return;
    const v = window.vPros;
    window.vPros = function (p) {
      const h = v.apply(this, arguments);
      if (live.on) return h;
      return h + '<p class="hint" style="margin:0 24px 18px;color:var(--bronze)">תצוגה בלבד: כדי שהשינויים יישמרו, צריך להיכנס דרך האזור האישי.</p>';
    };
    window.vPros.cpWrapped = true;
  };

  async function pullPros() {
    const ids = Object.values(live.ids);
    if (!ids.length) return;
    const { data, error } = await live.sb.from('project_pros').select('project_id,role_key,name,phone,email,addr').in('project_id', ids);
    if (error) { if (!live.loaded) { live.on = false; redraw() } return; }   // the table is not there yet: stay a snapshot
    const back = Object.fromEntries(Object.entries(live.ids).map(([pid, id]) => [id, pid]));
    const seen = {};
    for (const r of data) {
      const p = proj(back[r.project_id]); if (!p) continue;
      const P0 = p.portal.pros || (p.portal.pros = {});
      P0[r.role_key] = { name: r.name, phone: r.phone, email: r.email, addr: r.addr };
      (seen[p.id] = seen[p.id] || new Set()).add(r.role_key);
    }
    // a row someone removed elsewhere disappears here too (only rows this page once loaded from the table)
    for (const pid of Object.keys(live.ids)) {
      const p = proj(pid), was = live.loaded && live.loaded[pid];
      if (p && was) for (const k of was) if (!(seen[pid] && seen[pid].has(k))) delete (p.portal.pros || {})[k];
    }
    live.loaded = seen;
    redraw();
  }

  async function savePro(pid, k) {
    const id = live.ids[pid], p = proj(pid); if (!id || !p) return;
    const own = (p.portal.pros || {})[k] || {};
    const row = { project_id: id, role_key: k };
    FIELDS.forEach(f => row[f] = String(own[f] || '').trim());
    const empty = FIELDS.every(f => !row[f]);
    const q = empty ? live.sb.from('project_pros').delete().eq('project_id', id).eq('role_key', k)
                    : live.sb.from('project_pros').upsert(row, { onConflict: 'project_id,role_key' });
    const { error } = await q;
    if (error) { say('לא נשמר: ' + (/row-level|permission/i.test(error.message) ? 'אין הרשאה לשנות את בעלי המקצוע בפרויקט הזה' : 'אין חיבור כרגע, כדאי לנסות שוב')); return; }
    live.loaded = live.loaded || {}; const s = live.loaded[pid] || (live.loaded[pid] = new Set());
    empty ? s.delete(k) : s.add(k);
  }

  // the client page's professional cards save through this (they set pt.pros[k] first)
  live.savePro = (pid, k) => live.on ? savePro(pid, k) : Promise.resolve();

  // the page's own handler updates memory first (registered earlier); this one then saves the row
  document.addEventListener('change', e => {
    const t = e.target.closest && e.target.closest('[data-pro]');
    if (!t || !live.on) return;
    const k = t.dataset.pro.split(':')[0], pid = (typeof S !== 'undefined' && S.pid) || pids[0];
    setTimeout(() => savePro(pid, k), 0);
  });

  async function start() {
    hookView();
    if (!scope) return;
    await load(scope + 'config.js');
    if (!window.supabase) await load('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js');
    const CFG = window.PORTAL; if (!CFG) return;
    const sb = live.sb = window.supabase.createClient(CFG.url, CFG.key);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { redraw(); return; }
    // keep the gatekeeper's token fresh while the page stays open
    sb.auth.onAuthStateChange((ev, s) => {
      const c = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (ev === 'TOKEN_REFRESHED' && s && c) c.postMessage({ type: 'auth', token: s.access_token, url: CFG.url, key: CFG.key });
    });
    const { data, error } = await sb.from('projects').select('id,folder').in('folder', Object.values(MAP));
    if (error || !data) return;
    for (const [pid, f] of Object.entries(MAP)) { const r = data.find(x => x.folder === f); if (r) live.ids[pid] = r.id; }
    live.on = Object.keys(live.ids).length > 0;
    await pullPros();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && live.on) pullPros(); });
  }
  const run = () => start().catch(() => redraw());   // no network or no service: the page stays a snapshot
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', run) : run();
})();

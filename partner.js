/* NickelRun partner: berichten van je partner en een gedeeld weekoverzicht (Supabase, alleen met toestemming van beide kanten). */
(function () {
  var N = window.NRCloud; if (!N || !N.state.on) return;
  var P = { ok: true, loaded: false, msgs: [], sent: [], partner: null, busy: false, msg: '', last: '' };
  var ls = [];
  function emit() { ls.forEach(function (f) { try { f(); } catch (e) { if (window.console) console.error('partner', e); } }); }
  function uid() { return N.state.sess && N.state.sess.uid; }
  /* wat een ander deelt is niet te vertrouwen: alleen gewone getallen en korte teksten doorlaten */
  function schoon(p) {
    if (!p) return null;
    var d = p.data && typeof p.data === 'object' ? p.data : {}, o = {};
    ['n', 'd', 'km', 'pk', 'streak', 'lvl', 'total'].forEach(function (k) { var v = Number(d[k]); o[k] = isFinite(v) && v > 0 ? Math.min(v, 1e6) : 0; });
    o.n = Math.min(14, Math.floor(o.n)); o.lvn = String(d.lvn || '').slice(0, 40); o.ico = String(d.ico || '').slice(0, 8);
    var m = d.mc; if (m && typeof m === 'object') {
      var M = window.NRMascot, eq = {};
      Object.keys(m.eq && typeof m.eq === 'object' ? m.eq : {}).forEach(function (k) { var it = M && M.BY[m.eq[k]]; if (it && it.slot === k) eq[k] = it.id; });
      o.mc = { sp: M && Object.prototype.hasOwnProperty.call(M.SPECIES, m.sp) ? m.sp : 'vos', col: /^#[0-9a-f]{3,8}$/i.test(m.col || '') ? m.col : '', nm: String(m.nm || '').slice(0, 20), eq: eq, l: Math.max(1, Math.min(1000, Math.floor(+m.l || 1))) };
    }
    var u = d.duo; if (u && typeof u === 'object' && /^[a-z0-9]{6,20}$/.test(u.id) && /^20\d\d-[01]\d-[0-3]\d$/.test(u.d) && /^(vraag|ja|nee|weg)$/.test(u.st)) {
      var tussen = function (v, a, b) { v = Number(v); return isFinite(v) ? Math.min(b, Math.max(a, v)) : a; };
      o.duo = { id: u.id, d: u.d, st: u.st, km: tussen(u.km, 2, 42), lo: tussen(u.lo, 150, 900), hi: tussen(u.hi, 150, 900) };
    }
    var DAG = /^20\d\d-[01]\d-[0-3]\d$/, num = function (v, b) { v = Number(v); return isFinite(v) && v > 0 ? Math.min(v, b) : 0; };
    if (d.np) o.np = 1; // gekoppeld, maar nog geen schema
    o.tm = (Array.isArray(d.tm) ? d.tm : []).slice(0, 2).filter(function (x) { return x && DAG.test(x.wk); }).map(function (x) { return { wk: x.wk, km: num(x.km, 500), pk: num(x.pk, 500) }; });
    if (d.lr && typeof d.lr === 'object' && DAG.test(d.lr.d)) o.lr = { d: d.lr.d, km: num(d.lr.km, 500) };
    if (d.hf && typeof d.hf === 'object' && DAG.test(d.hf.d) && /^(five|vuur|hart)$/.test(d.hf.e)) o.hf = { d: d.hf.d, e: d.hf.e };
    return { email: String(p.email || '').toLowerCase(), name: String(p.name || '').slice(0, 40), data: o, updated_at: p.updated_at };
  }
  /* stil = tussendoor kijken: alleen melden als er echt iets veranderd is */
  async function load(stil) {
    var was = stil === true ? JSON.stringify([P.ok, P.msgs, P.sent, P.partners]) : null;
    if (!N.state.sess || navigator.onLine === false) return;
    try {
      var r1 = await N.req('/rest/v1/nr_msgs?select=id,from_uid,from_email,body,created_at,read_at&order=created_at.desc&limit=30');
      if (!r1.ok) { P.ok = false; P.loaded = true; emit(); return; }
      var rows = await r1.json(), me = uid();
      P.msgs = rows.filter(function (m) { return m.from_uid !== me; }); P.sent = rows.filter(function (m) { return m.from_uid === me; });
      var r2 = await N.req('/rest/v1/nr_share?select=email,name,data,updated_at&user_id=neq.' + encodeURIComponent(me) + '&order=updated_at.desc&limit=10');
      P.partners = r2.ok ? (await r2.json()).map(schoon) : []; P.partner = P.partners[0] || null;
      P.ok = true; P.loaded = true; if (was === null || was !== JSON.stringify([P.ok, P.msgs, P.sent, P.partners])) emit();
    } catch (e) { /* offline of tijdelijk weg */ }
  }
  async function send(to, text) {
    to = String(to || '').trim().toLowerCase(); text = String(text || '').trim();
    if (!/^\S+@\S+\.\S+$/.test(to)) { P.msg = 'Vul eerst het e-mailadres van je partner in.'; emit(); return false; }
    if (!text) { P.msg = 'Typ eerst een bericht.'; emit(); return false; }
    P.busy = true; P.msg = ''; emit();
    try {
      var r = await N.req('/rest/v1/nr_msgs', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ from_email: N.jwtEmail(), to_email: to, body: text.slice(0, 400) }) });
      P.msg = r.ok ? 'Verstuurd. Het verschijnt in de app van je partner zodra die hem opent. 💌' : 'Versturen mislukte (' + r.status + ').';
      P.busy = false; emit(); if (r.ok) load(); return r.ok;
    } catch (e) { P.msg = 'Versturen mislukte; heb je internet?'; P.busy = false; emit(); return false; }
  }
  async function markRead(id) {
    try { await N.req('/rest/v1/nr_msgs?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ read_at: new Date().toISOString() }) }); } catch (e) { /* later */ }
    P.msgs.forEach(function (m) { if (m.id === id) m.read_at = new Date().toISOString(); }); emit();
  }
  async function share(name, partnerEmail, data) {
    if (!N.state.sess || !P.ok) return false;
    var key = JSON.stringify([name, partnerEmail, data]); if (key === P.last) return true;
    try {
      var r = await N.req('/rest/v1/nr_share?on_conflict=user_id', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: uid(), email: N.jwtEmail(), partner_email: String(partnerEmail || '').trim().toLowerCase(), name: name || '', data: data, updated_at: new Date().toISOString() }) });
      if (r.ok) P.last = key;
      return r.ok;
    } catch (e) { return false; /* later */ }
  }
  window.NRPartner = { state: P, load: load, send: send, markRead: markRead, share: share, onChange: function (f) { ls.push(f); } };
  if (N.state.sess) setTimeout(load, 1200);
  setInterval(function () { if (P.loaded && P.ok && document.visibilityState === 'visible') load(true); }, 30000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') load(); });
  N.onChange(function () { if (N.state.sess && !P.loaded) load(); });
})();

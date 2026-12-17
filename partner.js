/* NickelRun partner: berichten van je partner en een gedeeld weekoverzicht (Supabase, alleen met toestemming van beide kanten). */
(function () {
  var N = window.NRCloud; if (!N || !N.state.on) return;
  var P = { ok: true, loaded: false, msgs: [], sent: [], partner: null, busy: false, msg: '', last: '' };
  var ls = [];
  function emit() { ls.forEach(function (f) { try { f(); } catch (e) { if (window.console) console.error('partner', e); } }); }
  function uid() { return N.state.sess && N.state.sess.uid; }
  async function load() {
    if (!N.state.sess || navigator.onLine === false) return;
    try {
      var r1 = await N.req('/rest/v1/nr_msgs?select=id,from_uid,from_email,body,created_at,read_at&order=created_at.desc&limit=30');
      if (!r1.ok) { P.ok = false; P.loaded = true; emit(); return; }
      var rows = await r1.json(), me = uid();
      P.msgs = rows.filter(function (m) { return m.from_uid !== me; }); P.sent = rows.filter(function (m) { return m.from_uid === me; });
      var r2 = await N.req('/rest/v1/nr_share?select=name,data,updated_at&user_id=neq.' + encodeURIComponent(me) + '&limit=1');
      P.partner = r2.ok ? ((await r2.json())[0] || null) : null;
      P.ok = true; P.loaded = true; emit();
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
    if (!N.state.sess || !P.ok) return;
    var key = JSON.stringify([name, partnerEmail, data]); if (key === P.last) return;
    try {
      var r = await N.req('/rest/v1/nr_share?on_conflict=user_id', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: uid(), email: N.jwtEmail(), partner_email: String(partnerEmail || '').trim().toLowerCase(), name: name || '', data: data, updated_at: new Date().toISOString() }) });
      if (r.ok) P.last = key;
    } catch (e) { /* later */ }
  }
  window.NRPartner = { state: P, load: load, send: send, markRead: markRead, share: share, onChange: function (f) { ls.push(f); } };
  if (N.state.sess) setTimeout(load, 1200);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') load(); });
  N.onChange(function () { if (N.state.sess && !P.loaded) load(); });
})();

/* NickelRun cloud: inloggen (Google of e-maillink) en gegevens bewaren in Supabase.
   Werkt alleen als in config.js supabaseUrl en supabaseKey (de publieke anon-sleutel) staan.
   De app blijft lokaal werken; de cloud is een kopie die op de achtergrond wordt bijgehouden. */
(function () {
  var C = window.SR_CONFIG || {}, URL_ = (C.supabaseUrl || '').replace(/\/+$/, ''), KEY = C.supabaseKey || '';
  var SESS = 'sr:cloud:sess', K_AT = 'sr:cloud:at', K_MOD = 'sr:cloud:mod';
  /* wat meegaat naar de cloud; de Intervals-sleutel en toestelstatus blijven bewust lokaal */
  var KEYS = ['loopcoach:v1', 'sr:lvl', 'sr:nk:seen', 'sr:season'];
  var st = { on: !!(URL_ && KEY), sess: null, busy: false, msg: '', last: null, conflict: null };
  var timer = null, listeners = [], bezig = null;
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) { /* niets */ } }); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* geen opslag */ } return null; }
  function jwtSub(t) { try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub; } catch (e) { return null; } }
  function loadSess() { try { st.sess = JSON.parse(ls(SESS) || 'null'); } catch (e) { st.sess = null; } }
  function saveSess(s) { st.sess = s; ls(SESS, s ? JSON.stringify(s) : null); }

  /* terugkeer van Google of de e-maillink: tokens staan in de hash */
  function takeHash() {
    var h = location.hash || ''; if (h.indexOf('access_token=') < 0) { if (/error_description=/.test(h)) { var m = /error_description=([^&]+)/.exec(h); st.msg = 'Inloggen mislukt: ' + decodeURIComponent(m[1].replace(/\+/g, ' ')); history.replaceState(null, '', location.pathname + location.search); } return; }
    var p = {}; h.replace(/^#/, '').split('&').forEach(function (kv) { var a = kv.split('='); p[a[0]] = decodeURIComponent((a[1] || '').replace(/\+/g, ' ')); });
    if (p.access_token) {
      saveSess({ access: p.access_token, refresh: p.refresh_token, exp: Date.now() + (+p.expires_in || 3600) * 1000, email: '', uid: jwtSub(p.access_token) });
      history.replaceState(null, '', location.pathname + location.search);
    }
  }
  async function api(path, opt, needAuth) {
    opt = opt || {}; var h = Object.assign({ apikey: KEY }, opt.headers || {});
    if (needAuth !== false && st.sess) { await refresh(); h.Authorization = 'Bearer ' + st.sess.access; }
    var r = await fetch(URL_ + path, { method: opt.method || 'GET', headers: h, body: opt.body });
    return r;
  }
  /* meerdere verzoeken tegelijk vernieuwen de sessie samen één keer */
  var vern = null;
  function refresh() {
    if (!st.sess || Date.now() < st.sess.exp - 60000) return Promise.resolve();
    if (!vern) { vern = vernieuw(); vern.then(function () { vern = null; }, function () { vern = null; }); }
    return vern;
  }
  async function vernieuw() {
    var r = await fetch(URL_ + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: st.sess.refresh }) });
    if (!r.ok) { if (r.status === 400 || r.status === 401) { saveSess(null); emit(); } throw new Error('sessie'); }
    var j = await r.json(); saveSess({ access: j.access_token, refresh: j.refresh_token || st.sess.refresh, exp: Date.now() + (+j.expires_in || 3600) * 1000, email: (j.user && j.user.email) || st.sess.email, uid: jwtSub(j.access_token) });
  }
  async function whoami() {
    if (!st.sess || st.sess.email) return;
    try { var r = await api('/auth/v1/user'); if (r.ok) { var u = await r.json(); st.sess.email = u.email || ''; saveSess(st.sess); } } catch (e) { /* later */ }
  }
  function collect() { var o = {}; KEYS.forEach(function (k) { var v = ls(k); if (v !== null) o[k] = v; }); return o; }
  function hasLocal() { try { var c = JSON.parse(ls('loopcoach:v1') || 'null'); return !!(c && (c.profile || c.plan || (c.acts && c.acts.length))); } catch (e) { return false; } }
  async function fetchRemote() {
    var r = await api('/rest/v1/nr_data?select=data,updated_at&user_id=eq.' + st.sess.uid);
    if (!r.ok) throw new Error('lezen ' + r.status);
    var rows = await r.json(); return rows[0] || null;
  }
  async function push() {
    var now = new Date().toISOString(), mod = ls(K_MOD);
    var r = await api('/rest/v1/nr_data?on_conflict=user_id', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: st.sess.uid, data: collect(), updated_at: now }) });
    if (!r.ok) throw new Error('opslaan ' + r.status);
    ls(K_AT, now); st.last = now;
    if (ls(K_MOD) === mod) ls(K_MOD, now); // tijdens het versturen iets gewijzigd? dan blijft dat openstaan
    else { ls(K_MOD, new Date(Date.now() + 1).toISOString()); later(); }
  }
  function later() { clearTimeout(timer); timer = setTimeout(function () { if (!st.conflict && navigator.onLine !== false) sync(false); }, 2500); }
  function apply(remote) {
    Object.keys(remote.data || {}).forEach(function (k) { if (KEYS.indexOf(k) >= 0 && typeof remote.data[k] === 'string') ls(k, remote.data[k]); });
    ls(K_AT, remote.updated_at); ls(K_MOD, remote.updated_at);
    // de runs van dit toestel kunnen net anders zijn: bij de volgende keer ruim opnieuw ophalen
    ls('sr:icu:lastImport', null); ls('sr:bike:imp', null);
    st.reloading = true; // tot de herstart niets meer opslaan: in het geheugen staan nog de oude gegevens
  }
  /* de kern: kijk wat nieuwer is en handel daarnaar */
  function sync(manual) {
    if (!st.on || !st.sess || st.reloading) return Promise.resolve();
    if (bezig) return bezig;
    bezig = doSync(manual); bezig.then(function () { bezig = null; }, function () { bezig = null; });
    return bezig;
  }
  async function doSync(manual) {
    st.busy = true; st.msg = ''; emit();
    try {
      await whoami();
      var remote = await fetchRemote(), at = ls(K_AT), mod = ls(K_MOD), localDirty = !at || (mod && mod > at);
      if (!remote) { if (hasLocal()) { await push(); st.msg = 'Je gegevens staan nu in je account.'; } else st.msg = 'Account is leeg; er is nog niets om te bewaren.'; }
      else if (!hasLocal()) { apply(remote); st.msg = 'Je gegevens zijn opgehaald.'; st.busy = false; emit(); setTimeout(function () { location.reload(); }, 500); return; }
      else if (!at) { st.conflict = remote; st.msg = ''; }
      else if (remote.updated_at > at && localDirty) { st.conflict = remote; }
      else if (remote.updated_at > at) { apply(remote); st.msg = 'Nieuwere gegevens opgehaald.'; st.busy = false; emit(); setTimeout(function () { location.reload(); }, 500); return; }
      else if (localDirty) { await push(); st.msg = manual ? 'Gesynchroniseerd.' : ''; }
      else { st.last = at; if (manual) st.msg = 'Alles is al up-to-date.'; }
    } catch (e) { st.msg = navigator.onLine === false ? 'Geen internet; het wordt later gesynchroniseerd.' : 'Synchroniseren lukte niet (' + (e && e.message || 'fout') + ').'; }
    st.busy = false; emit();
  }
  var NR = {
    state: st, onChange: function (f) { listeners.push(f); }, req: function (path, opt) { return api(path, opt, true); }, jwtName: function () { try { var c = JSON.parse(decodeURIComponent(escape(atob(st.sess.access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))).user_metadata || {}; return String(c.full_name || c.name || '').trim().slice(0, 40); } catch (e) { return ''; } }, jwtEmail: function () { try { return (JSON.parse(atob(st.sess.access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || '').toLowerCase(); } catch (e) { return ''; } },
    google: function () { location.href = URL_ + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(location.origin + location.pathname); },
    mail: async function (email) {
      email = String(email || '').trim(); if (!/^\S+@\S+\.\S+$/.test(email)) { st.msg = 'Vul een geldig e-mailadres in.'; emit(); return; }
      st.busy = true; st.msg = ''; emit();
      try {
        var r = await fetch(URL_ + '/auth/v1/otp?redirect_to=' + encodeURIComponent(location.origin + location.pathname), { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, create_user: true }) });
        st.msg = r.ok ? 'Check je mail (ook je spam) en tik op de link. Open die link op dit toestel.' : 'Versturen mislukte (' + r.status + ').';
      } catch (e) { st.msg = 'Versturen mislukte; heb je internet?'; }
      st.busy = false; emit();
    },
    sync: function () { return sync(true); },
    out: function () { saveSess(null); ls(K_AT, null); st.msg = 'Uitgelogd. De gegevens op dit toestel blijven staan.'; emit(); },
    keepLocal: async function () { var oud = st.conflict; st.conflict = null; try { st.busy = true; emit(); await push(); st.msg = 'Dit toestel is bewaard in je account.'; } catch (e) { st.conflict = oud; st.msg = 'Opslaan lukte niet. Probeer het nog eens met internet.'; } st.busy = false; emit(); },
    keepCloud: function () { var rm = st.conflict; st.conflict = null; if (rm) { apply(rm); setTimeout(function () { location.reload(); }, 300); } },
    /* wordt aangeroepen na elke lokale wijziging */
    touch: function () { if (!st.on || !st.sess) return; ls(K_MOD, new Date().toISOString()); later(); },
    /* eerst kijken of er nieuwere gegevens in het account staan, pas daarna zelf iets bewaren */
    fresh: function () { return sync(false); },
    /* alles wissen, ook in het account; geeft false als dat niet lukt */
    wipe: async function () {
      clearTimeout(timer);
      if (st.sess) {
        if (bezig) try { await bezig; } catch (e) { /* maakt niet uit */ }
        try { var r = await api('/rest/v1/nr_data?user_id=eq.' + st.sess.uid, { method: 'DELETE' }); if (!r.ok) return false; } catch (e) { return false; }
      }
      clearTimeout(timer); KEYS.concat([K_AT, K_MOD, 'sr:icu:lastImport', 'sr:bike:imp', 'sr:icu:tried']).forEach(function (k) { ls(k, null); });
      st.conflict = null; st.last = null; return true;
    }
  };
  window.NRCloud = NR;
  if (!st.on) return;
  takeHash(); loadSess(); st.last = ls(K_AT);
  window.addEventListener('online', function () { sync(false); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') sync(false); });
  // bij het openen kijkt app.js als eerste (fresh), nog voordat er iets wordt opgeslagen
})();

/* NickelRun — Google Agenda-koppeling. Houdt een eigen agenda "NickelRun" gelijk met je schema.
   Scope calendar.app.created: de app ziet en wijzigt alleen agenda's die hij zelf heeft aangemaakt. */
(function (root) {
  var API = 'https://www.googleapis.com/calendar/v3';
  var SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
  var K_ID = 'sr:gcal:clientId', K_CAL = 'sr:gcal:calId', K_ON = 'sr:gcal:on';
  var token = null, tokenExp = 0, tokenClient = null, busy = false, again = false;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* geen opslag */ } return null; }
  function clientId() { return ls(K_ID) || (root.SR_CONFIG && root.SR_CONFIG.googleClientId) || ''; }
  function configured() { return !!clientId(); }
  function wanted() { return ls(K_ON) === '1'; }
  function connected() { return !!token && Date.now() < tokenExp; }

  function loadGis() {
    return new Promise(function (res, rej) {
      if (root.google && root.google.accounts && root.google.accounts.oauth2) return res();
      var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = function () { res(); }; s.onerror = function () { rej(new Error('Google-inlog kon niet geladen worden (offline?)')); };
      document.head.appendChild(s);
    });
  }
  function getToken(interactive) {
    if (connected()) return Promise.resolve(token);
    return loadGis().then(function () {
      return new Promise(function (res, rej) {
        tokenClient = root.google.accounts.oauth2.initTokenClient({
          client_id: clientId(), scope: SCOPE,
          callback: function (r) {
            if (r && r.access_token) { token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000 - 60000; res(token); }
            else rej(new Error((r && r.error) || 'geen toegang'));
          },
          error_callback: function (e) { rej(new Error((e && e.type) || 'geannuleerd')); }
        });
        tokenClient.requestAccessToken({ prompt: interactive ? (ls(K_CAL) ? '' : 'consent') : '' });
      });
    });
  }
  function call(method, path, body) {
    return fetch(API + path, {
      method: method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 204) return { status: 204 };
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* leeg */ } return { status: r.status, body: j }; });
    });
  }
  function ensureCalendar() {
    var id = ls(K_CAL);
    var make = function () {
      var tz = 'Europe/Amsterdam'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* standaard */ }
      return call('POST', '/calendars', { summary: 'NickelRun', description: 'Trainingsschema, automatisch bijgehouden door NickelRun', timeZone: tz })
        .then(function (r) { if (r.status !== 200 || !r.body.id) throw new Error('Agenda aanmaken mislukt (' + r.status + ')'); ls(K_CAL, r.body.id); return r.body.id; });
    };
    if (!id) return make();
    return call('GET', '/calendars/' + encodeURIComponent(id)).then(function (r) { return r.status === 200 ? id : make(); });
  }
  function hash(str) {
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < str.length; i++) { h1 = Math.imul(h1 ^ str.charCodeAt(i), 16777619) >>> 0; h2 = Math.imul(h2 + str.charCodeAt(i), 2246822519) >>> 0; }
    return h1.toString(32) + h2.toString(32);
  }
  function eventId(plan, w) { var s = ('sr' + hash((plan.spec && plan.spec.goal === 'fit' ? 'fit-' + plan.startMon : plan.raceDate) + '|' + w.id)).replace(/[^a-v0-9]/g, 'a'); return s.length < 5 ? s + 'aaaaa' : s; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nextDay(ymd) { var p = ymd.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] + 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toEvent(plan, w, opts) {
    var km = (Math.round(w.km * 10) / 10).toString().replace('.', ',');
    var ev = { id: eventId(plan, w), summary: '🏃 ' + w.title + ' · ' + km + ' km', description: w.desc, transparency: 'transparent' };
    if (opts.time && /^\d{1,2}:\d{2}$/.test(opts.time)) {
      var t = opts.time.split(':'), hh = pad(+t[0]), mm = t[1], dur = Math.max(30, Math.round(w.km * 6.5));
      var tz = 'Europe/Amsterdam'; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* standaard */ }
      var sm = (+t[0]) * 60 + (+t[1]), em = sm + dur, ed = w.date;
      if (em >= 1440) { em -= 1440; ed = nextDay(w.date); }
      ev.start = { dateTime: w.date + 'T' + hh + ':' + mm + ':00', timeZone: tz };
      ev.end = { dateTime: ed + 'T' + pad(Math.floor(em / 60)) + ':' + pad(em % 60) + ':00', timeZone: tz };
      ev.reminders = { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] };
    } else { ev.start = { date: w.date }; ev.end = { date: nextDay(w.date) }; }
    var sig = hash(JSON.stringify([ev.summary, ev.description, ev.start, ev.end]));
    ev.extendedProperties = { private: { sr: '1', h: sig } };
    return ev;
  }
  /* fietsrit: hele dag, want het beste moment hangt van het weer af */
  function rideEvent(x) {
    var ev = { id: 'sr' + hash('bike|' + x.id).replace(/[^a-v0-9]/g, 'a') + 'aaa', summary: '🚴 ' + x.name + ' · ' + x.len, description: x.desc, transparency: 'transparent', start: { date: x.date }, end: { date: nextDay(x.date) } };
    ev.extendedProperties = { private: { sr: '1', h: hash(JSON.stringify([ev.summary, ev.description, ev.start, ev.end])) } };
    return ev;
  }
  function listMine(calId, fromYmd) {
    var out = [];
    function page(tok) {
      var q = '/calendars/' + encodeURIComponent(calId) + '/events?privateExtendedProperty=sr%3D1&maxResults=250&singleEvents=true&timeMin=' + encodeURIComponent(fromYmd + 'T00:00:00Z') + (tok ? '&pageToken=' + encodeURIComponent(tok) : '');
      return call('GET', q).then(function (r) {
        if (r.status !== 200) throw new Error('Agenda lezen mislukt (' + r.status + ')');
        (r.body.items || []).forEach(function (e) { out.push(e); });
        return r.body.nextPageToken ? page(r.body.nextPageToken) : out;
      });
    }
    return page(null);
  }
  function pool(items, n, fn) {
    var i = 0, res = [];
    function worker() { if (i >= items.length) return Promise.resolve(); var k = i++; return fn(items[k]).then(function (r) { res[k] = r; return worker(); }); }
    var ws = []; for (var j = 0; j < Math.min(n, items.length); j++) ws.push(worker());
    return Promise.all(ws).then(function () { return res; });
  }
  function upsert(calId, ev, existing) {
    var base = '/calendars/' + encodeURIComponent(calId) + '/events';
    if (existing) {
      if (existing.extendedProperties && existing.extendedProperties.private && existing.extendedProperties.private.h === ev.extendedProperties.private.h && existing.status !== 'cancelled') return Promise.resolve('same');
      return call('PUT', base + '/' + ev.id, ev).then(function (r) { if (r.status !== 200) throw new Error('Wijzigen mislukt (' + r.status + ')'); return 'updated'; });
    }
    return call('POST', base, ev).then(function (r) {
      if (r.status === 200) return 'created';
      if (r.status === 409) return call('PUT', base + '/' + ev.id, ev).then(function (r2) { if (r2.status !== 200) throw new Error('Wijzigen mislukt (' + r2.status + ')'); return 'created'; });
      throw new Error('Toevoegen mislukt (' + r.status + ')');
    });
  }
  /* Zet alle toekomstige trainingen in de agenda en haalt weggevallen trainingen weg. */
  function sync(plan, todayYmd, opts) {
    opts = opts || {};
    if (!plan) return Promise.reject(new Error('Geen schema'));
    if (busy) { again = [plan, todayYmd, Object.assign({}, opts, { interactive: false })]; return Promise.resolve(null); } // straks opnieuw, met de nieuwste stand
    busy = true;
    return getToken(!!opts.interactive).then(function (t) { return ensureCalendar(); }).then(function (calId) {
      var evs = [];
      plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date >= todayYmd) evs.push(toEvent(plan, w, opts)); }); });
      (opts.rides || []).forEach(function (x) { evs.push(rideEvent(x)); });
      return listMine(calId, todayYmd).then(function (mine) {
        var byId = {}; mine.forEach(function (e) { byId[e.id] = e; });
        var keep = {}; evs.forEach(function (e) { keep[e.id] = 1; });
        var stale = mine.filter(function (e) { return !keep[e.id] && e.status !== 'cancelled'; });
        return pool(evs, 3, function (ev) { return upsert(calId, ev, byId[ev.id]); }).then(function (r) {
          return pool(stale, 3, function (e) { return call('DELETE', '/calendars/' + encodeURIComponent(calId) + '/events/' + e.id).then(function () { return 'deleted'; }); }).then(function (d) {
            var c = { created: 0, updated: 0, same: 0, deleted: d.length };
            r.forEach(function (x) { c[x]++; });
            return c;
          });
        });
      });
    }).then(function (c) { busy = false; if (again) { var a = again; again = false; return sync(a[0], a[1], a[2]).then(function (c2) { return c2 || c; }); } return c; }, function (e) { busy = false; again = false; throw e; });
  }
  function connect() { ls(K_ON, '1'); return getToken(true).then(function () { return ensureCalendar(); }); }
  function disconnect() {
    var t = token; token = null; tokenExp = 0; ls(K_ON, null);
    if (t && root.google && root.google.accounts) { try { root.google.accounts.oauth2.revoke(t, function () {}); } catch (e) { /* niets */ } }
  }
  function setClientId(v) { ls(K_ID, v ? String(v).trim() : null); }
  root.LCGcal = { configured: configured, wanted: wanted, connected: connected, connect: connect, disconnect: disconnect, sync: sync, setClientId: setClientId, clientId: clientId, _toEvent: toEvent, _eventId: eventId };
  if (typeof module !== 'undefined') module.exports = root.LCGcal;
})(typeof window !== 'undefined' ? window : globalThis);

/* StokvisRunning — koppeling met Intervals.icu. Zet je geplande trainingen (met tempodoelen) in je
   Intervals.icu-agenda; Intervals.icu stuurt ze door naar Garmin Connect en je horloge.
   De API-sleutel blijft alleen op dit toestel (localStorage) en gaat alleen naar intervals.icu. */
(function (root) {
  'use strict';
  var API = 'https://intervals.icu/api/v1/athlete/0';
  var K_KEY = 'sr:icu:key', K_ON = 'sr:icu:on';
  var PREFIX = 'sr-';
  var busy = false;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* geen opslag */ } return null; }
  function key() { return ls(K_KEY) || ''; }
  function configured() { return !!key(); }
  function wanted() { return configured() && ls(K_ON) === '1'; }

  /* ---------- workout naar Intervals.icu-tekst ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function pace(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + pad(s % 60); }
  /* Eén doeltempo per stap. Met een bereik (5:00-5:30/km) kwam er op het horloge geen tempodoel aan;
     met één tempo wel (getest 7 dec). Intervals.icu maakt er zelf een bereik van (instelling Snelheidsbereik). */
  function paceRange(st) {
    var p = isFinite(st.pace) ? st.pace : (isFinite(st.lo) && isFinite(st.hi) ? (st.lo + st.hi) / 2 : NaN);
    return isFinite(p) ? pace(p) + '/km Pace' : '';
  }
  function len(st) {
    if (st.dist) return String(Math.round(st.dist) / 1000) + 'km'; // nooit "m": dat betekent minuten
    var s = Math.max(1, Math.round(st.dur || 0)), m = Math.floor(s / 60), x = s % 60;
    return (m ? m + 'm' : '') + (x ? x + 's' : '');
  }
  function line(st) { return '- ' + len(st) + ' ' + paceRange(st); }
  function workoutText(w) {
    var blocks = [], plain = null;
    (w.steps || []).forEach(function (st) {
      if (st.kind === 'repeat') {
        plain = null;
        blocks.push([st.times + 'x'].concat(st.steps.map(line)));
      } else if (st.kind === 'warmup' || st.kind === 'cooldown') {
        plain = null;
        blocks.push([st.kind === 'warmup' ? 'Warmup' : 'Cooldown', line(st)]);
      } else {
        if (!plain) { plain = []; blocks.push(plain); }
        plain.push(line(st));
      }
    });
    return blocks.map(function (b) { return b.join('\n'); }).join('\n\n');
  }
  function externalId(plan, w) { return PREFIX + plan.raceDate + '-' + w.date; }
  function toEvent(plan, w) {
    return {
      category: 'WORKOUT', type: 'Run', start_date_local: w.date + 'T00:00:00',
      name: w.title, description: workoutText(w), external_id: externalId(plan, w)
    };
  }

  /* ---------- API ---------- */
  function call(method, path, body) {
    return fetch(API + path, {
      method: method,
      headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key()), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('API-sleutel klopt niet (' + r.status + ')');
      return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { /* geen json */ } return { status: r.status, body: j }; });
    }, function () { throw new Error('geen verbinding met intervals.icu'); });
  }
  function test() {
    return call('GET', '').then(function (r) { if (r.status !== 200) throw new Error('Intervals.icu antwoordt ' + r.status); return r.body && (r.body.name || r.body.id) || 'ok'; });
  }

  /* Zet alle trainingen vanaf vandaag in Intervals.icu (bijwerken via external_id) en
     haalt eerder door StokvisRunning geplaatste trainingen weg die niet meer in het schema staan. */
  function sync(plan, todayYmd) {
    if (!plan) return Promise.reject(new Error('Geen schema'));
    if (!configured()) return Promise.reject(new Error('Geen API-sleutel ingesteld'));
    if (busy) return Promise.resolve(null);
    busy = true;
    var evs = [], last = todayYmd;
    plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date >= todayYmd && w.steps && w.steps.length) { evs.push(toEvent(plan, w)); if (w.date > last) last = w.date; } }); });
    var keep = {}; evs.forEach(function (e) { keep[e.external_id] = 1; });
    return call('POST', '/events/bulk?upsert=true', evs).then(function (r) {
      if (r.status !== 200) throw new Error('Versturen mislukt (' + r.status + ')');
      return call('GET', '/events?oldest=' + todayYmd + '&newest=' + last);
    }).then(function (r) {
      var stale = (r.status === 200 && Array.isArray(r.body) ? r.body : []).filter(function (e) {
        return e && e.external_id && e.external_id.indexOf(PREFIX) === 0 && !keep[e.external_id];
      });
      return Promise.all(stale.map(function (e) { return call('DELETE', '/events/' + e.id); })).then(function () {
        return { sent: evs.length, deleted: stale.length };
      });
    }).then(function (c) { busy = false; ls(K_ON, '1'); return c; }, function (e) { busy = false; throw e; });
  }
  /* ---------- gelopen activiteiten ophalen ---------- */
  var RUN_TYPES = { Run: 1, TrailRun: 1, VirtualRun: 1, Treadmill: 1 };
  function listRuns(oldest, newest) {
    return call('GET', '/activities?oldest=' + oldest + '&newest=' + newest).then(function (r) {
      if (r.status !== 200 || !Array.isArray(r.body)) throw new Error('Activiteiten ophalen mislukt (' + r.status + ')');
      return r.body.filter(function (a) { return a && RUN_TYPES[a.type] && a.distance > 0 && (a.moving_time || a.elapsed_time) > 0; });
    });
  }
  function actCall(path) { // /api/v1/activity/... (niet onder /athlete/0)
    return fetch('https://intervals.icu/api/v1/activity/' + path, { headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key()), Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; }, function () { return null; });
  }
  function startOf(a) {
    var t = a.start_date ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(a.start_date) ? a.start_date : a.start_date + 'Z') : Date.parse(a.start_date_local);
    return isFinite(t) ? Math.round(t / 1000) : NaN;
  }
  /* Zet een Intervals.icu-activiteit om naar de vorm van de app, met beste inspanningen (uit de meetreeksen)
     en de rondes/stappen zoals je ze liep (uit de intervallen). */
  function toAct(a, withDetail) {
    var start = startOf(a), F = root.LCFit;
    var meta = { sport: 'run', sub: a.type === 'TrailRun' ? 'trail' : a.type === 'Treadmill' || a.trainer ? 'treadmill' : '', start: start,
      timer: a.moving_time, elapsed: a.elapsed_time, dist: a.distance, avgHr: a.average_heartrate, maxHr: a.max_heartrate,
      asc: a.total_elevation_gain, name: a.name || '', src: 'icu' };
    var base = function () {
      var x = F.buildActivity([], meta); x.icu = a.id; return x;
    };
    if (!withDetail) return Promise.resolve(base());
    return Promise.all([
      actCall(encodeURIComponent(a.id) + '/streams?types=time,distance,heartrate,altitude'),
      actCall(encodeURIComponent(a.id) + '?intervals=true')
    ]).then(function (res) {
      var st = res[0], det = res[1], get = {};
      (Array.isArray(st) ? st : []).forEach(function (x) { if (x && x.type) get[x.type] = x.data; });
      var act;
      if (get.time && get.distance && get.time.length > 20) {
        var samples = get.time.map(function (t, i) { return { ts: start + t, d: get.distance[i], hr: get.heartrate ? get.heartrate[i] : undefined, alt: get.altitude ? get.altitude[i] : undefined }; });
        act = F.buildActivity(samples, meta);
      } else act = base();
      act.icu = a.id;
      var iv = det && (det.icu_intervals || (det.intervals && det.intervals.icu_intervals));
      if (Array.isArray(iv) && iv.length) {
        act.laps = iv.filter(function (x) { return x && x.distance > 0 && (x.moving_time || x.elapsed_time) > 0; }).slice(0, 80).map(function (x) {
          return { k: String(x.type || '').toLowerCase(), d: Math.round(x.distance), t: Math.round(x.moving_time || x.elapsed_time), hr: x.average_heartrate ? Math.round(x.average_heartrate) : 0 };
        });
      }
      return act;
    }, function () { return base(); });
  }

  function setKey(v) { ls(K_KEY, v ? String(v).trim() : null); if (!v) ls(K_ON, null); }
  function disconnect() { ls(K_KEY, null); ls(K_ON, null); }

  var api = { listRuns: listRuns, toAct: toAct, configured: configured, wanted: wanted, sync: sync, test: test, setKey: setKey, disconnect: disconnect, workoutText: workoutText, toEvent: toEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCIcu = api;
})(typeof window !== 'undefined' ? window : globalThis);

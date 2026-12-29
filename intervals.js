/* NickelRun — koppeling met Intervals.icu. Zet je geplande trainingen (met tempodoelen) in je
   Intervals.icu-agenda; Intervals.icu stuurt ze door naar Garmin Connect en je horloge.
   De API-sleutel blijft alleen op dit toestel (localStorage) en gaat alleen naar intervals.icu. */
(function (root) {
  'use strict';
  var API = 'https://intervals.icu/api/v1/athlete/0';
  var K_KEY = 'sr:icu:key', K_ON = 'sr:icu:on';
  var PREFIX = 'sr-';
  var busy = false, again = null;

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
  /* bij Fit blijven schuift de einddatum steeds op; dan de startdatum als vaste sleutel gebruiken */
  function planKey(plan) { return plan.spec && plan.spec.goal === 'fit' ? 'fit-' + plan.startMon : plan.raceDate; }
  function externalId(plan, w) { return PREFIX + planKey(plan) + '-' + w.date; }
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

  /* Zonder drempeltempo (threshold pace) bij Hardlopen laat Intervals.icu de tempodoelen weg bij het
     doorsturen naar Garmin: op het horloge staat dan "geen doel". Staat er nog geen, dan zetten we het
     drempeltempo uit het schema (Intervals.icu rekent in m/s). Bestaande waarden laten we staan. */
  function ensureThreshold(plan) {
    var T = plan.paces && plan.paces.T;
    if (!isFinite(T) || T < 150 || T > 600) return Promise.resolve({ set: false });
    return call('GET', '/sport-settings').then(function (r) {
      var list = r.status === 200 && Array.isArray(r.body) ? r.body : [];
      var run = list.filter(function (x) { return x && Array.isArray(x.types) && x.types.indexOf('Run') >= 0; })[0];
      if (!run) return { set: false, missing: true };
      if (run.threshold_pace > 0) return { set: false, value: run.threshold_pace };
      return call('PUT', '/sport-settings/' + encodeURIComponent(run.id), { threshold_pace: Math.round(1000 / T * 1000) / 1000 }).then(function (r2) {
        return { set: r2.status === 200 };
      });
    }).catch(function () { return { set: false }; });
  }

  /* Wat we eerder stuurden (per training een vingerafdruk), om alleen gewijzigde trainingen opnieuw te maken. */
  var K_SENT = 'sr:icu:sent';
  function sentMap() { try { return JSON.parse(ls(K_SENT) || '{}') || {}; } catch (e) { return {}; } }
  function fp(e) { var s = (e.type === 'Run' ? '' : e.type + '|') + e.start_date_local + '|' + e.name + '|' + e.description, h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); }

  /* Zet alle trainingen vanaf vandaag in Intervals.icu en haalt eerder door NickelRun geplaatste trainingen
     weg die niet meer in het schema staan. Een gewijzigde training wordt verwijderd en opnieuw gemaakt:
     alleen dan stuurt Intervals.icu hem opnieuw naar Garmin (bijwerken op dezelfde plek doet dat niet). */
  /* extra: geplande fietsritten { id, date, type, name, text }, met een eigen kenmerk naast de looptrainingen */
  function sync(plan, todayYmd, extra) {
    if (busy && plan) again = [plan, todayYmd, extra]; // straks opnieuw, met de nieuwste stand
    return run(plan, todayYmd, extra).then(function (r) {
      if (!r || !again) return r;
      var a = again; again = null; return sync(a[0], a[1], a[2]).then(function (r2) { return r2 || r; });
    }, function (e) { again = null; throw e; });
  }
  /* geen schema meer: alles wat we vanaf vandaag hebben klaargezet weghalen */
  function clear(todayYmd) { return sync({ weeks: [], paces: {} }, todayYmd, []); }
  function run(plan, todayYmd, extra) {
    if (!plan) return Promise.reject(new Error('Geen schema'));
    if (!configured()) return Promise.reject(new Error('Geen API-sleutel ingesteld'));
    if (busy) return Promise.resolve(null);
    busy = true;
    var evs = [], last = todayYmd, thr = null;
    plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date >= todayYmd && w.steps && w.steps.length) { evs.push(toEvent(plan, w)); if (w.date > last) last = w.date; } }); });
    (extra || []).forEach(function (x) {
      evs.push({ category: 'WORKOUT', type: x.type, start_date_local: x.date + 'T00:00:00', name: x.name, description: x.text, external_id: PREFIX + 'bike-' + x.id });
      if (x.date > last) last = x.date;
    });
    var keep = {}; evs.forEach(function (e) { keep[e.external_id] = 1; });
    // ruim verder kijken dan dit schema: van een eerder, langer schema kan er later nog van alles staan
    var ver = todayYmd.split('-'), eind = new Date(+ver[0] + 1, ver[1] - 1, +ver[2]), grens = eind.getFullYear() + '-' + pad(eind.getMonth() + 1) + '-' + pad(eind.getDate());
    if (last < grens) last = grens;
    var sent = sentMap(), fresh = [], del = [], stale = 0;
    return ensureThreshold(plan).then(function (t) {
      thr = t;
      return call('GET', '/events?oldest=' + todayYmd + '&newest=' + last);
    }).then(function (r) {
      var have = {};
      (r.status === 200 && Array.isArray(r.body) ? r.body : []).forEach(function (e) {
        if (!e || !e.external_id || e.external_id.indexOf(PREFIX) !== 0) return;
        if (!keep[e.external_id] || have[e.external_id]) { del.push(e.id); if (!keep[e.external_id]) stale++; return; }
        have[e.external_id] = e;
      });
      evs.forEach(function (e) {
        var ex = have[e.external_id];
        if (ex && !thr.set && sent[e.external_id] === fp(e)) return; // ongewijzigd en staat er al
        if (ex) del.push(ex.id);
        fresh.push(e);
      });
      return Promise.all(del.map(function (id) { return call('DELETE', '/events/' + id); }));
    }).then(function () {
      return fresh.length ? call('POST', '/events/bulk?upsert=true', fresh) : { status: 200 };
    }).then(function (r) {
      if (r.status !== 200) throw new Error('Versturen mislukt (' + r.status + ')');
      var next = {}; evs.forEach(function (e) { next[e.external_id] = fp(e); }); ls(K_SENT, JSON.stringify(next));
      busy = false; ls(K_ON, '1');
      return { sent: evs.length, changed: fresh.length, deleted: stale, threshold: thr };
    }, function (e) { busy = false; throw e; });
  }
  /* Naam van een gelopen activiteit aanpassen. Is Strava aan Intervals.icu gekoppeld (met "Keep non-Strava
     activities in sync with Strava"), dan zet Intervals.icu de nieuwe naam ook op Strava. */
  function renameActivity(id, name) {
    return fetch('https://intervals.icu/api/v1/activity/' + encodeURIComponent(id), {
      method: 'PUT', headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key()), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ name: name })
    }).then(function (r) { return r.ok; }, function () { return false; });
  }
  var K_NAMES = 'sr:icu:names';
  function namesOn() { return ls(K_NAMES) === '1'; }
  function setNames(on) { ls(K_NAMES, on ? '1' : null); }
  /* ---------- gelopen activiteiten ophalen ---------- */
  var RUN_TYPES = { Run: 1, TrailRun: 1, VirtualRun: 1, Treadmill: 1 };
  function listRuns(oldest, newest) {
    return call('GET', '/activities?oldest=' + oldest + '&newest=' + newest).then(function (r) {
      if (r.status !== 200 || !Array.isArray(r.body)) throw new Error('Activiteiten ophalen mislukt (' + r.status + ')');
      return r.body.filter(function (a) { return a && RUN_TYPES[a.type] && a.distance > 0 && (a.moving_time || a.elapsed_time) > 0; });
    });
  }
  var RIDE_TYPES = { Ride: 1, VirtualRide: 1, GravelRide: 1, MountainBikeRide: 1, EBikeRide: 1, TrackRide: 1 };
  /* gereden fietsritten, in de korte vorm van bike.js */
  function listRides(oldest, newest) {
    return call('GET', '/activities?oldest=' + oldest + '&newest=' + newest).then(function (r) {
      if (r.status !== 200 || !Array.isArray(r.body)) throw new Error('Ritten ophalen mislukt (' + r.status + ')');
      return r.body.filter(function (a) { return a && RIDE_TYPES[a.type] && (a.moving_time || a.elapsed_time) > 0; }).map(function (a) {
        return { id: 'i' + a.id, start: startOf(a), dur: Math.round(a.moving_time || a.elapsed_time), dist: Math.round(a.distance || 0), hr: Math.round(a.average_heartrate || 0), v: a.type === 'VirtualRide' || !!a.trainer, n: a.name || '' };
      });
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

  function setKey(v) { ls(K_KEY, v ? String(v).trim() : null); ls(K_SENT, null); if (!v) ls(K_ON, null); }
  function disconnect() { ls(K_KEY, null); ls(K_ON, null); ls(K_SENT, null); }

  var api = { renameActivity: renameActivity, namesOn: namesOn, setNames: setNames, listRuns: listRuns, listRides: listRides, toAct: toAct, configured: configured, wanted: wanted, sync: sync, clear: clear, test: test, setKey: setKey, disconnect: disconnect, workoutText: workoutText, toEvent: toEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCIcu = api;
})(typeof window !== 'undefined' ? window : globalThis);

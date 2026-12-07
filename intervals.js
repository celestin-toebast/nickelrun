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
  function paceRange(st) {
    var lo = Math.min(st.lo, st.hi), hi = Math.max(st.lo, st.hi);
    if (!isFinite(lo) || !isFinite(hi)) return isFinite(st.pace) ? pace(st.pace) + '/km Pace' : '';
    return (pace(lo) === pace(hi) ? pace(lo) : pace(lo) + '-' + pace(hi)) + '/km Pace';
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
  function setKey(v) { ls(K_KEY, v ? String(v).trim() : null); if (!v) ls(K_ON, null); }
  function disconnect() { ls(K_KEY, null); ls(K_ON, null); }

  var api = { configured: configured, wanted: wanted, sync: sync, test: test, setKey: setKey, disconnect: disconnect, workoutText: workoutText, toEvent: toEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCIcu = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* NickelRun — fietsen: weekritten naast het loopschema, op tijd en hartslag (pure rekenfuncties, geen DOM).
   Staat los van het loopschema: fietsen telt niet mee voor loopkilometers, scores, stickers of streak. */
(function (root) {
  'use strict';
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }
  function plus(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function diff(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
  function r5(m) { return Math.max(30, Math.round(m / 5) * 5); }
  function monday(s) { return plus(s, -((parse(s).getDay() + 6) % 7)); }
  function isHard(w) { return w.type === 'long' || w.type === 'tempo' || w.type === 'intervals' || w.type === 'fartlek' || w.type === 'race'; }

  /* Drie weken iets langer, dan een rustige week. */
  var GOLF = [1, 1.1, 1.2, 0.7];

  /* cfg: { days: [0..6] (1 of 2), mins: per week, from: datum, trainer: bool, edits: { id: { to, skip, inn } } }
     mon: maandag van de week, runs: looptrainingen (met date en type), calm: true tijdens een rustige periode of blessure */
  function week(cfg, mon, runs, calm) {
    var days = (cfg.days || []).slice(0, 2).sort(function (a, b) { return a - b; }); if (!days.length) return [];
    var wi = Math.round(diff(monday(cfg.from), mon) / 7); if (wi < 0) return [];
    var f = calm ? 0.7 : GOLF[wi % 4], lang = days.length < 2 ? -1 : 1, eds = cfg.edits || {};
    var out = days.map(function (d, i) {
      var id = mon + '#' + i, e = eds[id] || {}, tot = (cfg.mins || 60) * f;
      return { id: id, date: e.to || plus(mon, d), mins: r5(days.length === 1 ? tot : tot * (i === lang ? 0.6 : 0.4)), long: i === lang, skip: !!e.skip, inn: !!e.inn, moved: !!e.to };
    }).filter(function (r) { return r.date >= cfg.from; });
    var act = out.filter(function (r) { return !r.skip; });
    out.forEach(function (r) {
      var near = runs.filter(function (w) { return isHard(w) && Math.abs(diff(r.date, w.date)) <= 1; });
      var other = act.some(function (o) { return o !== r && Math.abs(diff(o.date, r.date)) <= 1; });
      r.sameDay = runs.filter(function (w) { return w.date === r.date; })[0] || null;
      // blokken alleen in de korte rit, in een opbouwweek, met een gewone dag ervoor en erna
      var blok = days.length === 2 && !r.long && !calm && wi % 4 !== 3 && r.mins >= 40 && !near.length && !other;
      r.type = blok ? 'blokken' : r.long ? 'lang' : 'rustig';
      r.title = blok ? 'Fietsen met blokken' : r.long ? 'Lange rustige rit' : 'Rustige rit';
      var n = blok ? Math.max(2, Math.min(5, Math.floor((r.mins - 20) / 7))) : 0;
      r.steps = blok ? [{ k: 'warm', m: 10 }, { k: 'rep', n: n, on: 4, off: 3 }, { k: 'cool', m: Math.max(5, r.mins - 10 - n * 7) }] : [{ k: 'easy', m: r.mins }];
    });
    return out;
  }
  function hr(maxHr, hard) { return maxHr ? [Math.round(maxHr * (hard ? 0.82 : 0.62)), Math.round(maxHr * (hard ? 0.88 : 0.74))] : null; }

  /* Rit als Intervals.icu-tekst. Buiten op hartslag (% van max); binnen op vermogen (% van FTP),
     want Zwift kent geen hartslagdoelen en de fietstrainer meet zelf vermogen. */
  function icuText(r) {
    var z = r.inn ? { easy: '60%', hard: '92%', off: '50%' } : { easy: '62-74% HR', hard: '82-88% HR', off: '62-74% HR' };
    return r.steps.map(function (s) {
      if (s.k === 'rep') return s.n + 'x\n- ' + s.on + 'm ' + z.hard + '\n- ' + s.off + 'm ' + z.off;
      return (s.k === 'warm' ? 'Warmup\n' : s.k === 'cool' ? 'Cooldown\n' : '') + '- ' + s.m + 'm ' + z.easy;
    }).join('\n\n');
  }

  /* ritten: { id, start (sec), dur, dist, hr, v (binnen), n }. Nieuwe toevoegen; dezelfde rit van twee apparaten telt één keer. */
  function merge(old, add) {
    var list = (old || []).slice(), added = 0;
    (add || []).forEach(function (r) {
      if (!r || !r.start || !(r.dur > 0)) return;
      var i = -1; list.forEach(function (x, k) { if (x.id === r.id || (r.start < x.start + x.dur && x.start < r.start + r.dur)) i = k; });
      if (i < 0) { list.push(r); added++; } else if (list[i].id === r.id || r.dur > list[i].dur) list[i] = r;
    });
    list.sort(function (a, b) { return a.start - b.start; });
    return { list: list.slice(-300), added: added };
  }
  function onDay(rides, d) { return (rides || []).filter(function (r) { return ymd(new Date(r.start * 1000)) === d; }); }
  function minsIn(rides, from, to) { return (rides || []).reduce(function (s, r) { var d = ymd(new Date(r.start * 1000)); return d >= from && d <= to ? s + r.dur / 60 : s; }, 0); }
  /* veel meer gefietst dan de vier weken ervoor? */
  function load(rides, t) {
    var m = monday(t), cur = minsIn(rides, m, t), avg = minsIn(rides, plus(m, -28), plus(m, -1)) / 4;
    return { cur: cur, avg: avg, high: avg >= 30 && cur > avg * 1.5 && cur - avg >= 60 };
  }

  /* Beste starttijd om buiten te fietsen: hele rit droog, weinig wind, bij daglicht.
     Geeft null als er geen uren meer zijn, { donker: true } als de rit niet bij daglicht past. */
  function buiten(H, D, datum, nu, uren, vrij) {
    if (!H || !H.time) return null;
    function v(k, i, std) { var x = (H[k] || [])[i]; return x == null ? std : x; }
    function klok(s) { return +s.slice(11, 13) + +s.slice(14, 16) / 60; }
    var i0 = H.time.indexOf(datum + 'T00:00'), n = Math.max(1, Math.ceil(uren)); if (i0 < 0) return null;
    var dow = parse(datum).getDay(), dag = vrij || dow === 0 || dow === 6, op = 0, onder = 24, di = D && D.time ? D.time.indexOf(datum) : -1;
    if (di >= 0 && D.sunrise && D.sunset) { op = klok(D.sunrise[di]); onder = klok(D.sunset[di]); }
    var best = null, kon = false, isNu = datum === ymd(nu);
    for (var u = dag ? 8 : 17; u + uren <= (dag ? 20 : 22); u++) {
      if ((isNu && u < nu.getHours()) || H.time.length < i0 + u + n) continue;
      kon = true; if (u < op || u + uren > onder) continue;
      var top = 0, som = 0, kans = 0, wind = 0, koud = 99;
      for (var i = i0 + u; i < i0 + u + n; i++) {
        var k = v('precipitation_probability', i, 0), w = v('wind_speed_10m', i, 0), c = v('temperature_2m', i, 8);
        var s = k + v('precipitation', i, 0) * 30 + Math.max(0, w - 12) * 2.5 + (c <= 3 ? 40 : 0);
        top = Math.max(top, s); som += s; kans = Math.max(kans, k); wind = Math.max(wind, w); koud = Math.min(koud, c);
      }
      if (!best || top < best.score || (top === best.score && som / n < best.gem)) best = { uur: u, score: top, gem: som / n, kans: kans, wind: wind, temp: v('temperature_2m', i0 + u, 8), koud: koud };
    }
    if (!best) return kon ? { donker: true } : null;
    best.reden = best.koud <= 3 ? 'kans op gladheid' : best.kans >= 60 ? 'veel kans op regen' : best.wind >= 35 ? 'harde wind' : '';
    return best;
  }

  var api = { week: week, hr: hr, icuText: icuText, merge: merge, onDay: onDay, minsIn: minsIn, load: load, buiten: buiten, isHard: isHard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCBike = api;
})(typeof window !== 'undefined' ? window : globalThis);

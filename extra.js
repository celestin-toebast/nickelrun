/* NickelRun — extra's: koersboek, belastingswaarschuwing en schoenenteller (pure rekenfuncties, geen DOM) */
(function (root) {
  'use strict';
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(sec) { sec = Math.round(sec); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s); }
  function fmtPace(sp) { sp = Math.round(sp); return Math.floor(sp / 60) + ':' + pad(sp % 60) + '/km'; }

  // Koersboek: eerste kwart 4 sec/km rustiger dan gemiddeld, middenstuk op doeltempo, rest sneller zodat de eindtijd klopt.
  function koersboek(goalSec, distM) {
    var p = goalSec / (distM / 1000), a = distM * 0.25, b = distM * 0.75;
    var p1 = p + 4, p2 = p, t1 = a / 1000 * p1, t2 = (b - a) / 1000 * p2, p3 = (goalSec - t1 - t2) / ((distM - b) / 1000);
    function at(m) { // verstreken tijd op meter m
      if (m <= a) return m / 1000 * p1;
      if (m <= b) return t1 + (m - a) / 1000 * p2;
      return t1 + t2 + (m - b) / 1000 * p3;
    }
    var rows = [], m;
    for (m = 5000; m < distM - 500; m += 5000) rows.push({ label: (m / 1000) + ' km', pace: m <= a ? p1 : m <= b ? p2 : p3, cum: at(m) });
    rows.push({ label: 'Finish (' + (Math.round(distM / 100) / 10).toString().replace('.', ',') + ' km)', pace: p3, cum: goalSec });
    return { avg: p, start: p1, mid: p2, end: p3, rows: rows, fmt: fmt, fmtPace: fmtPace };
  }

  // Belasting: vergelijk deze week met vorige week en het 4-wekengemiddelde, en kijk naar wat je zelf aangaf.
  // weeks: weeklySeries (laatste = lopende week). plannedKm: geplande km van de lopende week.
  function loadAlert(weeks, plannedKm, feel, todayStr, mondayStr) {
    var n = weeks.length, cur = weeks[n - 1] ? weeks[n - 1].km : 0, prev = weeks[n - 2] ? weeks[n - 2].km : 0;
    var base = weeks.slice(Math.max(0, n - 5), n - 1), avg4 = base.length ? base.reduce(function (t, w) { return t + w.km; }, 0) / base.length : 0;
    // na een rustige (herstel)week is de week dáárvoor de eerlijke vergelijking, anders slaat het schema zelf elke vierde week alarm
    var prev2 = weeks[n - 3] ? weeks[n - 3].km : 0, herstel = prev < prev2 && prev >= prev2 * 0.5, ref = herstel ? prev2 : prev, naam = herstel ? 'de week voor je rustige week' : 'vorige week';
    var level = 0, msgs = [];
    function up(l, m) { if (l > level) level = l; msgs.push(m); }
    var top = Math.max(cur, plannedKm || 0);
    if (ref >= 5 && top - ref >= 3) {
      var j = (top - ref) / ref;
      if (j > 0.2) up(2, 'Deze week ' + Math.round(top) + ' km is ' + Math.round(j * 100) + '% meer dan ' + naam + ' (' + Math.round(ref) + ' km). Boven de 10% per week neemt het blessurerisico merkbaar toe.');
      else if (j > 0.1) up(1, 'Deze week ' + Math.round(top) + ' km is ' + Math.round(j * 100) + '% meer dan ' + naam + ' (' + Math.round(ref) + ' km). Dat is net boven de vuistregel van 10%.');
    }
    if (avg4 >= 8 && cur > avg4 * 1.3 && cur - avg4 >= 5) up(1, 'Je zit al op ' + Math.round(cur) + ' km, ver boven je gemiddelde van de afgelopen weken (' + Math.round(avg4) + ' km).');
    var week = [], days = 7, i, d0 = new Date(todayStr + 'T00:00:00');
    for (i = 0; i < days; i++) { var d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - i), k = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); if (feel && feel[k]) week.push(feel[k]); }
    var clear = week.filter(function (f) { return f.p === 2; }), light = week.filter(function (f) { return f.p === 1; }), hard = week.filter(function (f) { return f.z === 3; });
    if (clear.length >= 2) up(2, 'Je gaf deze week ' + clear.length + '× duidelijke pijn aan' + place(clear) + '. Neem rust en laat het eventueel nakijken.');
    else if (clear.length === 1) up(1, 'Je gaf deze week duidelijke pijn aan' + place(clear) + '. Houd het de komende loops rustig.');
    else if (light.length >= 3) up(1, 'Je had deze week ' + light.length + '× lichte pijn' + place(light) + '. Let op of het erger wordt.');
    if (hard.length >= 3) up(1, 'Je loops voelden deze week ' + hard.length + '× zwaar. Mogelijk ben je moe of heb je meer herstel nodig.');
    return { level: level, msgs: msgs, cur: cur, prev: prev, avg4: avg4 };
  }
  function place(list) {
    var c = {}; list.forEach(function (f) { if (f.loc) c[f.loc] = 1; });
    var k = Object.keys(c); return k.length ? ' (' + k.join(', ') + ')' : '';
  }

  // Schoenen: km sinds in gebruik (+ eventuele beginstand) tot de einddatum.
  function shoeKm(shoe, acts, actYmd) {
    var km = +shoe.base || 0;
    acts.forEach(function (a) {
      if (a.sport !== 'run') return;
      var d = actYmd(a); if (d < shoe.from || (shoe.to && d > shoe.to)) return;
      km += a.dist / 1000;
    });
    return km;
  }

  // Beste uur om te lopen (zelfde regels als Stip): zo min mogelijk regen, dan wind en vorst.
  // H: 'hourly' van Open-Meteo. Doordeweeks tussen 17 en 21 uur; in het weekend of als je vrij bent tussen 8 en 20 uur.
  function besteLoopUur(H, datum, nu, vrij) {
    if (!H || !H.time) return null;
    function v(k, i, std) { var x = (H[k] || [])[i]; return x == null ? std : x; }
    var dow = new Date(datum + 'T12:00:00').getDay(), dag = vrij || dow === 0 || dow === 6, van = dag ? 8 : 17, tot = dag ? 20 : 21;
    var isNu = datum === nu.getFullYear() + '-' + pad(nu.getMonth() + 1) + '-' + pad(nu.getDate()), best = null;
    H.time.forEach(function (t, i) {
      if (t.slice(0, 10) !== datum) return;
      var uur = +t.slice(11, 13); if (uur < van || uur > tot || (isNu && uur < nu.getHours())) return;
      var kans = v('precipitation_probability', i, 0), temp = v('temperature_2m', i, 5), wind = v('wind_speed_10m', i, 0);
      var score = kans + v('precipitation', i, 0) * 30 + Math.max(0, wind - 15) * 1.5 + (temp < 0 ? 10 : 0);
      if (!best || score < best.score) best = { uur: uur, score: score, kans: kans, temp: temp, wind: wind };
    });
    return best;
  }

  // Beste starttijd voor een lange loop in het weekend: het hele blok (uren lang) moet zo droog mogelijk zijn, tussen 8 en 20 uur.
  // Het slechtste uur telt; bij gelijke stand het gemiddelde, daarna het vroegste uur. kans/wind zijn de hoogste van het blok.
  function besteLoopBlok(H, datum, nu, uren) {
    if (!H || !H.time) return null;
    function v(k, i, std) { var x = (H[k] || [])[i]; return x == null ? std : x; }
    var n = Math.max(1, Math.ceil(uren)), i0 = H.time.indexOf(datum + 'T00:00'), best = null; if (i0 < 0) return null;
    var isNu = datum === nu.getFullYear() + '-' + pad(nu.getMonth() + 1) + '-' + pad(nu.getDate());
    for (var u = 8; u + n <= 20; u++) {
      if (isNu && u < nu.getHours()) continue;
      if (H.time.length < i0 + u + n) break;
      var top = 0, som = 0, kans = 0, wind = 0;
      for (var i = i0 + u; i < i0 + u + n; i++) {
        var k = v('precipitation_probability', i, 0), w = v('wind_speed_10m', i, 0);
        var s = k + v('precipitation', i, 0) * 30 + Math.max(0, w - 15) * 1.5 + (v('temperature_2m', i, 5) < 0 ? 10 : 0);
        top = Math.max(top, s); som += s; kans = Math.max(kans, k); wind = Math.max(wind, w);
      }
      if (!best || top < best.score || (top === best.score && som / n < best.gem)) best = { uur: u, score: top, gem: som / n, kans: kans, temp: v('temperature_2m', i0 + u, 5), wind: wind };
    }
    return best;
  }

  root.LCExtra = { besteLoopUur: besteLoopUur, besteLoopBlok: besteLoopBlok, koersboek: koersboek, loadAlert: loadAlert, shoeKm: shoeKm, fmt: fmt, fmtPace: fmtPace };
})(typeof window !== 'undefined' ? window : this);

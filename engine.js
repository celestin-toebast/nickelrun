/* NickelRun — rekenmotor: fitheid (VDOT), tempozones, schema-generator, aanpassing, export (.ics, FIT-workout). */
(function (root) {
  'use strict';

  /* ---------- datum & opmaak ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function mondayOf(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  function dayDiff(a, b) { return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000); }
  function actYmd(a) { return ymd(new Date(a.start * 1000)); }
  function fmtKm(k) { return (Math.round(k * 10) / 10).toString().replace('.', ','); }
  function fmtPace(s) { if (!isFinite(s)) return '–'; s = Math.round(s); return Math.floor(s / 60) + ':' + pad(s % 60); }
  function fmtTime(s) {
    s = Math.round(s); var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x);
  }
  function fmtDur(s) { s = Math.round(s); return s % 60 === 0 ? (s / 60) + ' min' : s < 120 ? s + ' sec' : fmtTime(s); }
  function clamp(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function round5(x) { return Math.round(x / 5) * 5; }
  function roundHalf(x) { return Math.round(x * 2) / 2; }

  /* ---------- fitheid: VDOT (Daniels/Gilbert) ---------- */
  var CORE = null;
  function vdotFrom(distM, timeS) {
    if (CORE) return CORE.vdotFrom(distM, timeS);
    var t = timeS / 60, v = distM / t;
    var vo2 = -4.60 + 0.182258 * v + 0.000104 * v * v;
    var pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
    return vo2 / pct;
  }
  function paceAtFraction(vdot, frac) {
    if (CORE) return CORE.paceAtFraction(vdot, frac);
    var vo2 = vdot * frac, a = 0.000104, b = 0.182258, c = -4.60 - vo2;
    var v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a); // m/min
    return 60000 / v; // s/km
  }
  function predictTime(vdot, distM) {
    if (CORE) return CORE.predictTime(vdot, distM);
    var lo = distM / 8, hi = distM / 1.2;
    for (var i = 0; i < 70; i++) {
      var mid = (lo + hi) / 2;
      if (vdotFrom(distM, mid) > vdot) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  /* Rustig = 62–74% van je VO2max (Daniels' E-zone loopt van 59 tot 74%). De snelle grens lag eerst op 72%;
     voor beginners voelde rustig dan als wandelen. */
  function pacesFor(vdot) {
    if (CORE) { var Pc = CORE.paces(vdot); Pc.easyFast = paceAtFraction(vdot, 0.74); return Pc; }
    return {
      easySlow: paceAtFraction(vdot, 0.62), easyFast: paceAtFraction(vdot, 0.74),
      T: paceAtFraction(vdot, 0.88), I: paceAtFraction(vdot, 0.975),
      M: predictTime(vdot, 42195) / 42.195, HM: predictTime(vdot, 21097) / 21.097,
      p10k: predictTime(vdot, 10000) / 10, p5k: predictTime(vdot, 5000) / 5
    };
  }
  function predictions(vdot) {
    return [[5000, '5 km'], [10000, '10 km'], [21097, 'Halve marathon'], [42195, 'Marathon']].map(function (x) {
      var t = predictTime(vdot, x[0]); return { dist: x[0], label: x[1], time: t, pace: t / (x[0] / 1000) };
    });
  }

  function isRun(a) { return a.sport === 'run'; }

  /* Een gewone training is geen wedstrijd. Als wedstrijd gerekend schat je conditie veel te laag
     (rustig tempo wordt dan wandelen). Met hartslag: inspanning = % hartslagreserve. Zonder: ongeveer 80%. */
  function trainingVdot(a, acts, profile) {
    var race = vdotFrom(a.dist, a.dur), v = a.dist / (a.dur / 60), vo2 = -4.60 + 0.182258 * v + 0.000104 * v * v, frac = 0.80;
    if (a.avgHr > 0) {
      var mx = estimateMaxHr(acts, profile), rest = (profile && profile.restHr) || 60, hrr = (a.avgHr - rest) / Math.max(40, mx - rest);
      if (hrr > 0.45 && hrr < 1.05) frac = clamp(hrr, 0.68, 0.97);
    }
    return clamp(vo2 / frac, race, race * 1.3);
  }
  // Beste recente inspanning -> VDOT. Alleen hardloopactiviteiten in het venster.
  function estimateFitness(acts, profile, todayStr, windowDays) {
    windowDays = windowDays || 56;
    var today = parseYmd(todayStr), efforts = [];
    var from = addDays(today, -windowDays).getTime() / 1000, to = addDays(today, 1).getTime() / 1000;
    acts.forEach(function (a) {
      if (!isRun(a) || a.start < from || a.start >= to) return;
      var hadBest = false;
      Object.keys(a.bests || {}).forEach(function (k) {
        var D = +k, T = a.bests[k];
        if (D >= 3000 && T > 0) { efforts.push({ dist: D, time: T, date: actYmd(a), vdot: vdotFrom(D, T), kind: 'training' }); hadBest = true; }
      });
      if (!hadBest && a.dist >= 3000 && a.dist <= 45000 && a.dur >= 720) {
        efforts.push({ dist: a.dist, time: a.dur, date: actYmd(a), vdot: trainingVdot(a, acts, profile), kind: 'training' });
      }
    });
    if (profile && profile.race && profile.race.dist && profile.race.time && profile.race.date) {
      var age = dayDiff(parseYmd(profile.race.date), today);
      if (age >= 0 && age <= 120) efforts.push({ dist: profile.race.dist, time: profile.race.time, date: profile.race.date, vdot: vdotFrom(profile.race.dist, profile.race.time), kind: 'wedstrijd' });
    }
    efforts = efforts.filter(function (e) { return e.vdot > 20 && e.vdot < 85; });
    if (!efforts.length) return { vdot: null, basis: null, efforts: [] };
    efforts.sort(function (a, b) { return b.vdot - a.vdot; });
    var best = efforts[0];
    return { vdot: Math.round(best.vdot * 10) / 10, basis: best, efforts: efforts.slice(0, 5) };
  }

  /* ---------- statistiek ---------- */
  function estimateMaxHr(acts, profile) {
    if (profile && profile.maxHr) return profile.maxHr;
    var m = 0; acts.forEach(function (a) { if (a.maxHr > m && a.maxHr < 225) m = a.maxHr; });
    return m >= 160 ? m : 190;
  }
  function loadOf(a, profile, maxHr) {
    if (CORE) return CORE.loadOf(a.dur, a.avgHr > 0 ? a.avgHr : 0, (profile && profile.restHr) || 55, maxHr);
    var rest = (profile && profile.restHr) || 55, min = a.dur / 60;
    var x = a.avgHr > 0 ? clamp((a.avgHr - rest) / Math.max(40, maxHr - rest), 0.2, 1) : 0.62;
    return min * x * 0.64 * Math.exp(1.92 * x);
  }
  function weeklySeries(acts, profile, todayStr, nWeeks) {
    var maxHr = estimateMaxHr(acts, profile), mon = mondayOf(parseYmd(todayStr)), out = [];
    for (var i = nWeeks - 1; i >= 0; i--) {
      var s = addDays(mon, -7 * i), e = addDays(s, 7);
      var st = s.getTime() / 1000, en = e.getTime() / 1000, km = 0, runs = 0, secs = 0, load = 0, longest = 0;
      acts.forEach(function (a) {
        if (!isRun(a) || a.start < st || a.start >= en) return;
        km += a.dist / 1000; runs++; secs += a.dur; load += loadOf(a, profile, maxHr); if (a.dist > longest) longest = a.dist;
      });
      out.push({ start: ymd(s), km: km, runs: runs, secs: secs, load: load, longest: longest / 1000 });
    }
    return out;
  }
  function loadRatio(acts, profile, todayStr) {
    var maxHr = estimateMaxHr(acts, profile), end = addDays(parseYmd(todayStr), 1).getTime() / 1000;
    var d7 = end - 7 * 86400, d28 = end - 28 * 86400, acute = 0, chronic = 0;
    acts.forEach(function (a) {
      if (!isRun(a) || a.start >= end || a.start < d28) return;
      var l = loadOf(a, profile, maxHr); chronic += l; if (a.start >= d7) acute += l;
    });
    chronic = chronic / 4;
    return { acute: acute, chronic: chronic, ratio: chronic > 0 ? acute / chronic : null };
  }
  function fitnessTrend(acts, profile, todayStr, nWeeks) {
    var out = [], mon = mondayOf(parseYmd(todayStr));
    for (var i = nWeeks - 1; i >= 0; i--) {
      var end = i === 0 ? parseYmd(todayStr) : addDays(mon, -7 * i + 6);
      var f = estimateFitness(acts, profile, ymd(end), 42);
      out.push({ date: ymd(end), vdot: f.vdot });
    }
    return out;
  }
  function recentAvgKm(acts, todayStr, weeks) {
    var mon = mondayOf(parseYmd(todayStr)), end = mon.getTime() / 1000, start = addDays(mon, -7 * weeks).getTime() / 1000, km = 0;
    acts.forEach(function (a) { if (isRun(a) && a.start >= start && a.start < end) km += a.dist / 1000; });
    return km / weeks;
  }
  function isDuplicate(a, b) {
    if (a.id === b.id) return true;
    if (Math.abs(a.start - b.start) > 15 * 3600) return false;
    return Math.abs(a.dist - b.dist) <= 0.015 * Math.max(a.dist, b.dist) && Math.abs(a.dur - b.dur) <= 0.03 * Math.max(a.dur, b.dur) + 5;
  }

  /* ---------- schema: stappen ---------- */
  var GOALS = {
    '5k': { dist: 5000, label: '5 km', taper: 1, peakCap: 45, minPeak: 22, longCap: 14, longPeak: 11, longFrac: 0.30, wkMin: 6, tempoMax: 25 },
    '10k': { dist: 10000, label: '10 km', taper: 1, peakCap: 55, minPeak: 28, longCap: 18, longPeak: 15, longFrac: 0.30, wkMin: 6, tempoMax: 30 },
    'half': { dist: 21097, label: 'Halve marathon', taper: 2, peakCap: 70, minPeak: 35, longCap: 22, longPeak: 19, longFrac: 0.32, wkMin: 8, tempoMax: 40 },
    'marathon': { dist: 42195, label: 'Marathon', taper: 3, peakCap: 90, minPeak: 45, longCap: 32, longPeak: 32, longFrac: 0.33, wkMin: 12, tempoMax: 40 },
    /* geen wedstrijd: doorlopend schema dat zichzelf verlengt; rustig opbouwen naar een vast onderhoudsniveau */
    'fit': { dist: 10000, label: 'Fit blijven', open: true, taper: 0, peakCap: 30, minPeak: 0, longCap: 12, longPeak: 9, longFrac: 0.33, wkMin: 1, tempoMax: 20 }
  };
  var TAPER = { '5k': [0.65], '10k': [0.65], 'half': [0.8, 0.55], 'marathon': [0.82, 0.62, 0.4], 'fit': [] };
  var DOW = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];

  function stepKm(s, fb) {
    if (s.kind === 'repeat') return s.times * s.steps.reduce(function (t, x) { return t + stepKm(x, fb); }, 0);
    if (s.dist) return s.dist / 1000;
    return (s.dur || 0) / (s.pace || fb || 330);
  }
  function stepsKm(steps, fb) { return steps.reduce(function (t, s) { return t + stepKm(s, fb); }, 0); }
  function stepText(s) {
    if (s.kind === 'repeat') return s.times + '× (' + s.steps.map(stepText).join(' + ') + ')';
    var d = s.dist ? (s.dist >= 2000 ? fmtKm(s.dist / 1000) + ' km' : Math.round(s.dist) + ' m') : fmtDur(s.dur);
    switch (s.kind) {
      case 'warmup': return d + ' inlopen';
      case 'cooldown': return d + ' uitlopen';
      case 'easy': return d + ' rustig';
      case 'recover': return d + ' rustig herstel';
      default: return d + ' @ ' + fmtPace(s.pace) + '/km';
    }
  }
  function describe(steps) { return steps.map(stepText).join(' · '); }

  function Steps(P) {
    var easyMid = (P.easySlow + P.easyFast) / 2;
    return {
      warm: function (km) { return { kind: 'warmup', dist: Math.round(km * 1000), pace: easyMid, lo: P.easyFast, hi: P.easySlow }; },
      cool: function (km) { return { kind: 'cooldown', dist: Math.round(km * 1000), pace: easyMid, lo: P.easyFast, hi: P.easySlow }; },
      easy: function (km) { return { kind: 'easy', dist: Math.round(km * 1000), pace: easyMid, lo: P.easyFast, hi: P.easySlow }; },
      workD: function (m, pace, tol) { tol = tol || 0.015; return { kind: 'work', dist: Math.round(m), pace: pace, lo: pace * (1 - tol), hi: pace * (1 + tol) }; },
      workT: function (s, pace, tol) { tol = tol || 0.015; return { kind: 'work', dur: Math.round(s), pace: pace, lo: pace * (1 - tol), hi: pace * (1 + tol) }; },
      recD: function (m) { return { kind: 'recover', dist: Math.round(m), pace: P.easySlow * 1.08, lo: P.easySlow * 0.95, hi: P.easySlow * 1.25 }; },
      recT: function (s) { return { kind: 'recover', dur: Math.round(s), pace: P.easySlow * 1.08, lo: P.easySlow * 0.95, hi: P.easySlow * 1.25 }; },
      rep: function (n, st) { return { kind: 'repeat', times: n, steps: st }; }
    };
  }

  /* kwaliteitstrainingen; sc = schaalfactor voor aantal herhalingen */
  function qFartlek(S, P, p, sc) {
    var reps = Math.max(3, Math.round((5 + p * 5) * sc));
    var st = [S.warm(2), S.rep(reps, [S.workT(90, P.T * 0.98), S.recT(90)]), S.cool(1.5)];
    return { type: 'fartlek', title: 'Fartlek', steps: st };
  }
  function qTempo(S, P, p, sc, goal, parity) {
    var G = GOALS[goal], min = Math.max(10, round5(lerp(15, G.tempoMax, p) * sc));
    if (min >= 25 && parity) {
      var each = Math.round(min / 3 / 1) , st = [S.warm(2), S.rep(3, [S.workT(each * 60, P.T), S.recT(120)]), S.cool(1.5)];
      return { type: 'tempo', title: 'Drempelblokken', steps: st };
    }
    return { type: 'tempo', title: 'Tempoloop', steps: [S.warm(2), S.workT(min * 60, P.T), S.cool(1.5)] };
  }
  function qIntervals(S, P, p, sc, goal, phase, goalPace) {
    var reps, st, title;
    function R(a, b, lo, hi) { return clamp(Math.round((a + b * p) * sc), Math.min(lo, 2), hi); }
    if (goal === '5k') {
      if (phase === 'peak') { reps = R(6, 2, 4, 10); st = S.rep(reps, [S.workD(800, P.I * 0.99), S.recD(400)]); title = '800 m-herhalingen'; }
      else { reps = R(4, 3, 3, 8); st = S.rep(reps, [S.workD(1000, P.I), S.recD(400)]); title = '1000 m-intervallen'; }
    } else if (goal === '10k') {
      if (phase === 'peak') { reps = R(3, 2, 3, 6); st = S.rep(reps, [S.workD(1600, P.p10k), S.recD(400)]); title = '1600 m @ 10 km-tempo'; }
      else { reps = R(4, 2, 3, 7); st = S.rep(reps, [S.workD(1000, P.I), S.recD(400)]); title = '1000 m-intervallen'; }
    } else if (goal === 'half') {
      if (phase === 'peak') { reps = R(2, 1, 2, 4); st = S.rep(reps, [S.workD(3000, goalPace), S.recD(600)]); title = '3 km @ wedstrijdtempo'; }
      else { reps = R(3, 3, 3, 6); st = S.rep(reps, [S.workD(1600, P.T), S.recD(400)]); title = 'Drempelintervallen 1600 m'; }
    } else {
      if (phase === 'peak') { reps = R(2, 1, 2, 3); st = S.rep(reps, [S.workD(5000, goalPace), S.recD(1000)]); title = '5 km @ marathontempo'; }
      else { reps = R(3, 2, 3, 5); st = S.rep(reps, [S.workD(2000, P.T), S.recD(400)]); title = 'Drempelintervallen 2 km'; }
    }
    return { type: 'intervals', title: title, steps: [S.warm(2), st, S.cool(1.5)] };
  }
  function easyRun(S, P, km, strides) {
    if (strides) {
      return { type: 'easy', title: 'Rustige duurloop + versnellingen', steps: [S.easy(Math.max(2, km - 0.3)), S.rep(6, [S.workT(20, P.p5k * 0.95, 0.05), S.recT(40)])] };
    }
    return { type: 'easy', title: 'Rustige duurloop', steps: [S.easy(km)] };
  }
  function longRun(S, P, km, goal, phase, goalPace, withPace) {
    if (withPace && (goal === 'half' || goal === 'marathon') && km >= 14) {
      var fast = goal === 'marathon' ? Math.min(14, Math.round(km * 0.42)) : Math.min(6, Math.round(km * 0.3));
      return { type: 'long', title: 'Lange duurloop met wedstrijdtempo', steps: [S.easy(km - fast), S.workD(fast * 1000, goalPace, 0.02)] };
    }
    return { type: 'long', title: 'Lange duurloop', steps: [S.easy(km)] };
  }

  /* kiest de dagen: lange loop op longDay, kwaliteit zo ver mogelijk daarvan en niet naast elkaar */
  function placeRoles(days, longDay, numQ) {
    var roles = {}; days.forEach(function (d) { roles[d] = 'E'; });
    if (days.indexOf(longDay) < 0) longDay = days[days.length - 1];
    roles[longDay] = 'L';
    var circ = function (a, b) { var x = Math.abs(a - b); return Math.min(x, 7 - x); };
    var cand = days.filter(function (d) { return d !== longDay; });
    cand.sort(function (a, b) { return circ(b, longDay) - circ(a, longDay) || a - b; });
    var chosen = [];
    cand.forEach(function (d) {
      if (chosen.length >= numQ) return;
      if (circ(d, longDay) < 2 && cand.some(function (x) { return circ(x, longDay) >= 2 && chosen.indexOf(x) < 0; })) return;
      if (chosen.some(function (c) { return circ(c, d) < 2; }) && cand.length - chosen.length > 1) {
        // liever niet naast elkaar; probeer eerst anderen
        var alt = cand.filter(function (x) { return chosen.indexOf(x) < 0 && x !== d && chosen.every(function (c) { return circ(c, x) >= 2; }); });
        if (alt.length) return;
      }
      chosen.push(d);
    });
    cand.forEach(function (d) { if (chosen.length < numQ && chosen.indexOf(d) < 0) chosen.push(d); });
    chosen.sort(function (a, b) { return a - b; });
    chosen.forEach(function (d, i) { roles[d] = i === 0 ? 'Q1' : 'Q2'; });
    return roles;
  }

  /* ---------- schema bouwen ---------- */
  function buildPlan(spec, fitness, todayStr, opts) {
    opts = opts || {};
    var G = GOALS[spec.goal];
    if (!G) throw new Error('Onbekend doel');
    var today = parseYmd(todayStr), raceD = parseYmd(spec.raceDate);
    if (raceD < today) throw new Error('De wedstrijddatum ligt in het verleden.');
    var warnings = [];
    var startMon = opts.startMon ? parseYmd(opts.startMon) : mondayOf(today);
    var raceMon = mondayOf(raceD);
    var W = Math.round(dayDiff(startMon, raceMon) / 7) + 1;
    if (W > 20 && !opts.startMon) {
      startMon = addDays(raceMon, -19 * 7); W = 20;
      warnings.push('De wedstrijd ligt ver weg. Het schema start pas op ' + ymd(startMon) + '; tot die tijd kun je rustig je basis opbouwen.');
    }
    var vdot = fitness.vdot || 35;
    var P = pacesFor(vdot), S = Steps(P);
    var days = spec.days.slice().sort(function (a, b) { return a - b; }), n = days.length;
    var longDay = days.indexOf(spec.longDay) >= 0 ? spec.longDay : days[days.length - 1];
    var dayF = n <= 2 ? 0.6 : n === 3 ? 0.75 : n === 4 ? 0.9 : 1;
    var cap = G.peakCap * dayF;
    if (spec.peakKm > 0) cap = Math.min(cap, spec.peakKm); // vastgezet weekvolume (bijv. meer dagen, niet meer km)
    var v0 = Math.max(spec.startVol || 0, 8);

    var pred = predictTime(vdot, G.dist), predPace = pred / (G.dist / 1000);
    var goalPace = spec.goalTime ? spec.goalTime / (G.dist / 1000) : predPace;
    var trainPace = Math.max(goalPace, predPace * 0.97); // oefenwerk nooit verder dan 3% boven wat je data voorspellen
    if (spec.goalTime && spec.goalTime < pred * 0.95) {
      warnings.push('Je doeltijd (' + fmtTime(spec.goalTime) + ') is ruim sneller dan wat je huidige data voorspellen (' + fmtTime(pred) + '). De wedstrijdtempo-trainingen zijn begrensd op 3% sneller dan voorspeld. Zie het doel als ambitieus; het schema stelt tempo\'s bij als je sneller blijkt te worden.');
    }
    if (!fitness.vdot) warnings.push('Er is nog geen recente inspanning gevonden; de tempo\'s zijn een voorzichtige schatting. Upload loopdata of vul een recente wedstrijdtijd in.');
    if (n <= 2) warnings.push('Met 2 loopdagen is elke loop een kerntraining: één tempo- of intervaltraining en één lange duurloop. Houd ze minstens 2 dagen uit elkaar, en fiets, zwem of wandel gerust op een andere dag voor extra conditie zonder extra belasting.');
    if (W < G.wkMin && !G.open) warnings.push('Met ' + W + ' weken is dit krap voor een ' + G.label + ' (aanbevolen: minimaal ' + G.wkMin + '). Verwacht een voorzichtige opbouw.');

    var taperW = Math.min(G.taper, W), B = W - taperW;
    var isRec = function (b) { return B >= 5 && (b + 1) % 4 === 0 && b < B - 1; };
    var nonRec = []; for (var b0 = 0; b0 < B; b0++) if (!isRec(b0)) nonRec.push(b0);
    var N = nonRec.length;
    var reachable = v0 * Math.pow(1.075, Math.max(0, N - 1));
    var peak = Math.max(v0, Math.min(cap, reachable));
    if (B > 0 && peak < G.minPeak * dayF * 0.9) {
      warnings.push('Binnen veilige opbouw (max. ~7,5% per week) kom je uit op ongeveer ' + Math.round(peak) + ' km per week. Voor een ' + G.label + ' is ' + Math.round(G.minPeak * dayF) + '+ km ideaal. Kies een ruimer doel of een latere wedstrijd als je vooral op tijd wilt finishen.');
    }
    var vols = [], last = v0;
    for (var b = 0; b < B; b++) {
      if (isRec(b)) vols[b] = last * 0.78;
      else { var j = nonRec.indexOf(b); last = N > 1 ? v0 + (peak - v0) * j / (N - 1) : v0; vols[b] = last; }
    }
    var peakVol = Math.max.apply(null, vols.concat([v0]));
    var tf = TAPER[spec.goal].slice(0, taperW);
    for (var k = 0; k < taperW; k++) vols[B + k] = peakVol * tf[k];

    var peakW = B >= 6 ? Math.round(B * 0.2) : (B >= 4 ? 1 : 0), midW = Math.round(B * 0.4), baseW = B - peakW - midW;
    if (baseW < 1 && B > 0) { baseW = 1; midW = Math.max(0, B - peakW - 1); }
    var phaseOf = function (b) { return G.open ? 'base' : b < baseW ? 'base' : b < baseW + midW ? 'build' : 'peak'; };

    var LP = G.longPeak * (n <= 3 ? 0.92 : 1);
    var MINK = minKm(spec), startLong = clamp(spec.startLong || v0 * 0.35, Math.max(4, MINK), Math.max(LP, MINK));
    var lts = [];
    for (var b3 = 0; b3 < B; b3++) {
      if (isRec(b3)) lts[b3] = (lts[b3 - 1] || startLong) * 0.75;
      else { var jj = nonRec.indexOf(b3); lts[b3] = N > 1 ? startLong + (LP - startLong) * jj / (N - 1) : startLong; }
    }
    var peakLong = Math.max.apply(null, lts.concat([startLong]));
    for (var k3 = 0; k3 < taperW; k3++) lts[B + k3] = peakLong * tf[k3];
    var curIdx = opts.curIdx || 0, scale = opts.scale || 1;
    var weeks = [];
    for (var wi = 0; wi < W; wi++) {
      var mon = addDays(startMon, wi * 7), kind, phase, vol = vols[wi], j2 = nonRec.indexOf(wi);
      var p = N > 1 ? Math.max(0, j2 < 0 ? nonRec.indexOf(wi - 1) : j2) / (N - 1) : 0;
      if (wi < B) { kind = isRec(wi) ? 'recovery' : 'build'; phase = phaseOf(wi); }
      else { kind = wi === W - 1 ? 'race' : 'taper'; phase = 'taper'; }
      if (wi >= curIdx && scale !== 1) vol *= scale;
      if (spec.volCaps && spec.volCaps[wi] > 0) vol = Math.min(vol, spec.volCaps[wi]);
      var wk = { idx: wi, start: ymd(mon), kind: kind, phase: phase, targetKm: Math.round(vol * 10) / 10, workouts: [] };
      var parity = wi % 2 === 0;
      if (kind === 'race') wk.workouts = raceWeek(mon, raceD, days, vol, S, P, G, spec, goalPace, predPace);
      else {
        var ov = spec.weekDays && spec.weekDays[wi], wd = days, wl = longDay;
        if (ov && ov.days && ov.days.length >= 2) {
          wd = ov.days.slice().sort(function (a, b) { return a - b; });
          wl = wd.indexOf(ov.longDay) >= 0 ? ov.longDay : wd[wd.length - 1];
        }
        wk.workouts = genWeek(mon, wd, wl, wd.length, kind, phase, vol, p, parity, S, P, G, spec, trainPace, v0, wi, lts[wi], !!(ov && ov.days && ov.days.length >= 2) || !!spec.forceDays);
      }
      wk.workouts = applyAdjust(wk.workouts, spec, S, P);
      addExtras(wk, mon, spec, S, P);
      wk.workouts = wk.workouts.map(function (w) { return asDuo(w, spec, P); });
      wk.workouts.forEach(function (w) {
        w.km = Math.round(stepsKm(w.steps, (P.easySlow + P.easyFast) / 2) * 10) / 10;
        w.desc = describe(w.steps);
      });
      // alles vóór vandaag in de eerste week weglaten
      wk.workouts = wk.workouts.filter(function (w) { return !(wi === 0 && !opts.keepPast && parseYmd(w.date) < today); });
      wk.plannedKm = Math.round(wk.workouts.reduce(function (t, w) { return t + w.km; }, 0) * 10) / 10;
      weeks.push(wk);
    }
    var maxLong = 0; weeks.forEach(function (w) { w.workouts.forEach(function (x) { if (x.type === 'long' && x.km > maxLong) maxLong = x.km; }); });
    if ((spec.goal === 'half' || spec.goal === 'marathon') && maxLong < G.longPeak * 0.8) {
      warnings.push('Je langste duurloop in dit schema wordt ' + fmtKm(maxLong) + ' km. Voor een ' + G.label + ' is ' + G.longPeak + ' km ideaal. Dat vraagt meer weekvolume of meer weken.');
    }
    return {
      version: 1, spec: spec, created: todayStr, startMon: ymd(startMon), raceDate: spec.raceDate, goalLabel: G.label,
      vdot: vdot, assumedVdot: !fitness.vdot, paces: P, predicted: pred, goalPace: goalPace,
      weeks: weeks, warnings: warnings, log: opts.log || []
    };
  }

  function genWeek(mon, days, longDay, n, kind, phase, V, p, parity, S, P, G, spec, goalPace, v0, wi, longTarget, force) {
    var numQ = kind === 'recovery' ? 1 : kind === 'taper' ? 1 : (phase === 'base' ? 1 : (n <= 3 ? 1 : n === 4 ? (v0 < 30 ? 1 : 2) : 2));
    var roles = placeRoles(days, longDay, numQ);
    var sc = kind === 'recovery' ? 0.6 : kind === 'taper' ? 0.6 : 1;
    var out = [], qKm = 0, qWork = {}, goal = spec.goal;
    var qDays = days.filter(function (d) { return /^Q/.test(roles[d]); });
    qDays.forEach(function (d, qi) {
      var build = function (s) {
        if (kind === 'recovery') return qFartlek(S, P, p, s);
        if (kind === 'taper') return qTempo(S, P, p, s, goal, false);
        if (phase === 'base') return qFartlek(S, P, p, s);
        if (numQ === 2) return qi === 0 ? qIntervals(S, P, p, s, goal, phase, goalPace) : qTempo(S, P, p, s, goal, parity);
        if (phase === 'peak' || kind === 'taper') return qIntervals(S, P, p, s, goal, kind === 'taper' ? 'peak' : phase, goalPace);
        return parity ? qTempo(S, P, p, s, goal, parity) : qIntervals(S, P, p, s, goal, phase, goalPace);
      };
      if (force && V < 16) { var b0 = build; build = function (x) { var q0 = b0(x); q0.steps = q0.steps.map(function (st) { return st.kind === 'warmup' && st.dist > 1500 ? Object.assign({}, st, { dist: 1500 }) : st.kind === 'cooldown' && st.dist > 1000 ? Object.assign({}, st, { dist: 1000 }) : st; }); return q0; }; }
      var s = sc, q = build(s), km = stepsKm(q.steps);
      var capQ = (numQ === 2 ? 0.24 : 0.38) * V;
      if (force) { var nE = days.filter(function (x) { return roles[x] === 'E'; }).length, mk = minKm(spec); capQ = Math.min(capQ, Math.max(3, V - Math.max(4, mk) - mk * nE)); }
      for (var it = 0; it < 10 && km > capQ; it++) { s *= 0.85; q = build(s); km = stepsKm(q.steps); }
      qWork[d] = q; qKm += km;
    });
    var MINK = minKm(spec), LMIN = Math.max(4, MINK);
    var lFrac = n <= 3 ? 0.55 : 0.5, longKm = longTarget ? Math.min(G.longCap, Math.max(LMIN, Math.min(longTarget, Math.max(V * lFrac, spec.startLong || 0)))) : Math.min(G.longCap, Math.max(LMIN, V * (G.longFrac + (n <= 3 ? 0.05 : 0))));
    longKm = longKm >= 15 ? Math.round(longKm) : roundHalf(longKm);
    var easyDays = days.filter(function (d) { return roles[d] === 'E'; });
    var rem = V - longKm - qKm;
    /* de lange loop is langer dan het weekvolume normaal toelaat, omdat je die afstand nu al loopt: de andere loopjes niet laten wegvallen */
    if (!force && spec.startLong && longKm > V * 0.45 && rem < MINK * easyDays.length) { V = longKm + qKm + MINK * easyDays.length; rem = V - longKm - qKm; }
    if (force && rem < MINK * easyDays.length) {
      longKm = roundHalf(Math.max(LMIN, V * 0.35, longKm - (MINK * easyDays.length - rem)));
      rem = V - longKm - qKm;
    }
    var keepN = force ? easyDays.length : Math.max(0, Math.min(easyDays.length, Math.floor(rem / MINK + 1e-6)));
    var dropped = {};
    easyDays.slice(keepN).forEach(function (d) { dropped[d] = true; });
    easyDays = easyDays.slice(0, keepN);
    var per = easyDays.length ? clamp(rem / easyDays.length, MINK, Math.max(6, MINK, longKm * 0.75)) : 0;
    per = roundHalf(per);
    if (force) { // meer dagen, niet meer km: lange en rustige loop inkorten tot het weekvolume weer klopt
      var ex = longKm + qKm + per * easyDays.length - V;
      if (ex > 0.25) { var cutL = Math.min(ex, Math.max(0, longKm - LMIN)); longKm = roundHalf(longKm - cutL); ex -= cutL; }
      if (ex > 0.25 && easyDays.length) per = roundHalf(Math.max(MINK, per - ex / easyDays.length));
    }
    var stridesLeft = phase === 'peak' || kind === 'taper' ? 1 : 2, easyIdx = 0;
    days.forEach(function (d) {
      if (dropped[d]) return;
      var date = ymd(addDays(mon, d)), w;
      if (roles[d] === 'L') {
        var withPace = kind === 'build' && phase === 'peak' && (wi % 2 === 0);
        w = longRun(S, P, longKm, goal, phase, goalPace, withPace);
      } else if (roles[d] === 'E') {
        w = easyRun(S, P, per, kind !== 'recovery' && easyIdx < stridesLeft && phase !== 'base' ? true : (phase === 'base' && easyIdx < 2 && kind !== 'recovery'));
        easyIdx++;
      } else w = qWork[d];
      w.date = date; w.dow = d; w.id = 'w' + date;
      out.push(w);
    });
    return out;
  }

  function raceWeek(mon, raceD, days, V, S, P, G, spec, goalPace, predPace) {
    var out = [], raceDate = ymd(raceD);
    var avail = days.map(function (d) { return { d: d, date: addDays(mon, d) }; })
      .filter(function (x) { return dayDiff(x.date, raceD) >= 2; });
    var MINK = minKm(spec), per = avail.length ? clamp(roundHalf(V * 0.7 / avail.length), MINK, Math.max(8, MINK)) : 0;
    avail.forEach(function (x, i) {
      var left = dayDiff(x.date, raceD), w;
      if (left === 2 || i === avail.length - 1) {
        w = easyRun(S, P, Math.max(MINK, Math.min(per, 5)), true); w.title = 'Rustig + versnellingen';
      } else if (i === 0 && left >= 4 && (spec.goal === '5k' || spec.goal === '10k')) {
        w = { type: 'intervals', title: 'Wedstrijdtempo-opener', steps: [S.warm(2), S.rep(3, [S.workD(1000, Math.max(goalPace, predPace * 0.97)), S.recD(400)]), S.cool(1.5)] };
      } else w = easyRun(S, P, per, false);
      w.date = ymd(x.date); w.dow = x.d; w.id = 'w' + w.date; out.push(w);
    });
    var race = { type: 'race', title: 'Wedstrijd: ' + G.label, steps: [S.workD(G.dist, goalPace, 0.01)], date: raceDate, dow: (raceD.getDay() + 6) % 7 };
    race.id = 'w' + raceDate; out.push(race);
    return out;
  }

  /* ---------- eigen aanpassingen: losse trainingen en rustige periodes ----------
     Ze staan in spec (edits per oorspronkelijke datum, periods), zodat ze blijven gelden
     als het schema opnieuw wordt opgebouwd (bijstellen na upload, andere loopdagen). */
  var PERIOD = {
    rustig: { label: 'Rustiger aan', f: 0.75, max: 99, min: 3, title: 'Rustige loop (rustiger aan)' },
    herstel: { label: 'Terugkomen na blessure', f: 0.5, max: 5, min: 2, title: 'Herstelloopje' },
    rust: { label: 'Rust, niet lopen' }
  };
  function minKm(spec) { return spec && spec.minKm > 0 ? spec.minKm : 5; }
  function scaleSteps(steps, f) {
    return steps.map(function (s) {
      if (s.kind === 'repeat') return { kind: 'repeat', times: Math.max(1, Math.round(s.times * f)), steps: s.steps.map(function (x) { return Object.assign({}, x); }) };
      if (s.kind === 'warmup' || s.kind === 'cooldown') return Object.assign({}, s);
      var o = Object.assign({}, s);
      if (o.dist) o.dist = Math.max(500, Math.round(o.dist * f / 100) * 100); else o.dur = Math.max(60, Math.round((o.dur || 0) * f / 30) * 30);
      return o;
    });
  }
  function periodFor(spec, date) {
    var hit = null;
    (spec.periods || []).forEach(function (p) { if (date >= p.from && (!p.to || date <= p.to)) hit = p; });
    return hit;
  }
  function rampFor(spec, date) { // eerste week na rust of blessure: rustig opbouwen
    return (spec.periods || []).some(function (p) {
      if (!p.to || p.mode === 'rustig' || dayDiff(parseYmd(p.from), parseYmd(p.to)) < 4) return false;
      var d = dayDiff(parseYmd(p.to), parseYmd(date)); return d >= 1 && d <= 7;
    });
  }
  function applyAdjust(list, spec, S, P) {
    var edits = spec.edits || {}, out = [], easyMid = (P.easySlow + P.easyFast) / 2;
    function asEasy(w, f, min, max, title) {
      var km = Math.min(max, Math.max(min, roundHalf(stepsKm(w.steps, easyMid) * f)));
      var e = easyRun(S, P, km, false); e.title = title; return e;
    }
    var kmEd = spec.kmEdits || {};
    list.forEach(function (w0) {
      var w = Object.assign({}, w0, { baseKm: Math.round(stepsKm(w0.steps, easyMid) * 10) / 10 }), orig = w0.date, ed = edits[orig];
      if (w.type !== 'race' && ed) {
        if (ed.act === 'skip') return;
        if (ed.to) { w = Object.assign({}, w, { date: ed.to, dow: (parseYmd(ed.to).getDay() + 6) % 7, id: 'w' + ed.to }); }
        if (ed.act === 'easy' || ed.easy) w = Object.assign(asEasy(w, 1, minKm(spec), 99, 'Rustige loop (aangepast)'), { date: w.date, dow: w.dow, id: w.id });
        if (ed.act === 'short' || ed.short) {
          var sh = scaleSteps(w.steps, ed.f || 0.67);
          if ((w.type === 'easy' || w.type === 'long') && stepsKm(sh, (P.easySlow + P.easyFast) / 2) < minKm(spec)) sh = asEasy(w, 0, minKm(spec), minKm(spec), '').steps;
          w = Object.assign({}, w, { steps: sh, title: w.title + ' (korter)' });
        }
        w.edited = ed.act; w.orig = orig; if (ed.act === 'short' || ed.short) w.isShort = true;
      }
      /* zelf gekozen afstand (alleen rustige en lange duurlopen); de grenzen bewaakt de app */
      var kmT = kmEd[orig];
      if (kmT && (w.type === 'easy' || w.type === 'long')) {
        var curK = stepsKm(w.steps, easyMid);
        if (curK > 0 && Math.abs(curK - kmT) >= 0.05) { w = Object.assign({}, w, { steps: scaleSteps(w.steps, kmT / curK), kmSet: kmT, orig: orig }); }
      }
      var p = w.type === 'race' ? null : periodFor(spec, w.date);
      if (p) {
        if (p.mode === 'rust') return;
        var D = PERIOD[p.mode] || PERIOD.rustig, dmin = p.mode === 'herstel' ? D.min : Math.max(D.min, minKm(spec));
        w = Object.assign(asEasy(w, D.f, dmin, Math.max(D.max, dmin), D.title), { date: w.date, dow: w.dow, id: w.id, orig: orig, edited: w.edited, period: p.mode });
      } else if (w.type !== 'race' && rampFor(spec, w.date)) {
        w = Object.assign(asEasy(w, 0.8, minKm(spec), 99, w.type === 'long' ? 'Rustige duurloop (opbouw)' : 'Rustige loop (opbouw)'), { date: w.date, dow: w.dow, id: w.id, orig: orig, edited: w.edited, ramp: true });
      }
      out.push(w);
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  /* extra trainingen die je zelf toevoegt (spec.extras: datum → km): altijd een rustige loop, alleen op een dag zonder training */
  function addExtras(wk, mon, spec, S, P) {
    var ex = spec.extras || {}, end = ymd(addDays(mon, 6));
    Object.keys(ex).forEach(function (d) {
      if (d < ymd(mon) || d > end || wk.workouts.some(function (w) { return w.date === d; })) return;
      var p = periodFor(spec, d); if (p && p.mode === 'rust') return;
      var w = easyRun(S, P, Math.max(2, Math.min(15, +ex[d].km || 5)), false);
      wk.workouts.push(Object.assign(w, { title: 'Extra rustige loop', date: d, dow: (parseYmd(d).getDay() + 6) % 7, id: 'x' + d, extra: true, orig: d }));
    });
    wk.workouts.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  /* ---------- samen een weekdoel ----------
     a en b: { km: gelopen, pk: gepland } van dezelfde week. Ieder telt mee tot zijn eigen plan (niemand hoeft
     harder te trekken voor de ander), en 90% van het totaal is genoeg: GPS en een korte dag mogen. */
  function teamWeek(a, b) {
    function m(x) { return Math.min(Math.max(0, x.km || 0), Math.max(0, x.pk || 0)); }
    if (!a || !b || !(a.pk > 0) || !(b.pk > 0)) return null;
    var goal = Math.max(1, Math.floor((a.pk + b.pk) * 0.9)), ma = m(a), mb = m(b), km = Math.round((ma + mb) * 10) / 10;
    return { goal: goal, km: Math.min(km, goal), a: ma, b: mb, pct: Math.min(100, Math.floor(km / goal * 100)), done: km >= goal };
  }
  /* ---------- samen lopen met je partner (spec.duo: datum → { km, lo, hi, who, extra }) ----------
     Het stuk samen gaat op het tempo van de langzaamste en is nooit langer dan je eigen training; de rest loop je alleen. */
  function asDuo(w, spec, P) {
    var d = spec.duo && spec.duo[w.date]; if (!d || (w.type !== 'easy' && w.type !== 'long')) return w;
    var tot = stepsKm(w.steps, (P.easySlow + P.easyFast) / 2), km = Math.min(d.km, tot), rest = Math.round((tot - km) * 10) / 10;
    var st = [{ kind: 'easy', dist: Math.round(km * 1000), pace: (d.lo + d.hi) / 2, lo: d.lo, hi: d.hi }];
    if (rest >= 1) st.push(Steps(P).easy(rest));
    return Object.assign({}, w, { steps: st, title: 'Samen met ' + d.who, duo: { km: Math.round(km * 10) / 10, rest: rest >= 1 ? rest : 0, who: d.who } });
  }
  /* Wat past er die dag? { no: reden } of { how: 'own' | 'move' | 'extra', km, orig, from, title }. ran: dagen waarop je al liep. */
  function duoFit(plan, date, todayStr, ran) {
    ran = ran || {};
    var wk = plan.weeks.filter(function (x) { return date >= x.start && date <= ymd(addDays(parseYmd(x.start), 6)); })[0];
    if (!wk || date < todayStr || date > plan.raceDate) return { no: 'Die dag valt buiten je schema.' };
    if (ran[date]) return { no: 'Je hebt die dag al gelopen.' };
    var p = periodFor(plan.spec, date); if (p && p.mode === 'rust') return { no: 'Je hebt dan rust ingesteld.' };
    var w = wk.workouts.filter(function (x) { return x.date === date; })[0];
    if (w) return w.type === 'easy' || w.type === 'long' ? { how: 'own', km: w.km, title: w.title } : { no: w.type === 'race' ? 'Dan is je wedstrijd.' : 'Dan staat er een zware training (' + w.title + ').' };
    var c = wk.workouts.filter(function (x) { return x.type === 'easy' && !x.extra && !x.duo && x.date >= todayStr && !ran[x.date]; })
      .sort(function (a, b) { return Math.abs(dayDiff(parseYmd(date), parseYmd(a.date))) - Math.abs(dayDiff(parseYmd(date), parseYmd(b.date))); });
    for (var i = 0; i < c.length; i++) {
      try {
        var o = c[i].orig || c[i].date, q = editWorkout(plan, o, 'move', date, todayStr), nw = null;
        q.weeks.forEach(function (x) { x.workouts.forEach(function (y) { if (y.date === date) nw = y; }); });
        if (nw && nw.type === 'easy') return { how: 'move', km: nw.km, orig: o, from: c[i].date, title: c[i].title };
      } catch (e) { /* volgende proberen */ }
    }
    return { how: 'extra', km: 5 };
  }
  function setDuo(plan, date, duo, todayStr, ran) {
    var f = duoFit(plan, date, todayStr, ran); if (f.no) throw new Error(f.no);
    var km = Math.max(2, Math.min(duo.km, f.km));
    if (f.how === 'move') plan = editWorkout(plan, f.orig, 'move', date, todayStr);
    if (f.how === 'extra') plan = addExtra(plan, date, km, todayStr);
    var spec = cloneSpec(plan); spec.duo = spec.duo || {};
    Object.keys(spec.duo).forEach(function (d) { if (d < ymd(addDays(parseYmd(todayStr), -14))) delete spec.duo[d]; });
    spec.duo[date] = { km: km, lo: duo.lo, hi: duo.hi, who: duo.who }; if (f.how === 'extra') spec.duo[date].extra = true;
    return rebuild(plan, spec, todayStr);
  }
  /* toch niet samen: de training zelf blijft staan, alleen een speciaal toegevoegde loop gaat weer weg */
  function duoName(plan, date, who, todayStr) {
    var spec = cloneSpec(plan); if (!spec.duo || !spec.duo[date]) return plan;
    spec.duo[date].who = who; return rebuild(plan, spec, todayStr);
  }
  function clearDuo(plan, date, todayStr) {
    var spec = cloneSpec(plan), d = spec.duo && spec.duo[date]; if (!d) return plan;
    delete spec.duo[date]; if (d.extra && spec.extras && date >= todayStr) delete spec.extras[date];
    return rebuild(plan, spec, todayStr);
  }
  function addExtra(plan, date, km, todayStr) {
    if (date < todayStr) throw new Error('Een extra training kan alleen vandaag of later.');
    var taken = false; plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date === date) taken = true; }); });
    if (taken) throw new Error('Op die dag staat al een training.');
    var spec = cloneSpec(plan); spec.extras = spec.extras || {}; spec.extras[date] = { km: Math.max(2, Math.min(15, Math.round(km * 2) / 2)) };
    return rebuild(plan, spec, todayStr);
  }
  /* een gemiste training die je naar vandaag of later hebt verplaatst (inhalen) */
  function movedOn(spec, w, todayStr) { var ed = spec.edits && spec.edits[w.orig || w.date]; return !!(ed && ed.to && ed.to >= todayStr && ed.to !== w.date); }
  /* Bouwt alle weken vanaf de huidige opnieuw op met een gewijzigde spec. Voorbije dagen blijven zoals ze waren. */
  function rebuild(plan, spec, todayStr) {
    var today = parseYmd(todayStr), cur = currentWeekIdx(plan, todayStr);
    var fresh = buildPlan(spec, { vdot: plan.vdot }, todayStr, { startMon: plan.startMon, curIdx: cur, scale: plan.scale || 1, keepPast: true, log: plan.log });
    var out = Object.assign({}, plan, { spec: spec });
    out.weeks = plan.weeks.map(function (old, idx) {
      if (idx < cur) return old;
      var nw = fresh.weeks[idx]; if (!nw) return old;
      var keep = idx === cur ? old.workouts.filter(function (w) { return parseYmd(w.date) < today && !movedOn(spec, w, todayStr); }) : [];
      var add = nw.workouts.filter(function (w) { return idx !== cur || parseYmd(w.date) >= today; });
      var all = keep.concat(add);
      return Object.assign({}, nw, { workouts: all, plannedKm: Math.round(all.reduce(function (t, w) { return t + w.km; }, 0) * 10) / 10 });
    });
    return out;
  }
  /* Fit blijven: houd altijd minstens 6 weken vooruit gepland, verleng met 12 weken vanaf vandaag. */
  function openHorizon(todayStr) { return ymd(addDays(parseYmd(todayStr), 12 * 7)); }
  function extendOpen(plan, todayStr) {
    var G = plan && GOALS[plan.spec.goal];
    if (!G || !G.open || dayDiff(parseYmd(todayStr), parseYmd(plan.raceDate)) > 42) return null;
    var spec = JSON.parse(JSON.stringify(plan.spec)); spec.raceDate = openHorizon(todayStr);
    var cur = Math.max(0, Math.min(currentWeekIdx(plan, todayStr), plan.weeks.length - 1));
    var fresh = buildPlan(spec, { vdot: plan.vdot }, todayStr, { startMon: plan.startMon, curIdx: cur, scale: plan.scale || 1, keepPast: true, log: plan.log });
    var weeks = plan.weeks.slice(0, cur + 1).concat(fresh.weeks.slice(cur + 1));
    return Object.assign({}, plan, { spec: spec, raceDate: spec.raceDate, weeks: weeks });
  }
  function cloneSpec(plan) { return JSON.parse(JSON.stringify(plan.spec)); }
  /* datum van een training vastleggen; andere aanpassingen (rustig, korter) blijven staan */
  function setDate(spec, orig, date) {
    var e = Object.assign({}, spec.edits[orig] || { act: 'move' });
    if (date !== orig) e.to = date; else delete e.to;
    if (!e.to && e.act === 'move') delete spec.edits[orig]; else spec.edits[orig] = e;
  }
  /* Een gemiste training uit de lopende week alsnog overslaan: hij gaat uit het weektotaal. De training zelf blijft
     in de aanpassing bewaard (past), zodat terugzetten hem precies zo teruggeeft. */
  function weekSum(ws) { return Math.round(ws.reduce(function (t, w) { return t + w.km; }, 0) * 10) / 10; }
  function pastOf(plan, orig, todayStr) {
    var mon = ymd(mondayOf(parseYmd(todayStr))), out = null;
    plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if ((w.orig || w.date) === orig && w.type !== 'race' && w.date < todayStr && w.date >= mon) out = w; }); });
    return out;
  }
  function skipPast(plan, spec, orig, me, todayStr) {
    if (me.extra) delete spec.extras[orig];
    else { var ed = { act: 'skip', past: me }; if (spec.edits[orig]) ed.prev = spec.edits[orig]; spec.edits[orig] = ed; }
    return Object.assign({}, plan, { spec: spec, weeks: plan.weeks.map(function (wk) {
      if (wk.workouts.indexOf(me) < 0) return wk;
      var ws = wk.workouts.filter(function (w) { return w !== me; }); return Object.assign({}, wk, { workouts: ws, plannedKm: weekSum(ws) });
    }) });
  }
  function unskipPast(plan, spec, orig, todayStr) {
    var ed = spec.edits[orig], me = ed.past, end = ymd(addDays(parseYmd(me.date), -6));
    if (ed.prev) spec.edits[orig] = ed.prev; else delete spec.edits[orig];
    return Object.assign({}, plan, { spec: spec, weeks: plan.weeks.map(function (wk) {
      if (wk.start > me.date || wk.start < end) return wk;
      if (wk.workouts.some(function (w) { return w.date === me.date; })) throw new Error('Op die dag staat nu een andere training.');
      var ws = wk.workouts.concat([me]).sort(function (a, b) { return a.date < b.date ? -1 : 1; }); return Object.assign({}, wk, { workouts: ws, plannedKm: weekSum(ws) });
    }) });
  }
  /* Eén training aanpassen. act: 'move' (to = datum in dezelfde week), 'easy', 'short', 'skip', 'unskip' = overgeslagen training terug, of null = terug naar het origineel.
     Verplaatsen naar een dag waar al een training staat, wisselt de twee om. */
  function editWorkout(plan, orig, act, to, todayStr) {
    var spec = cloneSpec(plan); spec.edits = spec.edits || {};
    var gemist = act === 'skip' && pastOf(plan, orig, todayStr); if (gemist) return skipPast(plan, spec, orig, gemist, todayStr);
    if (spec.edits[orig] && spec.edits[orig].past && (act === 'unskip' || !act)) return unskipPast(plan, spec, orig, todayStr);
    if (spec.extras && spec.extras[orig]) {
      if (act === 'move' && to) {
        if (plan.weeks.some(function (wk) { return wk.workouts.some(function (w) { return w.date === to; }); })) throw new Error('Op die dag staat al een training.');
        spec.extras[to] = spec.extras[orig];
      } else if (act === 'short') { spec.extras[orig] = { km: Math.max(2, Math.round(spec.extras[orig].km * 0.67 * 2) / 2) }; return rebuild(plan, spec, todayStr); }
      delete spec.extras[orig];
      return rebuild(plan, spec, todayStr);
    }
    var all = []; plan.weeks.forEach(function (wk) { all = all.concat(wk.workouts); });
    var me = all.find(function (w) { return !w.extra && (w.orig || w.date) === orig; }), ed = spec.edits[orig], from = me ? me.date : (ed && ed.to) || orig;
    /* wie staat er op die dag? die ruilt mee naar de dag die vrijkomt */
    function moveTo(to) {
      var other = all.find(function (w) { return w.date === to && w !== me; });
      if (other && other.type === 'race') throw new Error('Op die dag staat de wedstrijd.');
      if (other && from < todayStr) throw new Error('Op die dag staat al een training.');
      if (other && other.extra) { spec.extras[from] = spec.extras[to]; delete spec.extras[to]; }
      else if (other) setDate(spec, other.orig || other.date, from);
      setDate(spec, orig, to);
    }
    if (act === 'unskip') {
      if (!ed || ed.act !== 'skip') return plan;
      if (from < todayStr) throw new Error('Die dag is al voorbij.');
      if (all.some(function (w) { return w.date === from; })) throw new Error('Op die dag staat nu een andere training. Verplaats die eerst.');
      if (ed.was) ed.act = ed.was; else if (ed.to) ed.act = 'move'; else delete spec.edits[orig];
      if (spec.edits[orig]) delete spec.edits[orig].was;
      return rebuild(plan, spec, todayStr);
    }
    if (!act) {
      if (spec.kmEdits) delete spec.kmEdits[orig];
      // de oude dag is al voorbij (ingehaalde training): op de nieuwe dag laten staan, anders verdwijnt hij
      if (from !== orig && orig >= todayStr) moveTo(orig);
      if (spec.edits[orig]) { if (spec.edits[orig].to) spec.edits[orig] = { act: 'move', to: spec.edits[orig].to }; else delete spec.edits[orig]; }
      return rebuild(plan, spec, todayStr);
    }
    if (act === 'move') {
      if (to < todayStr) throw new Error('Verplaatsen kan alleen naar vandaag of later.');
      moveTo(to);
      var res = rebuild(plan, spec, todayStr);
      // na het wijzigen van je loopdagen kan een gemiste training niet meer in het schema zitten: dan niet stil laten verdwijnen
      if (from < todayStr && me && !res.weeks.some(function (wk) { return wk.workouts.some(function (w) { return w.date === to && (w.orig || w.date) === orig; }); })) throw new Error('Deze training past niet meer in je aangepaste week. Sla hem over.');
      return res;
    }
    var nw = { act: act }; if (ed && ed.to) nw.to = ed.to;
    if (act === 'short') nw.f = 0.67; else if (ed && ed.f) nw.f = ed.f;
    if (ed && (ed.act === 'easy' || ed.easy)) nw.easy = true;
    if (ed && (ed.act === 'short' || ed.short)) nw.short = true;
    if (act === 'skip' && ed && ed.act !== 'skip') nw.was = ed.act;
    spec.edits[orig] = nw;
    return rebuild(plan, spec, todayStr);
  }
  /* Overgeslagen trainingen die nog terug te zetten zijn: [{ orig, date }] */
  function skipped(plan, todayStr) {
    var eds = (plan.spec && plan.spec.edits) || {}, out = [], mon = ymd(mondayOf(parseYmd(todayStr)));
    Object.keys(eds).forEach(function (o) { var d = eds[o].to || o;
      if (eds[o].past) { if (eds[o].past.date >= mon) out.push({ orig: o, date: eds[o].past.date }); return; } if (eds[o].act === 'skip' && d >= todayStr) out.push({ orig: o, date: d }); });
    return out;
  }
  /* Voorstel voor gemiste trainingen van deze week. ann = annotate(plan), o: { ran: { datum: 1 } dagen waarop je al liep,
     late: vandaag is te laat om nog te lopen, risk: belasting of pijn is al te hoog }.
     Geeft { orig: { act: 'move' | 'instead' | 'skip', to, drop, dropTitle, why } }. 'instead' = in plaats van een rustige loop.
     Regels: hooguit één training inhalen (de belangrijkste), nooit twee zware dagen achter elkaar, geen drie loopdagen op rij door het inhalen. */
  function adviseMissed(ann, todayStr, o) {
    o = o || {}; var ran = o.ran || {}, mon = ymd(mondayOf(parseYmd(todayStr))), end = ymd(addDays(parseYmd(mon), 6)), out = {}, all = {}, wk = null;
    ann.weeks.forEach(function (w) { if (w.start === mon) wk = w; w.workouts.forEach(function (x) { all[x.date] = x; }); });
    if (!wk) return out;
    var rang = { long: 3, intervals: 2, tempo: 2, fartlek: 2, easy: 1 };
    function heavy(x) { return !!x && x.type !== 'easy'; }
    function at(d, n) { return ymd(addDays(parseYmd(d), n)); }
    function runs(d) { var x = all[d]; return !!ran[d] || (!!x && x.state !== 'missed'); }
    function hard(d) { var x = all[d]; return heavy(x) && x.state !== 'missed'; }
    var miss = wk.workouts.filter(function (w) { return w.state === 'missed' && w.type !== 'race'; }).sort(function (a, b) { return (rang[b.type] || 0) - (rang[a.type] || 0) || (a.date < b.date ? 1 : -1); });
    var al = wk.workouts.some(function (w) { return w.edited && w.orig && w.orig < todayStr && w.date >= todayStr; }); // er staat al een ingehaalde training
    miss.forEach(function (w, i) {
      var skip = function (why) { out[w.orig || w.date] = { act: 'skip', why: why }; };
      if (i || al) return skip('Haal hooguit één training per week in. Alles inhalen maakt de week te zwaar.');
      if (o.risk) return skip('Je belasting is al hoog of je had pijn. Rust levert nu meer op dan inhalen.');
      if (w.period || w.ramp) return skip('Je zit in een rustige periode. Dan hoef je niets in te halen.');
      for (var k = 0; k < 8; k++) { var rd = all[at(todayStr, k)]; if (rd && rd.type === 'race') return skip('Je wedstrijd is binnen een week. Uitgerust starten is nu belangrijker.'); }
      var zwaar = heavy(w), best = null;
      for (var d = todayStr; d <= end; d = at(d, 1)) {
        if (all[d] || ran[d] || (d === todayStr && o.late)) continue;
        var a = at(d, -1), b = at(d, 1);
        if (zwaar && (hard(a) || hard(b))) continue;
        if (runs(a) && (runs(b) || runs(at(d, -2))) || runs(b) && runs(at(d, 2))) continue;
        var s = (runs(a) ? 1 : 0) + (runs(b) ? 1 : 0);
        if (!best || s < best.s) best = { d: d, s: s };
      }
      if (best) { out[w.orig || w.date] = { act: 'move', to: best.d, why: best.s ? (zwaar ? 'Er ligt geen andere zware training naast.' : 'Er blijft genoeg rust over in je week.') : 'De dag ervoor en erna loop je niet, dus je bent uitgerust.' }; return; }
      if (zwaar) {
        var ruil = wk.workouts.filter(function (x) { return x.type === 'easy' && !x.duo && !x.period && (x.state === 'upcoming' || (x.state === 'today' && !o.late)) && !hard(at(x.date, -1)) && !hard(at(x.date, 1)); })[0];
        if (ruil) { out[w.orig || w.date] = { act: 'instead', to: ruil.date, drop: ruil.orig || ruil.date, dropTitle: ruil.title, why: 'Deze training is belangrijker dan een rustige loop, en zo blijft je week even druk.' }; return; }
      }
      skip(zwaar ? 'Er is geen dag meer vrij zonder twee zware dagen achter elkaar. Pak gewoon de volgende training weer op.' : 'Eén rustige loop missen maakt voor je conditie bijna niets uit. Pak gewoon de volgende training weer op.');
    });
    return out;
  }
  /* voorstel 'instead' uitvoeren: de rustige loop vervalt en de gemiste training komt op die dag */
  function replaceWith(plan, orig, drop, to, todayStr) { return editWorkout(editWorkout(plan, drop, 'skip', null, todayStr), orig, 'move', to, todayStr); }
  function pastSkippedKm(plan, mon) {
    var eds = (plan.spec && plan.spec.edits) || {}, end = ymd(addDays(parseYmd(mon), 6));
    return Object.keys(eds).reduce(function (t, o) { var p = eds[o].past; return t + (p && p.date >= mon && p.date <= end ? p.km : 0); }, 0);
  }
  /* Op een andere dag gelopen dan gepland: de training op de dag van die loop zetten, zodat hij als gedaan telt.
     runDate ligt vóór vandaag (voor vandaag zelf volstaat verplaatsen). Alleen binnen dezelfde week. */
  function linkRun(plan, orig, runDate, todayStr) {
    if (runDate >= todayStr) return editWorkout(plan, orig, 'move', runDate, todayStr);
    var spec = cloneSpec(plan); spec.edits = spec.edits || {};
    var weeks = plan.weeks.map(function (wk) {
      var me = wk.workouts.find(function (w) { return !w.extra && w.type !== 'race' && (w.orig || w.date) === orig; }); if (!me) return wk;
      if (runDate < wk.start || runDate > ymd(addDays(parseYmd(wk.start), 6))) throw new Error('Koppelen kan alleen binnen dezelfde week.');
      if (wk.workouts.some(function (w) { return w.date === runDate; })) throw new Error('Op die dag staat al een training.');
      var was = me.date; setDate(spec, orig, runDate); if (spec.edits[orig]) spec.edits[orig].from = was;
      return withDate(wk, me, { date: runDate, orig: orig, linked: was });
    });
    return Object.assign({}, plan, { spec: spec, weeks: weeks });
  }
  function unlinkRun(plan, orig, todayStr) {
    var spec = cloneSpec(plan); spec.edits = spec.edits || {};
    var weeks = plan.weeks.map(function (wk) {
      var me = wk.workouts.find(function (w) { return w.linked && (w.orig || w.date) === orig; }); if (!me) return wk;
      if (wk.workouts.some(function (w) { return w.date === me.linked; })) throw new Error('Op de oude dag staat nu een andere training.');
      if (spec.edits[orig]) delete spec.edits[orig].from;
      setDate(spec, orig, me.linked);
      return withDate(wk, me, { date: me.linked, linked: undefined });
    });
    return Object.assign({}, plan, { spec: spec, weeks: weeks });
  }
  function withDate(wk, me, ch) {
    var nw = Object.assign({}, me, ch, { dow: (parseYmd(ch.date).getDay() + 6) % 7, id: 'w' + ch.date }); if (!nw.linked) delete nw.linked;
    return Object.assign({}, wk, { workouts: wk.workouts.map(function (w) { return w === me ? nw : w; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }) });
  }
  /* valt er in de week vanaf deze maandag een rustige periode, blessure of rust? */
  function calmWeek(plan, mon) {
    var end = ymd(addDays(parseYmd(mon), 6));
    return ((plan.spec && plan.spec.periods) || []).some(function (p) { return p.from <= end && (!p.to || p.to >= mon); });
  }
  /* afstand van één training zelf kiezen (km = null: terug naar het schema) */
  function editKm(plan, orig, km, todayStr) {
    var spec = cloneSpec(plan); spec.kmEdits = spec.kmEdits || {};
    if (km == null) delete spec.kmEdits[orig]; else spec.kmEdits[orig] = roundHalf(km);
    return rebuild(plan, spec, todayStr);
  }
  /* Rustige periode instellen (mode: rustig, herstel, rust; to mag leeg = tot je stopt) of stoppen (period = null). */
  function setPeriod(plan, period, todayStr) {
    var spec = cloneSpec(plan); spec.periods = (spec.periods || []).slice();
    var yest = ymd(addDays(parseYmd(todayStr), -1));
    // lopende of toekomstige periodes afsluiten
    spec.periods = spec.periods.map(function (p) {
      if (p.to && p.to < todayStr) return p;
      if (p.from >= todayStr) return null;
      return Object.assign({}, p, { to: yest });
    }).filter(Boolean);
    if (period) spec.periods.push({ mode: period.mode, from: period.from || todayStr, to: period.to || null });
    return rebuild(plan, spec, todayStr);
  }
  function activePeriod(plan, todayStr) {
    var p = null; ((plan.spec && plan.spec.periods) || []).forEach(function (x) { if ((!x.to || x.to >= todayStr)) p = x; });
    return p;
  }

  /* ---------- analyse en score van een gelopen training ----------
     Score 0-100: 35% volume (gelopen vs gepland), 65% tempo (per stap als de rondes
     overeenkomen met de stappen, anders het gemiddelde tempo bij rustige en lange lopen).
     Bij rustige en lange lopen kost een hoge gemiddelde hartslag (> 82% van max) punten. */
  function flatSteps(steps) {
    var out = [];
    (steps || []).forEach(function (s) { if (s.kind === 'repeat') { for (var i = 0; i < s.times; i++) out = out.concat(flatSteps(s.steps)); } else out.push(s); });
    return out;
  }
  function analyzeWorkout(w, maxHr) {
    var a = w.actual; if (!a || !(a.km > 0)) return null;
    var notes = [], easyType = w.type === 'easy' || w.type === 'long';
    var r = w.km > 0 ? a.km / w.km : 1, vol;
    if (r >= 0.9 && r <= 1.1) vol = 100; else if (r < 0.9) vol = clamp(100 - (0.9 - r) * 200, 0, 100); else vol = clamp(100 - (r - 1.1) * 100, 40, 100);
    if (r < 0.9) notes.push('Je liep ' + fmtKm(a.km) + ' van ' + fmtKm(w.km) + ' km (' + Math.round(r * 100) + '%).');
    else if (r > 1.15) notes.push('Je liep ' + fmtKm(a.km) + ' km, ' + Math.round((r - 1) * 100) + '% meer dan gepland. Meer is niet beter: houd je aan het plan om blessures te voorkomen.');
    else notes.push('Afstand klopt: ' + fmtKm(a.km) + ' van ' + fmtKm(w.km) + ' km.');
    var pace = null, plan = flatSteps(w.steps), laps = a.laps || [];
    if (laps.length && laps.length === plan.length && plan.length > 1) {
      var wsum = 0, ssum = 0, work = [], rec = [];
      laps.forEach(function (l, i) {
        var st = plan[i], p = l.d > 0 ? l.t / (l.d / 1000) : null; if (!p || !isFinite(st.lo)) return;
        var lo = Math.min(st.lo, st.hi) - 3, hi = Math.max(st.lo, st.hi) + 3, dev = p < lo ? lo - p : p > hi ? p - hi : 0;
        var sc = clamp(100 - dev * 4, 0, 100), wt = l.t * (st.kind === 'work' ? 2 : 1);
        wsum += wt; ssum += sc * wt;
        var o = { p: p, dev: p < lo ? -(lo - p) : p > hi ? p - hi : 0, st: st };
        if (st.kind === 'work') work.push(o); else if (st.kind === 'recover') rec.push(o);
      });
      if (wsum) pace = ssum / wsum;
      if (work.length) {
        var inT = work.filter(function (o) { return o.dev === 0; }).length, avgDev = work.reduce(function (t, o) { return t + o.dev; }, 0) / work.length;
        notes.push('Tempo-stukken: ' + inT + ' van ' + work.length + ' binnen het doel' + (Math.abs(avgDev) >= 2 ? ', gemiddeld ' + Math.round(Math.abs(avgDev)) + ' sec/km ' + (avgDev < 0 ? 'te snel' : 'te langzaam') : '') + '.');
        if (work.length >= 3) {
          var first = work[0].p, last = work[work.length - 1].p;
          if (last - first > 8) notes.push('Je laatste blok was ' + Math.round(last - first) + ' sec/km langzamer dan je eerste: begin rustiger, dan hou je het vol.');
          else if (avgDev < -5) notes.push('Je liep de blokken sneller dan nodig. Dat voelt goed, maar het doel is de prikkel op dit tempo; sneller kost extra herstel.');
        }
      }
      if (rec.length) {
        var fast = rec.filter(function (o) { return o.dev < 0; }).length;
        if (fast > rec.length / 2) notes.push('Je herstel tussen de blokken was te snel. Rustiger herstellen maakt de volgende blokken beter.');
      }
    } else if (easyType && a.pace && plan.length) {
      var calm = plan.filter(function (s) { return s.kind === 'easy' || s.kind === 'warmup' || s.kind === 'cooldown'; }); if (!calm.length) calm = plan;
      var lo2 = Math.min.apply(null, calm.map(function (s) { return Math.min(s.lo, s.hi); })), hi2 = Math.max.apply(null, calm.map(function (s) { return Math.max(s.lo, s.hi); }));
      if (calm.length < plan.length) lo2 -= 5; // versnellingen trekken het gemiddelde iets omlaag
      if (a.pace < lo2 - 5) { pace = clamp(100 - (lo2 - a.pace) * 3, 20, 100); notes.push('Gemiddeld ' + fmtPace(a.pace) + '/km: ' + Math.round(lo2 - a.pace) + ' sec/km sneller dan rustig (' + fmtPace(lo2) + '–' + fmtPace(hi2) + '). Rustig moet echt rustig zijn, anders herstel je niet voor de zware trainingen.'); }
      else if (a.pace > hi2 + 15) { pace = clamp(100 - (a.pace - hi2 - 15) * 2, 50, 100); notes.push('Gemiddeld ' + fmtPace(a.pace) + '/km, wat langzamer dan rustig. Geen probleem bij vermoeidheid of heuvels.'); }
      else { pace = 100; notes.push('Tempo goed rustig: gemiddeld ' + fmtPace(a.pace) + '/km.'); }
    } else if (!easyType) {
      notes.push('Geen analyse per stap: de rondes vallen niet samen met de stappen. Start de training op je horloge als workout, dan beoordeel ik elk blok.');
    }
    var hrPen = 0;
    if (easyType && a.hr && maxHr) {
      var f = a.hr / maxHr;
      if (f > 0.82) { hrPen = Math.min(15, Math.round((f - 0.82) * 150)); notes.push('Gemiddelde hartslag ' + a.hr + ' (' + Math.round(f * 100) + '% van je max) is hoog voor een rustige loop.'); }
    }
    var score = pace === null ? vol : vol * 0.35 + pace * 0.65;
    if (vol < 70) score = Math.min(score, vol + 25); // flink korter dan gepland is nooit 'goed'
    score = Math.round(clamp(score - hrPen, 0, 100));
    var label = score >= 90 ? 'Uitstekend' : score >= 75 ? 'Goed' : score >= 60 ? 'Redelijk' : 'Afwijkend van plan';
    if (pace === null) label += ' (alleen afstand)';
    return { score: score, label: label, notes: notes, perStep: pace !== null && laps.length === plan.length };
  }

  /* ---------- plan koppelen aan echte activiteiten ---------- */
  function annotate(plan, acts, todayStr) {
    var byDay = {};
    acts.forEach(function (a) { if (!isRun(a)) return; var k = actYmd(a); (byDay[k] = byDay[k] || []).push(a); });
    var today = parseYmd(todayStr);
    var weeks = plan.weeks.map(function (wk) {
      var doneKm = 0, mon = parseYmd(wk.start), actualKm = 0;
      var created = plan.created ? parseYmd(plan.created) : null;
      for (var i = 0; i < 7; i++) { var dayI = addDays(mon, i); if (created && dayI < created) continue; (byDay[ymd(dayI)] || []).forEach(function (a) { actualKm += a.dist / 1000; }); }
      var ws = wk.workouts.map(function (w) {
        var list = byDay[w.date] || [], km = list.reduce(function (t, a) { return t + a.dist / 1000; }, 0);
        var dur = list.reduce(function (t, a) { return t + a.dur; }, 0);
        var hrs = list.filter(function (a) { return a.avgHr > 0; });
        var st;
        var d = parseYmd(w.date), diff = dayDiff(today, d);
        if (list.length && km >= w.km * 0.6) st = 'done'; else if (list.length) st = 'partial';
        else if (diff < 0) st = 'missed'; else if (diff === 0) st = 'today'; else st = 'upcoming';
        var out = {}; for (var key in w) out[key] = w[key];
        out.state = st;
        out.actual = list.length ? { km: km, dur: dur, pace: km > 0 ? dur / km : null, hr: hrs.length ? Math.round(hrs.reduce(function (t, a) { return t + a.avgHr; }, 0) / hrs.length) : 0, laps: (list.find(function (a) { return a.laps && a.laps.length; }) || {}).laps || null } : null;
        return out;
      });
      return Object.assign({}, wk, { workouts: ws, actualKm: actualKm });
    });
    return Object.assign({}, plan, { weeks: weeks });
  }
  function currentWeekIdx(plan, todayStr) {
    var t = parseYmd(todayStr), idx = 0;
    plan.weeks.forEach(function (w) { if (parseYmd(w.start) <= t) idx = w.idx; });
    return idx;
  }

  /* ---------- schema bijstellen op basis van wat je werkelijk deed ---------- */
  function adaptPlan(plan, acts, profile, todayStr) {
    var changes = [], today = parseYmd(todayStr);
    if (today > parseYmd(plan.raceDate)) return { plan: plan, changes: [], finished: true };
    var cur = currentWeekIdx(plan, todayStr);
    var lastRun = 0; acts.forEach(function (a) { if (isRun(a) && a.start > lastRun) lastRun = a.start; });
    if (!lastRun || dayDiff(new Date(lastRun * 1000), today) > 10) {
      return { plan: plan, changes: [], unchanged: true, stale: true };
    }
    var ann = annotate(plan, acts, todayStr);
    // 1. uitvoering van de afgelopen week(en)
    var ratios = [];
    for (var i = Math.max(0, cur - 2); i < cur; i++) {
      var w = ann.weeks[i];
      if (!w) continue;
      // gemiste trainingen die je achteraf oversloeg tellen hier wel mee: je liep ze niet, dus de opbouw moet rustiger
      var pk = w.plannedKm + pastSkippedKm(plan, w.start);
      if (pk >= 10) ratios.push({ r: w.actualKm / pk, a: w.actualKm, p: pk });
    }
    var scale = 1, r = null;
    if (ratios.length) {
      var lastR = ratios[ratios.length - 1].r;
      r = ratios.reduce(function (t, x) { return t + x.r; }, 0) / ratios.length;
      if (lastR < 0.8 && r < 0.85) {
        scale = clamp(0.5 + r * 0.5, 0.75, 1);
        changes.push('Je liep gemiddeld ' + Math.round(r * 100) + '% van het geplande volume. De volgende weken zijn ' + Math.round((1 - scale) * 100) + '% lichter, zodat de opbouw haalbaar blijft.');
      } else if (lastR > 1.2) {
        changes.push('Je liep vorige week ' + Math.round(lastR * 100) + '% van het plan. Ik verhoog niets extra: meer is niet automatisch beter. Houd je aan de rustige dagen.');
      }
    }
    // 2. belasting
    var lr = loadRatio(acts, profile, todayStr);
    if (lr.ratio && lr.ratio > 1.5 && scale === 1) {
      scale = 0.88; changes.push('Je belasting van de laatste 7 dagen is ' + lr.ratio.toFixed(1).replace('.', ',') + '× je 4-wekengemiddelde (blessurerisico). Deze week en de volgende zijn 12% lichter.');
    }
    // 3. fitheid
    var fit = estimateFitness(acts, profile, todayStr, 42), newV = plan.vdot;
    if (fit.vdot && Math.abs(fit.vdot - plan.vdot) >= 0.3) {
      newV = clamp(fit.vdot, plan.vdot - 1, plan.vdot + 1);
      newV = Math.round(newV * 10) / 10;
      changes.push('Je fitheid (VDOT) is ' + (newV > plan.vdot ? 'gestegen' : 'gedaald') + ' van ' + plan.vdot.toString().replace('.', ',') + ' naar ' + newV.toString().replace('.', ',') + '. Tempo\'s in het schema zijn aangepast.');
    }
    if (!changes.length) return { plan: plan, changes: [], unchanged: true };
    var spec = plan.spec;
    var fresh = buildPlan(spec, { vdot: newV }, todayStr, { startMon: plan.startMon, curIdx: cur, scale: scale, keepPast: true, log: plan.log });
    // voorbije weken en voorbije dagen van de huidige week blijven zoals ze waren
    fresh.weeks = fresh.weeks.map(function (wk, idx) {
      if (idx < cur) return plan.weeks[idx];
      if (idx === cur) {
        var keep = plan.weeks[idx].workouts.filter(function (w) { return parseYmd(w.date) < today && !movedOn(spec, w, todayStr); });
        var newer = wk.workouts.filter(function (w) { return parseYmd(w.date) >= today; });
        var all = keep.concat(newer);
        return Object.assign({}, wk, { workouts: all, plannedKm: Math.round(all.reduce(function (t, w) { return t + w.km; }, 0) * 10) / 10 });
      }
      return wk;
    });
    fresh.created = plan.created; fresh.warnings = plan.warnings; fresh.scale = scale;
    fresh.log = (plan.log || []).concat([{ date: todayStr, notes: changes }]);
    return { plan: fresh, changes: changes };
  }

  /* Andere loopdagen voor één week. Alleen die week wordt opnieuw opgebouwd; de rest van het schema blijft staan. */
  /* vaste loopdagen voor alle komende weken; aanpassingen per week en per training vanaf vandaag vervallen */
  function setBaseDays(plan, days, longDay, todayStr, keepVolume) {
    var spec = JSON.parse(JSON.stringify(plan.spec)), cur = currentWeekIdx(plan, todayStr);
    if (keepVolume && days.length > spec.days.length) {
      // wat er per week werkelijk gepland stond blijft het maximum; daarna niet boven de hoogste week
      var peak = Math.max.apply(null, plan.weeks.map(function (w) { return w.plannedKm || 0; }).concat([0]));
      if (peak > 0) spec.peakKm = spec.peakKm > 0 ? Math.min(spec.peakKm, peak) : peak;
      spec.volCaps = spec.volCaps || {};
      plan.weeks.forEach(function (w) { if (w.idx >= cur && w.plannedKm > 0) spec.volCaps[w.idx] = Math.min(spec.volCaps[w.idx] || 999, w.plannedKm); });
      spec.forceDays = true; // elke gekozen dag krijgt een loop; de andere loopjes worden korter
    }
    spec.days = days.slice().sort(function (a, b) { return a - b; });
    spec.longDay = spec.days.indexOf(longDay) >= 0 ? longDay : spec.days[spec.days.length - 1];
    if (spec.weekDays) Object.keys(spec.weekDays).forEach(function (k) { if (+k >= cur) delete spec.weekDays[k]; });
    ['edits', 'kmEdits'].forEach(function (key) { if (spec[key]) Object.keys(spec[key]).forEach(function (d) { if (d >= todayStr && !spec[key][d].past) delete spec[key][d]; }); });
    return rebuild(plan, spec, todayStr);
  }
  function setWeekDays(plan, idx, days, longDay, todayStr, keepVolume) {
    var spec = JSON.parse(JSON.stringify(plan.spec)), today = parseYmd(todayStr), cur = currentWeekIdx(plan, todayStr);
    if (keepVolume && plan.weeks[idx] && plan.weeks[idx].plannedKm > 0) { spec.volCaps = spec.volCaps || {}; spec.volCaps[idx] = Math.min(spec.volCaps[idx] || 999, plan.weeks[idx].plannedKm); }
    spec.weekDays = spec.weekDays || {};
    spec.weekDays[idx] = { days: days.slice().sort(function (a, b) { return a - b; }), longDay: longDay };
    // losse aanpassingen in deze week vervallen: de week wordt opnieuw ingedeeld
    var ws = plan.weeks[idx].start, we = ymd(addDays(parseYmd(ws), 6));
    if (spec.edits) Object.keys(spec.edits).forEach(function (k) { if (k >= ws && k <= we && !spec.edits[k].past) delete spec.edits[k]; });
    var fresh = buildPlan(spec, { vdot: plan.vdot }, todayStr, { startMon: plan.startMon, curIdx: cur, scale: plan.scale || 1, keepPast: true, log: plan.log });
    var old = plan.weeks[idx], nw = fresh.weeks[idx];
    var keep = idx === cur ? old.workouts.filter(function (w) { return parseYmd(w.date) < today; }) : [];
    var add = nw.workouts.filter(function (w) { return idx !== cur || parseYmd(w.date) >= today; });
    var all = keep.concat(add), out = Object.assign({}, plan, { spec: spec });
    out.weeks = plan.weeks.slice();
    out.weeks[idx] = Object.assign({}, nw, { workouts: all, plannedKm: Math.round(all.reduce(function (t, w) { return t + w.km; }, 0) * 10) / 10 });
    return out;
  }

  /* ---------- export: .ics ---------- */
  function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
  function fold(line) {
    var out = [], bytes = 0, cur = '';
    for (var ch of line) {
      var b = unescape(encodeURIComponent(ch)).length;
      if (bytes + b > 73) { out.push(cur); cur = ' '; bytes = 1; }
      cur += ch; bytes += b;
    }
    out.push(cur); return out.join('\r\n');
  }
  function exportIcs(plan, name) {
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NickelRun//NL', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + icsEscape(name || ('Trainingsschema ' + plan.goalLabel))];
    var stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    plan.weeks.forEach(function (wk) {
      wk.workouts.forEach(function (w) {
        var d = parseYmd(w.date), nxt = addDays(d, 1);
        var ds = w.date.replace(/-/g, ''), de = ymd(nxt).replace(/-/g, '');
        var pace = w.type === 'race' ? '' : '';
        L.push('BEGIN:VEVENT', 'UID:' + w.id + '-' + plan.raceDate + '@stokvisrunning', 'DTSTAMP:' + stamp,
          'DTSTART;VALUE=DATE:' + ds, 'DTEND;VALUE=DATE:' + de, 'TRANSP:TRANSPARENT',
          fold('SUMMARY:' + icsEscape(w.title + ' · ' + fmtKm(w.km) + ' km')),
          fold('DESCRIPTION:' + icsEscape(w.desc + pace)), 'END:VEVENT');
      });
    });
    L.push('END:VCALENDAR');
    return L.join('\r\n') + '\r\n';
  }

  /* ---------- export: Garmin-workout (.fit) ---------- */
  var CRC_T = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
  function crcByte(crc, byte) {
    var tmp = CRC_T[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ tmp ^ CRC_T[byte & 0xF];
    tmp = CRC_T[crc & 0xF]; crc = (crc >> 4) & 0x0FFF; crc = crc ^ tmp ^ CRC_T[(byte >> 4) & 0xF]; return crc;
  }
  function crc16(bytes) { if (CORE) return CORE.crc16(bytes); var c = 0; for (var i = 0; i < bytes.length; i++) c = crcByte(c, bytes[i]); return c; }

  function fitWorkout(w, plan) {
    var body = [];
    function u8(v) { body.push(v & 0xFF); }
    function u16(v) { body.push(v & 0xFF, (v >> 8) & 0xFF); }
    function u32(v) { v = v >>> 0; body.push(v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF); }
    function str(s, size) { s = String(s).replace(/[^\x20-\x7E]/g, '').slice(0, size - 1); for (var i = 0; i < size; i++) u8(i < s.length ? s.charCodeAt(i) : 0); }
    function def(local, gmn, fields) {
      u8(0x40 | local); u8(0); u8(0); u16(gmn); u8(fields.length);
      fields.forEach(function (f) { u8(f[0]); u8(f[1]); u8(f[2]); });
    }
    // flatten
    var flat = [];
    (function walk(steps) {
      steps.forEach(function (s) {
        if (s.kind === 'repeat') {
          var first = flat.length; walk(s.steps);
          flat.push({ repeat: true, from: first, times: s.times });
        } else flat.push(s);
      });
    })(w.steps);
    var created = Math.round(Date.now() / 1000) - 631065600;
    // file_id
    def(0, 0, [[0, 1, 0x00], [1, 2, 0x84], [2, 2, 0x84], [3, 4, 0x8C], [4, 4, 0x86]]);
    u8(0); u8(5); u16(255); u16(0); u32(1); u32(created);
    // workout
    var wname = (w.title + ' ' + w.date).slice(0, 15);
    def(1, 26, [[4, 1, 0x00], [6, 2, 0x84], [8, 16, 0x07]]);
    u8(1); u8(1); u16(flat.length); str(wname, 16);
    // workout_step
    def(2, 27, [[254, 2, 0x84], [0, 16, 0x07], [1, 1, 0x00], [2, 4, 0x86], [3, 1, 0x00], [4, 4, 0x86], [5, 4, 0x86], [6, 4, 0x86], [7, 1, 0x00]]);
    var intensity = { warmup: 2, cooldown: 3, recover: 4, work: 0, easy: 0 };
    var inRep = {};
    flat.forEach(function (s, i) { if (s.repeat) for (var k = s.from; k < i; k++) inRep[k] = true; });
    flat.forEach(function (s, i) {
      u8(0x02); u16(i);
      if (s.repeat) {
        str('', 16); u8(6); u32(s.from); u8(2); u32(s.times); u32(0); u32(0); u8(0);
      } else {
        var name = { warmup: 'Inlopen', cooldown: 'Uitlopen', recover: 'Herstel', easy: 'Rustig', work: 'Tempo' }[s.kind] || 'Stap';
        str(name, 16);
        if (s.dist) { u8(1); u32(Math.round(s.dist * 100)); } else { u8(0); u32(Math.round(s.dur * 1000)); }
        // snelheidsdoel: custom low = langzaamste, high = snelste (m/s * 1000)
        u8(0); u32(0); u32(Math.round(1000000 / s.hi)); u32(Math.round(1000000 / s.lo));
        u8(s.kind === 'work' && inRep[i] ? 5 : intensity[s.kind] || 0);
      }
    });
    var data = body;
    var hdr = [14, 0x20]; hdr.push(2132 & 0xFF, (2132 >> 8) & 0xFF);
    var n = data.length; hdr.push(n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF);
    hdr.push(0x2E, 0x46, 0x49, 0x54);
    var hc = crc16(hdr); hdr.push(hc & 0xFF, (hc >> 8) & 0xFF);
    var all = hdr.concat(data); var fc = crc16(all); all.push(fc & 0xFF, (fc >> 8) & 0xFF);
    return new Uint8Array(all);
  }
  function fitFileName(w) {
    return w.date.replace(/-/g, '') + '_' + w.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) + '.fit';
  }

  var api = {
    ymd: ymd, parseYmd: parseYmd, addDays: addDays, mondayOf: mondayOf, dayDiff: dayDiff, actYmd: actYmd,
    fmtKm: fmtKm, fmtPace: fmtPace, fmtTime: fmtTime, fmtDur: fmtDur, DOW: DOW,
    extendOpen: extendOpen, openHorizon: openHorizon, vdotFrom: vdotFrom, predictTime: predictTime, pacesFor: pacesFor, predictions: predictions,
    estimateFitness: estimateFitness, estimateMaxHr: estimateMaxHr, loadOf: loadOf, weeklySeries: weeklySeries,
    loadRatio: loadRatio, fitnessTrend: fitnessTrend, recentAvgKm: recentAvgKm, isDuplicate: isDuplicate,
    GOALS: GOALS, buildPlan: buildPlan, annotate: annotate, adaptPlan: adaptPlan, currentWeekIdx: currentWeekIdx,
    stepsKm: stepsKm, describe: describe, exportIcs: exportIcs, fitWorkout: fitWorkout, fitFileName: fitFileName, placeRoles: placeRoles, setWeekDays: setWeekDays,
    editWorkout: editWorkout, teamWeek: teamWeek, duoFit: duoFit, setDuo: setDuo, clearDuo: clearDuo, duoName: duoName, adviseMissed: adviseMissed, replaceWith: replaceWith, skipped: skipped, linkRun: linkRun, unlinkRun: unlinkRun, calmWeek: calmWeek, editKm: editKm, addExtra: addExtra, setBaseDays: setBaseDays, rebuild: rebuild, analyzeWorkout: analyzeWorkout, flatSteps: flatSteps, setPeriod: setPeriod, activePeriod: activePeriod, PERIOD: PERIOD,
    useCore: function (c) { CORE = c || null; }, hasCore: function () { return !!CORE; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);

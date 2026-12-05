/* StokvisRunning — voorbeeldprofiel (verzonnen loopster "Sanne") om de app te laten zien zonder eigen data */
(function (root) {
  'use strict';
  var E = root.LCEngine;
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function make(todayStr) {
    var r = rng(11), today = E.parseYmd(todayStr), acts = [];
    var planStart = E.addDays(E.mondayOf(today), -35);
    var vdotNow = 41; // ontwikkelt zich tijdens de demo

    function addRun(date, km, pace, hr, opts) {
      opts = opts || {};
      var start = Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 7 + Math.floor(r() * 2), Math.floor(r() * 50)).getTime() / 1000);
      var dist = Math.round(km * 1000), dur = Math.round(km * pace);
      var bests = {}, vd = opts.vdot;
      [1000, 3000, 5000, 10000, 21097].forEach(function (D) {
        if (D > dist) return;
        if (vd && (D === 3000 || D === 5000)) bests[D] = Math.round(E.predictTime(vd, D) * 1.025);
        else if (D === 1000) bests[D] = Math.round(pace * 0.97);
        else bests[D] = Math.round(D / 1000 * pace * 1.01);
      });
      var splits = []; for (var k = 0; k < Math.floor(km); k++) splits.push(Math.round(pace * (0.97 + r() * 0.06)));
      acts.push({
        id: 'a' + start, start: start, sport: 'run', sub: '', name: opts.name || '', dist: dist, dur: dur, elapsed: dur + 30,
        avgHr: hr, maxHr: hr + 14 + Math.round(r() * 6), asc: Math.round(km * 4), bests: bests, splits: splits, src: 'demo'
      });
    }
    // voorgeschiedenis: 5 weken rustig lopen, in de laatste week een flinke 5 km
    for (var w = -5; w < 0; w++) {
      var mon = E.addDays(planStart, w * 7);
      [1, 3, 6].forEach(function (d, i) {
        var km = i === 2 ? 7 + w + 5 + r() : 5 + r() * 1.5;
        addRun(E.addDays(mon, d), km, 355 + r() * 12, 146 + Math.round(r() * 4), i === 1 ? { vdot: 36 + (w + 5) * 0.9 } : {});
      });
    }
    var pre = acts.slice();
    var fit0 = E.estimateFitness(pre, {}, E.ymd(planStart));
    var raceDay = E.addDays(E.mondayOf(today), 8 * 7 + 6);
    var spec = { goal: '10k', raceDate: E.ymd(raceDay), days: [1, 3, 5, 6], longDay: 6, goalTime: null, startVol: Math.max(14, E.recentAvgKm(pre, E.ymd(planStart), 4)) };
    var plan = E.buildPlan(spec, fit0, E.ymd(planStart));
    // uitvoeren: de meeste trainingen gelopen, in week 3 flink wat gemist (om bijstellen te laten zien)
    plan.weeks.forEach(function (wk) {
      wk.workouts.forEach(function (wo) {
        var d = E.parseYmd(wo.date);
        if (d >= today) return;
        var skip = wk.idx === 2 ? (wo.dow !== 6 && wo.dow !== 3) : r() < 0.1;
        if (skip) return;
        var easy = (plan.paces.easySlow + plan.paces.easyFast) / 2;
        var q = wo.type === 'intervals' || wo.type === 'tempo' || wo.type === 'fartlek';
        vdotNow = 41 + wk.idx * 0.35;
        var km = wo.km * (0.93 + r() * 0.1);
        var pace = q ? easy * 0.93 : wo.type === 'long' ? easy * 1.03 : easy * (0.99 + r() * 0.05);
        addRun(d, km, pace, q ? 162 : wo.type === 'long' ? 150 : 145, q ? { vdot: vdotNow } : {});
      });
    });
    var profile = { name: 'Sanne (voorbeeld)', maxHr: 186, restHr: 52, race: null };
    var adapted = E.adaptPlan(plan, acts, profile, todayStr);
    return { profile: profile, plan: adapted.plan, acts: acts };
  }
  root.LCDemo = { make: make };
})(window);

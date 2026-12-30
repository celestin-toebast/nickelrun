/* Draaien met: node --test test/*.test.js   (geen installatie nodig) */
const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), B = require('../bike.js');
const g = {}; new Function('window', require('fs').readFileSync(__dirname + '/../extra.js', 'utf8'))(g); const X = g.LCExtra;
const T = '2026-12-29', DI = '2027-01-05', WO = '2027-01-06', DO = '2027-01-07';
const plan = (goal, raceDate, days) => E.buildPlan({ minKm: 3, goal: goal || '10k', raceDate: raceDate || '2027-03-14', days: days || [1, 3, 6], longDay: 6, startVol: 20, startLong: 8 }, { vdot: 40 }, T, {});
const week = (p, i) => p.weeks[i].workouts;
const op = (p, d) => p.weeks.flatMap(w => w.workouts).filter(w => w.date === d);
const uniek = p => { const d = p.weeks.flatMap(w => w.workouts.map(x => x.date)); assert.strictEqual(new Set(d).size, d.length, 'twee trainingen op één dag'); };

test('rustig of korter maken na verplaatsen laat de training op de nieuwe dag', () => {
  let p = E.editWorkout(plan(), DI, 'move', WO, T);
  p = E.editWorkout(p, DI, 'easy', null, T); assert.strictEqual(op(p, WO).length, 1); assert.strictEqual(op(p, DI).length, 0);
  p = E.editWorkout(p, DI, 'short', null, T); assert.match(op(p, WO)[0].title, /aangepast.*korter/);
});
test('omgewisselde trainingen terugzetten geeft nooit twee op één dag', () => {
  const p0 = plan(), p = E.editWorkout(p0, DI, 'move', DO, T); uniek(p);
  const q = E.editWorkout(p, DI, null, null, T); uniek(q);
  assert.deepStrictEqual(week(q, 1).map(w => w.date + w.title), week(p0, 1).map(w => w.date + w.title));
});
test('overslaan en terugzetten', () => {
  let p = E.editWorkout(plan(), DI, 'move', WO, T); p = E.editWorkout(p, DI, 'skip', null, T);
  assert.deepStrictEqual(E.skipped(p, T), [{ orig: DI, date: WO }]);
  p = E.editWorkout(p, DI, 'unskip', null, T); assert.strictEqual(op(p, WO).length, 1); assert.strictEqual(E.skipped(p, T).length, 0);
  p = E.editWorkout(p, DI, 'skip', null, T); p = E.editWorkout(p, DO, 'move', WO, T);
  assert.throws(() => E.editWorkout(p, DI, 'unskip', null, T), /andere training/);
});
test('extra loop ruilt mee en verdwijnt niet', () => {
  let p = E.addExtra(plan(), WO, 5, T); p = E.editWorkout(p, DI, 'move', WO, T);
  uniek(p); assert.ok(op(p, DI)[0].extra); assert.ok(!op(p, WO)[0].extra);
});
test('ingehaalde training blijft staan bij Origineel terug', () => {
  const nu = WO; let p = E.editWorkout(plan(), DI, 'move', '2027-01-08', nu);
  p = E.editWorkout(p, DI, 'easy', null, nu); p = E.editWorkout(p, DI, null, null, nu);
  assert.strictEqual(op(p, '2027-01-08').length, 1); assert.strictEqual(op(p, DI).length, 0);
});
test('loop op een andere dag koppelen, blijft na bijstellen, en weer los', () => {
  const nu = '2027-01-08', run = (d, km) => ({ id: d, start: new Date(d + 'T09:00:00') / 1000, sport: 'run', dist: km * 1000, dur: km * 380, avgHr: 140, bests: {} });
  const p0 = plan(), acts = [run(WO, 7)];
  let p = E.linkRun(p0, DI, WO, nu); uniek(p);
  assert.strictEqual(E.annotate(p, acts, nu).weeks[1].workouts[0].state, 'done');
  p = E.rebuild(p, p.spec, nu); assert.strictEqual(op(p, WO).length, 1); assert.strictEqual(op(p, DI).length, 0);
  p = E.unlinkRun(p, DI, nu); assert.strictEqual(op(p, DI).length, 1); assert.strictEqual(op(p, WO).length, 0); assert.ok(!p.spec.edits[DI]);
  assert.throws(() => E.linkRun(p0, DI, '2027-01-02', nu), /dezelfde week/);
});
test('willekeurig schuiven, overslaan en terugzetten: nooit dubbel, nooit iets kwijt', () => {
  let s = 7; const r = n => (s = (s * 16807) % 2147483647) % n;
  const days = [4, 5, 6, 7, 8, 9, 10].map(d => '2027-01-' + String(d).padStart(2, '0'));
  for (let k = 0; k < 60; k++) {
    let p = plan(null, null, [0, 2, 4, 6]); const n = week(p, 1).length;
    for (let i = 0; i < 12; i++) {
      const o = week(p, 1)[r(week(p, 1).length)]; if (!o) break;
      try { p = E.editWorkout(p, o.orig || o.date, ['move', 'easy', 'short', 'skip', null][r(5)], days[r(7)], T); } catch (e) { /* mag weigeren */ }
      E.skipped(p, T).forEach(x => { try { if (r(2)) p = E.editWorkout(p, x.orig, 'unskip', null, T); } catch (e) { /* bezet */ } });
      uniek(p); assert.strictEqual(week(p, 1).length + E.skipped(p, T).length, n);
    }
  }
});
test('het schema zelf geeft geen rood alarm na een herstelweek', () => {
  ['5k', '10k', 'half'].forEach(g0 => { const p = plan(g0, '2027-04-25'); p.weeks.forEach((w, i) => { if (i < 3) return;
    const r = X.loadAlert(p.weeks.slice(0, i).map(x => ({ km: x.plannedKm })).concat([{ km: 0 }]), w.plannedKm, {}, T); assert.ok(r.level < 2, g0 + ' week ' + (i + 1)); }); });
});
test('echte sprong in kilometers geeft nog wel alarm', () => {
  assert.strictEqual(X.loadAlert([{ km: 20 }, { km: 20 }, { km: 20 }, { km: 30 }], 0, {}, T).level, 2);
});
test('rustige periode geldt alleen voor de weken waarin hij valt', () => {
  const p = E.setPeriod(plan(), { mode: 'rustig', from: T, to: '2027-01-03' }, T);
  assert.ok(E.calmWeek(p, '2026-12-28')); assert.ok(!E.calmWeek(p, '2027-01-04'));
});
test('fietsweek: rit telt en blijft op de gekozen dag', () => {
  assert.strictEqual(B.week({ days: [2], mins: 60, from: T, edits: {} }, '2027-01-04', [], false)[0].date, WO);
});
test('gemiste training overslaan: uit het weektotaal, blijft weg na wijzigen, en precies terug te zetten', () => {
  const p0 = plan(), nu = DO, km = op(p0, DI)[0].km; let p = E.editWorkout(p0, DI, 'skip', null, nu);
  assert.strictEqual(op(p, DI).length, 0); assert.ok(Math.abs(p0.weeks[1].plannedKm - km - p.weeks[1].plannedKm) < 0.06);
  p = E.editWorkout(p, DO, 'move', '2027-01-08', nu); p = E.rebuild(p, p.spec, nu); assert.strictEqual(op(p, DI).length, 0);
  assert.deepStrictEqual(E.skipped(p, nu), [{ orig: DI, date: DI }]); assert.strictEqual(E.skipped(p, '2027-01-11').length, 0);
  p = E.editWorkout(p, DI, 'unskip', null, nu); assert.deepStrictEqual(op(p, DI), op(p0, DI)); assert.strictEqual(p.weeks[1].plannedKm, p0.weeks[1].plannedKm); assert.ok(!p.spec.edits[DI]);
  p = E.editWorkout(p, DI, 'move', '2027-01-09', nu); assert.strictEqual(op(p, '2027-01-09').length, 1); assert.strictEqual(op(p, DI).length, 0);
});
test('verplaatste training die je daarna mist, kun je ook overslaan', () => {
  let p = E.editWorkout(plan(), DI, 'move', WO, T); const w = op(p, WO)[0]; p = E.editWorkout(p, DI, 'skip', null, DO); assert.strictEqual(op(p, WO).length, 0);
  p = E.editWorkout(p, DI, 'unskip', null, DO); assert.deepStrictEqual(op(p, WO)[0], w); assert.strictEqual(p.spec.edits[DI].to, WO);
});
test('achteraf overslaan verbergt niet dat je minder liep: het schema wordt net zo goed lichter', () => {
  const run = d => ({ id: d, start: new Date(d + 'T09:00:00') / 1000, sport: 'run', dist: 6500, dur: 2500, avgHr: 140, bests: {} });
  const acts = [run('2026-12-29'), run('2026-12-31'), run(DO)], p0 = plan(), nu = '2027-01-10', ma = '2027-01-12';
  let p = E.editWorkout(p0, DI, 'skip', null, nu); p = E.editWorkout(p, p.weeks[1].workouts.slice(-1)[0].date, 'move', nu, nu);
  const a = E.adaptPlan(p0, acts, {}, ma), b = E.adaptPlan(p, acts, {}, ma); assert.ok(/volume/.test(a.changes.join())); assert.deepStrictEqual(b.changes, a.changes);
});
const voorstel = (p, nu, o, acts) => E.adviseMissed(E.annotate(p, acts || [], nu), nu, o);
const loop = d => ({ id: d, start: new Date(d + 'T09:00:00') / 1000, sport: 'run', dist: 12000, dur: 4500, avgHr: 140, bests: {} });
const zetType = (p, d, type) => { p = JSON.parse(JSON.stringify(p)); op(p, d)[0].type = type; return p; };
test('voorstel bij gemist: vrije dag zonder zware buur, anders ruilen of overslaan', () => {
  // di zwaar gemist, do rustig, zo lang. Op wo: vrijdag ligt niet naast iets zwaars, woensdag ook niet
  let p = zetType(zetType(plan(), DI, 'intervals'), DO, 'easy');
  assert.deepStrictEqual([voorstel(p, WO)[DI].act, voorstel(p, WO)[DI].to], ['move', WO]);
  assert.strictEqual(voorstel(p, WO, { late: true })[DI].to, '2027-01-08');
  // do ook zwaar: wo en vr vallen af, za ligt naast de lange loop, en er is geen rustige loop om te ruilen
  assert.strictEqual(voorstel(zetType(p, DO, 'tempo'), WO)[DI].act, 'skip');
  assert.strictEqual(voorstel(p, WO, { risk: true })[DI].act, 'skip');
});
test('voorstel ruilen: rustige loop vervalt, gemiste training komt op die dag', () => {
  // ma, wo, vr, zo: elke vrije dag zou drie op rij geven
  let p = plan(null, null, [0, 2, 4, 6]); ['2027-01-04', WO, '2027-01-08'].forEach((d, i) => { p = zetType(p, d, i ? 'easy' : 'tempo'); });
  const v = voorstel(p, WO, { ran: { [DI]: 1 } })['2027-01-04']; assert.deepStrictEqual([v.act, v.to, v.drop], ['instead', WO, WO]);
  const q = E.replaceWith(p, '2027-01-04', v.drop, v.to, WO); uniek(q); assert.strictEqual(week(q, 1).length, 3); assert.strictEqual(op(q, WO)[0].orig, '2027-01-04');
  assert.deepStrictEqual(E.skipped(q, WO).map(x => x.orig), [WO]);
});
test('na één ingehaalde training stelt hij voor de volgende over te slaan', () => {
  let p = plan(null, null, [0, 1, 3, 6]); const v = voorstel(p, WO), k = Object.keys(v); assert.strictEqual(k.length, 2);
  p = E.editWorkout(p, k[0], 'move', '2027-01-08', WO); assert.strictEqual(voorstel(p, WO)[k[1]].act, 'skip');
});
test('voorstel is altijd uitvoerbaar en veilig, op elke dag van elke week', () => {
  let n = { move: 0, instead: 0, skip: 0 };
  [[1, 3, 6], [0, 2, 4, 6], [1, 2, 3, 5, 6], [5, 6]].forEach(days => ['5k', '10k', 'half'].forEach(g0 => { const p = plan(g0, '2027-04-25', days); p.weeks.forEach((w, wi) => { if (!wi) return; for (let i = 1; i < 7; i++) {
    const nu = E.ymd(E.addDays(E.parseYmd(w.start), i)), acts = p.weeks.slice(0, wi).flatMap(x => x.workouts.map(y => loop(y.date))), a = voorstel(p, nu, {}, acts), ks = Object.keys(a);
    assert.strictEqual(ks.length, w.workouts.filter(x => x.date < nu && x.type !== 'race').length); assert.ok(ks.filter(k => a[k].act !== 'skip').length <= 1);
    ks.forEach(k => { const v = a[k]; n[v.act]++; const q = v.act === 'instead' ? E.replaceWith(p, k, v.drop, v.to, nu) : E.editWorkout(p, k, v.act, v.to, nu); uniek(q);
      if (v.act === 'skip') return; const me = op(q, v.to)[0]; assert.ok(me && v.to >= nu && v.to <= E.ymd(E.addDays(E.parseYmd(w.start), 6)));
      if (me.type !== 'easy') [-1, 1].forEach(s => op(q, E.ymd(E.addDays(E.parseYmd(v.to), s))).forEach(b => assert.ok(b.type === 'easy' || b.date < nu, k + ' ' + v.to + ' ' + b.type))); });
  } }); }));
  assert.ok(n.move && n.skip, JSON.stringify(n));
});
test('gemiste training verdwijnt niet stil als je loopdagen intussen zijn gewijzigd', () => {
  const p = E.setWeekDays(plan(), 1, [2, 4, 6], 6, WO); assert.strictEqual(op(p, DI).length, 1);
  assert.throws(() => E.editWorkout(p, DI, 'move', '2027-01-07', WO), /past niet meer/); assert.strictEqual(op(E.editWorkout(p, DI, 'skip', null, WO), DI).length, 0);
});
const DUO = { km: 4, lo: 420, hi: 470, who: 'Nikki' };
test('samen lopen: eigen loop, verschoven loop of extra loop, nooit een zware training', () => {
  const p = zetType(zetType(plan(), DI, 'easy'), DO, 'intervals');
  assert.strictEqual(E.duoFit(p, DI, T).how, 'own'); assert.match(E.duoFit(p, DO, T).no, /zware training/); assert.ok(E.duoFit(p, '2026-12-01', T).no);
  assert.deepStrictEqual([E.duoFit(p, WO, T).how, E.duoFit(p, WO, T).orig], ['move', DI]);
  assert.strictEqual(E.duoFit(p, '2027-01-08', '2027-01-08').how, 'extra'); assert.match(E.duoFit(p, DI, DI, { [DI]: 1 }).no, /al gelopen/);
});
test('samen lopen: stuk samen op rustig tempo, rest alleen, en netjes terug', () => {
  const p0 = plan(), zo = week(p0, 1)[2], p = E.setDuo(p0, zo.date, DUO, T), w = op(p, zo.date)[0]; uniek(p);
  assert.deepStrictEqual([w.duo.km, w.steps[0].dist, w.steps[0].lo, w.steps.length], [4, 4000, 420, 2]); assert.ok(Math.abs(w.km - zo.km) < 0.06); assert.match(w.title, /Nikki/);
  assert.deepStrictEqual(week(E.clearDuo(p, zo.date, T), 1), week(p0, 1));
  const x = E.setDuo(p0, '2027-01-08', DUO, '2027-01-08'); assert.strictEqual(op(x, '2027-01-08')[0].km, 4); assert.strictEqual(op(E.clearDuo(x, '2027-01-08', '2027-01-08'), '2027-01-08').length, 0);
  assert.ok(!op(E.editWorkout(p, zo.date, 'move', '2027-01-09', T), '2027-01-09')[0].duo);
});
test('samen lopen past op elke dag of zegt waarom niet, en wordt nooit langer dan je eigen loop', () => {
  ['5k', '10k', 'half', 'fit'].forEach(g0 => { const p = plan(g0, '2027-04-25', [0, 2, 4, 6]); for (let i = 0; i < 110; i++) { const d = E.ymd(E.addDays(E.parseYmd(T), i)), nu = E.ymd(E.addDays(E.parseYmd(d), -(i % 5))) < T ? T : E.ymd(E.addDays(E.parseYmd(d), -(i % 5))), f = E.duoFit(p, d, nu);
    if (f.no) { assert.throws(() => E.setDuo(p, d, DUO, nu)); continue; }
    const q = E.setDuo(p, d, Object.assign({}, DUO, { km: 30 }), nu), w = op(q, d)[0]; uniek(q); assert.ok(w && w.duo && w.duo.km <= f.km + 0.06, d); assert.strictEqual(q.weeks.flatMap(x => x.workouts).filter(x => x.type === 'race').length, p.weeks.flatMap(x => x.workouts).filter(x => x.type === 'race').length); } });
});
test('samen een weekdoel: ieder telt tot zijn eigen plan, 90% is genoeg', () => {
  const tw = E.teamWeek; assert.strictEqual(tw({ km: 5, pk: 20 }, null), null); assert.strictEqual(tw({ km: 5, pk: 20 }, { km: 3, pk: 0 }), null);
  const half = tw({ km: 45, pk: 20 }, { km: 0, pk: 20 }); assert.deepStrictEqual([half.goal, half.km, half.done], [36, 20, false]);
  assert.strictEqual(tw({ km: 18, pk: 20 }, { km: 18, pk: 20 }).done, true); assert.strictEqual(tw({ km: 17.9, pk: 20 }, { km: 18, pk: 20 }).pct, 99);
});

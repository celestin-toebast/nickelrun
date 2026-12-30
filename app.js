/* NickelRun — de app: opslag, importeren, schermen en acties */
(function () {
  'use strict';
  var E = window.LCEngine, F = window.LCFit, C = window.LCCharts, esc = C.esc;
  var $ = function (s) { return document.querySelector(s); };
  var DOW_LONG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
  var TYPE_LABEL = { easy: 'Rustig', long: 'Lange duurloop', fartlek: 'Fartlek', tempo: 'Tempo', intervals: 'Intervallen', race: 'Wedstrijd' };
  var KIND_LABEL = { build: 'Opbouw', recovery: 'Herstelweek', taper: 'Afbouw', race: 'Wedstrijdweek' };
  var PHASE_LABEL = { base: 'basisfase', build: 'opbouwfase', peak: 'piekfase', taper: 'afbouw' };
  var STATE_LABEL = { done: '✓ Gedaan', partial: '◐ Deels gedaan', missed: '✕ Gemist', today: '● Vandaag', upcoming: '○ Gepland' };

  var S = {
    tab: 'overzicht', demo: false, stash: null, busy: '', importLog: null, notes: [], confirm: '',
    profile: { name: '', maxHr: null, restHr: null, race: null }, plan: null, acts: [],
    form: { goal: '10k', date: '', goalTime: '', days: [1, 3, 6], longDay: 6, startVol: '' },
    exportScope: '14'
  };

  /* ---------- hulpjes ---------- */
  function today() { return E.ymd(new Date()); }
  function fmtD(s, o) { return E.parseYmd(s).toLocaleDateString('nl-NL', o || { weekday: 'short', day: 'numeric', month: 'short' }); }
  function kmS(v) { return (Math.round(v * 10) / 10).toString().replace('.', ','); }
  function monthKey(a) { return E.actYmd(a).slice(0, 7); }
  function withTimeout(p, ms) { return Promise.race([p, new Promise(function (res) { setTimeout(function () { res(null); }, ms); })]); }
  function use(name) { return (window.claude && window.claude.use) ? window.claude.use(name) : Promise.resolve(null); }
  function clean(o) { return JSON.parse(JSON.stringify(o)); }
  function parseTime(s) {
    s = String(s || '').trim(); if (!s) return null;
    var p = s.split(':').map(Number); if (p.some(function (x) { return !isFinite(x); })) return null;
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2]; if (p.length === 2) return p[0] * 60 + p[1]; return null;
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.style.display = 'block';
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.style.display = 'none'; }, 5200);
  }

  /* ---------- opslag ---------- */
  var Store = { kind: 'local', db: null, uid: null };
  var LS_KEY = 'loopcoach:v1';
  function col() { return Store.db.collection('data/users/' + Store.uid); }
  Store.init = async function () {
    try {
      var user = await withTimeout(use('user'), 6000), db = await withTimeout(use('db'), 6000);
      if (user && db) {
        var id = await user.id();
        var can = typeof user.can === 'function' ? await user.can('data.write') : null;
        if (id && can !== false) { Store.db = db; Store.uid = id; Store.kind = 'cloud'; return; }
      }
    } catch (e) { /* valt terug op lokaal */ }
    Store.kind = 'local';
  };
  async function loadData() {
    var data = { profile: null, plan: null, acts: [] };
    try {
      if (Store.kind === 'cloud') {
        var snap = await withTimeout(col().get(), 10000);
        if (!snap) throw new Error('timeout');
        snap.docs.forEach(function (d) {
          var v = d.data() || {};
          if (d.id === 'profile') data.profile = v;
          else if (d.id === 'plan') data.plan = v.plan || null;
          else if (/^acts_/.test(d.id)) data.acts = data.acts.concat(v.acts || []);
        });
      } else {
        var raw = null; try { raw = localStorage.getItem(LS_KEY); } catch (e) { /* geen opslag */ }
        if (raw) { var j = JSON.parse(raw); data = { profile: j.profile, plan: j.plan, acts: j.acts || [] }; }
      }
    } catch (e) { toast('Opgeslagen gegevens konden niet worden geladen; je begint met een lege app.'); }
    if (data.profile) S.profile = Object.assign(S.profile, data.profile);
    S.best = (S.profile.mascot && S.profile.mascot.best) || 0; // langste reeks volle weken zoals hij is opgeslagen
    S.plan = data.plan; S.acts = data.acts.sort(function (a, b) { return a.start - b.start; });
  }
  function localSave() { if (window.NRCloud && window.NRCloud.state.reloading) return; try { localStorage.setItem(LS_KEY, JSON.stringify({ profile: S.profile, plan: S.plan, acts: S.acts })); if (window.NRCloud) window.NRCloud.touch(); } catch (e) { toast('Opslaan in deze browser lukt niet (opslag vol of geblokkeerd).'); } }
  async function persist(what) {
    what = what || {}; if (S.demo) return;
    if (what.plan) setTimeout(function () { calSync(false); icuSync(false); }, 50);
    try {
      if (Store.kind === 'cloud') {
        var c = col();
        if (what.profile) await c.doc('profile').set(clean(S.profile));
        if (what.plan) { if (S.plan) await c.doc('plan').set(clean({ plan: S.plan })); else await c.doc('plan').delete(); }
        var months = what.months || [];
        for (var i = 0; i < months.length; i++) {
          var list = S.acts.filter(function (a) { return monthKey(a) === months[i]; });
          if (list.length) await c.doc('acts_' + months[i]).set(clean({ acts: list })); else await c.doc('acts_' + months[i]).delete();
        }
      } else localSave();
    } catch (e) {
      if (Store.kind === 'cloud') {
        Store.kind = 'local'; localSave(); renderChrome();
        toast('Opslaan in je account lukte niet; de gegevens staan nu alleen in deze browser.');
      }
    }
  }
  /* geeft false als het account niet gewist kon worden; dan blijft alles staan (anders komt het bij de volgende keer openen gewoon terug) */
  async function wipeAll() {
    if (window.NRCloud && window.NRCloud.state.on && !(await window.NRCloud.wipe())) return false;
    var months = Array.from(new Set(S.acts.map(monthKey)));
    S.acts = []; S.plan = null; S.profile = { name: '', maxHr: null, restHr: null, race: null };
    if (Store.kind === 'cloud') {
      try { var c = col(); await c.doc('profile').delete(); await c.doc('plan').delete(); for (var i = 0; i < months.length; i++) await c.doc('acts_' + months[i]).delete(); } catch (e) { toast('Niet alles kon worden gewist.'); }
    } else { try { localStorage.removeItem(LS_KEY); } catch (e) { /* niets */ } }
    return true;
  }

  /* ---------- importeren ---------- */
  async function importFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []); if (!files.length) return;
    var found = [], errors = [], ignored = 0, seen = 0, restored = null;
    S.busy = 'Bestanden lezen…'; render();
    async function handle(name, getBuf, getText, depth) {
      var low = name.toLowerCase(), short = name.split('/').pop();
      try {
        if (/\.fit$/.test(low)) found = found.concat(F.parseFit(new Uint8Array(await getBuf())));
        else if (/\.tcx$/.test(low)) found = found.concat(F.parseTcx(await getText()));
        else if (/\.gpx$/.test(low)) found = found.concat(F.parseGpx(await getText()));
        else if (/\.csv$/.test(low)) found = found.concat(F.parseCsv(await getText()));
        else if (/\.json$/.test(low) && depth === 0) {
          var j = JSON.parse(await getText());
          if (j && j.app === 'nickelrun' && j.data) { // volledige back-up van dit toestel: eerst vragen, dan terugzetten
            var kern = JSON.parse(j.data['loopcoach:v1'] || 'null'); if (!kern || !kern.profile) throw new Error('geen NickelRun-back-up');
            S.restore = j; S.confirm = 'restore'; S.tab = 'instellingen'; return;
          }
          if (!j || (!j.acts && !j.plan && !j.profile)) throw new Error('geen NickelRun-back-up');
          restored = { profile: j.profile || null, plan: j.plan || null };
          found = found.concat((j.acts || []).filter(function (x) { return x && x.start && x.dist; }));
        }
        else if (/\.zip$/.test(low) && depth < 3) {
          if (!window.JSZip) throw new Error('zip-lezer niet geladen');
          var z = await window.JSZip.loadAsync(await getBuf());
          var entries = Object.keys(z.files).map(function (k) { return z.files[k]; }).filter(function (e) { return !e.dir && /\.(fit|tcx|gpx|csv|zip)$/i.test(e.name); });
          for (var i = 0; i < entries.length; i++) {
            (function (en) { handle.last = en; })(entries[i]);
            await handle(entries[i].name, function () { return handle.last.async('arraybuffer'); }, function () { return handle.last.async('string'); }, depth + 1);
            if (i % 25 === 0) { S.busy = 'Bestanden lezen… (' + (++seen) + ')'; $('#view').querySelector('.busy') && ($('#view').querySelector('.busy').textContent = S.busy); await new Promise(function (r) { setTimeout(r, 0); }); }
          }
        } else ignored++;
      } catch (e) {
        if (/geen activiteit|Geen geldig FIT/i.test(e.message) && depth > 0) ignored++;
        else errors.push(short + ': ' + e.message);
      }
    }
    for (var k = 0; k < files.length; k++) {
      var f = files[k];
      await handle(f.name, function () { return f.arrayBuffer(); }, function () { return f.text(); }, 0);
    }
    if (restored) {
      if (restored.profile) S.profile = Object.assign(S.profile, restored.profile);
      if (restored.plan) { S.plan = restored.plan; S.notes = []; }
      await persist({ profile: true, plan: true });
    }
    var runs = found.filter(function (a) { return a.sport === 'run'; }), other = found.length - runs.length;
    bkAdd(found.filter(function (a) { return a.sport === 'bike'; }).map(function (a) { return { id: 'f' + a.start, start: a.start, dur: a.dur, dist: a.dist || 0, hr: a.avgHr || 0, v: false, n: a.name || '' }; }));
    var res = mergeActs(runs);
    S.importLog = { files: files.length, added: res.added, dups: res.dups, upgraded: res.upgraded, other: other, ignored: ignored, errors: errors.slice(0, 8), moreErrors: Math.max(0, errors.length - 8) };
    S.busy = ''; if (!restored) S.notes = [];
    await persist({ months: res.months });
    if (restored) toast('Back-up teruggezet' + (restored.plan ? ' met je schema' : '') + '.');
    setTimeout(nkCelebrate, 400);
    if (S.plan && res.added + res.upgraded > 0) {
      var r = E.adaptPlan(S.plan, S.acts, S.profile, today());
      if (r.changes.length) { S.plan = r.plan; S.notes = r.changes; await persist({ plan: true }); }
    }
    render();
  }
  function mergeActs(list) {
    var added = 0, dups = 0, upgraded = 0, touched = {};
    list.forEach(function (a) {
      var i = -1;
      for (var k = 0; k < S.acts.length; k++) { if (E.isDuplicate(S.acts[k], a)) { i = k; break; } }
      if (i >= 0) {
        var old = S.acts[i];
        if (Object.keys(a.bests || {}).length > Object.keys(old.bests || {}).length || (a.laps && a.laps.length && !(old.laps && old.laps.length))) { touched[monthKey(old)] = 1; touched[monthKey(a)] = 1; S.acts[i] = a; upgraded++; } else dups++;
      } else { S.acts.push(a); touched[monthKey(a)] = 1; added++; }
    });
    S.acts.sort(function (a, b) { return a.start - b.start; });
    return { added: added, dups: dups, upgraded: upgraded, months: Object.keys(touched) };
  }

  /* ---------- ophalen uit Intervals.icu (Garmin → Intervals.icu → app) ---------- */
  var K_IMP = 'sr:icu:lastImport';
  async function icuImport(interactive) {
    var I = window.LCIcu; if (!I || S.demo || !I.configured() || S.busyIcu) return;
    S.busyIcu = true; if (interactive) toast('Runs ophalen uit Intervals.icu…');
    try {
      await cloudFirst(); if (window.NRCloud && window.NRCloud.state.reloading) return;
      var t = today(), last = null; try { last = localStorage.getItem(K_IMP); } catch (e) { /* geen opslag */ }
      var from = last ? E.ymd(E.addDays(E.parseYmd(last), -3)) : E.ymd(E.addDays(E.parseYmd(t), -120));
      var list = await I.listRuns(from, t), found = [], detail = 0, open = 0, tried = {};
      try { tried = JSON.parse(localStorage.getItem('sr:icu:tried') || '{}') || {}; } catch (e) { tried = {}; }
      var recent = E.ymd(E.addDays(E.parseYmd(t), -3));
      for (var i = 0; i < list.length; i++) {
        var quick = await I.toAct(list[i], false), have = null;
        for (var k = 0; k < S.acts.length; k++) if (E.isDuplicate(S.acts[k], quick)) { have = S.acts[k]; break; }
        var needs = !have || !have.laps || !Object.keys(have.bests || {}).length;
        if (needs && tried[list[i].id] && E.actYmd(quick) < recent) needs = false; // al eens geprobeerd: er is niet meer
        if (needs && detail >= 40) open++;
        // detail (beste inspanningen en rondes) alleen voor runs die het nog missen, en hooguit 40 per keer
        if (needs && detail < 40) { detail++; tried[list[i].id] = 1; found.push(await I.toAct(list[i], true)); } else found.push(quick);
      }
      var res = mergeActs(found);
      // nog runs zonder details over? dan de volgende keer weer vanaf hetzelfde punt
      try { localStorage.setItem('sr:icu:tried', JSON.stringify(tried)); if (!open) localStorage.setItem(K_IMP, t); } catch (e) { /* geen opslag */ }
      if (res.added + res.upgraded > 0) {
        await persist({ months: res.months });
        if (S.plan) { var r = E.adaptPlan(S.plan, S.acts, S.profile, t); if (r.changes.length) { S.plan = r.plan; S.notes = r.changes; await persist({ plan: true }); } }
      }
      if (res.added) { var rn = await icuRename(false); if (rn) res.renamed = rn; }
      var nb = await bkImport(t); if (nb && !res.added) toast(nb + (nb === 1 ? ' nieuwe rit' : ' nieuwe ritten') + ' uit Intervals.icu.');
      if (res.added || (interactive && !nb)) toast(res.added ? res.added + ' nieuwe run' + (res.added === 1 ? '' : 's') + ' uit Intervals.icu' + (res.upgraded ? ', ' + res.upgraded + ' aangevuld' : '') + '.' : res.upgraded ? res.upgraded + ' runs aangevuld met details.' : 'Geen nieuwe runs gevonden.');
      softRender();
    } catch (e) { if (interactive) toast('Ophalen mislukt: ' + (e && e.message || 'fout')); }
    finally { S.busyIcu = false; }
  }
  /* eerst de nieuwste stand uit het account, dan pas zelf iets opslaan: anders vraagt de app onnodig welke gegevens je wilt houden */
  function cloudFirst() { var N = window.NRCloud; return N && N.fresh && !S.demo ? withTimeout(N.fresh(), 8000) : Promise.resolve(); }

  /* ---------- downloaden ---------- */
  async function browserSave(filename, data) {
    try {
      var type = /\.zip$/.test(filename) ? 'application/zip' : /\.ics$/.test(filename) ? 'text/calendar' : /\.json$/.test(filename) ? 'application/json' : 'application/octet-stream';
      var blob = data instanceof Blob ? data : new Blob([data], { type: type });
      // iPhone en Android: het deelmenu, want vanaf het beginscherm is er geen downloadmap te zien
      if (navigator.canShare && window.matchMedia && matchMedia('(pointer: coarse)').matches) {
        var file = new File([blob], filename, { type: type });
        if (navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; /* anders gewoon downloaden */ }
        }
      }
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('Klaar: ' + filename + ' staat in je downloads.');
    } catch (e) { toast('Opslaan lukte niet.'); }
  }
  async function saveFile(filename, data) {
    var dl = await withTimeout(use('downloads'), 2000);
    if (!dl) { await browserSave(filename, data); return; }
    try { await dl.save({ filename: filename, data: data }); toast('Klaar: ' + filename); }
    catch (e) { if (!e || e.code !== 'declined') toast('Opslaan lukte niet (' + ((e && e.code) || 'fout') + ').'); }
  }
  function scopeWorkouts() {
    var t = today(), days = S.exportScope === 'all' ? 9999 : +S.exportScope, out = [];
    S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { var d = E.dayDiff(E.parseYmd(t), E.parseYmd(w.date)); if (d >= 0 && d < days) out.push(w); }); });
    return out;
  }
  async function exportWatch() {
    var list = scopeWorkouts().filter(function (w) { return w.type !== 'race'; });
    if (!list.length) { toast('Geen trainingen in deze periode.'); return; }
    if (!window.JSZip) { toast('Zip-onderdeel niet geladen.'); return; }
    var zip = new window.JSZip();
    list.forEach(function (w) { zip.file(E.fitFileName(w), E.fitWorkout(w, S.plan)); });
    zip.file('LEESMIJ.txt', 'NickelRun-workouts\r\n\r\n1. Pak deze zip uit.\r\n2. Sluit je Garmin-horloge met USB aan op je computer.\r\n3. Kopieer de .fit-bestanden naar de map GARMIN/NewFiles (sommige modellen: GARMIN/Workouts) op het horloge.\r\n4. Koppel het horloge los. De workouts staan daarna onder Trainen > Workouts.\r\n\r\nLet op: dit is getest met een FIT-lezer, maar niet op elk horlogemodel. Staat een workout er niet tussen, gebruik dan de agenda-export (.ics) en voer de stappen met de hand in.\r\n');
    var blob = await zip.generateAsync({ type: 'blob' });
    await saveFile('nickelrun-workouts.zip', blob);
  }
  async function exportIcs() { await saveFile('nickelrun-schema.ics', E.exportIcs(S.plan)); }
  async function exportBackup() { await saveFile('nickelrun-backup.json', JSON.stringify({ app: 'nickelrun', v: 1, saved: new Date().toISOString(), profile: S.profile, plan: S.plan, acts: S.acts })); }

  /* ---------- schema maken / bijstellen ---------- */
  function autoStartVol() { return Math.round(E.recentAvgKm(S.acts, today(), 4) * 10) / 10; }
  /* langste loop van de afgelopen 6 weken; het gemiddelde van de twee langste, zodat één uitschieter niet telt */
  function recentLong() {
    var from = E.addDays(E.parseYmd(today()), -42).getTime() / 1000, d = [];
    S.acts.forEach(function (x) { if (x.sport === 'run' && x.start >= from) d.push(x.dist / 1000); });
    d.sort(function (a, b) { return b - a; });
    return d.length ? Math.round((d.length > 1 ? (d[0] + d[1]) / 2 : d[0]) * 2) / 2 : 0;
  }
  function autoStartLong() { return recentLong(); }
  /* zelf kiezen waar de lange duurloop begint; daarna bouwt hij gewoon op naar de top */
  function longCard() {
    if (!S.plan) return '';
    var G = E.GOALS[S.plan.spec.goal]; if (!G) return '';
    var sp0 = S.plan.spec, cur = Math.round(Math.max(4, sp0.minKm || 0, sp0.startLong || Math.max(sp0.startVol || 0, 8) * 0.35) * 2) / 2, rl = recentLong(), nk = isNikki(), v = S.lgV != null ? S.lgV : cur;
    var max = Math.min(G.longPeak, Math.max(cur, rl + (nk ? 1 : 2))), min = 4, t = today(), nxt = null;
    S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (!nxt && w.type === 'long' && w.date >= t) nxt = w; }); });
    var h = '<details class="card lgcard" data-k="lgcard"' + (S.lgV != null ? ' open' : '') + '><summary><b>Lange duurloop te kort?</b> <span class="small muted">Nu begint hij bij ' + kmS(cur) + ' km' + (nxt ? ', de volgende is ' + kmS(nxt.km) + ' km' : '') + '</span></summary>' +
      '<p class="small muted">Het schema bouwt op vanaf dit startpunt naar ' + kmS(G.longPeak) + ' km. ' + (rl ? 'Je twee langste loopjes van de afgelopen 6 weken waren gemiddeld <b>' + kmS(rl) + ' km</b>.' : 'Er zijn nog geen loopjes van de afgelopen 6 weken.') + '</p>' +
      '<div class="kmrow"><span class="small muted">Start bij</span><button class="btn kmb" data-a="lg-v" data-v="' + Math.max(min, v - 0.5) + '"' + (v <= min ? ' disabled' : '') + ' aria-label="Halve kilometer korter">−</button><b class="kmv">' + kmS(v) + ' km</b><button class="btn kmb" data-a="lg-v" data-v="' + Math.min(max, v + 0.5) + '"' + (v >= max ? ' disabled' : '') + ' aria-label="Halve kilometer langer">+</button><span class="small muted">' + (nk ? 'Célestin staat tot ' : 'verstandig tot ') + kmS(max) + ' km</span></div>' +
      (rl && Math.abs(rl - v) >= 0.5 && rl <= max ? '<button class="chip" data-a="lg-v" data-v="' + rl + '">Gebruik ' + kmS(rl) + ' km (wat je nu loopt)</button>' : '') +
      '<div class="row" style="margin-top:10px"><button class="btn primary" data-a="lg-save"' + (v === cur ? ' disabled' : '') + '>Schema aanpassen</button></div>' +
      '<p class="small muted" style="margin:8px 0 0">Alleen trainingen vanaf vandaag veranderen. Tot ' + kmS(max) + ' km, want langer dan wat je nu loopt in één keer is de snelste weg naar een blessure.</p></details>';
    return h;
  }
  var CAL = { state: '', msg: '' };
  function calTime() { return (S.profile && S.profile.calTime) || ''; }
  function calSync(interactive) {
    var G = window.LCGcal; if (!G || S.demo || !G.configured() || !G.wanted()) return Promise.resolve();
    if (!S.plan) { return Promise.resolve(); }
    CAL.state = 'bezig'; CAL.msg = ''; if (S.tab === 'instellingen') softRender();
    return G.sync(S.plan, today(), { interactive: !!interactive, time: calTime(), rides: bkPlanned() }).then(function (c) {
      if (!c) return;
      CAL.state = 'ok'; CAL.msg = 'Agenda bijgewerkt: ' + c.created + ' nieuw, ' + c.updated + ' gewijzigd, ' + c.deleted + ' verwijderd.';
      if (interactive || c.created + c.updated + c.deleted > 0) toast(CAL.msg);
      if (S.tab === 'instellingen') softRender();
    }, function (e) {
      CAL.state = 'fout'; CAL.msg = 'Agenda niet bijgewerkt: ' + (e && e.message || 'fout') + '. Tik op Nu synchroniseren.';
      toast(CAL.msg); if (S.tab === 'instellingen') softRender();
    });
  }
  function calCard() {
    var G = window.LCGcal; if (!G) return '';
    var h = '<div class="card" style="margin-top:14px"><h2>Google Agenda</h2>';
    if (!G.configured()) {
      return h + '<p class="muted small">Koppel je schema aan Google Agenda. Elke wijziging in het schema komt dan vanzelf in je agenda. Vul hiervoor eenmalig een Google-client-ID in (zie de uitleg in de README).</p>' +
        '<div class="row"><label class="f" style="flex:1">Google-client-ID<input type="text" data-cal="cid" placeholder="123456-abc.apps.googleusercontent.com"></label><button class="btn" data-a="cal-cid">Opslaan</button></div></div>';
    }
    h += '<p class="muted small">' + (G.wanted() ? 'Gekoppeld. Een eigen agenda "NickelRun" wordt automatisch bijgehouden, ook als het schema zich aanpast na een upload.' : 'Zet je trainingen in een eigen agenda "NickelRun". Alleen die agenda wordt door de app gelezen of gewijzigd.') + '</p>';
    h += '<div class="grid g3"><label class="f">Starttijd (leeg = hele dag)<input type="time" data-p="calTime" value="' + esc(calTime()) + '"></label></div>';
    h += '<div class="row" style="margin-top:10px">' + (G.wanted() ? '<button class="btn" data-a="cal-sync">Nu synchroniseren</button><button class="btn" data-a="cal-off">Ontkoppelen</button>' : '<button class="btn" data-a="cal-on">Koppelen met Google Agenda</button>') + '</div>';
    if (CAL.state) h += '<p class="small" style="margin:8px 0 0">' + esc(CAL.state === 'bezig' ? 'Bezig met synchroniseren…' : CAL.msg) + '</p>';
    return h + '</div>';
  }
  var ICU = { state: '', msg: '' };
  function icuSync(interactive) {
    var I = window.LCIcu; if (!I || S.demo || !S.plan) return Promise.resolve();
    if (!I.configured()) { if (interactive) { S.tab = 'instellingen'; render(); toast('Vul eerst je Intervals.icu-API-sleutel in.'); } return Promise.resolve(); }
    if (!interactive && !I.wanted()) return Promise.resolve();
    ICU.state = 'bezig'; ICU.msg = ''; if (S.tab === 'instellingen') softRender();
    return I.sync(S.plan, today(), bkPlanned()).then(function (c) {
      if (!c) return;
      ICU.state = 'ok'; ICU.msg = (c.changed ? c.changed + ' trainingen (opnieuw) naar Intervals.icu gestuurd' : 'Intervals.icu was al bij') + (c.deleted ? ', ' + c.deleted + ' oude weggehaald' : '') + '. De komende week gaat door naar Garmin.' +
        (c.threshold && c.threshold.set ? ' Drempeltempo ingesteld in Intervals.icu, zodat de tempodoelen op je horloge komen.' : c.threshold && c.threshold.missing ? ' Let op: geen sportinstellingen voor Hardlopen gevonden in Intervals.icu; stel daar een drempeltempo in, anders komen er geen tempodoelen op je horloge.' : '');
      if (interactive) toast(ICU.msg);
      if (S.tab === 'instellingen') softRender();
    }, function (e) {
      ICU.state = 'fout'; ICU.msg = 'Intervals.icu niet bijgewerkt: ' + (e && e.message || 'fout') + '.';
      toast(ICU.msg); if (S.tab === 'instellingen') softRender();
    });
  }
  /* geplande training ↔ gelopen run (laatste 7 dagen): run de naam van de training geven */
  async function icuRename(interactive) {
    var I = window.LCIcu; if (!I || S.demo || !S.plan || !I.configured() || !I.namesOn()) return 0;
    var t = today(), from = E.ymd(E.addDays(E.parseYmd(t), -7)), byDate = {}, done = {}, n = 0;
    S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { byDate[w.date] = w; }); });
    try { done = JSON.parse(localStorage.getItem('sr:icu:renamed') || '{}') || {}; } catch (e) { done = {}; }
    var perDay = {};
    S.acts.forEach(function (a) {
      var d = E.actYmd(a); if (!a.icu || a.sport !== 'run' || d < from || d > t || !byDate[d]) return;
      if (!perDay[d] || a.dist > perDay[d].dist) perDay[d] = a;
    });
    var days = Object.keys(perDay);
    for (var i = 0; i < days.length; i++) {
      var a = perDay[days[i]], name = byDate[days[i]].title;
      if (!name || a.name === name || done[a.icu] === name) continue;
      if (await I.renameActivity(a.icu, name)) { a.name = name; done[a.icu] = name; n++; }
    }
    try { localStorage.setItem('sr:icu:renamed', JSON.stringify(done)); } catch (e) { /* geen opslag */ }
    if (interactive) toast(n ? n + ' run' + (n === 1 ? '' : 's') + ' hernoemd naar de training uit je schema.' : 'Geen runs om te hernoemen in de afgelopen 7 dagen.');
    return n;
  }
  function icuCard() {
    var I = window.LCIcu; if (!I) return '';
    var h = '<div class="card" style="margin-top:14px"><h2>Intervals.icu → Garmin</h2>';
    if (!I.configured()) {
      return h + '<p class="muted small">Stuur je trainingen met tempodoelen naar je Garmin-horloge via Intervals.icu (gratis). Eenmalig: maak een account op intervals.icu, koppel daar Garmin Connect (Instellingen → Verbindingen, vink <i>Geplande workouts uploaden</i> aan) en kopieer je API-sleutel (Instellingen → Developer Settings). De sleutel blijft alleen op dit toestel.</p>' +
        '<div class="row"><label class="f" style="flex:1">API-sleutel Intervals.icu<input type="password" autocomplete="off" data-icu="key" placeholder="plak hier je API-sleutel"></label><button class="btn" data-a="icu-key">Opslaan en testen</button></div></div>';
    }
    h += '<p class="muted small">Gekoppeld. ' + (I.wanted() ? 'Elke wijziging in je schema gaat vanzelf naar Intervals.icu.' : 'Tik op Nu versturen om je schema te sturen; daarna gaan wijzigingen vanzelf.') + ' Intervals.icu stuurt alleen de komende 7 dagen door naar Garmin, de rest volgt vanzelf.</p>';
    h += '<div class="row"><button class="btn" data-a="icu-send">Nu versturen</button><button class="btn" data-a="icu-import">Runs ophalen</button><button class="btn" data-a="icu-off">Ontkoppelen</button></div>';
    h += '<label class="check" style="margin-top:12px;display:flex;gap:8px;align-items:flex-start"><input type="checkbox" data-a="icu-names"' + (I.namesOn() ? ' checked' : '') + '><span><b>Trainingsnaam naar Strava</b><br><span class="muted small">Na een gelopen training krijgt de activiteit in Intervals.icu de naam uit je schema, bijvoorbeeld "Fartlek 6 × 1 min". Op Strava komt hij alleen als Strava aan Intervals.icu gekoppeld is (Instellingen → Verbindingen → Strava) en "Keep non-Strava activities in sync with Strava" aanstaat.</span></span></label>';
    if (ICU.state) h += '<p class="small" style="margin:8px 0 0">' + esc(ICU.state === 'bezig' ? 'Bezig met versturen…' : ICU.msg) + '</p>';
    return h + '</div>';
  }
  function makePlan() {
    var f = S.form, errs = [], open = E.GOALS[f.goal] && E.GOALS[f.goal].open;
    if (open) { f.date = E.openHorizon(today()); f.goalTime = ''; }
    else if (!f.date) errs.push('Kies een wedstrijddatum.');
    else if (f.date <= today()) errs.push('De wedstrijddatum moet in de toekomst liggen.');
    if (f.days.length < 2 || f.days.length > 6) errs.push('Kies 2 tot 6 trainingsdagen.');
    if (isNikki() && f.days.length > 3) errs.push('🙅‍♂️ Foei Nikki! Meer dan 3 loopdagen mag niet van Célestin.');
    if (isNikki() && f.startVol !== '' && autoStartVol() && parseFloat(String(f.startVol).replace(',', '.')) > autoStartVol() * 1.15 + 2) errs.push('🙅‍♂️ Foei Nikki! Je vult meer kilometers in dan je echt loopt (' + kmS(autoStartVol()) + ' km per week). Dat mag niet van Célestin.');
    var gt = f.goalTime ? parseTime(f.goalTime) : null;
    if (f.goalTime && !gt) errs.push('Doeltijd niet herkend. Gebruik bijvoorbeeld 50:00 of 1:45:00.');
    if (errs.length) { toast(errs[0]); return; }
    var fit = E.estimateFitness(S.acts, S.profile, today());
    var vol = f.startVol !== '' ? parseFloat(String(f.startVol).replace(',', '.')) : autoStartVol();
    var spec = { minKm: (isFinite(vol) && vol >= 20) ? 5 : 3, goal: f.goal, raceDate: f.date, days: f.days.slice().sort(function (a, b) { return a - b; }), longDay: f.days.indexOf(f.longDay) >= 0 ? f.longDay : Math.max.apply(null, f.days), goalTime: gt, startVol: isFinite(vol) ? vol : 0, startLong: autoStartLong() };
    var np; try { np = E.buildPlan(spec, fit, today()); } catch (e) { toast(e.message); return; }
    nkArchive(); nkBank(); S.plan = np; S.sdForm = null; persist({ profile: true });
    S.notes = []; persist({ plan: true }); S.tab = 'schema'; render(); window.scrollTo(0, 0);
  }
  function adaptNow() {
    var r = E.adaptPlan(S.plan, S.acts, S.profile, today());
    if (r.finished) { toast('De wedstrijd is geweest. Maak een nieuw schema.'); return; }
    if (r.stale) { toast('Geen runs in de laatste 10 dagen gevonden. Upload eerst je recente activiteiten; zonder data pas ik niets aan.'); return; }
    if (r.unchanged) { S.notes = ['Je zit op koers: geen aanpassingen nodig.']; render(); return; }
    S.plan = r.plan; S.notes = r.changes; persist({ plan: true }); render();
  }

  /* ---------- schermen ---------- */
  function viewWelcome() {
    return '<div class="card empty"><h1 style="margin-top:0">Welkom bij NickelRun</h1>' +
      '<p class="sub" style="max-width:560px;margin:8px auto 20px">Upload je Garmin-activiteiten en NickelRun schat je fitheid, rekent je tempozones uit en maakt een trainingsschema dat meebeweegt met wat je werkelijk loopt.</p>' +
      '<div class="row" style="justify-content:center"><button class="btn primary" data-a="tab" data-t="data">Garmin-bestanden uploaden</button><button class="btn" data-a="demo">Bekijk het voorbeeld</button></div>' +
      '<p class="muted small" style="margin-top:18px">Je bestanden worden in je browser gelezen. Alleen de samenvatting per run (afstand, tijd, hartslag, beste inspanningen) wordt opgeslagen.</p></div>';
  }

  function nextWorkout(plan) {
    var all = []; plan.weeks.forEach(function (w) { all = all.concat(w.workouts); });
    return all.find(function (w) { return w.state === 'today' || w.state === 'upcoming'; });
  }
  function stepLines(steps, sub) {
    var out = '';
    steps.forEach(function (s) {
      if (s.kind === 'repeat') { out += '<li class="rep">' + s.times + '× herhalen</li>' + stepLines(s.steps, true); return; }
      var d = s.dist ? (s.dist >= 2000 ? kmS(s.dist / 1000) + ' km' : s.dist + ' m') : E.fmtDur(s.dur);
      var name = { warmup: 'Inlopen', cooldown: 'Uitlopen', easy: 'Rustig', recover: 'Herstel', work: 'Tempo' }[s.kind] || 'Stap';
      out += '<li class="' + (sub ? 'sub2' : '') + '"><span>' + name + ' · ' + d + '</span><b>' + E.fmtPace(Math.min(s.lo, s.hi)) + '–' + E.fmtPace(Math.max(s.lo, s.hi)) + '</b></li>';
    });
    return out;
  }
  function stepTxt(st) {
    var d = st.dist ? (st.dist >= 1000 ? kmS(st.dist / 1000) + ' km' : st.dist + ' m') : E.fmtDur(st.dur);
    return d + ' op ' + E.fmtPace(st.pace || (st.lo + st.hi) / 2) + '/km';
  }
  function keyLine(w) { // de kern van de training in één regel
    var rep = w.steps.find(function (s) { return s.kind === 'repeat'; }), work = w.steps.find(function (s) { return s.kind === 'work'; });
    var calm = w.steps.find(function (s) { return s.kind === 'easy'; });
    if ((w.type === 'easy' || w.type === 'long') && calm) {
      var base = 'Rustig ' + E.fmtPace(Math.min(calm.lo, calm.hi)) + '–' + E.fmtPace(Math.max(calm.lo, calm.hi)) + '/km';
      if (rep) return base + ' + ' + rep.times + '× versnellen';
      if (work) return base + ', eind ' + stepTxt(work);
      return base;
    }
    if (rep) { var ws = rep.steps.find(function (x) { return x.kind === 'work'; }) || rep.steps[0]; return rep.times + '× ' + stepTxt(ws); }
    if (work) return stepTxt(work);
    var e = w.steps[0]; return 'Rustig ' + E.fmtPace(Math.min(e.lo, e.hi)) + '–' + E.fmtPace(Math.max(e.lo, e.hi)) + '/km';
  }
  function workoutCard(w, withSteps) {
    var d = E.parseYmd(w.date), act = w.actual, st = w.state || 'upcoming';
    var ana = act && (st === 'done' || st === 'partial') ? E.analyzeWorkout(w, maxHr()) : null;
    var badge = w.period ? '<span class="chip">' + esc(E.PERIOD[w.period].label) + '</span>' : w.ramp ? '<span class="chip">opbouw</span>' : w.edited ? '<span class="chip">aangepast</span>' : '';
    var right = ana ? scoreChip(ana, true) : '<span class="st ' + esc(st) + '">' + esc(STATE_LABEL[st]) + '</span>';
    var sum = '<summary><div class="wd"><span>' + esc(E.DOW[w.dow]) + '</span><b>' + d.getDate() + '</b></div>' +
      '<div class="wm"><div class="t">' + esc(w.title) + '</div><div class="k">' + esc(keyLine(w)) + '</div>' +
      (act ? '<div class="g">Gelopen: <b>' + kmS(act.km) + ' km</b>' + (act.pace ? ' · ' + E.fmtPace(act.pace) + '/km' : '') + (act.hr ? ' · ♥ ' + act.hr : '') + '</div>' : '') +
      (badge ? '<div style="margin-top:4px">' + badge + '</div>' : '') + '</div>' +
      '<div class="wr"><div class="km">' + kmS(w.km) + '<small> km</small></div>' + right + '</div></summary>';
    if (!withSteps) return '<div class="wo ' + esc(w.type) + '">' + sum.replace('<summary>', '<div class="ws">').replace('</summary>', '</div>') + '</div>';
    var body = '';
    if (st === 'today') body += cheer(w);
    if (ana) body += '<div class="sec"><div class="sh">Analyse ' + scoreChip(ana) + '</div><ul class="notes">' + ana.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
    if (act && act.laps && act.laps.length) body += lapTable(w, act.laps);
    body += duoNote(w) + '<div class="sec"><div class="sh">Stappen</div><ul class="steps">' + stepLines(w.steps) + '</ul></div>';
    body += editCtl(w);
    return '<details class="wo ' + esc(w.type) + '" data-k="wo-' + esc(w.date) + '"' + (st === 'today' && !act ? ' open' : '') + '>' + sum + '<div class="wb">' + body + '</div></details>';
  }

  /* ---------- succeswens van Célestin voor Nikki ---------- */
  var CHEER = [
    'Succes vandaag, Nikki! Je kunt dit.',
    'Veel plezier met je run! Ik ben trots op je.',
    'Zet hem op, Nikki! Eén stap tegelijk.',
    'Succes! Denk eraan: rustig is echt rustig.',
    'Je doet het super. Geniet van deze run!',
    'Hup Nikki! Elke kilometer telt.',
    'Succes met je training, je wordt steeds sterker.',
    'Lekker lopen vandaag! Ik denk aan je.',
    'Je hebt dit vaker gedaan, je kunt het nu ook. Succes!',
    'Schoenen aan en gaan! Succes, Nikki.',
    'Adem, ontspan, loop. Je doet het geweldig.',
    'Succes! Na deze run ben je weer een stukje dichter bij je doel.'
  ];
  /* ---------- kerstsfeer ---------- */
  function xmasSeason() { var d = new Date(), m = d.getMonth(), day = d.getDate(); return m === 11 || (m === 0 && day <= 6); }
  function winterSeason() { var m = new Date().getMonth(); return m === 11 || m === 0 || m === 1; }
  /* keuze: 'winter' (standaard), 'xmas' of 'off'. Oude instelling sr:xmas=off blijft gelden. */
  function seasonPref() {
    var v = null;
    try { v = localStorage.getItem('sr:season'); if (!v && localStorage.getItem('sr:xmas') === 'off') v = 'off'; } catch (e) { /* geen opslag */ }
    return v === 'xmas' || v === 'off' ? v : 'winter';
  }
  function themeMode() {
    if (!winterSeason()) return '';
    var p = seasonPref();
    if (p === 'off') return '';
    return p === 'xmas' && xmasSeason() ? 'xmas' : 'winter';
  }
  function xmasOn() { return themeMode() === 'xmas'; }
  function winterOn() { return themeMode() === 'winter'; }
  var WINTER_CHEER = [
    'Succes Nikki! Muts op, handschoenen aan en genieten. 🧤',
    'Koud buiten, warm vanbinnen. Zet hem op! ☕',
    'Hup Nikki! Elke winterkilometer telt dubbel in maart. ❄️',
    'Lekker lopen! Daarna een dekentje en warme chocomelk. ☕',
    'Frisse lucht, rode wangen, sterke benen. Je kunt dit! 🌨️'
  ];
  var XMAS_CHEER = [
    'Succes Nikki! Loop je warm voor de kerstdiner-kilometers. 🎄',
    'Zet hem op! Jij bent sneller dan een rendier vandaag. 🦌',
    'Succes met je run, Nikki! Daarna verdien je warme chocomelk. ☕',
    'Hup Nikki! Elke kilometer is een cadeautje voor maart. 🎁',
    'Lekker lopen in de kou, je bent een kanjer! ❄️'
  ];

  /* ---------- alleen voor Nikki: stickers, mijlpalen, confetti en de Foei-rem van Célestin ---------- */
  var STICKERS = ['🦄', '🐢', '🍩', '🌈', '🐧', '🦊', '🍓', '⭐', '🐝', '🧁', '🦋', '🐼', '🍕', '🎈', '🐞', '🌻', '🐳', '🍦', '🦔', '🍪'];
  var MILESTONES = [
    [10, '10 km! Je eerste mijlpaal. Célestin is nu al trots. 🏅'],
    [25, '25 km! Je benen zijn officieel van staal. 💪'],
    [50, '50 km! Dat is Groningen–Assen heen en bijna terug. 🎉'],
    [100, '100 km! Célestin trakteert op taart. 🍰'],
    [150, '150 km! Hardloopkoningin in opleiding. 👑'],
    [200, '200 km! Legende. Célestin maakt een buiging. 🙇‍♂️'],
    [300, '300 km! Hier is geen grap meer voor, alleen respect. 🏆']
  ];
  var MILESTONES_ALL = [
    [10, '10 km! De eerste mijlpaal staat erop. 🏅'],
    [25, '25 km! Je benen zijn officieel van staal. 💪'],
    [50, '50 km! Een halve eeuw aan kilometers. 🎉'],
    [100, '100 km! Tijd voor taart. 🍰'],
    [150, '150 km! Dit gaat ergens heen. 🚀'],
    [200, '200 km! Legendarisch. 🙇'],
    [300, '300 km! Hier is geen grap meer voor, alleen respect. 🏆'],
    [500, '500 km! Een halve duizend. Ongekend. 🌍']
  ];
  /* levels: XP = 10 per km + 25 per voltooide training + 50 per week op rij alles gedaan */
  var LEVELS = [[0, 'Bankzitter', '🛋️'], [100, 'Rondjesloper', '👟'], [250, 'Parkrenner', '🌳'], [500, 'Kilometervreter', '🍽️'], [800, 'Duurloopdier', '🐎'], [1200, 'Tempobeest', '⚡'], [1700, 'Asfaltheld', '🦸'], [2300, 'Kilometerkoning', '👑'], [3000, 'Legende', '🏆']];
  /* na level 9 gaat het door: elk level iets meer XP (500 + 8 per level), om de drie levels een nieuwe titel.
     Level 100 ligt rond de 5000 km. Daarna gaat het eindeloos door, elke 10 levels een ster erbij. */
  var TITLES = ['Marathonmonster', 'Windbreker', 'Heuvelhaas', 'Bliksemschicht', 'Tempotornado', 'Duurduivel', 'Asfaltridder', 'Polderpijl', 'Zevenmijlslaars', 'Titaan',
    'Kilometerkanon', 'Stormloper', 'Onverslaanbaar', 'Ultra-uil', 'Raket', 'Komeet', 'Supernova', 'Mythe', 'Fenomeen', 'Halfgod',
    'Olympiër', 'Draak', 'Feniks', 'Kampioen der kampioenen', 'Grootmeester', 'Wereldwonder', 'Icoon', 'Onsterfelijk', 'Tijdloos', 'Eindbaas'];
  var TICO = ['🏆', '👹', '🌪️', '⚡', '🗿', '🛡️', '🐉', '🔥', '🌟', '👑', '💎'];
  function nkLevel(xp) {
    var i = 0; while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][0]) i++;
    var lv = { n: i + 1, name: LEVELS[i][1], ico: LEVELS[i][2], from: LEVELS[i][0], to: LEVELS[i + 1] ? LEVELS[i + 1][0] : null };
    if (!lv.to) {
      var n = 9, from = LEVELS[8][0];
      while (xp >= from + 500 + 8 * (n - 9)) { from += 500 + 8 * (n - 9); n++; }
      lv.n = n; lv.from = from; lv.to = from + 500 + 8 * (n - 9);
      lv.name = n === 9 ? 'Legende' : n < 100 ? TITLES[Math.floor((n - 10) / 3)] : n === 100 ? 'Legende van NickelRun' : 'Eindbaas ' + (n - 99);
      lv.ico = TICO[Math.min(10, Math.floor(n / 10))];
    }
    lv.stars = Math.floor(lv.n / 10);
    if (lv.name === 'Kilometerkoning' && isNikki()) lv.name = 'Kilometerkoningin';
    return lv;
  }

  /* ---------- mascotte in 3D: character, kleedkamer, kistjes (voor jullie allebei) ---------- */
  function mcData() {
    var m = S.profile.mascot;
    if (!m || typeof m !== 'object') m = S.profile.mascot = { sp: 'vos', col: '', nm: '', eq: {}, opened: {}, seen: null, best: 0, made: false };
    if (!m.eq || typeof m.eq !== 'object') m.eq = {};
    if (!m.opened || typeof m.opened !== 'object') m.opened = {};
    return m;
  }
  function mcCfg() { var m = mcData(); return { sp: m.sp, col: m.col, nm: m.nm, eq: m.eq }; }
  function mcCtx(ann, t) {
    var M = window.NRMascot, m = mcData(), lv = nkLevel(nkXp(ann, t)), cur = E.currentWeekIdx(S.plan, t), run = 0, best = 0;
    for (var i = 0; i <= cur && i < ann.weeks.length; i++) {
      var ws = core(ann.weeks[i].workouts), full = ws.length && ws.every(function (w) { return w.state === 'done' || w.state === 'partial'; });
      if (full) { run++; if (run > best) best = run; } else if (i < cur) run = 0;
    }
    if (best > (m.best || 0)) m.best = best; // opslaan gebeurt in mcNew, niet tijdens het tekenen van het scherm
    var dates = nkAllStickers(ann, t).map(function (x) { return x.date; });
    var ctx = { lvl: lv.n, best: m.best || 0, km: nkTotalKm(t), runs: dates.length, opened: m.opened }, have = M.owned(ctx);
    return { lv: lv, m: m, have: have, chests: M.chests(dates, m.opened).concat(Object.keys(S.profile.team || {}).map(function (k) { return 'team-' + k; }).filter(function (k) { return !m.opened[k]; }).sort()), ctx: ctx };
  }
  function mcThumb(cfg, lvN, px, opt) { return window.NR3D ? window.NR3D.thumb(cfg, lvN, px, opt) : ''; }
  function mcShare(lvN) { var m = mcData(); return { sp: m.sp, col: m.col, nm: (m.nm || '').slice(0, 20), eq: m.eq, l: lvN }; }
  var MC_VIEW = { hat: { close: 'head' }, face: { close: 'head' }, neck: { close: 'chest' }, back: { view: 'back' }, shoes: { close: 'feet' }, scene: { scene: 1 } };
  function mascotCard(ann, t) {
    var M = window.NRMascot, c = mcCtx(ann, t), m = c.m, lv = c.lv, xp = nkXp(ann, t), h = '', edit = S.mcEdit || !m.made, slot = S.mcSlot || 'hat';
    var nm = m.nm || M.SPECIES[m.sp].name, cnt = Object.keys(c.have).length;
    var stars = lv.stars ? '<span class="mc-stars" title="Elke 10 levels een ster">' + (lv.stars > 5 ? '★ ×' + lv.stars : '★'.repeat(lv.stars)) + '</span>' : '';
    var reveal = S.mcReveal && M.BY[S.mcReveal];
    h += '<div class="card mc-card">' + window.NR3D.stage(mcCfg(), lv.n, nm) +
      '<div class="mc-info"><div class="mc-name">' + esc(nm) + ' ' + stars + '</div><b>Level ' + lv.n + ' · ' + esc(lv.name) + '</b>' +
      '<div class="bar" title="' + xp + ' XP"><i style="width:' + Math.round((xp - lv.from) / (lv.to - lv.from) * 100) + '%"></i></div>' +
      '<span class="small muted">' + xp + ' XP · nog ' + (lv.to - xp) + ' tot level ' + (lv.n + 1) + ' · ' + cnt + ' van ' + M.ITEMS.length + ' spullen</span>' +
      '<span class="small muted mc-hint">Sleep om te draaien, tik voor een beweging.</span></div>';
    if (reveal) h += '<div class="notice ok" style="margin:10px 0 0"><b class="k">🎁 ' + (reveal.rare ? 'Zeldzaam! ' : '') + 'Nieuw item</b>' + esc(reveal.name) + (m.eq[reveal.slot] === reveal.id ? ' staat meteen aan.' : ' ligt nu in je kleedkamer.') + '</div>';
    if (c.chests.length) {
      var can = M.lootFor(c.chests[0], c.ctx.km, c.have), nl = M.nextLoot(c.ctx.km);
      h += can ? '<button class="btn primary mc-chest" data-a="mc-open">🎁 Open een kistje (' + c.chests.length + ')</button>'
        : '<p class="small mc-chest-wait">🎁 ' + c.chests.length + (c.chests.length === 1 ? ' kistje' : ' kistjes') + ' bewaard.' + (nl ? ' Bij ' + M.nf(nl) + ' km komen er nieuwe spullen in.' : '') + '</p>';
    }
    var up = M.upcoming(c.ctx, c.have);
    if (up.length) h += '<div class="mc-up">' + up.map(function (u) {
      var src = u.it.src, left = src === 'lvl' ? 'nog ' + u.left + (u.left === 1 ? ' level' : ' levels') : src === 'km' ? 'nog ' + kmS(u.left) + ' km' : src === 'runs' ? 'nog ' + u.left + (u.left === 1 ? ' training' : ' trainingen') : 'nog ' + u.left + (u.left === 1 ? ' week' : ' weken') + ' alles doen';
      return '<div class="mc-up-i">' + mcThumb({ sp: m.sp, col: m.col, eq: (function () { var e = {}; e[u.it.slot] = u.it.id; return e; })() }, lv.n, 44, MC_VIEW[u.it.slot] || {}) + '<div><b>' + esc(u.it.name) + '</b><small>' + esc(M.reqText(u.it)) + ' · ' + left + '</small><span class="bar"><i style="width:' + u.pct + '%"></i></span></div></div>';
    }).join('') + '</div>';
    h += '<div class="row" style="margin-top:10px"><button class="btn" data-a="mc-edit">' + (edit ? 'Klaar' : 'Dier, kleur en naam') + '</button><button class="btn" data-a="mc-float" aria-pressed="' + (m.float !== false) + '">' + (m.float !== false ? 'Op Vandaag: aan' : 'Op Vandaag: uit') + '</button></div>';
    if (edit) {
      h += '<div class="mc-edit">' + (!m.made ? '<p class="small" style="margin:0 0 8px"><b>Kies je mascotte.</b> Hij groeit mee met je level en verdient spullen met elke training.</p>' : '') + '<div class="mc-sp">' +
        Object.keys(M.SPECIES).map(function (k) { return '<button class="mc-pick' + (m.sp === k ? ' on' : '') + '" data-a="mc-sp" data-v="' + k + '" aria-pressed="' + (m.sp === k) + '">' + mcThumb({ sp: k, col: k === m.sp ? m.col : '', eq: {} }, 1, 72, { close: 'head' }) + '<span>' + esc(M.SPECIES[k].name) + '</span></button>'; }).join('') + '</div>' +
        '<div class="mc-cols" role="group" aria-label="Kleur">' + M.COLORS.map(function (k) { return '<button class="mc-col' + ((m.col || M.SPECIES[m.sp].col) === k ? ' on' : '') + '" style="background:' + k + '" data-a="mc-col" data-v="' + k + '" aria-label="Kleur ' + k + '"></button>'; }).join('') +
        (m.col ? '<button class="chip" data-a="mc-col" data-v="">Echte kleur</button>' : '') + '</div>' +
        '<div class="row" style="margin-top:8px"><label class="f" style="flex:1">Naam<input type="text" maxlength="20" data-mc="name" placeholder="Bijvoorbeeld Flits" value="' + esc(m.nm || '') + '"></label><button class="btn primary" data-a="mc-save">Opslaan</button></div></div>';
    }
    h += '<h3 style="margin-top:16px">Kleedkamer</h3><div class="mc-slots" role="tablist">' + M.SLOTS.map(function (sl) {
      var tot = M.ITEMS.filter(function (i) { return i.slot === sl[0]; }), got = tot.filter(function (i) { return c.have[i.id]; }).length;
      return '<button class="chip mc-slot' + (slot === sl[0] ? ' on' : '') + '" role="tab" aria-selected="' + (slot === sl[0]) + '" data-a="mc-slot" data-v="' + sl[0] + '">' + sl[1] + ' <small>' + got + '/' + tot.length + '</small></button>';
    }).join('') + '</div><div class="mc-grid">';
    M.ITEMS.filter(function (it) { return it.slot === slot; }).forEach(function (it) {
      var has = !!c.have[it.id], on = m.eq[slot] === it.id, eq = {}; Object.keys(m.eq).forEach(function (k) { if (k === 'skin' || k === 'scene') eq[k] = m.eq[k]; }); eq[slot] = it.id;
      h += '<button class="mc-item' + (on ? ' on' : '') + (has ? '' : ' off') + (it.rare ? ' rare' : '') + '"' + (has ? ' data-a="mc-eq" data-v="' + it.id + '" aria-pressed="' + on + '"' : ' aria-disabled="true" data-a="mc-lock" data-v="' + it.id + '"') + '>' +
        mcThumb({ sp: m.sp, col: m.col, eq: eq }, lv.n, 92, slot === 'emote' ? { pose: it.id } : MC_VIEW[slot] || {}) +
        '<b>' + esc(it.name) + '</b><small>' + (has ? (on ? '✓ Aan' : 'Aantrekken') : '🔒 ' + esc(M.reqText(it))) + '</small></button>';
    });
    h += '</div>' + (m.eq[slot] ? '<div class="row" style="margin-top:8px"><button class="btn" data-a="mc-eq" data-v="' + m.eq[slot] + '">' + (slot === 'scene' ? 'Terug naar het park' : slot === 'emote' ? 'Terug naar zwaaien' : 'Uitdoen') + '</button></div>' : '');
    return h + '</div>';
  }

  /* zwevende mascotte op Vandaag: zelf te verslepen, plek per toestel bewaard, tikken = iets zeggen */
  function mcSay(ann, t) {
    var M = window.NRMascot, c = mcCtx(ann, t), nm = (S.profile.name || '').split(' ')[0], L = [];
    if (c.chests.length && M.lootFor(c.chests[0], c.ctx.km, c.have)) L.push('Er staat een kistje voor je klaar! 🎁');
    M.upcoming(c.ctx, c.have).forEach(function (u) {
      var src = u.it.src, left = src === 'lvl' ? u.left + (u.left === 1 ? ' level' : ' levels') : src === 'km' ? kmS(u.left) + ' km' : src === 'runs' ? u.left + (u.left === 1 ? ' training' : ' trainingen') : u.left + (u.left === 1 ? ' week' : ' weken') + ' alles doen';
      L.push('Nog ' + left + ' tot ' + u.it.name.toLowerCase() + '!');
    });
    var wk = ann.weeks[liveWeek(S.plan, t)];
    if (wk && core(wk.workouts).length) { var d = core(wk.workouts).filter(function (w) { return w.state === 'done' || w.state === 'partial'; }).length, n = core(wk.workouts).length; L.push(d >= n ? 'Je week is vol. Wat een topper! 🏆' : 'Nog ' + (n - d) + (n - d === 1 ? ' training' : ' trainingen') + ' deze week. Samen halen we het!'); }
    L.push('Zullen we gaan lopen?' + (nm ? ' Hup ' + nm + '!' : ''), 'Rustig is het nieuwe snel. 🐢', 'Ik ben level ' + c.lv.n + '. Dankzij jou! 💛');
    return L;
  }
  var mcFl = { key: null, say: [], i: 0 };
  function mcFloat() {
    var el = document.getElementById('mc-float'), m = S.profile.mascot, on = S.tab === 'overzicht' && S.plan && !needLogin() && window.NR3D && (!m || m.float !== false);
    if (!on) { if (el) el.remove(); mcFl.key = null; return; }
    var t = today(), ann = E.annotate(S.plan, S.acts, t), lv = nkLevel(nkXp(ann, t)), html = mcThumb(mcCfg(), lv.n, 92, { noPed: 1 });
    mcFl.say = mcSay(ann, t);
    if (!el) {
      el = document.createElement('div'); el.id = 'mc-float'; el.setAttribute('role', 'button'); el.tabIndex = 0;
      el.setAttribute('aria-label', 'Je mascotte. Sleep om te verplaatsen, tik om iets te horen.');
      var pos = null; try { pos = JSON.parse(localStorage.getItem('sr:mc:pos') || 'null'); } catch (e) { pos = null; }
      document.body.appendChild(el); mcPlace(el, pos ? pos.x : 0.82, pos ? pos.y : 0.62);
      var dr = null;
      el.addEventListener('pointerdown', function (e) { dr = { x: e.clientX, y: e.clientY, l: el.offsetLeft, t: el.offsetTop, moved: false }; el.setPointerCapture(e.pointerId); el.classList.add('grab'); });
      el.addEventListener('pointermove', function (e) {
        if (!dr) return; var dx = e.clientX - dr.x, dy = e.clientY - dr.y;
        if (!dr.moved && Math.abs(dx) + Math.abs(dy) < 6) return; dr.moved = true; mcBubble(el, null);
        el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, dr.l + dx)) + 'px'; el.style.top = Math.max(56, Math.min(innerHeight - el.offsetHeight - 70, dr.t + dy)) + 'px';
      });
      function end() {
        if (!dr) return; el.classList.remove('grab');
        if (dr.moved) { try { localStorage.setItem('sr:mc:pos', JSON.stringify({ x: (el.offsetLeft + el.offsetWidth / 2) / innerWidth, y: (el.offsetTop + el.offsetHeight / 2) / innerHeight })); } catch (e) { /* geen opslag */ } }
        else mcTap(el);
        dr = null;
      }
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', function () { dr = null; el.classList.remove('grab'); });
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mcTap(el); } });
      addEventListener('resize', function () { var f = document.getElementById('mc-float'); if (f) mcPlace(f, (f.offsetLeft + f.offsetWidth / 2) / innerWidth, (f.offsetTop + f.offsetHeight / 2) / innerHeight); });
    }
    var k = html.replace(/ src="[^"]*"/, '');
    if (mcFl.key !== k) { mcFl.key = k; var old = el.querySelector('.mc-bub'); el.innerHTML = html; if (old) el.appendChild(old); }
  }
  function mcPlace(el, fx, fy) {
    var w = 92, h = 92;
    el.style.left = Math.max(0, Math.min(innerWidth - w, fx * innerWidth - w / 2)) + 'px';
    el.style.top = Math.max(56, Math.min(innerHeight - h - 70, fy * innerHeight - h / 2)) + 'px';
  }
  function mcTap(el) {
    el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
    var L = mcFl.say; if (!L.length) return;
    mcBubble(el, L[mcFl.i++ % L.length]);
  }
  function mcBubble(el, txt) {
    var b = el.querySelector('.mc-bub'); clearTimeout(mcBubble._t);
    if (!txt) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.className = 'mc-bub'; b.setAttribute('role', 'status'); el.appendChild(b); }
    b.textContent = txt; b.classList.toggle('left', el.offsetLeft > innerWidth / 2); b.classList.toggle('down', el.offsetTop < 200);
    mcBubble._t = setTimeout(function () { if (b.parentNode) b.remove(); }, 4500);
  }
  /* sla nieuw behaalde items één keer op en geef de namen terug (voor het feestje) */
  function mcNew(ann, t) {
    var c = mcCtx(ann, t), ids = Object.keys(c.have), prev = c.m.seen, fresh = [];
    if (prev) fresh = ids.filter(function (id) { return prev.indexOf(id) < 0; });
    if (!prev || fresh.length || (c.m.best || 0) !== S.best) { S.best = c.m.best || 0; c.m.seen = ids; persist({ profile: true }); }
    return fresh.map(function (id) { return window.NRMascot.BY[id].name; });
  }
  function nkXp(ann, t) {
    var done = nkAllStickers(ann, t).length, km = nkTotalKm(t), full = nkBank().fullWeeks + (ann ? nkFullWeeks(ann, t) : 0);
    return Math.round(km * 10) + done * 25 + full * 50;
  }
  var STRAF = [
    'Straf: morgen een rustdag op de bank met je favoriete serie. 🛋️',
    'Straf: tien minuten stretchen terwijl je aan chocola denkt. 🍫',
    'Straf: Célestin wil een foto van jou met je benen omhoog. 📸',
    'Straf: schrijf tien keer "rustig is het nieuwe snel". 😉',
    'Straf: een warme chocomelk drinken en níét gaan lopen. ☕'
  ];
  function nkHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function nkSticker(date) { return STICKERS[nkHash(date + 'nk') % STICKERS.length]; }
  function nkDoneList(ann, t) {
    var out = []; ann.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.state === 'done' && w.date <= t && !w.extra) out.push(w); }); });
    return out;
  }
  /* Spaarpot: stickers en volle weken uit eerdere schema's, zodat XP en het stickerboek blijven optellen
     als je een nieuw schema of een nieuw doel kiest. Staat in je profiel, dus ook in de back-up. */
  function nkBank() {
    var b = S.profile.xpBank;
    if (!b || typeof b !== 'object') {
      b = S.profile.xpBank = { since: null, stickers: [], fullWeeks: 0 };
      if (S.plan) b.since = [S.plan.created, S.plan.startMon].filter(Boolean).sort()[0] || null;
    }
    if (!b.since && S.plan) b.since = S.plan.created || S.plan.startMon;
    return b;
  }
  function core(ws) { return ws.filter(function (w) { return !w.extra; }); }
  function nkFullWeeks(ann, t) {
    var cur = E.currentWeekIdx(S.plan, t), n = 0;
    for (var i = 0; i < cur; i++) { var ws = core(ann.weeks[i].workouts); if (ws.length && ws.every(function (w) { return w.state === 'done' || w.state === 'partial'; })) n++; }
    return n;
  }
  function nkAllStickers(ann, t) {
    var b = nkBank(), have = {}, out = [];
    b.stickers.forEach(function (x) { if (!have[x.d]) { have[x.d] = 1; out.push({ date: x.d, title: x.t }); } });
    if (ann) nkDoneList(ann, t).forEach(function (w) { if (!have[w.date]) { have[w.date] = 1; out.push(w); } });
    return out.sort(function (a, c) { return a.date < c.date ? -1 : 1; });
  }
  /* vóór een nieuw schema: wat je in het oude schema deed in de spaarpot zetten */
  function nkArchive() {
    if (!S.plan) return;
    var t = today(), ann = E.annotate(S.plan, S.acts, t), b = nkBank(), have = {};
    b.stickers.forEach(function (x) { have[x.d] = 1; });
    nkDoneList(ann, t).forEach(function (w) { if (!have[w.date]) b.stickers.push({ d: w.date, t: w.title }); });
    b.fullWeeks += nkFullWeeks(ann, t);
  }
  function nkTotalKm(t) {
    var from = nkBank().since || (S.plan && S.plan.created) || '0000';
    return S.acts.reduce(function (s, a) { var d = E.actYmd(a); return a.sport === 'run' && d >= from && d <= t ? s + a.dist / 1000 : s; }, 0);
  }
  function nkStreak(ann, cur) {
    var n = 0;
    for (var i = cur - 1; i >= 0; i--) {
      var ws = core(ann.weeks[i].workouts); if (!ws.length) break;
      if (ws.every(function (w) { return w.state === 'done' || w.state === 'partial'; })) n++; else break;
    }
    return n;
  }
  /* wat er de afgelopen 8 dagen te veel was */
  function nkFoei(ann, t) {
    var P = ann.paces, reasons = [], planned = {}, since = E.ymd(E.addDays(E.parseYmd(t), -7));
    ann.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) {
      planned[w.date] = 1;
      if (w.date < since || w.date > t || !w.actual) return;
      var dn = fmtD(w.date, { weekday: 'long' });
      if (w.actual.km > w.km * 1.15 && w.actual.km - w.km >= 1) reasons.push('Op ' + dn + ' liep je ' + kmS(w.actual.km) + ' km, terwijl er ' + kmS(w.km) + ' km op het schema stond.');
      if ((w.type === 'easy' || w.type === 'long') && w.actual.pace && w.actual.pace < P.easyFast - 10) reasons.push('Je rustige loop op ' + dn + ' ging in ' + E.fmtPace(w.actual.pace) + '/km. Rustig is écht rustig: niet sneller dan ' + E.fmtPace(P.easyFast) + '/km.');
    }); });
    var extra = {};
    S.acts.forEach(function (a) { var d = E.actYmd(a); if (a.sport === 'run' && d >= since && d <= t && !planned[d] && (!S.plan.created || d >= S.plan.created)) extra[d] = 1; });
    Object.keys(extra).sort().forEach(function (d) { reasons.push('Op ' + fmtD(d, { weekday: 'long' }) + ' liep je, maar dat was een rustdag.'); });
    var cw = ann.weeks[liveWeek(S.plan, t)];
    if (cw && cw.plannedKm > 0 && cw.actualKm > cw.plannedKm * 1.1 + 1) reasons.push('Deze week zit je al op ' + kmS(cw.actualKm) + ' km, het plan is ' + kmS(cw.plannedKm) + ' km.');
    return reasons;
  }
  function weekGoalCard(ann, t) {
    var cur = liveWeek(S.plan, t), wk = ann.weeks[cur]; if (!wk || !core(wk.workouts).length) return '';
    var n = core(wk.workouts).length, d = core(wk.workouts).filter(function (w) { return w.state === 'done' || w.state === 'partial'; }).length, left = n - d;
    var streak = nkStreak(ann, cur) + (left === 0 ? 1 : 0), pk = wk.plannedKm || 0, ak = wk.actualKm || 0, pct = pk > 0 ? Math.min(100, Math.round(ak / pk * 100)) : 0;
    var dots = core(wk.workouts).map(function (w, i) { return '<span class="dot' + (i < d ? ' on' : '') + '">✓</span>'; }).join('');
    var msg = left === 0 ? 'Week compleet! 🎉' + (streak > 1 ? ' Dat is ' + streak + ' weken op rij.' : '') : left === 1 ? 'Nog één training en je week is vol.' : 'Nog ' + left + ' trainingen te gaan deze week.';
    return '<div class="card wk-goal"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0">Deze week</h2>' + (streak ? '<span class="chip">🔥 ' + streak + (streak === 1 ? ' week' : ' weken') + '</span>' : '') + '</div>' +
      '<div class="dots" aria-label="' + d + ' van ' + n + ' trainingen gedaan">' + dots + '</div><p class="small" style="margin:6px 0 8px"><b>' + msg + '</b></p>' +
      '<div class="bar" role="img" aria-label="' + pct + '% van het weekvolume"><i style="width:' + pct + '%"></i></div><span class="small muted">' + kmS(ak) + ' van ' + kmS(pk) + ' km</span></div>';
  }
  function nkBadges(ann, t) {
    var cnt = nkAllStickers(ann, t).length, km = nkTotalKm(t), cur = E.currentWeekIdx(S.plan, t), st = nkStreak(ann, cur), full = nkBank().fullWeeks + nkFullWeeks(ann, t), best = 0;
    S.acts.forEach(function (a) { if (a.sport === 'run' && a.dist / 1000 > best) best = a.dist / 1000; });
    var L = [['👟', 'Eerste training', cnt >= 1], ['🖐️', '5 trainingen', cnt >= 5], ['🔟', '10 trainingen', cnt >= 10], ['🎯', '25 trainingen', cnt >= 25], ['💯', '50 trainingen', cnt >= 50],
      ['🔥', '2 weken op rij', st >= 2], ['🌋', '4 weken op rij', st >= 4], ['☄️', '8 weken op rij', st >= 8],
      ['🛣️', '10 km in één keer', best >= 10], ['🚀', '15 km in één keer', best >= 15], ['🏔️', 'Halve marathon', best >= 21.1], ['🌍', '100 km totaal', km >= 100]];
    return '<h3 style="margin-top:14px">Badges</h3><div class="badges">' + L.map(function (b) { return '<div class="badge ' + (b[2] ? 'on' : 'off') + '"><i aria-hidden="true">' + b[0] + '</i>' + esc(b[1]) + '</div>'; }).join('') + '</div>';
  }
  function nkCards(ann, t, part) {
    if (!ann) return '';
    var nk = isNikki(), h = '', foei = nk && part !== 'book' ? nkFoei(ann, t) : [];
    if (foei.length) {
      h += '<div class="foei" role="alert"><div class="foei-h"><span class="foei-ico" aria-hidden="true">🙅‍♂️</span><div><b>Foei Nikki!</b><br>Dat mag niet van Célestin.</div></div><ul>' + foei.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
        '<p class="small" style="margin:8px 0 0">Te snel te veel is de nummer één oorzaak van blessures. Liever een paar weken saai dan maanden aan de kant.</p>' +
        '<p class="foei-straf">' + esc(STRAF[nkHash(t) % STRAF.length]) + '</p></div>';
    }
    if (part === 'foei') return h;
    var done = nkAllStickers(ann, t), km = nkTotalKm(t), streak = nkStreak(ann, E.currentWeekIdx(S.plan, t));
    var MS = nk ? MILESTONES : MILESTONES_ALL, next = MS.filter(function (m) { return m[0] > km; })[0], got = MS.filter(function (m) { return m[0] <= km; }).pop();
    var xp = nkXp(ann, t), lv = nkLevel(xp), nm = (S.profile.name || '').split(' ')[0];
    h += mascotCard(ann, t) + '<div class="card sticker-card">' +
      '<h2 style="margin-top:0">' + (nm ? esc(nm) + '\'s stickerboek' : 'Stickerboek') + '</h2>' +
      '<p class="muted small" style="margin:0 0 8px">Elke training die je doet zoals hij op het schema staat, levert een sticker op. XP: 10 per km, 25 per training, 50 per week waarin je alles deed. Alles blijft optellen, ook als je een nieuw schema of doel kiest.</p>' +
      (done.length ? '<div class="stickers">' + done.slice(-40).map(function (w) { return '<span title="' + esc(fmtD(w.date, { day: 'numeric', month: 'short' }) + ': ' + w.title) + '">' + nkSticker(w.date) + '</span>'; }).join('') + '</div>' : '<p class="small">Nog leeg. Je eerste sticker komt na je eerste training. 🌟</p>') +
      '<div class="nk-stats"><span><b>' + done.length + '</b> stickers</span><span><b>' + kmS(km) + '</b> km gelopen</span>' + (streak ? '<span>🔥 <b>' + streak + '</b> ' + (streak === 1 ? 'week' : 'weken') + ' alles gedaan</span>' : '') + '</div>' +
      (got ? '<p class="nk-got">' + esc(got[1]) + '</p>' : '') +
      (next ? '<div class="nk-next small">Volgende mijlpaal: ' + next[0] + ' km<div class="bar"><i style="width:' + Math.min(100, Math.round(km / next[0] * 100)) + '%"></i></div></div>' : '') + nkBadges(ann, t) + '</div>';
    return h;
  }
  /* confetti bij een nieuw voltooide training (één keer per training) */
  function nkCelebrate() {
    if (!S.plan || S.demo) return;
    var t = today(), ann = E.annotate(S.plan, S.acts, t), seen = {};
    var lv = nkLevel(nkXp(ann, t)), prevLv = null;
    try { prevLv = +localStorage.getItem('sr:lvl') || null; localStorage.setItem('sr:lvl', lv.n); } catch (e) { /* geen opslag */ }
    try { seen = JSON.parse(localStorage.getItem('sr:nk:seen') || '{}') || {}; } catch (e) { seen = {}; }
    var first = !Object.keys(seen).length, recent = E.ymd(E.addDays(E.parseYmd(t), -3)), fresh = null;
    nkDoneList(ann, t).forEach(function (w) { if (!seen[w.date]) { seen[w.date] = 1; if (!first && w.date >= recent) fresh = w; } });
    try { localStorage.setItem('sr:nk:seen', JSON.stringify(seen)); } catch (e) { /* geen opslag */ }
    var up = prevLv && lv.n > prevLv, nw = mcNew(ann, t), ni = nw.length ? ' Nieuw voor je mascotte: ' + nw.join(', ') + '.' : '';
    if (!fresh && !up && !nw.length) return;
    confetti();
    setTimeout(function () {
      if (!up && !fresh) { toast('🎁 Je mascotte heeft iets nieuws:' + ni.replace(' Nieuw voor je mascotte:', '') + ' Kijk bij Voortgang.'); return; }
      toast(up ? lv.ico + ' Level omhoog! Je bent nu level ' + lv.n + ': ' + lv.name + '.' + ni + (isNikki() ? ' – Célestin' : '')
        : nkSticker(fresh.date) + ' Gelukt! ' + fresh.title + ' staat erop. Nieuwe sticker voor je boek.' + ni + (isNikki() ? ' – Célestin' : ''));
    }, 300);
  }
  function confetti() {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var c = document.createElement('canvas'), ctx = c.getContext('2d'), W = c.width = innerWidth, H = c.height = innerHeight, cols = ['#ff5c8a', '#ffc93c', '#2a6fb0', '#6fd3a6', '#b388ff', '#ff8a3d'];
    c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999';
    document.body.appendChild(c);
    var ps = []; for (var i = 0; i < 140; i++) ps.push({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 12, vy: -6 - Math.random() * 9, r: 4 + Math.random() * 5, a: Math.random() * 6.28, va: (Math.random() - 0.5) * 0.3, c: cols[i % cols.length] });
    var t0 = performance.now();
    (function step(now) {
      var dt = now - t0; ctx.clearRect(0, 0, W, H);
      ps.forEach(function (p) { p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.globalAlpha = Math.max(0, 1 - dt / 2800); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); });
      if (dt < 2800) requestAnimationFrame(step); else c.remove();
    })(t0);
  }
  var snowRun = null;
  function snow(on, mode) {
    var c = document.getElementById('snow');
    if (c && c.getAttribute('data-m') !== mode) { c.remove(); if (snowRun) cancelAnimationFrame(snowRun); snowRun = null; c = null; }
    if (!on || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { if (c) c.remove(); if (snowRun) cancelAnimationFrame(snowRun); snowRun = null; return; }
    if (c) return;
    c = document.createElement('canvas'); c.id = 'snow'; c.setAttribute('data-m', mode); c.setAttribute('aria-hidden', 'true'); document.body.appendChild(c);
    var ctx = c.getContext('2d'), W, H, dpr = Math.min(2, window.devicePixelRatio || 1), flakes = [];
    function size() { W = innerWidth; H = innerHeight; c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    size(); addEventListener('resize', size);
    var wint = mode === 'winter', n = Math.round(wint ? Math.min(110, W / 9) : Math.min(60, W / 18));
    for (var i = 0; i < n; i++) { var z = Math.random(); flakes.push({ x: Math.random() * W, y: Math.random() * H, r: wint ? 0.7 + z * z * 2.9 : 1 + Math.random() * 2.4, v: wint ? 0.2 + z * 0.9 : 0.3 + Math.random() * 0.8, a: wint ? 0.35 + z * 0.6 : 1, p: Math.random() * 6.28 }); }
    var dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
    function tick() {
      if (document.visibilityState === 'visible') {
        ctx.clearRect(0, 0, W, H); ctx.fillStyle = dark ? 'rgba(255,255,255,.75)' : wint ? 'rgb(166,194,225)' : 'rgba(150,175,205,.55)';
        flakes.forEach(function (f) { ctx.globalAlpha = f.a * (dark ? 1 : 0.8); f.y += f.v; f.p += 0.01; f.x += Math.sin(f.p) * 0.35; if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; } ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); });
      }
      snowRun = requestAnimationFrame(tick);
    }
    tick();
  }
  function applyXmas() {
    var m = themeMode(), dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
    document.body.classList.toggle('xmas', m === 'xmas'); document.body.classList.toggle('winter', m === 'winter');
    snow(!!m, m);
    var tc = document.querySelector('meta[name=theme-color]');
    if (tc) tc.setAttribute('content', m === 'winter' ? (dark ? '#142035' : '#ffffff') : '#257de0');
  }
  function winterBanner() {
    var d = new Date(), m = d.getMonth(), day = d.getDate();
    var xm = new Date(d.getFullYear(), 11, 25), days = Math.ceil((xm - new Date(d.getFullYear(), m, day)) / 864e5);
    var L = ['Koud buiten, warm vanbinnen. Lekker lopen vandaag!', 'Muts op, handschoenen aan en gaan.', 'Elke winterkilometer telt dubbel in maart.', 'Na het lopen: warme chocomelk met slagroom.', 'Frisse lucht, rode wangen, sterke benen.'];
    var msg = m === 11 && days > 1 ? 'Nog ' + days + ' nachtjes tot kerst. <span class="w">☕</span> ' + L[day % L.length]
      : m === 11 && days >= -1 ? 'Fijne kerstdagen! Geniet van de rust. <span class="w">☕</span>'
      : (m === 11 && day === 31) || (m === 0 && day === 1) ? 'Gelukkig nieuwjaar! Op naar een mooi loopjaar. ✨'
      : L[day % L.length] + ' <span class="w">☕</span>';
    return '<div class="winter-banner">❄️ ' + msg + (isNikki() ? ' Hup Nikki!' : '') + '</div>';
  }
  function xmasBanner() {
    if (winterOn()) return winterBanner();
    if (!xmasOn()) return '';
    var d = new Date(), y = d.getFullYear(), xm = new Date(d.getMonth() === 0 ? y - 1 : y, 11, 25), days = Math.ceil((xm - new Date(y, d.getMonth(), d.getDate())) / 864e5);
    var msg = days > 1 ? 'Nog ' + days + ' nachtjes slapen tot kerst! 🎄' : days === 1 ? 'Morgen is het kerst! 🎄' : days === 0 ? 'Vrolijk kerstfeest! 🎅' : d.getMonth() === 0 ? 'Gelukkig nieuwjaar! Op naar een mooi loopjaar. ✨' : 'Fijne feestdagen! ⛄';
    return '<div class="xmas-banner">' + msg + (isNikki() ? ' Ho-ho-hup Nikki!' : '') + '</div>';
  }

  function isNikki() { return /^\s*nik+i/i.test(S.profile.name || '') || /[?&]nikki\b/.test(location.search); }
  function cheer(w) {
    if (!isNikki() || !w) return '';
    var h = 0; for (var i = 0; i < w.date.length; i++) h = (h * 31 + w.date.charCodeAt(i)) >>> 0;
    var L = xmasOn() ? XMAS_CHEER.concat(CHEER) : winterOn() ? WINTER_CHEER.concat(CHEER) : CHEER;
    return '<div class="notice ok" style="margin:8px 0 0"><b class="k">' + (xmasOn() ? '🎄' : winterOn() ? '❄️' : '💛') + '</b>' + esc(L[h % L.length]) + ' <span class="muted">– Célestin</span></div>';
  }
  function notesBox() {
    if (!S.notes.length) return '';
    return '<div class="notice ok"><b class="k">Schema bijgesteld</b>' + esc(S.notes[0]) + (S.notes.length > 1 ? ' <span class="muted">(+' + (S.notes.length - 1) + ' meer bij Meer → Schema beheren)</span>' : '') + ' <button class="x" data-a="notes-x" aria-label="Sluiten">✕</button></div>';
  }
  function maxHr() { if (S.profile.maxHr) return S.profile.maxHr; var m = E.estimateMaxHr(S.acts, { maxHr: null }); return m && m !== 190 ? m : null; }
  function scoreChip(a, small) {
    var c = a.score >= 75 ? 'ok' : a.score >= 60 ? 'warn' : 'bad';
    if (small) return '<span class="score" style="background:var(--' + c + ')" title="' + esc(a.label) + '">' + a.score + '</span>';
    return '<span class="chip" style="border-color:var(--' + c + ');color:var(--' + c + ');font-weight:700">' + a.score + ' · ' + esc(a.label) + '</span>';
  }
  function lastDone(ann) {
    var t = today(), best = null;
    ann.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if ((w.state === 'done' || w.state === 'partial') && w.date <= t && E.dayDiff(E.parseYmd(w.date), E.parseYmd(t)) <= 7) best = w; }); });
    return best;
  }

  /* ---------- gelopen per stap ---------- */
  function flatSteps(steps) {
    var out = [];
    steps.forEach(function (s) { if (s.kind === 'repeat') { for (var i = 0; i < s.times; i++) out = out.concat(flatSteps(s.steps)); } else out.push(s); });
    return out;
  }
  function lapTable(w, laps) {
    var plan = flatSteps(w.steps), match = plan.length === laps.length && plan.length > 1;
    var hitN = 0, workN = 0;
    var rows = laps.map(function (l, i) {
      var pace = l.d > 0 ? l.t / (l.d / 1000) : null, st = match ? plan[i] : null, mark = '';
      if (st && pace && isFinite(st.lo) && isFinite(st.hi)) {
        var lo = Math.min(st.lo, st.hi), hi = Math.max(st.lo, st.hi);
        var ok = pace >= lo - 3 && pace <= hi + 3;
        if (st.kind === 'work') { workN++; if (ok) hitN++; }
        mark = ok ? '<span style="color:var(--ok)">✓</span>' : pace < lo ? '<span style="color:var(--warn)">sneller</span>' : '<span style="color:var(--warn)">langzamer</span>';
      }
      return '<tr><td>' + (i + 1) + '</td><td class="n">' + (l.d >= 1000 ? kmS(l.d / 1000) + ' km' : l.d + ' m') + '</td><td class="n">' + E.fmtTime(l.t) + '</td><td class="n">' + (pace ? E.fmtPace(pace) : '–') + '</td>' +
        (match ? '<td class="n muted">' + (st && isFinite(st.lo) ? E.fmtPace(Math.min(st.lo, st.hi)) + '–' + E.fmtPace(Math.max(st.lo, st.hi)) : '–') + '</td><td>' + mark + '</td>' : '') + '<td class="n">' + (l.hr || '–') + '</td></tr>';
    }).join('');
    var head = '<tr><th>#</th><th class="n">Afstand</th><th class="n">Tijd</th><th class="n">Tempo</th>' + (match ? '<th class="n">Doel</th><th></th>' : '') + '<th class="n">Hs</th></tr>';
    var sum = match && workN ? hitN + ' van ' + workN + ' tempo-stukken binnen het doel' : match ? 'Per stap vergeleken met het doel' : 'Per ronde (de rondes vallen niet samen met de stappen van de training)';
    return '<div class="sec"><div class="sh">Wat je liep</div><div class="small muted" style="margin-bottom:4px">' + esc(sum) + '</div><div class="tw"><table class="small"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></div>';
  }

  /* ---------- losse training aanpassen ---------- */
  /* Grenzen voor een zelf gekozen afstand. Gewoon: per loop hooguit +25% (max. +3 km), de week hooguit +10%
     (de bekende 10%-regel), lange duurloop nooit boven het maximum van je doel. Nikki: per loop +10% (max. +1 km)
     en de week hooguit +5%. Korter mag altijd, tot 3 km. */
  function kmLimits(w) {
    var nk = isNikki(), base = w.baseKm || w.km, G = E.GOALS[S.plan.spec.goal] || {}, wk = null;
    S.plan.weeks.forEach(function (x) { if (x.workouts.some(function (y) { return y.date === w.date; })) wk = x; });
    var per = nk ? Math.min(base * 1.10, base + 1) : Math.min(base * 1.25, base + 3);
    if (w.type === 'long' && G.longCap) per = Math.min(per, Math.max(base, G.longCap));
    var max = per;
    if (wk) {
      var wBase = wk.workouts.reduce(function (t, x) { return t + (x.baseKm || x.km); }, 0);
      var others = wk.workouts.reduce(function (t, x) { return x.date === w.date ? t : t + x.km; }, 0);
      max = Math.min(max, wBase * (nk ? 1.05 : 1.10) - others);
    }
    max = Math.max(base, Math.floor(max * 2) / 2);
    return { base: base, min: Math.min(base, 3), max: max, nk: nk };
  }
  function kmCtl(w, orig) {
    if (w.extra) return '';
    if (!(w.type === 'easy' || w.type === 'long') || w.period || w.ramp) return '';
    var L = kmLimits(w), cur = w.km;
    return '<div class="kmrow"><span class="small muted">Afstand</span><button class="btn kmb" data-a="wo-km" data-o="' + orig + '" data-km="' + Math.max(L.min, Math.ceil(cur * 2) / 2 - 0.5) + '" aria-label="Halve kilometer korter"' + (cur <= L.min ? ' disabled' : '') + '>−</button>' +
      '<b class="kmv">' + kmS(cur) + ' km</b><button class="btn kmb" data-a="wo-km" data-o="' + orig + '" data-km="' + (Math.floor(cur * 2) / 2 + 0.5) + '" aria-label="Halve kilometer langer">+</button>' +
      '<span class="small muted">' + (L.nk ? 'Célestin staat tot ' : 'verstandig tot ') + kmS(L.max) + ' km</span></div>';
  }
  function kmSet(orig, km) {
    var w = null; S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (x) { if ((x.orig || x.date) === orig) w = x; }); });
    if (!w) return;
    var L = kmLimits(w);
    if (km > L.max + 0.01) {
      toast(L.nk ? '🙅‍♂️ Foei Nikki! Langer dan ' + kmS(L.max) + ' km mag niet van Célestin. Je wordt sterker van rust, niet van extra kilometers.'
        : 'Langer is niet verstandig: hooguit ' + kmS(L.max) + ' km. Meer dan 10% extra per week of 25% per loop verhoogt de kans op een blessure.');
      return;
    }
    km = Math.max(L.min, km);
    try { S.plan = E.editKm(S.plan, orig, Math.abs(km - L.base) < 0.05 ? null : km, today()); } catch (e) { toast(e.message); return; }
    S.keepOpen = { from: 'wo-' + w.date, to: 'wo-' + w.date };
    persist({ plan: true }); render();
  }
  function canCatchUp(w, t) { return w.state === 'missed' && w.type !== 'race' && E.ymd(E.mondayOf(E.parseYmd(w.date))) === E.ymd(E.mondayOf(E.parseYmd(t))); }
  function freeDays(w, t) {
    var mon = E.mondayOf(E.parseYmd(w.date)), out = [], taken = {};
    S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (x) { if (x !== w && (x.orig || x.date) !== (w.orig || w.date)) taken[x.date] = x.type; }); });
    for (var i = 0; i < 7; i++) { var dd = E.ymd(E.addDays(mon, i)); if (dd >= t && dd !== w.date) out.push({ d: dd, i: i, taken: taken[dd] }); }
    return out;
  }
  /* op een andere dag gelopen dan gepland: die loop alsnog als deze training laten tellen */
  function linkCtl(w, t) {
    var orig = w.orig || w.date;
    if (w.linked) return '<div class="sec"><div class="small muted" style="margin:0 0 6px">Stond gepland op ' + esc(fmtD(w.linked, { weekday: 'long' })) + '; je hebt deze loop eraan gekoppeld.</div><button class="btn" data-a="wo-unlink" data-o="' + orig + '">Koppeling weghalen</button></div>';
    if (w.actual || w.extra || w.type === 'race' || !w.state) return '';
    var mon = E.mondayOf(E.parseYmd(w.date)), byD = runsByDay(), bezet = {}, k = '';
    S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (x) { bezet[x.date] = 1; }); });
    for (var i = 0; i < 7; i++) {
      var d = E.ymd(E.addDays(mon, i)), km = (byD[d] || []).reduce(function (s, a) { return s + a.dist / 1000; }, 0);
      if (d < t && km && !bezet[d]) k += '<button type="button" class="btn" data-a="wo-link" data-o="' + orig + '" data-to="' + d + '">' + esc(fmtD(d, { weekday: 'long' })) + ' · ' + kmS(km) + ' km</button>';
    }
    return k ? '<div class="sec"><div class="sh">Op een andere dag gelopen?</div><div class="small muted" style="margin:0 0 6px">Tik op je loop, dan telt die als deze training:</div><div class="row">' + k + '</div></div>' : '';
  }
  function woLink(orig, to) {
    try { S.plan = to ? E.linkRun(S.plan, orig, to, today()) : E.unlinkRun(S.plan, orig, today()); } catch (e) { toast(e.message); return; }
    persist({ plan: true }); render(); toast(to ? 'Gekoppeld: je loop telt nu als deze training.' : 'Koppeling weggehaald.'); if (to) setTimeout(nkCelebrate, 1500);
  }
  function editCtl(w) {
    var t = today(), L0 = linkCtl(w, t);
    if (canCatchUp(w, t)) {
      var fd = freeDays(w, t).filter(function (x) { return !x.taken; }), o = w.orig || w.date, v = missAdvice(E.annotate(S.plan, S.acts, t), t)[o];
      return L0 + '<div class="sec"><div class="sh">Gemist?</div>' + (v ? '<p class="small" style="margin:0 0 6px">' + advText(v, t) + '</p><div class="row" style="margin:0 0 10px">' + advBtn(w, v, t) + '</div>' : '') + (fd.length ? '<div class="small muted" style="margin:0 0 6px">Zelf kiezen, op een vrije dag later deze week:</div><div class="days">' +
        fd.map(function (x) { return '<button type="button" data-a="wo-edit" data-o="' + o + '" data-x="move" data-to="' + x.d + '">' + esc(x.d === t ? 'Vandaag' : E.DOW[x.i] + ' ' + E.parseYmd(x.d).getDate()) + '</button>'; }).join('') + '</div>' : '') +
        (v && v.act === 'skip' ? '' : '<div class="small muted" style="margin:10px 0 6px">Of sla hem over. Dan telt hij niet meer mee in deze week:</div><div class="row"><button class="btn" data-a="wo-edit" data-o="' + o + '" data-x="skip">Overslaan</button></div>') + '</div>';
    }
    if (w.type === 'race' || (w.state !== 'today' && w.state !== 'upcoming')) return L0;
    var orig = w.orig || w.date, mon = E.mondayOf(E.parseYmd(w.date)), h = L0;
    var days = '';
    for (var i = 0; i < 7; i++) {
      var dd = E.ymd(E.addDays(mon, i));
      if (dd < t || dd === w.date) continue;
      days += '<button type="button" data-a="wo-edit" data-o="' + orig + '" data-x="move" data-to="' + dd + '">' + esc(E.DOW[i]) + ' ' + E.parseYmd(dd).getDate() + '</button>';
    }
    h += '<div class="sec"><div class="sh">Aanpassen</div>';
    h += '<div class="row">';
    if (w.extra) {
      h += '<button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="short">Korter (2/3)</button><button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="skip">Verwijderen</button></div>';
      if (days) h += '<div class="small muted" style="margin:10px 0 6px">Verplaatsen naar een andere dag zonder training:</div><div class="days">' + days + '</div>';
      return h + '</div>';
    }
    if (!w.period) {
      if (w.edited !== 'easy' && w.type !== 'easy') h += '<button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="easy">Maak rustig</button>';
      if (!w.isShort) h += '<button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="short">Korter (2/3)</button>';
    }
    h += '<button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="skip">Overslaan</button>';
    if (w.kmSet || w.isShort || (w.edited && (w.edited !== 'move' || orig >= t))) h += '<button class="btn" data-a="wo-edit" data-o="' + orig + '" data-x="">Origineel terug</button>';
    h += '</div>' + kmCtl(w, orig);
    if (days) h += '<div class="small muted" style="margin:10px 0 6px">Verplaatsen naar (staat daar al een training, dan wisselen ze om):</div><div class="days">' + days + '</div>';
    return h + '</div>';
  }
  function editWo(orig, act, to, quiet) {
    if (!S.plan) return;
    try { S.plan = E.editWorkout(S.plan, orig, act || null, to || null, today()); } catch (e) { toast(e.message); return; }
    var d = to || orig; if (!quiet) S.keepOpen = { from: 'wo-' + orig, to: 'wo-' + d };
    S.plan.weeks.forEach(function (wk) { if (d >= wk.start && d <= E.ymd(E.addDays(E.parseYmd(wk.start), 6))) S.openWk = wk.idx; });
    persist({ plan: true }); render();
    if (quiet) { document.querySelectorAll('#view details.tl[data-k="wo-' + d + '"],#view details.tl[data-k="wo-' + orig + '"]').forEach(function (x) { x.open = false; }); }
    else if (act === 'move') { var mv = document.querySelector('#view details[data-k="wo-' + d + '"]'); if (mv) mv.scrollIntoView({ block: 'center' }); }
    if (act === 'move') S.exAdd = null;
    toast({ move: 'Training verplaatst.', easy: 'Training is nu een rustige loop.', short: 'Training ingekort.', skip: 'Training overgeslagen. In de kalender kun je hem terugzetten.', unskip: 'Training staat er weer.' }[act] || 'Training staat weer zoals in het schema.');
  }

  /* ---------- blessure of rustiger aan ---------- */
  var PER_INFO = {
    rustig: 'Alle trainingen worden rustige loopjes, 75% van de afstand. Voor als je moe bent, ziek bent geweest of ergens iets voelt.',
    herstel: 'Korte rustige loopjes: de helft van de afstand, hooguit 5 km. Om na een blessure voorzichtig weer te beginnen.',
    rust: 'Geen trainingen. Na een rustperiode of blessure van 5 dagen of langer is de eerste week erna een rustige opbouw (80%, geen tempo).'
  };
  function periodCard() {
    var t = today(), p = E.activePeriod(S.plan, t), lab = function (m) { return E.PERIOD[m].label; };
    if (p) {
      var started = p.from <= t;
      return '<div class="notice"><b class="k">' + esc(lab(p.mode)) + '</b>' + (started ? 'sinds ' : 'vanaf ') + esc(fmtD(p.from, { day: 'numeric', month: 'long' })) + (p.to ? ', tot en met ' + esc(fmtD(p.to, { day: 'numeric', month: 'long' })) : ', tot je zegt dat je weer fit bent') + '. ' + esc(PER_INFO[p.mode]) +
        '<div class="row" style="margin-top:8px"><button class="btn primary" data-a="per-stop">' + (started ? 'Ik ben weer fit' : 'Toch niet') + '</button>' + (p.to ? '<button class="btn" data-a="per-ext">Week verlengen</button>' : '') + '</div></div>';
    }
    var f = S.perForm || (S.perForm = { mode: 'rustig', from: t, to: '' });
    return '<details class="card" style="margin:10px 0"><summary style="cursor:pointer;font-weight:650">Geblesseerd of even rustiger aan?</summary>' +
      '<p class="muted small" style="margin:8px 0">Pas een periode aan in plaats van losse trainingen. Je schema, agenda en Garmin passen zich vanzelf aan; daarna gaat het schema verder.</p>' +
      '<div class="grid g3"><label class="f">Wat wil je<select data-per="mode">' + ['rustig', 'herstel', 'rust'].map(function (m) { return '<option value="' + m + '"' + (f.mode === m ? ' selected' : '') + '>' + esc(lab(m)) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Vanaf<input type="date" data-per="from" min="' + t + '" value="' + esc(f.from) + '"></label>' +
      '<label class="f">Tot en met (leeg = weet ik nog niet)<input type="date" data-per="to" min="' + t + '" value="' + esc(f.to) + '"></label></div>' +
      '<p class="small muted" style="margin:8px 0" id="per-info">' + esc(PER_INFO[f.mode]) + '</p>' +
      '<button class="btn primary" data-a="per-set">Toepassen</button>' +
      '<p class="muted small" style="margin:8px 0 0">Pijn die na een paar dagen rust niet minder wordt? Laat het nakijken door een fysiotherapeut of huisarts.</p></details>';
  }
  function setPeriod(per) {
    if (per && per.to && per.to < per.from) { toast('De einddatum ligt vóór de begindatum.'); return; }
    S.plan = E.setPeriod(S.plan, per, today()); S.perForm = null;
    persist({ plan: true }); render();
    toast(per ? E.PERIOD[per.mode].label + ' staat aan. Je schema is aangepast.' : 'Je schema gaat weer verder zoals gepland.');
  }

  function weekDaysRow(plan, wk, cur) {
    if (wk.idx < cur || wk.kind === 'race') return '';
    var base = plan.spec.days, ov = plan.spec.weekDays && plan.spec.weekDays[wk.idx];
    var cur7 = ov ? ov.days : (core(wk.workouts).length ? core(wk.workouts).map(function (w) { return (E.parseYmd(w.date).getDay() + 6) % 7; }) : base);
    var mon = E.parseYmd(wk.start), t = E.parseYmd(today());
    var h = '<div class="wkdays"><div class="small muted" style="font-weight:600;margin:6px 0">Loopdagen deze week' + (ov ? ' <span class="muted">(aangepast)</span>' : '') + '</div><div class="days">';
    E.DOW.forEach(function (d, i) {
      var past = E.addDays(mon, i) < t, on = cur7.indexOf(i) >= 0;
      h += '<button type="button" data-a="wkday" data-w="' + wk.idx + '" data-d="' + i + '" aria-pressed="' + on + '"' + (past ? ' disabled style="opacity:.4"' : '') + '>' + esc(d) + '</button>';
    });
    h += '</div>';
    var lw = wk.workouts.find(function (w) { return w.type === 'long'; });
    var curLong = ov && cur7.indexOf(ov.longDay) >= 0 ? ov.longDay : lw ? (E.parseYmd(lw.date).getDay() + 6) % 7 : (cur7.indexOf(plan.spec.longDay) >= 0 ? plan.spec.longDay : Math.max.apply(null, cur7));
    h += '<div class="small muted" style="font-weight:600;margin:10px 0 6px">Lange duurloop deze week op</div><div class="days">';
    cur7.slice().sort(function (a, b) { return a - b; }).forEach(function (i) {
      var past = E.addDays(mon, i) < t;
      h += '<button type="button" data-a="wklong" data-w="' + wk.idx + '" data-d="' + i + '" aria-pressed="' + (i === curLong) + '"' + (past ? ' disabled style="opacity:.4"' : '') + '>' + esc(E.DOW[i]) + '</button>';
    });
    h += '</div>';
    if (ov && wk.plannedKm > wk.targetKm * 1.1) h += '<div class="notice" style="margin:8px 0"><b class="k">Let op</b>Met deze dagen kom je op ' + kmS(wk.plannedKm) + ' km, meer dan het weekdoel van ' + kmS(wk.targetKm) + ' km. De lange duurloop is daarvoor korter gemaakt. Laat liever een dag vallen als je het rustig wilt opbouwen.</div>';
    return h + '<p class="muted small" style="margin:6px 0 10px">Tik op een dag om hem aan of uit te zetten, en kies daaronder de dag van de lange duurloop. Alleen deze week wordt opnieuw ingedeeld, het volume blijft gelijk.</p></div>';
  }
  /* loopdagen van een week zoals ze in de knoppen staan (zonder zelf toegevoegde extra loopjes) */
  function weekDays(plan, wk, ov) {
    if (ov) return ov.days.slice();
    var l = core(wk.workouts).map(function (x) { return (E.parseYmd(x.date).getDay() + 6) % 7; });
    return l.length ? l : plan.spec.days.slice();
  }
  function toggleWeekDay(w, d) {
    var plan = S.plan, wk = plan.weeks[w], ov = plan.spec.weekDays && plan.spec.weekDays[w];
    var days = weekDays(plan, wk, ov);
    var i = days.indexOf(d); if (i >= 0) days.splice(i, 1); else days.push(d);
    if (days.length < 2) { toast('Minimaal 2 loopdagen per week.'); return; }
    if (days.length > 6) { toast('Maximaal 6 loopdagen per week, je hebt rust nodig.'); return; }
    if (isNikki() && days.length > 3 && i < 0) { toast('🙅‍♂️ Foei Nikki! Meer dan 3 loopdagen mag niet van Célestin.'); return; }
    var longDay = ov && days.indexOf(ov.longDay) >= 0 ? ov.longDay : (days.indexOf(plan.spec.longDay) >= 0 ? plan.spec.longDay : days.slice().sort(function (a, b) { return a - b; }).pop());
    S.plan = E.setWeekDays(plan, w, days, longDay, today(), isNikki()); S.openWk = w; S.keepOpen = { from: 'wkedit-' + w, to: 'wkedit-' + w };
    persist({ plan: true }); render();
    if (days.length < 3) toast('Let op: met 2 loopdagen wordt elke training langer en zwaarder.');
  }
  function setWeekLong(w, d) {
    var plan = S.plan, wk = plan.weeks[w], ov = plan.spec.weekDays && plan.spec.weekDays[w];
    var days = weekDays(plan, wk, ov);
    if (days.indexOf(d) < 0) days.push(d);
    S.plan = E.setWeekDays(plan, w, days, d, today(), isNikki()); S.openWk = w; S.keepOpen = { from: 'wkedit-' + w, to: 'wkedit-' + w };
    persist({ plan: true }); render();
    toast('Lange duurloop staat nu op ' + DOW_LONG[d] + '. De andere trainingen van die week zijn opnieuw ingedeeld; losse aanpassingen in die week vervallen.');
  }
  /* ---------- uitleg per training (waarom en hoe) ---------- */
  var WHY = {
    easy: ['Rustige kilometers bouwen je basis: hart, bloedvaten en pezen worden sterker zonder dat je lang moet herstellen. Het grootste deel van je training hoort zo te voelen.', 'Je kunt in hele zinnen praten. Gaat het te snel, wandel dan even; dat is prima.'],
    long: ['De lange duurloop leert je lichaam lang door te gaan: meer uithoudingsvermogen en zuiniger met energie. Dit is de belangrijkste training van de week.', 'Begin rustiger dan je denkt en houd het tempo gelijk. Neem water mee als je langer dan 75 minuten loopt.'],
    fartlek: ['Korte versnellingen tussen rustig lopen maken je sneller en soepeler, zonder dat het een zware training wordt.', 'Versnel tot een stevig maar beheerst tempo en loop daarna echt rustig bij.'],
    tempo: ['Lopen rond je drempel verlegt het punt waarop je verzuurt. Daardoor houd je een hoger tempo langer vol.', 'Comfortabel hard: je kunt nog een paar woorden zeggen, geen zinnen. Niet sneller dan het doeltempo.'],
    intervals: ['Harde blokken met herstel ertussen vergroten je VO2max, je motor. Daardoor voelt elk ander tempo makkelijker.', 'Loop elk blok even snel; het laatste moet net zo lukken als het eerste. Herstel wandelend of dribbelend.'],
    race: ['Hier heb je naartoe gewerkt.', 'Start iets rustiger dan je doeltempo en versnel pas in het laatste deel.']
  };
  function whyHtml(w) {
    var y = WHY[w.type]; if (!y) return '';
    return '<div class="sec why"><div class="sh">Waarom deze training</div><p>' + esc(y[0]) + '</p><div class="sh">Zo loop je hem</div><p>' + esc(y[1]) + '</p></div>';
  }
  function onWatch(w) {
    var I = window.LCIcu, t = today();
    if (!I || !I.configured() || !I.wanted() || w.date < t) return false;
    return E.dayDiff(E.parseYmd(t), E.parseYmd(w.date)) <= 6;
  }
  function woBody(w) {
    var act = w.actual, st = w.state || 'upcoming', ana = act && (st === 'done' || st === 'partial') ? E.analyzeWorkout(w, maxHr()) : null, b = '';
    /* kun je iets doen, dan bovenaan; is het alleen uitleg, dan onderaan */
    var sam = S.tab === 'schema' && (st === 'today' || st === 'upcoming') && !act ? duoKal(w.date, w) : '', kn = sam.indexOf('<button') >= 0;
    if (st === 'today') b += cheer(w);
    b += '<div class="k" style="margin-top:4px">' + esc(keyLine(w)) + '</div>';
    if (act) b += '<div class="g" style="margin-top:4px">Gelopen: <b>' + kmS(act.km) + ' km</b>' + (act.pace ? ' · ' + E.fmtPace(act.pace) + '/km' : '') + (act.hr ? ' · ♥ ' + act.hr : '') + '</div>';
    else if (onWatch(w)) b += '<div class="small" style="margin-top:4px;color:var(--ok)">⌚ Staat op je Garmin</div>';
    if (ana) b += '<div class="sec"><div class="sh">Analyse ' + scoreChip(ana) + '</div><ul class="notes">' + ana.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
    if (act && act.laps && act.laps.length) b += lapTable(w, act.laps);
    b += duoNote(w) + (kn ? sam : '') + '<div class="sec"><div class="sh">Stappen</div><ul class="steps">' + stepLines(w.steps) + '</ul></div>';
    if (!act) b += whyHtml(w);
    if (sam && !kn) b += sam;
    b += editCtl(w);
    return b;
  }
  function stIco(w) {
    var st = w.state || 'upcoming';
    return st === 'done' ? '<span class="ti ok" title="Gedaan">✓</span>' : st === 'partial' ? '<span class="ti part" title="Deels gedaan">◐</span>' : st === 'missed' ? '<span class="ti miss" title="Gemist">✕</span>' : '';
  }
  function woTile(w) {
    var st = w.state || 'upcoming', badge = w.period ? E.PERIOD[w.period].label : w.duo ? 'samen' : w.edited ? 'aangepast' : '';
    var canDrag = w.type !== 'race' && (st === 'today' || st === 'upcoming');
    return '<details class="tl t-' + esc(w.type) + (canDrag ? ' drag' : '') + '" data-k="wo-' + esc(w.date) + '"' + (canDrag ? ' data-o="' + esc(w.orig || w.date) + '" data-date="' + esc(w.date) + '"' : '') + (st === 'today' && !w.actual ? ' open' : '') + '><summary><span class="tb"></span><span class="tt"><b>' + esc(w.title) + '</b><small>' + kmS(w.km) + ' km' + (badge ? ' · ' + esc(badge) : '') + '</small></span>' + stIco(w) + '</summary><div class="tbody">' + woBody(w) + '</div></details>';
  }
  function actName(a) { return a.name || 'Hardlopen'; }
  function actTile(a) {
    return '<div class="tl t-act"><div class="ts"><span class="tb"></span><span class="tt"><b>' + esc(actName(a)) + '</b><small>' + kmS(a.dist / 1000) + ' km · ' + E.fmtTime(a.dur) + '</small></span><span class="ti ok">✓</span></div></div>';
  }
  function runsByDay() {
    var m = {};
    S.acts.forEach(function (a) { if (a.sport && a.sport !== 'run') return; var d = E.actYmd(a); (m[d] = m[d] || []).push(a); });
    return m;
  }
  function ring(p, sz) {
    var r = 22, c = 2 * Math.PI * r, o = c * (1 - Math.max(0, Math.min(1, p)));
    return '<svg class="ring" viewBox="0 0 56 56" width="' + sz + '" height="' + sz + '" aria-hidden="true"><circle cx="28" cy="28" r="22" fill="none" stroke="var(--surface-2)" stroke-width="7"/>' +
      (p > 0 ? '<circle cx="28" cy="28" r="22" fill="none" stroke="var(--ok)" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + o.toFixed(1) + '" transform="rotate(-90 28 28)"/>' : '') + '</svg>';
  }

  /* ---------- weervoorstel: beste uur voor de training van vandaag ---------- */
  var WX = { hourly: null, daily: null, at: 0, busy: false };
  function wxVrij(t) { try { return localStorage.getItem('sr:wxvrij') === t; } catch (e) { return false; } }
  function wxLoad() {
    var p = (window.SR_CONFIG || {}).weer;
    if (!p || WX.busy || (WX.hourly && Date.now() - WX.at < 30 * 60000)) return;
    WX.busy = true;
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + p.lat + '&longitude=' + p.lon + '&hourly=precipitation_probability,precipitation,temperature_2m,wind_speed_10m&daily=sunrise,sunset&timezone=Europe%2FAmsterdam&forecast_days=4')
      .then(function (r) { if (!r.ok) throw new Error('weer ' + r.status); return r.json(); })
      .then(function (j) { WX.hourly = j.hourly; WX.daily = j.daily || null; WX.at = Date.now(); wxPaint(); })
      .catch(function () { /* geen weer (offline): dan geen voorstel */ })
      .then(function () { WX.busy = false; });
  }
  function wxHtml() {
    var t = today(), dow = E.parseYmd(t).getDay(), vrij = wxVrij(t);
    if (!WX.hourly || Date.now() - WX.at > 3 * 3600000) return '';
    var wd = dow === 0 || dow === 6, lang = wd ? wxLong() : null;
    var b = lang && lang.w.date === t ? window.LCExtra.besteLoopBlok(WX.hourly, t, new Date(), lang.uren) : window.LCExtra.besteLoopUur(WX.hourly, t, new Date(), vrij); if (!b) return '';
    return '<div class="wx"><span aria-hidden="true">' + (b.kans >= 60 ? '☔️' : '🌤️') + '</span><div><b>Beste moment vandaag: ' + (b.uur < 10 ? '0' : '') + b.uur + ':00</b><small>' + Math.round(b.kans) + '% kans op regen · ' + Math.round(b.temp) + '° · wind ' + Math.round(b.wind) + ' km/u</small></div>' +
      (wd ? '' : '<button class="btn" data-a="wx-vrij" aria-pressed="' + vrij + '">' + (vrij ? 'Alleen avond' : 'Ook overdag') + '</button>') + '</div>';
  }
  /* alleen dit blokje verversen, zodat de rest van het scherm niet verspringt */
  function wxPaint() {
    var el = document.getElementById('wx'), el2 = document.getElementById('wxw');
    if (el) el.innerHTML = wxHtml(); if (el2) el2.innerHTML = wxWeekend();
    var el3 = document.getElementById('wxb'); if (el3 && bkOn()) el3.innerHTML = bkCardInner(today());
  }
  /* de lange duurloop van dit weekend die nog gelopen moet worden, met de verwachte duur in uren */
  function wxLong() {
    if (!S.plan) return null;
    var t = today(), za = E.ymd(E.addDays(E.mondayOf(E.parseYmd(t)), 5)), zo = E.ymd(E.addDays(E.parseYmd(za), 1)), ann = E.annotate(S.plan, S.acts, t), all = [], w = null;
    ann.weeks.forEach(function (wk) { all = all.concat(wk.workouts); });
    all.forEach(function (x) { if (x.type === 'long' && (x.date === za || x.date === zo) && (x.state === 'today' || x.state === 'upcoming')) w = x; });
    return w ? { w: w, za: za, zo: zo, all: all, uren: w.km * ann.paces.easySlow / 3600 } : null;
  }
  /* donderdag t/m zaterdag: is de lange duurloop beter op zaterdag of op zondag? */
  function wxWeekend() {
    var t = today(), L = wxLong(), X = window.LCExtra, nu = new Date();
    if (!L || t > L.za || t < E.ymd(E.addDays(E.parseYmd(L.za), -2)) || !WX.hourly || Date.now() - WX.at > 3 * 3600000) return '';
    var w = L.w, ander = w.date === L.za ? L.zo : L.za, a = X.besteLoopBlok(WX.hourly, w.date, nu, L.uren), b = X.besteLoopBlok(WX.hourly, ander, nu, L.uren);
    var op = L.all.filter(function (x) { return x.date === ander; })[0];
    if (!b && !a) return '';
    if (op && op.type === 'race') b = null;
    function dag(d) { return d === L.za ? 'zaterdag' : 'zondag'; }
    function uur(x) { return (x.uur < 10 ? '0' : '') + x.uur + ':00'; }
    function regel(d, x) { return x ? '<small>' + (d === L.za ? 'Zaterdag ' : 'Zondag ') + uur(x) + ' · ' + Math.round(x.kans) + '% kans op regen · ' + Math.round(x.temp) + '° · wind ' + Math.round(x.wind) + ' km/u</small>' : ''; }
    var wissel = b && (!a || a.score - b.score >= 15), best = wissel ? b : a; if (!best) return ''; // klein verschil: gewoon laten staan
    var h = '<div class="card wxw"><div class="tag">Lange duurloop · ' + kmS(w.km) + ' km</div><div class="wx"><span aria-hidden="true">' + (best.kans >= 60 ? '☔️' : '🌤️') + '</span><div><b>' +
      (wissel ? 'Beter op ' + dag(ander) + ', start ' + uur(b) : 'Blijf bij ' + dag(w.date) + ', start ' + uur(a)) + '</b>' + (w.date === L.za ? regel(L.za, a) + regel(L.zo, b) : regel(L.za, b) + regel(L.zo, a)) + '</div></div>';
    if (best.kans >= 60) h += '<p class="small" style="margin:0 0 8px">Beide dagen is er flinke kans op regen. Kijk op de dag zelf nog een keer.</p>';
    if (wissel) {
      var buur = [E.ymd(E.addDays(E.parseYmd(ander), -1)), E.ymd(E.addDays(E.parseYmd(ander), 1))];
      var zwaar = L.all.filter(function (x) { return buur.indexOf(x.date) >= 0 && x.date !== w.date && ['tempo', 'intervals', 'fartlek', 'race'].indexOf(x.type) >= 0; })[0];
      if (zwaar) h += '<p class="small ex-warn">Let op: ' + esc(fmtD(zwaar.date, { weekday: 'long' })) + ' staat er ook een zware training (' + esc(zwaar.title) + '). Twee zware dagen achter elkaar geeft meer kans op een blessure.</p>';
      if (op && op.extra) h += '<p class="small muted" style="margin:0">Op ' + dag(ander) + ' staat al een extra loop. Haal die eerst weg in Kalender als je wilt ruilen.</p>';
      else h += '<button class="btn primary" data-a="wo-edit" data-o="' + (w.orig || w.date) + '" data-x="move" data-to="' + ander + '">' + (op ? 'Wissel met ' + esc(op.title) + ' op ' + dag(ander) : 'Verplaats naar ' + dag(ander)) + '</button>';
    }
    return h + '<p class="small muted" style="margin:8px 0 0">Gerekend met ongeveer ' + (Math.round(L.uren * 4) / 4).toString().replace('.', ',') + ' uur lopen. De verwachting kan nog veranderen.</p></div>';
  }
  function wxWeekendSlot(t) {
    var L = wxLong(); if (!L || t > L.za || t < E.ymd(E.addDays(E.parseYmd(L.za), -2))) return '';
    wxLoad(); return '<div id="wxw" aria-live="polite">' + wxWeekend() + '</div>';
  }
  function wxSlot(w) { if (w.state !== 'today' || w.type === 'race') return ''; wxLoad(); return '<div id="wx" aria-live="polite">' + wxHtml() + '</div>'; }

  /* ---------- fietsen: ritten naast het loopschema (rekenwerk in bike.js) ---------- */
  var B = window.LCBike;
  function bk() { return S.profile.bike || null; }
  function bkOn() { var c = bk(); return !!(c && c.on && S.plan); }
  function bkMin(m) { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' u' + (m % 60 ? ' ' + (m % 60 < 10 ? '0' : '') + m % 60 : ''); }
  function bkRuns() { var all = []; S.plan.weeks.forEach(function (wk) { all = all.concat(wk.workouts); }); return all; }
  function bkWeek(mon, t) {
    if (!bkOn()) return [];
    var c = bk(), calm = E.calmWeek(S.plan, mon);
    return B.week(c, mon, bkRuns(), calm).map(function (r) {
      var min = B.onDay(c.rides, r.date).reduce(function (s, x) { return s + x.dur / 60; }, 0);
      r.done = min >= r.mins * 0.6; r.past = r.date < t; return r;
    });
  }
  function bkSteps(r) {
    var mh = maxHr(), z = B.hr(mh, false), y = B.hr(mh, true), rustig = z ? 'hartslag ' + z[0] + '–' + z[1] : 'je kunt makkelijk praten', stevig = y ? 'hartslag ' + y[0] + '–' + y[1] : 'je kunt nog een paar woorden zeggen';
    return '<ul class="steps">' + r.steps.map(function (s) {
      return '<li>' + (s.k === 'rep' ? s.n + '× ' + s.on + ' min stevig (' + stevig + '), met ' + s.off + ' min rustig ertussen' : (s.k === 'warm' ? 'Inrijden ' : s.k === 'cool' ? 'Uitrijden ' : '') + bkMin(s.m) + ' rustig (' + rustig + ')') + '</li>';
    }).join('') + '</ul>' + (mh ? '<p class="small muted" style="margin:6px 0 0">Berekend met je maximale hartslag bij het lopen. Op de fiets ligt die vaak iets lager; ga op je gevoel af als het te zwaar is.</p>' : '');
  }
  function bkTile(r, t) {
    var c = bk(), acts = '', mon = E.ymd(E.mondayOf(E.parseYmd(r.date)));
    if (r.skip) return '<div class="tl t-bike"><div class="ts"><span class="tb"></span><span class="tt"><b>🚴 Rit overgeslagen</b></span><button class="btn" data-a="bk-ed" data-i="' + r.id + '" data-x="skip">Terug</button></div></div>';
    if (!r.done) {
      for (var i = 0; i < 7; i++) { var dd = E.ymd(E.addDays(E.parseYmd(mon), i)); if (dd >= t && dd >= c.from && dd !== r.date) acts += '<button type="button" data-a="bk-ed" data-i="' + r.id + '" data-x="to" data-to="' + dd + '">' + esc(E.DOW[i]) + ' ' + E.parseYmd(dd).getDate() + '</button>'; }
      acts = '<div class="sec"><div class="sh">Aanpassen</div><div class="row">' + (c.trainer ? '<button class="btn" data-a="bk-ed" data-i="' + r.id + '" data-x="inn">' + (r.inn ? 'Toch buiten' : 'Binnen op Zwift') + '</button>' : '') + '<button class="btn" data-a="bk-ed" data-i="' + r.id + '" data-x="skip">Overslaan</button></div>' + (acts ? '<div class="small muted" style="margin:10px 0 6px">Verplaatsen naar:</div><div class="days">' + acts + '</div>' : '') + '</div>';
    }
    return '<details class="tl t-bike" data-k="bk-' + r.id + '"><summary><span class="tb"></span><span class="tt"><b>🚴 ' + esc(r.title) + '</b><small>' + bkMin(r.mins) + (r.inn ? ' · binnen' : '') + (r.moved ? ' · verplaatst' : '') + '</small></span>' + (r.done ? '<span class="ti ok" title="Gedaan">✓</span>' : '') + '</summary><div class="tbody">' +
      '<div class="sec"><div class="sh">Zo fiets je hem</div>' + bkSteps(r) + '</div>' + (r.sameDay ? '<p class="small muted">Je loopt deze dag ook (' + esc(r.sameDay.title) + '). Loop eerst en houd de rit echt rustig.</p>' : '') + acts + '</div></details>';
  }
  function bkActTile(a) {
    return '<div class="tl t-act"><div class="ts"><span class="tb"></span><span class="tt"><b>🚴 ' + esc(a.n || 'Fietsen') + '</b><small>' + (a.dist > 0 ? kmS(a.dist / 1000) + ' km · ' : '') + bkMin(a.dur / 60) + (a.hr ? ' · ♥ ' + a.hr : '') + (a.v ? ' · binnen' : '') + '</small></span><span class="ti ok">✓</span></div></div>';
  }
  /* tegels voor één dag in de kalender: geplande rit (vanaf vandaag) en gereden ritten */
  function bkDay(d, t, plan) {
    var c = bk(); if (!c || !c.on) return '';
    return plan.filter(function (r) { return r.date === d && !r.past && !r.done; }).map(function (r) { return bkTile(r, t); }).join('') + B.onDay(c.rides, d).map(bkActTile).join('');
  }
  /* de rit van vandaag, of vanaf donderdag die van het weekend */
  function bkNext(t) {
    var mon = E.mondayOf(E.parseYmd(t)), za = E.ymd(E.addDays(mon, 5)), list = bkWeek(E.ymd(mon), t).filter(function (r) { return !r.skip && !r.done && !r.past; });
    return list.filter(function (r) { return r.date === t; })[0] || (t >= E.ymd(E.addDays(mon, 3)) ? list.filter(function (r) { return r.date >= za; })[0] : null) || null;
  }
  function bkWx(r, t) {
    var c = bk(), nu = new Date(), dow = E.parseYmd(r.date).getDay(), wd = dow === 0 || dow === 6, vrij = r.date === t && wxVrij(t);
    if (r.inn) return '<div class="wx"><span aria-hidden="true">🏠</span><div><b>Binnen op Zwift</b><small>Het weer maakt niet uit. Zet een ventilator aan en drink genoeg.</small></div></div>';
    if (!WX.hourly || Date.now() - WX.at > 3 * 3600000) return '';
    var a = B.buiten(WX.hourly, WX.daily, r.date, nu, r.mins / 60, vrij), knop = '', kop, sub;
    function klok(x) { return (x.uur < 10 ? '0' : '') + x.uur + ':00'; }
    function weer(x) { return Math.round(x.kans) + '% kans op regen · ' + Math.round(x.temp) + '° · wind ' + Math.round(x.wind) + ' km/u'; }
    var slecht = !a || a.donker || a.reden, dag = r.date === t ? 'vandaag' : fmtD(r.date, { weekday: 'long' });
    // is de andere weekenddag beter? Alleen als je daar niet loopt en er geen andere rit staat.
    if (wd) {
      var za = E.ymd(E.addDays(E.mondayOf(E.parseYmd(r.date)), 5)), ander = r.date === za ? E.ymd(E.addDays(E.parseYmd(za), 1)) : za;
      var bezet = ander < t || ander < c.from || bkRuns().some(function (w) { return w.date === ander; }) || bkWeek(E.ymd(E.mondayOf(E.parseYmd(t))), t).some(function (x) { return x.date === ander && !x.skip; });
      var b = bezet ? null : B.buiten(WX.hourly, WX.daily, ander, nu, r.mins / 60, false);
      if (b && !b.donker && !b.reden && (!a || a.donker || a.score - b.score >= 15)) knop = '<p class="small" style="margin:0 0 8px">' + esc(fmtD(ander, { weekday: 'long' }).replace(/^./, function (x) { return x.toUpperCase(); })) + ' is beter: start ' + klok(b) + ', ' + weer(b) + '.</p><button class="btn primary" data-a="bk-ed" data-i="' + r.id + '" data-x="to" data-to="' + ander + '">Verplaats naar ' + esc(fmtD(ander, { weekday: 'long' })) + '</button> ';
    }
    if (slecht) {
      kop = c.trainer ? 'Liever binnen op Zwift' : 'Buiten fietsen is ' + dag + ' geen goed idee';
      sub = !a ? 'De rit past ' + dag + ' niet meer.' : a.donker ? 'De rit past niet bij daglicht.' : a.reden.replace(/^./, function (x) { return x.toUpperCase(); }) + ' ' + dag + ': ' + weer(a) + '.';
      if (c.trainer) knop += '<button class="btn" data-a="bk-ed" data-i="' + r.id + '" data-x="inn">Zet op binnen</button>';
    } else { kop = 'Buiten, start ' + dag + ' om ' + klok(a); sub = weer(a); }
    return '<div class="wx"><span aria-hidden="true">' + (slecht ? (c.trainer ? '🏠' : '☔️') : '🌤️') + '</span><div><b>' + esc(kop) + '</b><small>' + esc(sub) + '</small></div>' +
      (r.date === t && !wd ? '<button class="btn" data-a="wx-vrij" aria-pressed="' + vrij + '">' + (vrij ? 'Alleen avond' : 'Ook overdag') + '</button>' : '') + '</div>' + knop;
  }
  function bkCardInner(t) {
    var r = bkNext(t), c = bk(), L = B.load(c.rides, t), h = '';
    if (L.high) h += '<div class="notice"><b class="k">Fietsen</b>Je fietste deze week ' + bkMin(L.cur) + ', tegen gemiddeld ' + bkMin(L.avg) + ' per week. Houd je volgende training rustig.</div>';
    if (!r) return h;
    return h + '<div class="card today-card t-bike"><div class="tag">Fietsen · ' + esc(r.date === t ? 'vandaag' : fmtD(r.date, { weekday: 'long' })) + '</div><h2 class="hero">' + esc(r.title) + '</h2><p class="heromet"><b>' + bkMin(r.mins) + '</b></p>' + bkWx(r, t) + bkSteps(r) +
      '<div class="row" style="margin-top:10px"><button class="btn" data-a="tab" data-t="schema">Aanpassen in Kalender</button></div></div>';
  }
  function bkSlot(t) { if (!bkOn()) return ''; wxLoad(); return '<div id="wxb" aria-live="polite">' + bkCardInner(t) + '</div>'; }
  function bkForm() {
    var c = bk() || {}; if (S.bkF) return S.bkF;
    var run = S.plan.spec.days, free = [0, 1, 2, 3, 4, 5, 6].filter(function (d) { return run.indexOf(d) < 0; });
    // zonder keuze: een dag zonder loop, het liefst niet vlak voor of na de lange duurloop
    var ld = S.plan.spec.longDay, goed = free.filter(function (d) { var x = Math.abs(d - ld); return Math.min(x, 7 - x) > 1; });
    return (S.bkF = { days: c.days && c.days.length ? c.days.slice() : [(goed[0] != null ? goed : free.length ? free : [2])[0]], mins: c.mins || 60, trainer: c.trainer !== false });
  }
  function bkSettings() {
    var c = bk(), on = bkOn(), f = bkForm(), run = S.plan.spec.days, dub = f.days.filter(function (d) { return run.indexOf(d) >= 0; }), I = window.LCIcu;
    var h = '<details class="card" id="bkset" data-k="bkset"><summary><b>🚴 Fietsen</b> <span class="small muted">' + (on ? c.days.length + '× per week, ongeveer ' + bkMin(c.mins) : 'Staat uit. Zet 1 of 2 ritten per week naast je loopschema') + '</span></summary>' +
      '<p class="small muted">Je loopschema verandert hier niet door. Ritten tellen niet mee voor je loopkilometers en stickers.</p>' +
      '<div class="small" style="margin:0 0 6px"><b>Welke dag?</b> Kies er 1 of 2.</div><div class="days">' + E.DOW.map(function (n, d) { return '<button type="button" data-a="bk-day" data-d="' + d + '" aria-pressed="' + (f.days.indexOf(d) >= 0) + '">' + esc(n) + '</button>'; }).join('') + '</div>' +
      (dub.length ? '<p class="small muted" style="margin:6px 0 0">Op ' + dub.map(function (d) { return DOW_LONG[d]; }).join(' en ') + ' loop je ook. Een dag zonder loop is beter voor je herstel.</p>' : '') +
      '<div class="small" style="margin:12px 0 0"><b>Hoeveel per week?</b></div><div class="ex-km">' + [45, 60, 90, 120, 150, 180, 240].map(function (m) { return '<button type="button" class="chip' + (m === f.mins ? ' on' : '') + '" data-a="bk-min" data-v="' + m + '" aria-pressed="' + (m === f.mins) + '">' + bkMin(m) + '</button>'; }).join('') + '</div>' +
      '<div class="small" style="margin:12px 0 0"><b>Fietstrainer voor binnen (Zwift)?</b></div><div class="ex-km">' + [[1, 'Ja'], [0, 'Nee']].map(function (x) { return '<button type="button" class="chip' + (!!x[0] === f.trainer ? ' on' : '') + '" data-a="bk-tr" data-v="' + x[0] + '" aria-pressed="' + (!!x[0] === f.trainer) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      '<div class="row" style="margin-top:12px"><button class="btn primary" data-a="bk-save">' + (on ? 'Opslaan' : 'Fietsen aanzetten') + '</button>' + (on ? '<button class="btn" data-a="bk-off">Uitzetten</button>' : '') + '</div>' +
      '<p class="small muted" style="margin:10px 0 0">Drie weken wordt het iets langer, daarna volgt een rustige week. Bij 2 ritten zit er soms één met zwaardere blokken in, maar nooit vlak voor of na een zware loop. ' + (I && I.configured() ? 'Gereden ritten komen vanzelf uit Intervals.icu. Rijd je op Zwift, koppel Zwift dan rechtstreeks in de instellingen van Intervals.icu; via Garmin komen Zwift-ritten niet door. Staat het versturen naar Intervals.icu aan, dan gaan geplande ritten ook mee: buiten op hartslag naar Garmin, binnen op vermogen naar Zwift. Zwift rekent met je FTP, dus zet die daar goed.' : 'Gereden ritten zie je als je Intervals.icu koppelt bij Meer.') + '</p>';
    return h + '</details>';
  }
  /* alle geplande ritten vanaf vandaag, voor Intervals.icu en Google Agenda */
  function bkPlanned() {
    if (!bkOn()) return [];
    var t = today(), out = [], mh = maxHr();
    S.plan.weeks.forEach(function (wk) { if (E.ymd(E.addDays(E.parseYmd(wk.start), 6)) >= t) out = out.concat(bkWeek(wk.start, t)); });
    return out.filter(function (r) { return !r.skip && !r.past && !r.done; }).map(function (r) {
      function z(hard) { var x = B.hr(mh, hard); return x ? ' (hartslag ' + x[0] + '–' + x[1] + ')' : ''; }
      var desc = r.steps.map(function (s) { return s.k === 'rep' ? s.n + '× ' + s.on + ' min stevig' + z(true) + ', met ' + s.off + ' min rustig ertussen' : (s.k === 'warm' ? 'Inrijden ' : s.k === 'cool' ? 'Uitrijden ' : '') + bkMin(s.m) + ' rustig' + z(false); }).join('\n');
      return { id: r.id.replace('#', '-'), date: r.date, type: r.inn ? 'VirtualRide' : 'Ride', name: r.title, len: bkMin(r.mins) + (r.inn ? ' (binnen)' : ''), text: B.icuText(r), desc: desc };
    });
  }
  /* even wachten, zodat een paar tikken achter elkaar in één keer doorgaan */
  function bkPush() { clearTimeout(bkPush._t); bkPush._t = setTimeout(function () { calSync(false); icuSync(false); }, 1500); }
  function bkSave() {
    var f = bkForm(), c = S.profile.bike = Object.assign({ rides: [] }, bk() || {}), nieuw = !c.on; if (!f.days.length) { toast('Kies minstens één dag.'); return; }
    if (nieuw || c.mins !== f.mins || String(c.days) !== String(f.days)) { c.edits = {}; if (nieuw || !c.from) c.from = today(); }
    c.on = true; c.days = f.days.slice().sort(function (a, b) { return a - b; }); c.mins = f.mins; c.trainer = f.trainer; S.bkF = null;
    persist({ profile: true }); render(); toast(nieuw ? 'Fietsen staat aan. Je ritten staan in de kalender.' : 'Je fietsritten zijn aangepast.');
    if (nieuw) icuImport(false);
    bkPush();
  }
  function bkEdit(id, x, to) {
    var c = bk(); if (!c) return; c.edits = c.edits || {}; var e = c.edits[id] = c.edits[id] || {};
    if (x === 'to') e.to = to; else e[x] = !e[x];
    // oude aanpassingen opruimen
    var oud = E.ymd(E.addDays(E.parseYmd(today()), -21)); Object.keys(c.edits).forEach(function (k) { if (k.slice(0, 10) < oud) delete c.edits[k]; });
    persist({ profile: true }); bkPush(); render(); toast(x === 'to' ? 'Rit verplaatst.' : x === 'skip' ? (e.skip ? 'Rit overgeslagen.' : 'Rit staat er weer.') : e.inn ? 'Deze rit doe je binnen.' : 'Deze rit doe je buiten.');
  }
  function bkAdd(list) {
    var c = bk(); if (!c || !c.on) return 0;
    var r = B.merge(c.rides, list), was = JSON.stringify(c.rides || []); c.rides = r.list;
    if (JSON.stringify(c.rides) !== was) persist({ profile: true });
    return r.added;
  }
  async function bkImport(t) {
    var c = bk(), I = window.LCIcu; if (!c || !c.on) return 0;
    try { // laatste keer per toestel onthouden, zodat ophalen zonder nieuwe rit niets wijzigt in je account
      var last = localStorage.getItem('sr:bike:imp'), n = bkAdd(await I.listRides(E.ymd(last ? E.addDays(E.parseYmd(last), -3) : E.addDays(E.parseYmd(t), -120)), t));
      localStorage.setItem('sr:bike:imp', t); return n;
    } catch (e) { return 0; }
  }

  /* ---------- Vandaag ---------- */
  /* nummer van de week waar vandaag in valt; -1 als het schema nog moet beginnen of al voorbij is */
  function liveWeek(plan, t) {
    var i = E.currentWeekIdx(plan, t), wk = plan.weeks[i];
    return wk && t >= wk.start && t <= E.ymd(E.addDays(E.parseYmd(wk.start), 6)) ? i : -1;
  }
  /* het schema is klaar: hoe ging de wedstrijd, en door naar een nieuw schema */
  function finishedCard(ann) {
    var race = null; ann.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.type === 'race') race = w; }); });
    var goal = ann.spec.goalTime, G = E.GOALS[ann.spec.goal], h = '<div class="card today-card t-race"><div class="tag">Schema klaar</div><h2 class="hero">Je ' + esc(ann.goalLabel) + ' zit erop 🎉</h2>';
    // alleen de loop die echt de wedstrijd was (juiste afstand), niet het inlopen erbij
    var a = race && G && S.acts.filter(function (x) { return x.sport === 'run' && E.actYmd(x) === race.date && Math.abs(x.dist - G.dist) <= G.dist * 0.04; })[0];
    if (a) {
      var pace = a.dur / (a.dist / 1000), v = goal ? Math.round(a.dur - goal) : 0;
      h += '<p class="heromet"><b>' + E.fmtTime(a.dur) + '</b> · ' + E.fmtPace(pace) + '/km</p>' + (goal ? '<p class="small" style="margin:0 0 8px">' + (v <= 0 ? 'Je doel van ' + E.fmtTime(goal) + ' is gehaald.' : E.fmtTime(v) + ' boven je doel van ' + E.fmtTime(goal) + '.') + '</p>' : '');
    }
    return h + '<p class="muted" style="margin:0 0 10px">Neem eerst een rustige week. Kies daarna een nieuw doel; je XP, stickers en mascotte blijven bewaard.</p><button class="btn primary" data-a="goto-new">Nieuw schema maken</button></div>';
  }
  /* gemiste trainingen van deze week: inhalen of overslaan */
  function missAdvice(ann, t) {
    var X = window.LCExtra, ci = liveWeek(S.plan, t), ran = {}, al = function (km) { return X && S.acts.length >= 5 ? X.loadAlert(E.weeklySeries(S.acts, S.profile, t, 12), km, feelLog(), t).level : 0; };
    Object.keys(runsByDay()).forEach(function (d) { ran[d] = 1; });
    var adv = ci < 0 ? {} : E.adviseMissed(ann, t, { ran: ran, late: new Date().getHours() >= 20, risk: al(0) > 0 || al(ann.weeks[ci].plannedKm) === 2 });
    // even proberen: hoeveel km wordt het op de nieuwe dag? (het schema kan intussen lichter zijn gemaakt)
    Object.keys(adv).forEach(function (o) {
      var v = adv[o]; if (v.act === 'skip') return;
      try {
        var p = v.act === 'instead' ? E.replaceWith(S.plan, o, v.drop, v.to, t) : E.editWorkout(S.plan, o, 'move', v.to, t);
        p.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date === v.to) v.km = w.km; }); });
        var was = ann.weeks[ci].workouts.filter(function (w) { return (w.orig || w.date) === o; })[0];
        if (was && v.km < was.km - 0.5) v.why += ' Hij is korter dan eerst, omdat je schema intussen is aangepast.';
      } catch (e) { adv[o] = { act: 'skip', why: e.message }; }
    });
    return adv;
  }
  function dagNaam(d, t) { return d === t ? 'vandaag' : d === E.ymd(E.addDays(E.parseYmd(t), 1)) ? 'morgen' : fmtD(d, { weekday: 'long' }); }
  function advText(v, t) {
    var dg = v.to && dagNaam(v.to, t);
    return '<b>Voorstel: ' + esc(v.act === 'move' ? 'doe hem ' + dg : v.act === 'instead' ? 'doe hem ' + dg + ', in plaats van ' + v.dropTitle.toLowerCase() : 'sla hem over') + (v.km ? ' (' + kmS(v.km) + ' km)' : '') + '.</b> ' + esc(v.why);
  }
  function advBtn(w, v, t) {
    var o = esc(w.orig || w.date), dg = v.to && esc(dagNaam(v.to, t));
    return v.act === 'move' ? '<button class="btn primary" data-a="wo-edit" data-o="' + o + '" data-x="move" data-to="' + v.to + '">Zet op ' + dg + '</button>' :
      v.act === 'instead' ? '<button class="btn primary" data-a="wo-instead" data-o="' + o + '" data-drop="' + esc(v.drop) + '" data-to="' + v.to + '">Ruil op ' + dg + '</button>' :
      '<button class="btn primary" data-a="wo-edit" data-o="' + o + '" data-x="skip">Overslaan</button>';
  }
  function missedCard(ann, wk, t) {
    var adv = wk ? missAdvice(ann, t) : {};
    return (wk ? wk.workouts : []).filter(function (w) { return canCatchUp(w, t); }).map(function (w) {
      var v = adv[w.orig || w.date], vrij = freeDays(w, t).some(function (x) { return !x.taken; }); if (!v) return '';
      return '<div class="notice"><b class="k">Gemist</b>' + esc(w.title) + ' van ' + esc(fmtD(w.date, { weekday: 'long' })) + ' (' + kmS(w.km) + ' km).<p style="margin:6px 0 0">' + advText(v, t) + '</p><div class="row" style="margin-top:8px">' + advBtn(w, v, t) +
        (v.act !== 'skip' ? '<button class="btn" data-a="wo-edit" data-o="' + esc(w.orig || w.date) + '" data-x="skip">Overslaan</button>' : '') + (vrij ? '<button class="btn" data-a="goto-wo" data-d="' + esc(w.date) + '">Andere dag</button>' : '') + '</div></div>';
    }).join('');
  }
  function doInstead(orig, drop, to) {
    try { S.plan = E.replaceWith(S.plan, orig, drop, to, today()); } catch (e) { toast(e.message); return; }
    persist({ plan: true }); render(); toast('Geruild. De rustige loop is overgeslagen.');
  }
  function viewOverview() {
    if (!S.acts.length && !S.plan) return ptVraag() + xmasBanner() + viewWelcome();
    var t = today(), ann = S.plan ? E.annotate(S.plan, S.acts, t) : null;
    var weekly = E.weeklySeries(S.acts, S.profile, t, 12), cur = weekly[weekly.length - 1];
    var ci = S.plan ? liveWeek(S.plan, t) : -1, klaar = S.plan && ci < 0 && t > S.plan.raceDate, curWk = ann && ci >= 0 ? ann.weeks[ci] : null;
    var nm = S.profile.name ? esc(S.profile.name.split(' ')[0]) : '';
    var h = xmasBanner();
    var pk = curWk ? curWk.plannedKm || 0 : 0, doneN = 0, allN = 0;
    if (curWk) curWk.workouts.forEach(function (w) { allN++; if (w.state === 'done' || w.state === 'partial') doneN++; });
    h += '<div class="wkhead">' + ring(pk ? cur.km / pk : 0, 64) + '<div><div class="muted small">' + (nm ? 'Hoi ' + nm + ' · ' : '') + esc(fmtD(t, { weekday: 'long', day: 'numeric', month: 'long' })) + '</div>' +
      '<div class="wkt">' + (curWk ? 'Week ' + (curWk.idx + 1) : 'Deze week') + '</div><div class="small"><b>' + kmS(cur.km) + '</b>' + (pk ? ' / ' + kmS(pk) : '') + ' km' + (allN ? ' · ' + doneN + ' van ' + allN + ' trainingen' : ' · ' + cur.runs + ' runs') + '</div></div></div>';
    h += ptVraag() + (ann ? hfKrijg(t) + hfGeef(t) : '') + notesBox();
    if (ann) h += nkCards(ann, t, 'foei');
    h += loadCard(weekly, curWk, t);
    var ap = S.plan && E.activePeriod(S.plan, t);
    if (ap) h += '<div class="notice"><b class="k">' + esc(E.PERIOD[ap.mode].label) + '</b>' + (ap.from > t ? 'vanaf ' + esc(fmtD(ap.from, { day: 'numeric', month: 'long' })) + ', ' : '') + (ap.to ? 'tot en met ' + esc(fmtD(ap.to, { day: 'numeric', month: 'long' })) : 'tot je weer fit bent') + '. <button class="btn" style="padding:2px 10px" data-a="tab" data-t="schema">Bekijk in Kalender</button></div>';

    if (!ann) {
      h += '<div class="card today-card"><div class="tag">Schema</div><h2 class="hero">Nog geen trainingsschema</h2><p class="muted">Kies een doel en een datum; het schema wordt afgestemd op wat je nu loopt.</p><button class="btn primary" data-a="tab" data-t="schema">Schema maken</button></div>';
    } else {
      if (!klaar) h += duoInvite(t) + duoCard(t);
      var tw = null, all = [];
      ann.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { all.push(w); if (w.date === t) tw = w; }); });
      if (tw) {
        h += '<div class="card today-card t-' + esc(tw.type) + '"><div class="tag">Vandaag</div><div class="row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start"><h2 class="hero">' + esc(tw.title) + '</h2>' + stIco(tw) + '</div>' +
          '<p class="heromet"><b>' + kmS(tw.km) + ' km</b> · ' + esc(TYPE_LABEL[tw.type] || '') + '</p>' + wxSlot(tw) + woBody(tw) + '</div>';
      } else if (klaar) h += finishedCard(ann);
      else {
        var kr = new Date().getHours() >= 17 && !krAvondToday(t) && krWeekCount(t, function (id) { return id === 'AV'; }) < 4;
        h += '<div class="card today-card t-rest"><div class="tag">Vandaag</div><h2 class="hero">Rustdag</h2><p class="muted" style="margin:0">Herstel hoort bij de training: hier word je sterker van.' + (kr ? '' : '') + '</p>' + (kr ? '<div class="row" style="margin-top:10px"><button class="btn" data-a="tab" data-t="kracht">🌙 Avondroutine (± 10 min)</button></div>' : '') + (S.exAdd === t ? exChooser(t) : '<div class="row" style="margin-top:10px"><button class="btn" data-a="ex-open" data-d="' + t + '">🏃 Toch zin om te lopen?</button></div>') + '</div>';
      }
      if (tw && new Date().getHours() >= 19 && !krAvondToday(t) && krWeekCount(t, function (id) { return id === 'AV'; }) < 4) h += '<div class="notice"><b class="k">🌙</b>Nog even je avondroutine voor het slapen (± 10 min). <button class="btn" style="padding:2px 10px" data-a="tab" data-t="kracht">Bekijk</button></div>';
      h += missedCard(ann, curWk, t) + wxWeekendSlot(t) + bkSlot(t) + partnerInbox() + weekGoalCard(ann, t) + partnerCard(ann, t);
      var nx = all.filter(function (w) { return w.date > t; }).slice(0, 3);
      if (nx.length) {
        h += '<h3 class="secth">Hierna</h3><div class="nextlist">' + nx.map(function (w) {
          return '<button class="tl t-' + esc(w.type) + ' nx" data-a="goto-wo" data-d="' + esc(w.date) + '"><span class="tb"></span><span class="tt"><small class="nxd">' + esc(fmtD(w.date, { weekday: 'long', day: 'numeric', month: 'short' })) + '</small><b>' + esc(w.title) + '</b><small>' + kmS(w.km) + ' km · ' + esc(keyLine(w)) + '</small></span><span class="chev">›</span></button>';
        }).join('') + '</div>';
      } else if (!tw && !klaar) h += '<p class="muted">Geen geplande trainingen meer in dit schema.</p>';
      var ld = lastDone(ann), la = ld && ld.date !== t && E.analyzeWorkout(ld, maxHr());
      if (la) h += '<div class="card" style="margin-top:14px"><div class="tag">Laatste training · ' + esc(fmtD(ld.date)) + '</div><h2 style="margin-top:4px">' + esc(ld.title) + ' ' + scoreChip(la) + '</h2><ul class="small" style="margin:4px 0 0;padding-left:18px">' + la.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></div>';
      var xp = nkXp(ann, t), lv = nkLevel(xp);
      h += '<button class="card lvlmini" data-a="tab" data-t="voortgang"><span class="mq-ico">' + mcThumb(mcCfg(), lv.n, 48, { close: 'head' }) + '</span><span class="lvl-txt"><b>Level ' + lv.n + ' · ' + esc(lv.name) + (mcCtx(ann, t).chests.length ? ' · 🎁' : '') + '</b><span class="bar"><i style="width:' + Math.round((xp - lv.from) / (lv.to - lv.from) * 100) + '%"></i></span><span class="small muted">' + xp + ' XP · je mascotte en kistjes staan bij Voortgang</span></span><span class="chev">›</span></button>';
    }
    h += feelCard(t);
    return h;
  }

  /* ---------- Kalender ---------- */

  /* ---------- extra training toevoegen (rustige loop op een rustdag) ---------- */
  function exChooser(d) {
    var wk = null; S.plan.weeks.forEach(function (x) { var e = E.ymd(E.addDays(E.parseYmd(x.start), 6)); if (d >= x.start && d <= e) wk = x; });
    if (!wk) return '';
    var km = S.exKm || 5, nk = isNikki(), pk = core(wk.workouts).reduce(function (t2, x) { return t2 + x.km; }, 0), nw = (wk.plannedKm || 0) + km, over = pk > 0 && nw > pk * 1.1;
    var ann = E.annotate(S.plan, S.acts, today()), P = ann.paces, aw = ann.weeks[wk.idx], tt = today();
    var miss = aw ? aw.workouts.filter(function (w) { return canCatchUp(w, tt) && w.date < d; }) : [];
    var h0 = miss.length ? '<div class="ex-catch"><b>Liever je gemiste training inhalen?</b>' + miss.map(function (w) { return '<button class="btn primary" data-a="wo-edit" data-o="' + (w.orig || w.date) + '" data-x="move" data-to="' + d + '">' + esc(w.title) + ' (' + kmS(w.km) + ' km, ' + esc(fmtD(w.date, { weekday: 'long' })) + ') hier inhalen</button>'; }).join('') + '<p class="small muted" style="margin:6px 0 0">Dat telt gewoon als je schematraining, met sticker en streak. Of voeg hieronder een extra loop toe.</p></div>' : '';
    var h = '<div class="ex-pick" role="group" aria-label="Extra training">' + h0 + '<b>Extra rustige loop op ' + esc(fmtD(d, { weekday: 'long', day: 'numeric', month: 'short' })) + '</b>' +
      '<div class="ex-km">' + [3, 4, 5, 6, 8].map(function (k) { return '<button class="chip' + (k === km ? ' on' : '') + '" data-a="ex-km" data-v="' + k + '" aria-pressed="' + (k === km) + '">' + k + ' km</button>'; }).join('') + '</div>' +
      '<p class="small muted" style="margin:6px 0 0">Rustig tempo: ' + E.fmtPace(P.easyFast) + '–' + E.fmtPace(P.easySlow) + '/km. Telt mee voor je kilometers en XP, niet voor stickers, kistjes of je streak.</p>';
    if (over) h += '<p class="small ex-warn">' + (nk ? '🙅‍♂️ Let op Nikki: ' : 'Let op: ') + 'deze week wordt dan ' + kmS(nw) + ' km, ' + Math.round((nw / pk - 1) * 100) + '% meer dan gepland. Meer dan 10% extra verhoogt de kans op een blessure.</p>';
    return h + '<div class="row" style="margin-top:8px"><button class="btn primary" data-a="ex-ok" data-d="' + d + '">Toevoegen</button><button class="btn" data-a="ex-cancel">Annuleren</button></div></div>';
  }
  function calWeek(wk, cur, byD, t) {
    var start = E.parseYmd(wk.start), end = E.ymd(E.addDays(start, 6)), isCur = wk.idx === cur, pk = wk.plannedKm || 0, ak = wk.actualKm || 0;
    var pct = pk > 0 ? Math.min(100, Math.round(ak / pk * 100)) : 0;
    var h = '<section class="cw' + (isCur ? ' cur' : '') + '" id="cw-' + wk.idx + '"><div class="cwh"><div class="cwt"><b>' + esc(fmtD(wk.start, { day: 'numeric', month: 'short' })) + ' – ' + esc(fmtD(end, { day: 'numeric', month: 'short' })) + '</b><span class="pill">Week ' + (wk.idx + 1) + '</span></div>' +
      '<div class="cws"><span class="muted">Totaal:</span> <b>' + (wk.idx <= cur ? kmS(ak) + ' / ' : '') + kmS(pk) + ' km</b> <span class="muted small">· ' + esc(KIND_LABEL[wk.kind]) + (wk.kind !== 'race' && wk.kind !== 'taper' ? ', ' + esc(PHASE_LABEL[wk.phase]) : '') + '</span></div>' +
      (wk.idx <= cur ? '<div class="bar" role="img" aria-label="' + pct + '% van gepland volume"><i style="width:' + pct + '%"></i></div>' : '') + '</div>';
    var bkw = bkWeek(wk.start, t), over = E.skipped(S.plan, t);
    for (var i = 0; i < 7; i++) {
      var dd = E.addDays(start, i), d = E.ymd(dd), wos = wk.workouts.filter(function (w) { return w.date === d; }), acts = byD[d] || [];
      var tiles = wos.map(woTile).join('') + acts.map(actTile).join(''), bt = bkDay(d, t, bkw);
      over.forEach(function (x) { if (x.date === d) bt += '<div class="tl t-act"><div class="ts"><span class="tb"></span><span class="tt"><b>Overgeslagen</b></span><button class="btn" data-a="wo-edit" data-o="' + x.orig + '" data-x="unskip">Terug</button></div></div>'; });
      var dr = !tiles && d >= t && !wos.length ? duoRust(d, t) : { knop: '', blok: '' };
      h += '<div class="cd' + (d === t ? ' today' : '') + (d < t ? ' past' : '') + '" data-d="' + d + '" data-w="' + wk.idx + '"><div class="cdd"><span>' + esc(E.DOW[i]) + '</span><b>' + dd.getDate() + '</b></div><div class="cdt">' + (tiles + bt || '<span class="rest">Rustdag</span>') + (tiles ? '' : (d >= t && !wos.length ? '<button class="ex-add" data-a="ex-open" data-d="' + d + '" aria-label="Extra training op ' + esc(fmtD(d, { weekday: 'long', day: 'numeric', month: 'long' })) + '">+ Extra</button>' + dr.knop : '')) + '</div></div>' + dr.blok + (S.exAdd === d ? exChooser(d) : '');
    }
    var r = weekDaysRow(S.plan, wk, cur);
    if (r) h += '<details class="wkedit" data-k="wkedit-' + wk.idx + '"><summary>Loopdagen van deze week aanpassen</summary>' + r + '</details>';
    return h + '</section>';
  }
  function viewSchema() {
    if (!S.plan) return viewPlanForm();
    var t = today(), plan = E.annotate(S.plan, S.acts, t), cur = E.currentWeekIdx(S.plan, t), P = plan.paces;
    var daysLeft = E.dayDiff(E.parseYmd(t), E.parseYmd(plan.raceDate)), openG = E.GOALS[plan.spec.goal] && E.GOALS[plan.spec.goal].open;
    var h = openG ? '<h1>Fit blijven</h1><p class="sub">Doorlopend schema, ' + plan.spec.days.length + ' keer per week lopen. Het verlengt zichzelf.</p>' :
      '<h1>' + esc(plan.goalLabel) + ' · ' + esc(fmtD(plan.raceDate, { day: 'numeric', month: 'long', year: 'numeric' })) + '</h1>' +
      '<p class="sub">' + (daysLeft >= 0 ? 'Nog <b>' + daysLeft + ' dagen</b>' : 'De wedstrijd is geweest') + ' · voorspeld ' + E.fmtTime(plan.predicted) + (plan.spec.goalTime ? ' · doel ' + E.fmtTime(plan.spec.goalTime) : '') + '</p>';
    h += notesBox();
    var pr = E.activePeriod(S.plan, t), I = window.LCIcu, synced = I && I.configured() && I.wanted();
    if (pr) h += periodCard();
    h += '<div class="paces small" role="list" aria-label="Tempo\'s in dit schema">' + [['Rustig', E.fmtPace(P.easyFast) + '–' + E.fmtPace(P.easySlow)]].concat(plan.spec.goal === 'fit' ? [] : [['Marathon', E.fmtPace(P.M)]]).concat([['Drempel', E.fmtPace(P.T)], ['Interval', E.fmtPace(P.I)]]).map(function (x) { return '<span class="chip" role="listitem">' + x[0] + ' <b>' + x[1] + '</b></span>'; }).join('') +
      (synced ? '<span class="chip" title="Wijzigingen gaan vanzelf naar Intervals.icu en je Garmin">⌚ Garmin</span>' : '') + '</div>';
    h += '<div class="legend tlegend"><span><i class="t-easy"></i>Rustig</span><span><i class="t-long"></i>Lange duurloop</span><span><i class="t-tempo"></i>Tempo/fartlek</span><span><i class="t-intervals"></i>Intervallen</span>' + (bkOn() ? '<span><i class="t-bike"></i>Fietsen</span>' : '') + '<span><i class="t-act"></i>Gelopen</span></div><p class="muted small" style="margin:-6px 0 10px">Tip: houd een training even vast en sleep hem naar een andere dag in dezelfde week.</p>';
    h += koersCard(plan);
    var byD = runsByDay();
    var past = plan.weeks.filter(function (wk) { return wk.idx < cur; }), rest = plan.weeks.filter(function (wk) { return wk.idx >= cur; });
    if (past.length) h += '<details class="pastwk" data-k="pastwk"' + (S.openWk != null && S.openWk < cur ? ' open' : '') + '><summary>Eerdere weken (' + past.length + ')</summary>' + past.map(function (wk) { return calWeek(wk, cur, byD, t); }).join('') + '</details>';
    rest.forEach(function (wk) { h += calWeek(wk, cur, byD, t); });
    if (!pr) h += periodCard();
    h += longCard() + bkSettings();
    h += '<div class="row" style="margin-top:14px"><button class="btn" data-a="goto-beheer">Versturen, exporteren of nieuw schema →</button></div>';
    return h;
  }

  /* ---------- Voortgang ---------- */
  var MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function vgRange() {
    var v = S.vg || (S.vg = { r: 'M', off: 0 }), now = E.parseYmd(today()), from, to, title, bars = [];
    var runs = S.acts.filter(function (a) { return !a.sport || a.sport === 'run'; });
    function kmIn(a, b) { var s = 0; runs.forEach(function (x) { var d = E.actYmd(x); if (d >= a && d <= b) s += x.dist / 1000; }); return s; }
    if (v.r === 'W') {
      var mon = E.addDays(E.mondayOf(now), -7 * v.off); from = E.ymd(mon); to = E.ymd(E.addDays(mon, 6));
      title = v.off === 0 ? 'Deze week' : v.off === 1 ? 'Vorige week' : 'Week van ' + fmtD(from, { day: 'numeric', month: 'short' });
      for (var i = 0; i < 7; i++) { var d = E.ymd(E.addDays(mon, i)), k = kmIn(d, d); bars.push({ label: E.DOW[i], value: Math.round(k * 10) / 10, tip: fmtD(d, { weekday: 'long', day: 'numeric', month: 'short' }) + ': ' + kmS(k) + ' km' }); }
    } else if (v.r === 'M') {
      var m0 = new Date(now.getFullYear(), now.getMonth() - v.off, 1), m1 = new Date(m0.getFullYear(), m0.getMonth() + 1, 0);
      from = E.ymd(m0); to = E.ymd(m1); title = m0.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' });
      for (var w = E.mondayOf(m0); w <= m1; w = E.addDays(w, 7)) { var a = E.ymd(w), b = E.ymd(E.addDays(w, 6)), kk = kmIn(a, b); bars.push({ label: fmtD(a, { day: 'numeric', month: 'short' }), value: Math.round(kk * 10) / 10, tip: 'Week van ' + fmtD(a, { day: 'numeric', month: 'long' }) + ': ' + kmS(kk) + ' km' }); }
    } else if (v.r === 'J') {
      var y = now.getFullYear() - v.off; from = y + '-01-01'; to = y + '-12-31'; title = String(y);
      for (var mm = 0; mm < 12; mm++) { var f = E.ymd(new Date(y, mm, 1)), l = E.ymd(new Date(y, mm + 1, 0)), km = kmIn(f, l); bars.push({ label: MON[mm], value: Math.round(km) , tip: MON[mm] + ' ' + y + ': ' + kmS(km) + ' km' }); }
    } else {
      var first = runs.length ? E.parseYmd(E.actYmd(runs.reduce(function (p, c) { return c.start < p.start ? c : p; }))) : now;
      var s0 = new Date(first.getFullYear(), first.getMonth(), 1), lim = new Date(now.getFullYear(), now.getMonth() - 23, 1);
      if (s0 < lim) s0 = lim;
      from = '0000-01-01'; to = '9999-12-31'; title = 'Alles';
      for (var q = new Date(s0); q <= now; q = new Date(q.getFullYear(), q.getMonth() + 1, 1)) { var f2 = E.ymd(q), l2 = E.ymd(new Date(q.getFullYear(), q.getMonth() + 1, 0)), k2 = kmIn(f2, l2); bars.push({ label: MON[q.getMonth()], value: Math.round(k2), tip: MON[q.getMonth()] + ' ' + q.getFullYear() + ': ' + kmS(k2) + ' km' }); }
    }
    var sel = runs.filter(function (x) { var d = E.actYmd(x); return d >= from && d <= to; });
    var km = 0, dur = 0; sel.forEach(function (x) { km += x.dist / 1000; dur += x.dur; });
    return { v: v, title: title, bars: bars, km: km, dur: dur, n: sel.length };
  }
  function hm(sec) { var alle = Math.round(sec / 60), hh = Math.floor(alle / 60), mi = alle % 60; return hh ? hh + 'u ' + mi + 'm' : mi + ' min'; }
  function prs() {
    var D = [[1000, '1 km'], [5000, '5 km'], [10000, '10 km'], [21097, 'Halve marathon'], [42195, 'Marathon']], out = [];
    D.forEach(function (x) {
      var best = null;
      S.acts.forEach(function (a) {
        if (a.sport && a.sport !== 'run') return;
        var tt = a.bests && a.bests[x[0]];
        if (!tt && a.dist >= x[0] && a.dist <= x[0] * 1.04 && x[0] >= 5000) tt = Math.round(a.dur * x[0] / a.dist);
        if (tt && (!best || tt < best.t)) best = { t: tt, d: E.actYmd(a) };
      });
      if (best) out.push({ label: x[1], dist: x[0], t: best.t, d: best.d });
    });
    return out;
  }
  function viewVoortgang() {
    var t = today(), R = vgRange(), v = R.v;
    var h = '<h1>Voortgang</h1>';
    h += '<div class="card vgcard"><div class="vgnav"><button class="btn icon" data-a="vg-off" data-n="1"' + (v.r === 'A' ? ' disabled' : '') + ' aria-label="Eerder">‹</button><b>' + esc(R.title) + '</b><button class="btn icon" data-a="vg-off" data-n="-1"' + (v.r === 'A' || v.off === 0 ? ' disabled' : '') + ' aria-label="Later">›</button></div>' +
      '<div class="vgstats"><div><b>' + kmS(R.km) + '</b><span>km</span></div><div><b>' + (R.dur ? hm(R.dur) : '0 min') + '</b><span>tijd</span></div><div><b>' + R.n + '</b><span>activiteiten</span></div><div><b>' + (R.km ? E.fmtPace(R.dur / R.km) : '–') + '</b><span>gem. /km</span></div></div>' +
      '<div class="chart" id="ch-vg"><div class="cb">' + C.bar(R.bars, { label: 'Kilometers', height: 190 }) + '</div></div>' +
      '<div class="seg vgseg" role="group">' + [['W', 'Week'], ['M', 'Maand'], ['J', 'Jaar'], ['A', 'Alles']].map(function (o) { return '<button data-a="vg-r" data-v="' + o[0] + '" aria-pressed="' + (v.r === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div></div>';

    var P = prs();
    h += '<h2 class="secth">Persoonlijke records</h2>';
    if (P.length) h += '<div class="prs">' + P.map(function (p) {
      var fresh = E.dayDiff(E.parseYmd(p.d), E.parseYmd(t)) <= 30;
      return '<div class="pr' + (fresh ? ' fresh' : '') + '"><div class="medal"><i><span>' + esc(p.dist >= 21000 ? (p.dist > 40000 ? '42,2' : '21,1') : String(p.dist / 1000)) + '</span><small>km</small></i></div><b>' + E.fmtTime(p.t) + '</b><span class="small muted">' + esc(fmtD(p.d, { day: 'numeric', month: 'short', year: 'numeric' })) + '</span>' + (fresh ? '<span class="chip new">nieuw</span>' : '') + '</div>';
    }).join('') + '</div><p class="muted small" style="margin:4px 0 0">Snelste stuk binnen een run, uit je Garmin-data.</p>';
    else h += '<p class="muted">Nog geen records. Die verschijnen zodra je runs met detail (via Intervals.icu of .fit) binnenkomen.</p>';

    if (S.plan) { h += '<h2 class="secth">Prestaties</h2>' + nkCards(E.annotate(S.plan, S.acts, t), t, 'book'); }

    var runs = S.acts.filter(function (a) { return !a.sport || a.sport === 'run'; }).slice().sort(function (a, b) { return b.start - a.start; });
    h += '<h2 class="secth">Jouw activiteiten</h2>';
    if (!runs.length) h += '<p class="muted">Nog geen runs. Koppel Intervals.icu bij Meer, of importeer bestanden hieronder.</p>';
    runs.slice(0, 5).forEach(function (a) {
      var dt = new Date(a.start * 1000);
      h += '<div class="card actcard"><span class="tb"></span><div><b>' + esc(actName(a)) + '</b><div class="small muted">' + esc(fmtD(E.actYmd(a), { weekday: 'long', day: 'numeric', month: 'short' })) + ' · ' + dt.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + '</div>' +
        '<div class="actst"><div><span>Afstand</span><b>' + kmS(a.dist / 1000) + ' km</b></div><div><span>Tijd</span><b>' + E.fmtTime(a.dur) + '</b></div><div><span>Gem. tempo</span><b>' + E.fmtPace(a.dur / (a.dist / 1000)) + '/km</b></div>' + (a.avgHr ? '<div><span>Hartslag</span><b>♥ ' + a.avgHr + '</b></div>' : '') + '</div></div></div>';
    });

    // fitheid, tempozones, belasting en trends
    if (S.acts.length) {
      var fit = E.estimateFitness(S.acts, S.profile, t), weekly = E.weeklySeries(S.acts, S.profile, t, 12);
      h += '<h2 class="secth">Conditie</h2><div class="grid g2"><div class="card"><div class="tag">Fitheid (VDOT)</div>';
      if (fit.vdot) {
        var b = fit.basis;
        h += '<div class="big">' + String(fit.vdot).replace('.', ',') + '</div><p class="muted small" style="margin:2px 0 8px">Gebaseerd op je snelste ' + (b.dist >= 1000 ? kmS(b.dist / 1000) + ' km' : b.dist + ' m') + ' in ' + E.fmtTime(b.time) + ' (' + esc(fmtD(b.date, { day: 'numeric', month: 'short' })) + '). Voorzichtige schatting.</p>';
        h += '<div class="tw"><table class="pace-t"><tbody>' + E.predictions(fit.vdot).map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td class="n">' + E.fmtTime(p.time) + '</td><td class="n muted">' + E.fmtPace(p.pace) + '/km</td></tr>'; }).join('') + '</tbody></table></div>';
      } else h += '<p class="muted">Nog geen inspanning van minimaal 3 km in de laatste 8 weken gevonden.</p>';
      h += '</div>';
      var lr = E.loadRatio(S.acts, S.profile, t), lab, cls, icon;
      if (lr.ratio === null || lr.chronic < 5) { lab = 'Nog te weinig data'; cls = 'muted'; icon = '–'; }
      else if (lr.ratio < 0.8) { lab = 'Laag: je bouwt af of rust'; cls = 'muted'; icon = '▼'; }
      else if (lr.ratio <= 1.3) { lab = 'Optimaal'; cls = 'ok'; icon = '●'; }
      else if (lr.ratio <= 1.5) { lab = 'Verhoogd: let op herstel'; cls = 'warn'; icon = '▲'; }
      else { lab = 'Hoog: kans op overbelasting'; cls = 'bad'; icon = '▲'; }
      h += '<div class="card"><div class="tag">Belasting laatste 7 dagen</div><div class="big"><span style="color:var(--' + (cls === 'muted' ? 'text-2' : cls) + ')">' + icon + '</span> ' + (lr.ratio ? lr.ratio.toFixed(2).replace('.', ',') + '×' : '–') + '</div><p class="small" style="margin:2px 0 0"><b>' + lab + '</b></p><p class="muted small" style="margin:4px 0 0">Deze week tegenover je 4-wekengemiddelde, uit duur en hartslag. Tussen 0,8 en 1,3 is goed.</p>';
      if (fit.vdot) {
        var Pz = E.pacesFor(fit.vdot);
        h += '<div class="tag" style="margin-top:12px">Jouw tempozones</div><div class="tw"><table class="pace-t"><tbody>' +
          '<tr><td>Rustig</td><td class="n">' + E.fmtPace(Pz.easyFast) + '–' + E.fmtPace(Pz.easySlow) + '/km</td></tr><tr><td>Marathon</td><td class="n">' + E.fmtPace(Pz.M) + '/km</td></tr><tr><td>Drempel</td><td class="n">' + E.fmtPace(Pz.T) + '/km</td></tr><tr><td>Interval</td><td class="n">' + E.fmtPace(Pz.I) + '/km</td></tr></tbody></table></div>';
      }
      h += '</div></div>';
      var planned = {}; if (S.plan) S.plan.weeks.forEach(function (w) { planned[w.start] = w.plannedKm; });
      var bars = weekly.map(function (w) { return { label: fmtD(w.start, { day: 'numeric', month: 'short' }), value: Math.round(w.km * 10) / 10, planned: planned[w.start] || 0, tip: 'Week van ' + fmtD(w.start, { day: 'numeric', month: 'long' }) + ': ' + kmS(w.km) + ' km in ' + w.runs + ' runs' + (planned[w.start] ? ' · gepland ' + kmS(planned[w.start]) + ' km' : '') }; });
      h += '<div class="card" style="margin-top:14px"><h2>Gelopen tegenover gepland</h2><div class="legend"><span><i style="background:var(--series-1)"></i>Gelopen</span>' + (S.plan ? '<span><i style="background:var(--text);height:3px;margin-top:3px"></i>Gepland</span>' : '') + '</div><div class="chart" id="ch-bars"><div class="cb">' + C.bar(bars, { label: 'Kilometers per week' }) + '</div></div></div>';
      var trend = E.fitnessTrend(S.acts, S.profile, t, 12);
      var pts = trend.map(function (p) { return { label: fmtD(p.date, { day: 'numeric', month: 'short' }), value: p.vdot, tip: fmtD(p.date, { day: 'numeric', month: 'long' }) + ': VDOT ' + (p.vdot ? String(p.vdot).replace('.', ',') : 'geen inspanning') }; });
      h += '<div class="card" style="margin-top:14px"><h2>Fitheid in de tijd (VDOT)</h2><div class="chart" id="ch-line"><div class="cb">' + C.line(pts, { label: 'VDOT per week' }) + '</div></div></div>';
    }
    h += '<details class="more" data-k="vg-data"' + (S.busy || S.importLog || !S.acts.length ? ' open' : '') + '><summary>Bestanden importeren en alle runs</summary><div style="margin-top:12px">' + viewData().replace(/^<h1>[^<]*<\/h1><p class="sub">[^<]*<\/p>/, '') + '</div></details>';
    return h;
  }
  function viewPlanForm() {
    var f = S.form, auto = autoStartVol(), t = today();
    var tmr = E.ymd(E.addDays(E.parseYmd(t), 1));
    var openF = E.GOALS[f.goal] && E.GOALS[f.goal].open;
    if (!f.date && !openF) f.date = E.ymd(E.addDays(E.mondayOf(new Date()), 7 * 11 + 6));
    var h = '<h1>Nieuw trainingsschema</h1><p class="sub">' + (openF ? 'Geen wedstrijd: een vast, rustig ritme dat zichzelf verlengt. Vooral rustige loopjes, één keer per week wat sneller, en elke vierde week iets lichter.' : 'Het schema begint bij wat je nu werkelijk loopt en bouwt veilig op naar je wedstrijd.') + '</p><div class="card"><div class="grid g3">' +
      '<label class="f">Doel<select data-f="goal">' + Object.keys(E.GOALS).map(function (k) { return '<option value="' + k + '"' + (f.goal === k ? ' selected' : '') + '>' + esc(E.GOALS[k].label) + '</option>'; }).join('') + '</select></label>' +
      (openF ? '' : '<label class="f">Datum wedstrijd<input type="date" data-f="date" min="' + tmr + '" value="' + esc(f.date) + '"></label>' +
      '<label class="f">Doeltijd (optioneel)<input type="text" data-f="goalTime" placeholder="bijv. 50:00 of 1:45:00" value="' + esc(f.goalTime) + '"></label>') +
      '<label class="f">Huidig volume (km per week)<input type="text" inputmode="decimal" data-f="startVol" placeholder="automatisch: ' + (auto ? kmS(auto) : 'onbekend, 10') + '" value="' + esc(f.startVol) + '"></label></div>' +
      (openF ? '' : '<div class="row" style="margin-top:8px"><span class="muted small">Snel kiezen:</span>' + [8, 12, 16].map(function (n) { return '<button class="btn" style="padding:4px 10px" data-a="weeks" data-n="' + n + '">over ' + n + ' weken</button>'; }).join('') + '</div>') +
      '<div style="margin-top:14px"><div class="small muted" style="font-weight:600;margin-bottom:6px">Trainingsdagen (2 tot 6)</div><div class="days">' + E.DOW.map(function (d, i) { return '<button data-a="day" data-d="' + i + '" aria-pressed="' + (f.days.indexOf(i) >= 0) + '">' + d + '</button>'; }).join('') + '</div></div>' +
      '<div style="margin-top:14px"><label class="f" style="max-width:240px">Dag van de lange duurloop<select data-f="longDay">' + f.days.slice().sort(function (a, b) { return a - b; }).map(function (d) { return '<option value="' + d + '"' + (f.longDay === d ? ' selected' : '') + '>' + DOW_LONG[d] + '</option>'; }).join('') + '</select></label></div>' +
      '<div style="margin-top:16px"><button class="btn primary" data-a="makeplan">Schema maken</button></div></div>' +
      '<p class="muted small">Eerlijk vooraf: het schema is gebaseerd op bewezen regels (Daniels-tempozones, maximaal ±7,5% opbouw per week, elke vierde week herstel), geen medisch advies. Als je doel niet haalbaar lijkt binnen die opbouw, zie je dat hierboven als waarschuwing.</p>';
    return h;
  }

  function viewData() {
    var h = '<h1>Garmin-data</h1><p class="sub">Sleep je bestanden hierheen. Dubbele activiteiten worden herkend en overgeslagen.</p>';
    h += '<div class="drop" id="drop" tabindex="0" role="button" aria-label="Bestanden kiezen"><b>' + (S.busy ? '' : 'Kies bestanden of sleep ze hierheen') + '</b><div class="busy">' + esc(S.busy) + '</div><div class="muted small" style="margin-top:6px">.fit · .tcx · .gpx · Garmin Connect CSV · .zip (ook de volledige data-export)</div><input type="file" id="file" multiple accept=".fit,.tcx,.gpx,.csv,.zip,.json" style="display:none"></div>';
    var L = S.importLog;
    if (L) {
      h += '<div class="notice ok"><b class="k">Import klaar</b>' + L.added + ' nieuwe run' + (L.added === 1 ? '' : 's') + ' toegevoegd' + (L.upgraded ? ', ' + L.upgraded + ' verrijkt met meer detail' : '') + (L.dups ? ', ' + L.dups + ' dubbel overgeslagen' : '') + (L.other ? ', ' + L.other + ' andere sport overgeslagen' : '') + (L.ignored ? ', ' + L.ignored + ' overige bestanden genegeerd' : '') + '.</div>';
      if (L.errors.length) h += '<div class="notice bad"><b class="k">Niet gelukt</b><ul style="margin:4px 0 0;padding-left:18px">' + L.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' + (L.moreErrors ? '<div class="small muted">… en nog ' + L.moreErrors + ' meldingen</div>' : '') + '</div>';
      S.notes.forEach(function (n) { h += '<div class="notice ok"><b class="k">Schema bijgesteld</b>' + esc(n) + '</div>'; });
    }
    if (window.LCIcu && window.LCIcu.configured()) h += '<div class="notice ok" style="margin:14px 0"><b class="k">Intervals.icu</b>Je runs komen vanzelf binnen: Garmin → Intervals.icu → NickelRun, telkens als je de app opent. <button class="btn" style="margin-left:6px" data-a="icu-import">Nu ophalen</button></div>';
    h += '<details class="card" style="margin:14px 0"><summary style="cursor:pointer;font-weight:650">Hoe kom ik aan mijn Garmin-bestanden?</summary><ol class="small" style="padding-left:18px"><li><b>Hele lijst als CSV</b>: Garmin Connect (website) → Activiteiten → Alle activiteiten → scroll tot alles geladen is → <i>Exporteer CSV</i>. Snel, maar zonder detail per km; de fitheidsschatting is dan grover.</li><li><b>Per activiteit</b>: open de activiteit → tandwiel → <i>Origineel exporteren</i> (zip met .fit). Dit geeft de beste schatting.</li><li><b>Alles in één keer</b>: garmin.com → Account → Gegevensbeheer → <i>Je gegevens exporteren</i>. Je krijgt een e-mail met een zip (kan een dag duren); die kun je hier direct uploaden.</li></ol><p class="muted small" style="margin:0">Een directe koppeling met Garmin Connect is er bewust niet: Garmin geeft die API alleen aan goedgekeurde bedrijfspartners.</p></details>';
    h += '<div class="card"><h2>Activiteiten (' + S.acts.length + ' runs)</h2>';
    if (!S.acts.length) h += '<p class="muted">Nog niets geüpload.</p>';
    else {
      var rows = S.acts.slice().reverse().slice(0, 60);
      h += '<div class="tw"><table><thead><tr><th>Datum</th><th class="n">Afstand</th><th class="n">Tijd</th><th class="n">Tempo</th><th class="n">Hartslag</th><th>Bron</th></tr></thead><tbody>' + rows.map(function (a) {
        return '<tr><td>' + esc(fmtD(E.actYmd(a))) + (a.name ? ' <span class="muted small">' + esc(a.name) + '</span>' : '') + '</td><td class="n">' + kmS(a.dist / 1000) + ' km</td><td class="n">' + E.fmtTime(a.dur) + '</td><td class="n">' + E.fmtPace(a.dur / (a.dist / 1000)) + '/km</td><td class="n">' + (a.avgHr || '–') + '</td><td class="muted small">' + esc(a.src === 'csv' ? 'CSV' : a.src === 'demo' ? 'demo' : a.src === 'icu' ? 'Intervals' : String(a.src || '–').toUpperCase()) + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (S.acts.length > 60 ? '<p class="muted small">Laatste 60 van ' + S.acts.length + ' runs.</p>' : '');
    }
    return h + '</div>';
  }

  function baseDaysCtl(plan) {
    var f = S.sdForm || (S.sdForm = { days: plan.spec.days.slice(), longDay: plan.spec.longDay });
    var same = f.days.slice().sort().join() === plan.spec.days.slice().sort().join() && f.longDay === plan.spec.longDay;
    return '<h3 style="margin-top:16px">Vaste loopdagen</h3><p class="muted small" style="margin:0 0 8px">Geldt voor alle komende weken. Wat je per week of per training had aangepast, vervalt vanaf vandaag.</p>' +
      '<div class="days">' + E.DOW.map(function (d, i) { return '<button data-a="sd-day" data-d="' + i + '" aria-pressed="' + (f.days.indexOf(i) >= 0) + '">' + d + '</button>'; }).join('') + '</div>' +
      '<div class="row" style="margin-top:8px"><label class="f" style="flex-direction:row;align-items:center;gap:6px">Lange duurloop op<select data-sd="long">' + f.days.slice().sort(function (a, b) { return a - b; }).map(function (d) { return '<option value="' + d + '"' + (f.longDay === d ? ' selected' : '') + '>' + DOW_LONG[d] + '</option>'; }).join('') + '</select></label>' +
      '<button class="btn primary" data-a="sd-apply"' + (same ? ' disabled' : '') + '>Toepassen op alle weken</button></div>';
  }
  function baseDaysApply() {
    var f = S.sdForm, plan = S.plan; if (!f || !plan) return;
    if (f.days.length < 2) { toast('Kies minimaal 2 loopdagen.'); return; }
    if (f.days.length > 6) { toast('Maximaal 6 loopdagen, je hebt rust nodig.'); return; }
    if (isNikki() && f.days.length > 3) { toast('🙅‍♂️ Foei Nikki! Meer dan 3 loopdagen mag niet van Célestin.'); return; }
    var more = f.days.length > plan.spec.days.length;
    if (f.days.indexOf(f.longDay) < 0) f.longDay = Math.max.apply(null, f.days);
    try { S.plan = E.setBaseDays(plan, f.days, f.longDay, today(), isNikki()); } catch (e) { toast(e.message); return; }
    S.sdForm = null; persist({ plan: true }); render();
    if (isNikki() && more) { toast('Oké Nikki, ' + f.days.length + ' keer lopen mag. Maar niet meer kilometers: de loopjes worden korter. Zo wil Célestin het. 🙅‍♂️😉'); return; }
    toast('Loopdagen aangepast: ' + S.plan.spec.days.map(function (d) { return E.DOW[d]; }).join(', ') + ', lange duurloop op ' + DOW_LONG[S.plan.spec.longDay] + '.' + (f.days.length === 2 ? ' Met 2 dagen is elke loop een kerntraining.' : ''));
  }
  function manageCard() {
    if (!S.plan) return '';
    var plan = S.plan, h = '<div class="card" id="beheer" style="margin-top:14px"><h2>Schema beheren</h2>' +
      '<p class="muted small" style="margin:0 0 10px">Na elke upload past NickelRun het schema automatisch aan: lager volume als je veel hebt gemist, nieuwe tempo\'s als je fitter wordt. Het volume stijgt nooit extra als je méér liep dan gepland.' + (window.LCIcu && window.LCIcu.configured() && window.LCIcu.wanted() ? ' Wijzigingen gaan vanzelf naar Intervals.icu en je Garmin.' : '') + '</p>' +
      '<div class="row"><button class="btn primary" data-a="adapt">Pas schema nu aan op mijn data</button>' + (window.LCIcu && window.LCIcu.configured() ? '<button class="btn" data-a="icu-send">Stuur naar Intervals.icu</button>' : '') + '</div>' +
      '<h3 style="margin-top:16px">Kortste loop</h3><div class="row"><select data-min="1">' + [3, 4, 5, 6].map(function (k) { return '<option value="' + k + '"' + ((plan.spec.minKm || 5) === k ? ' selected' : '') + '>' + k + ' km</option>'; }).join('') + '</select><span class="muted small">Geen training korter dan dit (behalve bij Terugkomen na blessure). Bij weinig kilometers per week krijg je dan minder, maar langere loopjes.</span></div>' +
      baseDaysCtl(plan) +
      '<h3 style="margin-top:16px">Exporteren</h3><div class="row"><label class="f" style="flex-direction:row;align-items:center;gap:6px">Voor<select data-f="exportScope"><option value="7"' + (S.exportScope === '7' ? ' selected' : '') + '>komende 7 dagen</option><option value="14"' + (S.exportScope === '14' ? ' selected' : '') + '>komende 14 dagen</option><option value="all"' + (S.exportScope === 'all' ? ' selected' : '') + '>heel schema</option></select></label>' +
      '<button class="btn" data-a="ics">Agenda (.ics)</button><button class="btn" data-a="watch">Workouts voor horloge (.zip)</button></div>';
    if (plan.log && plan.log.length) {
      h += '<details style="margin-top:14px"><summary style="cursor:pointer;font-weight:650">Aanpassingen aan dit schema (' + plan.log.length + ')</summary>' + plan.log.slice().reverse().map(function (l) { return '<p class="small" style="margin:8px 0 0"><b>' + esc(fmtD(l.date, { day: 'numeric', month: 'long' })) + '</b><br>' + l.notes.map(esc).join('<br>') + '</p>'; }).join('') + '</details>';
    }
    h += '<div class="row" style="margin-top:16px">' + (S.confirm === 'newplan' ? '<span class="small">Huidig schema verwijderen en opnieuw beginnen? <button class="btn" data-a="newplan-yes">Ja, verwijder schema</button> <button class="btn" data-a="confirm-no">Nee</button></span>' : '<button class="btn" data-a="newplan">Nieuw schema maken</button>') + '</div>';
    return h + '</div>';
  }
  function viewSettings() {
    var p = S.profile, race = p.race || {}, est = E.estimateMaxHr(S.acts, { maxHr: null });
    var h = '<h1>Instellingen</h1><p class="sub">Alles wat je hier invult wordt gebruikt voor tempo\'s en belasting.</p><div class="card"><div class="grid g3">' +
      '<label class="f">Naam<input type="text" data-p="name" value="' + esc(p.name || '') + '"></label>' +
      '<label class="f">Maximale hartslag<input type="number" min="140" max="230" data-p="maxHr" placeholder="geschat: ' + est + '" value="' + esc(p.maxHr || '') + '"></label>' +
      '<label class="f">Rusthartslag<input type="number" min="30" max="100" data-p="restHr" placeholder="55" value="' + esc(p.restHr || '') + '"></label></div>' +
      '<h3 style="margin-top:18px">Recente wedstrijd of testloop</h3><p class="muted small" style="margin:0 0 8px">Een echte wedstrijd (of een volle 5 km-test) geeft een veel scherpere fitheidsschatting dan trainingsdata. Telt mee tot 4 maanden na de datum.</p><div class="grid g3">' +
      '<label class="f">Afstand<select data-r="dist"><option value="">–</option>' + [[5000, '5 km'], [10000, '10 km'], [21097, 'Halve marathon'], [42195, 'Marathon']].map(function (o) { return '<option value="' + o[0] + '"' + (race.dist === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Tijd<input type="text" data-r="time" placeholder="bijv. 24:30" value="' + (race.time ? esc(E.fmtTime(race.time)) : '') + '"></label>' +
      '<label class="f">Datum<input type="date" data-r="date" max="' + today() + '" value="' + esc(race.date || '') + '"></label></div></div>';
    h += manageCard();
    h += '<div class="card" style="margin-top:14px"><h2>Gegevens</h2><p class="muted small">Rekenkern: ' + (E.hasCore && E.hasCore() ? 'Rust (WebAssembly)' : 'JavaScript') + '. ' + (S.demo ? 'Demo: niets wordt bewaard.' : cloudIn() ? 'Je gegevens staan veilig in je account (alleen jij ziet ze), met een kopie op dit toestel.' : 'Log in bij Account om je gegevens ook in je account te bewaren.') + '</p><div class="row">' +
      '<button class="btn" data-a="backup">Back-up downloaden (.json)</button><button class="btn" data-a="demo">Bekijk voorbeeldprofiel</button>' +
      (S.confirm === 'wipe' ? '<span class="small">' + (cloudIn() ? 'Alles wissen, ook in je account? Dit kan niet terug.' : 'Alles wissen? Dit kan niet terug.') + ' <button class="btn" data-a="wipe-yes">Ja, wis alles</button> <button class="btn" data-a="confirm-no">Nee</button></span>' : '<button class="btn" data-a="wipe">Alle gegevens wissen</button>') + '</div></div>';
    if (winterSeason()) {
      var sp = themeMode() || 'off', opts = [['winter', 'Winter ❄️']].concat(xmasSeason() ? [['xmas', 'Kerst 🎄']] : []).concat([['off', 'Uit']]);
      h += '<div class="card" style="margin-top:14px"><h2>Sfeer</h2><p class="muted small">Winter: wit, sneeuw en ijsblauw, van december tot en met februari. Kerst: rood-groen met aftellen, tot en met 6 januari.</p><div class="seg" role="group" aria-label="Sfeer">' +
        opts.map(function (o) { return '<button data-a="season" data-v="' + o[0] + '" aria-pressed="' + (sp === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div></div>';
    }
    h += shoesCard();
    h += icuCard();
    h += calCard();
    h += accountCard();
    h += partnerSettings();
    h += moveCard();
    return h;
  }


  function cloudIn() { return !!(window.NRCloud && window.NRCloud.state.sess); }
  /* inlogscherm: zonder account zie je alleen dit scherm */
  function needLogin() { var C = window.SR_CONFIG || {}, N = window.NRCloud; return !!(C.requireLogin && N && N.state.on && !N.state.sess); }
  function loginWall() {
    var s = window.NRCloud.state, C = window.SR_CONFIG || {};
    var h = '<div class="card" style="max-width:420px;margin:48px auto 0;text-align:center"><h2 style="margin-bottom:6px">NickelRun</h2><p class="muted small" style="margin:0 0 16px">Deze app is privé. Log in om verder te gaan.</p>';
    if (C.googleLogin) h += '<button class="btn primary" data-a="cl-google" style="width:100%;margin-bottom:12px">Inloggen met Google</button>';
    h += '<label class="f" style="text-align:left">Of met je e-mailadres<input type="email" inputmode="email" autocomplete="email" data-cl="email" placeholder="jij@voorbeeld.nl"></label><div class="row" style="margin-top:8px;justify-content:center"><button class="btn" data-a="cl-mail"' + (s.busy ? ' disabled' : '') + '>Stuur me een inloglink</button></div>';
    if (s.msg) h += '<p class="small" style="margin:12px 0 0">' + esc(s.msg) + '</p>';
    return h + '</div>';
  }
  /* ---------- account (Supabase) ---------- */
  function accountCard() {
    var N = window.NRCloud; if (!N || !N.state.on) return '';
    var s = N.state, C = window.SR_CONFIG || {}, h = '<div class="card" id="account" style="margin-top:14px"><h2>Account</h2>';
    if (s.sess) {
      h += '<p class="muted small" style="margin:0 0 10px">Ingelogd' + (s.sess.email ? ' als <b>' + esc(s.sess.email) + '</b>' : '') + '. Je gegevens worden op de achtergrond bewaard in je account en komen op elk toestel mee waar je inlogt.' + (s.last ? ' Laatst gesynchroniseerd: ' + esc(new Date(s.last).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) + '.' : '') + '</p>';
      if (s.conflict) h += '<div class="notice bad" style="margin:0 0 10px"><b class="k">Welke gegevens houden?</b>Er staan andere gegevens in je account dan op dit toestel. <div class="row" style="margin-top:8px"><button class="btn primary" data-a="cl-local">Dit toestel bewaren</button><button class="btn" data-a="cl-cloud">Die uit mijn account nemen</button></div></div>';
      h += '<div class="row"><button class="btn primary" data-a="cl-sync"' + (s.busy ? ' disabled' : '') + '>' + (s.busy ? 'Bezig…' : 'Nu synchroniseren') + '</button><button class="btn" data-a="cl-out">Uitloggen</button></div>';
    } else {
      h += '<p class="muted small" style="margin:0 0 10px">Log in om je gegevens veilig te bewaren en op meer toestellen te gebruiken. Zonder account blijft alles gewoon op dit toestel werken.</p>';
      if (C.googleLogin) h += '<button class="btn primary" data-a="cl-google" style="width:100%;margin-bottom:10px">Inloggen met Google</button>';
      h += '<label class="f">E-mailadres<input type="email" inputmode="email" autocomplete="email" data-cl="email" placeholder="jij@voorbeeld.nl"></label><div class="row" style="margin-top:8px"><button class="btn' + (C.googleLogin ? '' : ' primary') + '" data-a="cl-mail"' + (s.busy ? ' disabled' : '') + '>Stuur me een inloglink</button></div>';
    }
    if (s.msg) h += '<p class="small" style="margin:10px 0 0">' + esc(s.msg) + '</p>';
    return h + '</div>';
  }

  /* ---------- partner: berichten en samen-scherm ---------- */
  function ptOn() { var P = window.NRPartner; return !!(P && P.state.ok && cloudIn()); }
  /* heb je een partneradres ingevuld, dan telt alleen wat van dat adres komt */
  function vanPartner(mail) { var p = (S.profile.partnerEmail || '').trim().toLowerCase(); return !p || String(mail || '').toLowerCase() === p; }
  function partnerInbox() {
    if (!ptOn()) return '';
    var un = window.NRPartner.state.msgs.filter(function (m) { return !m.read_at && vanPartner(m.from_email); }).slice(0, 2);
    return un.map(function (m) {
      var who = (m.from_email || '').split('@')[0];
      return '<div class="card pt-msg"><div class="tag">💌 Bericht van ' + esc(who) + '</div><p style="margin:6px 0 10px;font-size:17px">' + esc(m.body) + '</p><button class="btn primary" data-a="pt-read" data-id="' + esc(m.id) + '">Dankjewel ❤️</button></div>';
    }).join('');
  }
  function partnerShareData(ann, t) {
    if (!ann) return { np: 1, lr: lastRun(t), hf: S.profile.hf ? { d: S.profile.hf.d, e: S.profile.hf.e } : undefined };
    var cur = E.currentWeekIdx(S.plan, t), wk = ann.weeks[cur]; if (!wk) return null;
    var n = core(wk.workouts).length, d = core(wk.workouts).filter(function (w) { return w.state === 'done' || w.state === 'partial'; }).length, xp = nkXp(ann, t), lv = nkLevel(xp);
    return { n: n, d: d, km: Math.round((wk.actualKm || 0) * 10) / 10, pk: Math.round((wk.plannedKm || 0) * 10) / 10, streak: nkStreak(ann, cur) + (n && d === n ? 1 : 0), lvl: lv.n, lvn: lv.name, ico: lv.ico, total: Math.round(nkTotalKm(t)), mc: mcShare(lv.n), duo: duoShare(), tm: teamMine(ann, t), lr: lastRun(t), hf: S.profile.hf ? { d: S.profile.hf.d, e: S.profile.hf.e } : undefined };
  }
  /* ---------- samen een weekdoel en een high five ----------
     profile.team = { maandag: 1 } gehaalde weken (elk een kistje); profile.hf = { d, e } wat ik gaf voor de loop van
     de ander op dag d; profile.hfOk = wat ik al gezien heb. Alles gaat mee in het gedeelde weekoverzicht. */
  var HF = { five: ['🙌', 'high five'], vuur: ['🔥', 'vuurtje'], hart: ['❤️', 'hartje'] };
  function maandag(t) { return E.ymd(E.mondayOf(E.parseYmd(t))); }
  /* deze week en vorige week, zodat een doel dat zondagavond gehaald is maandag nog telt */
  function teamMine(ann, t) {
    var nu = maandag(t), vorig = E.ymd(E.addDays(E.parseYmd(nu), -7));
    return ann.weeks.filter(function (w) { return w.start === nu || w.start === vorig; }).map(function (w) { return { wk: w.start, km: Math.round((w.actualKm || 0) * 10) / 10, pk: Math.round((w.plannedKm || 0) * 10) / 10 }; }).reverse();
  }
  function teamOf(ann, t, wk) {
    var p = duoP(), f = function (x) { return x.wk === wk; }, a = teamMine(ann, t).filter(f)[0], b = p && (p.data.tm || []).filter(f)[0];
    return E.teamWeek(a, b);
  }
  function lastRun(t) {
    var by = runsByDay(), d = Object.keys(by).filter(function (x) { return x <= t; }).sort().pop();
    if (!d || d < E.ymd(E.addDays(E.parseYmd(t), -7))) return undefined;
    return { d: d, km: Math.round(by[d].reduce(function (s, a) { return s + a.dist / 1000; }, 0) * 10) / 10 };
  }
  function dagTerug(d, t) { return d === t ? 'vandaag' : d === E.ymd(E.addDays(E.parseYmd(t), -1)) ? 'gisteren' : fmtD(d, { weekday: 'long' }); }
  function teamHtml(ann, t) {
    var p = duoP(); if (!p) return '';
    var nm = esc(duoWho()), T = teamOf(ann, t, maandag(t)), mijn = teamMine(ann, t).filter(function (x) { return x.wk === maandag(t); })[0], n = Object.keys(S.profile.team || {}).length;
    var tel = n ? '<span class="chip">🎁 ' + n + (n === 1 ? ' week' : ' weken') + ' samen gehaald</span>' : '';
    if (!T) return !mijn || !mijn.pk ? '' : '<div class="team"><b>Samen een weekdoel</b><p class="small muted" style="margin:4px 0 0">' + ((p.data.tm || []).some(function (x) { return x.wk === maandag(t); }) ? nm + ' heeft deze week geen trainingen staan, dus er is nu geen gezamenlijk doel.' : 'Jullie doel verschijnt zodra ' + nm + ' deze week NickelRun heeft geopend.') + '</p>' + tel + '</div>';
    return '<div class="team"><div class="row" style="justify-content:space-between"><b>' + (T.done ? 'Weekdoel samen gehaald! 🎉' : 'Samen naar ' + kmS(T.goal) + ' km') + '</b><span class="small"><b>' + kmS(T.km) + '</b> / ' + kmS(T.goal) + ' km</span></div>' +
      '<div class="tbar" role="img" aria-label="Jij ' + kmS(T.a) + ' km en ' + nm + ' ' + kmS(T.b) + ' km van ' + kmS(T.goal) + ' km"><i style="width:' + Math.min(100, T.a / T.goal * 100).toFixed(1) + '%"></i><i class="p2" style="width:' + Math.min(100, T.b / T.goal * 100).toFixed(1) + '%"></i></div>' +
      '<div class="small tleg"><span><i></i>Jij ' + kmS(T.a) + ' km</span><span><i class="p2"></i>' + nm + ' ' + kmS(T.b) + ' km</span></div>' +
      '<p class="small muted" style="margin:6px 0 0">' + (T.done ? 'Jullie krijgen allebei een kistje voor je mascotte.' : 'Gehaald? Dan krijgen jullie allebei een kistje. Ieder telt mee tot zijn eigen plan, dus extra hard lopen is niet nodig.') + '</p>' + tel + '</div>';
  }
  /* de ander liep: met één tik een high five */
  function hfGeef(t) {
    var p = duoP(), r = p && p.data.lr, m = S.profile.hf; if (!r || !r.km || r.d > t || r.d < E.ymd(E.addDays(E.parseYmd(t), -3)) || (m && m.d >= r.d)) return '';
    var c = p.data.mc;
    return '<div class="card hf"><div class="hf-t">' + (c ? mcThumb(c, c.l || 1, 72, { pose: 'em_winst' }) : '') + '<div><h2 style="margin:0">' + esc(duoWho()) + ' liep ' + esc(dagTerug(r.d, t)) + ' ' + kmS(r.km) + ' km</h2><p class="small muted" style="margin:2px 0 0">Laat even weten dat je het zag.</p></div></div><div class="row">' +
      Object.keys(HF).map(function (k) { return '<button class="btn" data-a="hf-geef" data-v="' + k + '" aria-label="Geef een ' + HF[k][1] + '">' + HF[k][0] + (k === 'five' ? ' High five' : '') + '</button>'; }).join('') + '</div></div>';
  }
  function hfNieuw(t) {
    var p = duoP(), f = p && p.data.hf; if (!f || S.profile.hfOk === f.d + f.e || f.d > t || f.d < E.ymd(E.addDays(E.parseYmd(t), -7))) return null;
    return (runsByDay()[f.d] || []).length ? f : null; // alleen voor een loop die ik echt heb
  }
  function hfKrijg(t) {
    var f = hfNieuw(t), p = duoP(); if (!f) return '';
    var km = runsByDay()[f.d].reduce(function (s, a) { return s + a.dist / 1000; }, 0), c = p.data.mc;
    return '<div class="card pt-msg hf"><div class="hf-t"><div class="hf-duo">' + (c ? mcThumb(c, c.l || 1, 72, { pose: 'em_winst' }) : '') + '<b>' + HF[f.e][0] + '</b></div><div><h2 style="margin:0">' + (f.e === 'five' ? 'High five' : f.e === 'vuur' ? 'Een vuurtje' : 'Een hartje') + ' van ' + esc(duoWho()) + '!</h2><p style="margin:2px 0 0">Voor je ' + kmS(km) + ' km van ' + esc(dagTerug(f.d, t)) + '.</p></div></div><button class="btn primary" data-a="hf-ok">Dankjewel!</button></div>';
  }
  /* gehaalde weken vastleggen; elk toestel doet dat zelf met de cijfers van allebei */
  function teamTick() {
    if (!S.plan || S.demo || !duoP()) return;
    var t = today(), ann = E.annotate(S.plan, S.acts, t), nieuw = 0;
    teamMine(ann, t).forEach(function (x) {
      if ((S.profile.team || {})[x.wk]) return;
      var T = teamOf(ann, t, x.wk); if (!T || !T.done) return;
      S.profile.team = S.profile.team || {}; S.profile.team[x.wk] = 1; nieuw++;
    });
    if (!nieuw) return;
    persist({ profile: true }); render(); confetti(); toast('Weekdoel samen met ' + duoWho() + ' gehaald! Er staat een kistje klaar bij Voortgang. 🎁');
  }
  function partnerCard(ann, t) {
    var P = window.NRPartner, p = ptOn() && (P.state.partners || []).filter(function (x) { return vanPartner(x.email); })[0]; if (!p) return '';
    if (p.data && p.data.np) return '';
    var d = p.data || {}, nm = voornaam(p, 'Je partner'), dots = '';
    for (var i = 0; i < (d.n || 0); i++) dots += '<span class="dot' + (i < (d.d || 0) ? ' on' : '') + '">✓</span>';
    var ago = p.updated_at ? Math.round((Date.now() - new Date(p.updated_at).getTime()) / 3600000) : null;
    var oud = (d.tm || []).length && d.tm[0].wk < maandag(t), gaf = S.profile.hf && d.lr && S.profile.hf.d === d.lr.d;
    return '<div class="card wk-goal"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><h2 style="margin:0">Samen: ' + esc(nm) + '</h2>' + (d.streak ? '<span class="chip">🔥 ' + d.streak + (d.streak === 1 ? ' week' : ' weken') + '</span>' : '') + '</div>' +
      teamHtml(ann, t) + (oud ? '<p class="small muted" style="margin:10px 0 0">' + esc(nm) + ' heeft NickelRun deze week nog niet geopend.</p>' : '<div class="dots">' + dots + '</div><p class="small" style="margin:6px 0 0"><b>' + esc(nm) + ': ' + (d.d || 0) + ' van ' + (d.n || 0) + ' trainingen</b> · ' + (d.km || 0).toString().replace('.', ',') + ' km deze week</p>') +
      (gaf ? '<p class="small" style="margin:4px 0 0">Jij gaf een ' + HF[S.profile.hf.e][1] + ' ' + HF[S.profile.hf.e][0] + '</p>' : '') +
      (d.mc ? '<div class="mc-pt">' + mcThumb(d.mc, d.mc.l || 1, 96) + '</div>' : '') + '<p class="small muted" style="margin:4px 0 0">' + esc(d.ico || '') + ' Level ' + esc(d.lvl || 1) + ' · ' + esc(d.lvn || '') + ' · ' + esc(d.total || 0) + ' km in totaal' + (ago !== null && ago >= 24 ? ' · bijgewerkt ' + Math.floor(ago / 24) + ' d geleden' : '') + '</p></div>';
  }
  function partnerSettings() {
    var P = window.NRPartner; if (!ptOn()) return '';
    var em = S.profile.partnerEmail || '', st = P.state;
    var h = '<div class="card" style="margin-top:14px"><h2>Samen met je partner</h2><p class="muted small" style="margin:0 0 10px">Vul het e-mailadres in waarmee je partner inlogt. Jullie zien dan elkaars weekoverzicht (trainingen, kilometers, streak, level) en kunnen elkaar berichten sturen. Dat werkt pas als jullie allebei het adres van de ander hebben ingevuld. Vraag je elkaar om samen te lopen, dan gaan ook de dag, de afstand en je rustige tempo mee. Voor het weekdoel en de high five ziet je partner ook je geplande kilometers en de dag en afstand van je laatste loop. Meer wordt niet gedeeld.</p>' + duoStatus() +
      '<label class="f">E-mailadres van je partner<input type="email" inputmode="email" data-pt="email" placeholder="partner@voorbeeld.nl" value="' + esc(em) + '"></label><div class="row" style="margin-top:8px"><button class="btn" data-a="pt-save">Opslaan</button></div>';
    if (em) h += '<label class="f" style="margin-top:14px">Bericht aan je partner<textarea data-pt="msg" rows="3" maxlength="400" placeholder="Je kan het, ik geloof in je! 💪" style="font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:9px;padding:8px 10px"></textarea></label><div class="row" style="margin-top:8px"><button class="btn primary" data-a="pt-send"' + (st.busy ? ' disabled' : '') + '>Verstuur bericht</button></div>';
    if (st.msg) h += '<p class="small" style="margin:10px 0 0">' + esc(st.msg) + '</p>';
    var sent = st.sent.slice(0, 3);
    if (sent.length) h += '<p class="small muted" style="margin:12px 0 4px">Laatst verstuurd</p>' + sent.map(function (m) { return '<p class="small" style="margin:2px 0">• ' + esc(m.body) + (m.read_at ? ' <span class="muted">✓ gelezen</span>' : '') + '</p>'; }).join('');
    return h + '</div>';
  }
  /* ---------- samen lopen: vraag, antwoord en afzeggen gaan mee in het gedeelde weekoverzicht ----------
     profile.duo = mijn kant: { id, d, km, lo, hi, st: 'vraag' | 'ja' | 'nee' | 'weg', me: ik vroeg het, by: 'p' = de ander zegde af } */
  function duoP() { var P = window.NRPartner, m = (S.profile.partnerEmail || '').trim().toLowerCase(); return (ptOn() && m && (P.state.partners || []).filter(function (x) { return x.email === m; })[0]) || null; }
  function voornaam(p, anders) { return ((p && p.name) || '').trim().split(' ')[0] || anders || 'je partner'; }
  function duoWho() { return voornaam(duoP()); }
  /* naam die de ander ziet: wat je zelf invulde, anders die van je account */
  function mijnNaam() { return (S.profile.name || '').trim() || (window.NRCloud.jwtName ? window.NRCloud.jwtName() : ''); }
  function duoShare() { var d = S.profile.duo; return d && d.d >= today() ? { id: d.id, d: d.d, km: d.km, lo: d.lo, hi: d.hi, st: d.st } : undefined; }
  function duoRan() { var r = {}; Object.keys(runsByDay()).forEach(function (d) { r[d] = 1; }); return r; }
  function duoPace(lo, hi) { return E.fmtPace(lo) + '–' + E.fmtPace(hi) + '/km'; }
  function duoDag(d, t) { var n = dagNaam(d, t); return n === 'vandaag' || n === 'morgen' ? n : fmtD(d, { weekday: 'long', day: 'numeric', month: 'long' }); }
  function duoHoe(f, t) {
    return f.how === 'own' ? 'Dat is je ' + f.title.toLowerCase() + ' van die dag.' : f.how === 'move' ? 'Je ' + f.title.toLowerCase() + ' van ' + dagNaam(f.from, t) + ' schuift naar die dag.' :
      'Je hebt die week geen rustige loop meer over. Dit komt er dus bij: houd het kort en rustig.';
  }
  function duoNote(w) { return w.duo ? '<p class="small" style="margin:8px 0">👟 <b>' + kmS(w.duo.km) + ' km samen met ' + esc(w.duo.who) + '</b>, op het tempo van de langzaamste van jullie twee.' + (w.duo.rest ? ' Daarna nog ' + kmS(w.duo.rest) + ' km alleen.' : '') + '</p>' : ''; }
  function duoMine(d) { var x = null; S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date === d && w.duo) x = w; }); }); return x; }
  /* staat er een vraag van de ander open? */
  function duoVraag(t) {
    var p = duoP(), v = p && p.data.duo, m = S.profile.duo;
    return !v || v.st !== 'vraag' || v.d < t || (m && m.id === v.id) || (m && m.st === 'ja' && m.d >= t) ? null : v;
  }
  function duoInvite(t) {
    var v = duoVraag(t); if (!v) return '';
    var f = E.duoFit(S.plan, v.d, t, duoRan()), P = S.plan.paces, km = f.no ? 0 : Math.max(2, Math.min(v.km, f.km)), nm = esc(duoWho());
    return '<div class="card pt-msg"><div class="tag">👟 Samen lopen</div><h2 style="margin:4px 0 6px">' + nm + ' wil ' + esc(duoDag(v.d, t)) + ' samen hardlopen</h2>' +
      (f.no ? '<p style="margin:0 0 10px">Dat past niet in jouw schema: ' + esc(f.no) + ' Spreek samen een andere dag af.</p><div class="row"><button class="btn primary" data-a="duo-no">Doorgeven dat het niet past</button></div>' :
        '<p style="margin:0 0 4px"><b>' + kmS(km) + ' km samen, ' + duoPace(Math.max(v.lo, P.easyFast), Math.max(v.hi, P.easySlow)) + '</b></p><p class="small muted" style="margin:0 0 10px">' + esc(duoHoe(f, t)) + (f.km - km >= 1 && f.how !== 'extra' ? ' De andere ' + kmS(f.km - km) + ' km loop je daarna alleen.' : '') + '</p>' +
        '<div class="row"><button class="btn primary" data-a="duo-yes">Ja, leuk!</button><button class="btn" data-a="duo-no">Deze keer niet</button></div>') + '</div>';
  }
  /* iemand heeft jouw adres ingevuld en jij nog niets: met één tik terugkoppelen */
  function ptVan() {
    if (!ptOn() || S.demo || (S.profile.partnerEmail || '').trim()) return null;
    var nee = ''; try { nee = localStorage.getItem('sr:pt:nee') || ''; } catch (e) { /* geen opslag */ }
    return (window.NRPartner.state.partners || []).filter(function (x) { return x.email && x.email !== nee; })[0] || null;
  }
  function ptVraag() {
    var p = ptVan(); if (!p) return '';
    return '<div class="card pt-msg"><div class="tag">👟 Uitnodiging</div><h2 style="margin:4px 0 6px">Koppelen met ' + esc(voornaam(p)) + '?</h2><p style="margin:0 0 4px"><b>' + esc(p.email) + '</b></p><p class="small muted" style="margin:0 0 10px">Jullie zien dan elkaars weekoverzicht en kunnen elkaar vragen om samen te lopen. Ken je dit adres niet, kies dan Nee.</p>' +
      '<div class="row"><button class="btn primary" data-a="pt-koppel">Ja, koppelen</button><button class="btn" data-a="pt-nee">Nee</button></div></div>';
  }
  function ptNodig() {
    var tx = 'Zullen we samen hardlopen? Ik gebruik NickelRun en heb je uitgenodigd.\n\n1. Open ' + location.origin + '/\n2. Log in met dit adres: ' + (S.profile.partnerEmail || '') + '\n3. Tik op "Ja, koppelen"' + (mijnNaam() ? '\n\n' + mijnNaam() : '');
    if (navigator.share) { navigator.share({ title: 'Samen hardlopen met NickelRun', text: tx }).catch(function (e) { if (e && e.name !== 'AbortError') toast('Delen lukte niet.'); }); return; }
    location.href = 'mailto:' + encodeURIComponent(S.profile.partnerEmail || '') + '?subject=' + encodeURIComponent('Samen hardlopen met NickelRun') + '&body=' + encodeURIComponent(tx);
  }
  function duoStatus() {
    var P = window.NRPartner, p = duoP(), em = (S.profile.partnerEmail || '').trim(); if (!P.state.loaded) return '';
    if (p) return '<div class="notice ok"><b class="k">✓ Gekoppeld met ' + esc(duoWho()) + '</b>' + (p.updated_at ? 'Laatst bijgewerkt: ' + esc(fmtD(E.ymd(new Date(p.updated_at)), { weekday: 'long', day: 'numeric', month: 'long' })) + '.' : '') + (mijnNaam() ? '' : ' Vul hierboven je naam in, dan ziet je partner wie je bent.') + '</div>';
    return '<div class="notice"><b class="k">Nog niet gekoppeld</b>' + (!em ? 'Vul hieronder het adres van je partner in.' : !S.plan ? 'Maak eerst zelf een schema.' : 'Je partner moet NickelRun openen, op "Ja, koppelen" tikken en een schema hebben.<div class="row" style="margin-top:8px"><button class="btn" data-a="pt-nodig">Stuur uitnodiging</button></div>') + '</div>';
  }
  /* nog niet klaar om samen te lopen: zeg wat er mist */
  function duoMist() {
    var P = window.NRPartner; if (!ptOn() || !P.state.loaded || S.demo || ptVan()) return '';
    var em = (S.profile.partnerEmail || '').trim(); if (!em && (!S.duoAsk || S.duoAsk.kal)) return '<button class="btn duo-open" data-a="duo-open">👟 Samen lopen met je partner</button>';
    if (!S.duoAsk || S.duoAsk.kal) return '<button class="btn duo-open" data-a="duo-open">👟 Samen lopen: nog één stap</button>';
    return '<div class="card"><div class="tag">👟 Samen lopen</div>' + (em ?
      '<p style="margin:6px 0 10px">Je partner (' + esc(em) + ') is nog niet gekoppeld. Stuur een uitnodiging via mail of WhatsApp. Je partner logt in, tikt op "Ja, koppelen" en heeft ook een schema nodig.</p>' :
      '<p style="margin:6px 0 10px">Vul eerst het e-mailadres in waarmee je partner inlogt.</p>') +
      '<div class="row">' + (em ? '<button class="btn primary" data-a="pt-nodig">Stuur uitnodiging</button><button class="btn" data-a="pt-kijk">Opnieuw kijken</button><button class="btn" data-a="duo-mail">Adres nakijken</button>' : '<button class="btn primary" data-a="duo-mail">Adres invullen</button>') + '<button class="btn" data-a="duo-close">Sluiten</button></div></div>';
  }
  function duoCard(t) {
    var p = duoP(); if (!p) return duoMist();
    var m = S.profile.duo, nm = esc(duoWho()), kop = '<div class="card"><div class="tag">👟 Samen lopen</div>';
    if (m && m.d >= t) {
      var dg = esc(duoDag(m.d, t));
      if (m.st === 'vraag') return kop + '<p style="margin:6px 0 10px">Je vraagt ' + nm + ' om ' + dg + ' ' + kmS(m.km) + ' km samen te lopen. ' + nm + ' ziet dit bij het openen van NickelRun.</p><button class="btn" data-a="duo-off">Vraag intrekken</button></div>';
      if (m.st === 'ja') return kop + '<h2 style="margin:4px 0 6px">' + dg.charAt(0).toUpperCase() + dg.slice(1) + ' samen met ' + nm + '</h2><p style="margin:0 0 10px">' + kmS(m.km) + ' km, ' + duoPace(m.lo, m.hi) + '. Kun je nog makkelijk praten? Dan is het tempo goed.</p><div class="row"><button class="btn" data-a="goto-wo" data-d="' + esc(m.d) + '">Bekijk training</button><button class="btn" data-a="duo-off">Toch niet samen</button></div></div>';
      if (m.me && m.st === 'nee') return kop + '<p style="margin:6px 0 10px">' + nm + ' kan ' + dg + ' niet. Kies samen een andere dag.</p><button class="btn" data-a="duo-ok">Oké</button></div>';
      if (m.st === 'weg' && m.by === 'p') return kop + '<p style="margin:6px 0 10px">Samen lopen ' + dg + ' gaat niet door: ' + nm + ' heeft afgezegd of de training verplaatst.</p><button class="btn" data-a="duo-ok">Oké</button></div>';
    }
    if (duoInvite(t)) return '';
    if (p.data.np) return kop + '<p style="margin:6px 0 0"><b>✓ Gekoppeld met ' + nm + '.</b> ' + nm + ' heeft nog geen schema. Zodra dat er is, kun je hier samen lopen vragen.</p></div>';
    var o = S.duoAsk; if (!o || o.kal) return '<button class="btn duo-open" data-a="duo-open">👟 Samen lopen met ' + nm + '</button>';
    var ran = duoRan(), f = E.duoFit(S.plan, o.d, t, ran), h = kop + '<h2 style="margin:4px 0 8px">Wanneer lopen jullie samen?</h2><div class="days">';
    for (var i = 0; i < 7; i++) { var d = E.ymd(E.addDays(E.parseYmd(t), i)); h += '<button type="button" data-a="duo-day" data-d="' + d + '" aria-pressed="' + (d === o.d) + '"' + (d === o.d ? ' class="on"' : '') + '>' + (i ? esc(E.DOW[(E.parseYmd(d).getDay() + 6) % 7]) + ' ' + E.parseYmd(d).getDate() : 'Vandaag') + '</button>'; }
    return h + '</div>' + duoForm(o, f, t) + '</div>';
  }
  /* afstand kiezen en vragen: op Vandaag en bij een dag in de kalender */
  function duoForm(o, f, t) {
    var nm = esc(duoWho()), h = '';
    if (f.no) h += '<p style="margin:10px 0">' + esc(f.no) + ' Kies een andere dag.</p>';
    else {
      var km = duoKm(o, f);
      h += '<div class="row" style="margin:12px 0 4px;align-items:center"><button class="btn" data-a="duo-km" data-v="-0.5" aria-label="Korter">−</button><b style="min-width:64px;text-align:center">' + kmS(km) + ' km</b><button class="btn" data-a="duo-km" data-v="0.5" aria-label="Langer">+</button><span class="small muted">samen</span></div>' +
        '<p class="small muted" style="margin:0 0 10px">' + esc(duoHoe(f, t)) + ' Is ' + nm + ' korter of langzamer, dan past de app het stuk samen daarop aan.</p>';
    }
    return h + '<div class="row">' + (f.no ? '' : '<button class="btn primary" data-a="duo-ask">Vraag ' + nm + '</button>') + '<button class="btn" data-a="duo-close">Sluiten</button></div>';
  }
  /* rustdag in de kalender (deze en volgende week): kleine knop, en daaronder het formulier of de stand */
  function duoRust(d, t) {
    var m = S.profile.duo, o = S.duoAsk, zelf = m && m.d === d && m.st === 'vraag';
    if (!duoP() || duoP().data.np || S.demo || d < t || d > E.ymd(E.addDays(E.parseYmd(t), 13)) || d > S.plan.raceDate) return { knop: '', blok: '' };
    if (zelf || (o && o.kal && o.d === d)) return { knop: '', blok: '<div class="card duo-rust">' + duoKal(d) + '</div>' };
    if (duoVraag(t) || (m && m.d >= t && (m.st === 'vraag' || m.st === 'ja'))) return { knop: '', blok: '' };
    return { knop: '<button class="ex-add" data-a="duo-open" data-d="' + d + '" aria-label="Samen lopen op ' + esc(fmtD(d, { weekday: 'long', day: 'numeric', month: 'long' })) + '">👟 Samen</button>', blok: '' };
  }
  /* in de kalender: vraag je partner mee op precies deze dag */
  function duoKal(d, w) {
    var t = today(), p = duoP(); if (!ptOn() || S.demo || !S.plan || d < t) return '';
    var kop = '<div class="sec duo-kal"><div class="sh">Samen lopen</div>', m = S.profile.duo, o = S.duoAsk;
    if (!p) return w && (S.profile.partnerEmail || '').trim() && window.NRPartner.state.loaded ? kop + '<p class="small muted" style="margin:0">Dit kan zodra je partner gekoppeld is. Kijk bij Meer.</p></div>' : '';
    if (p.data.np) return w ? kop + '<p class="small muted" style="margin:0">' + esc(duoWho()) + ' heeft nog geen schema. Daarna kan het hier.</p></div>' : '';
    var nm = esc(duoWho()), bezet = m && m.d >= t && (m.st === 'vraag' || m.st === 'ja');
    if (bezet && m.d === d) return kop + (m.st === 'vraag' ? '<p class="small" style="margin:0 0 8px">Gevraagd: ' + kmS(m.km) + ' km samen. ' + nm + ' moet nog antwoorden.</p><button class="btn" data-a="duo-off">Vraag intrekken</button>' : '<button class="btn" data-a="duo-off">Toch niet samen</button>') + '</div>';
    if (bezet) return w ? kop + '<p class="small muted" style="margin:0">' + (m.st === 'ja' ? 'Jullie lopen al samen op ' : 'Je hebt ' + nm + ' al gevraagd voor ') + esc(fmtD(m.d, { weekday: 'long', day: 'numeric', month: 'long' })) + '. Eén afspraak tegelijk.</p></div>' : '';
    if (duoVraag(t)) return w ? kop + '<p class="small" style="margin:0">' + nm + ' heeft jou al gevraagd. Geef eerst antwoord op Vandaag.</p></div>' : '';
    var f = E.duoFit(S.plan, d, t, duoRan());
    if (f.no) return kop + '<p class="small muted" style="margin:0">' + esc(f.no) + ' Kies voor samen een rustige dag.</p></div>';
    if (o && o.kal && o.d === d) return kop + duoForm(o, f, t) + '</div>';
    return kop + '<button class="btn" data-a="duo-open" data-d="' + esc(d) + '">👟 Samen met ' + nm + '</button></div>';
  }
  function duoKm(o, f) { return Math.max(2, Math.min(f.km, o.km || f.km)); }
  function duoSave(m, plan) {
    S.profile.duo = m; persist({ profile: true, plan: !!plan }); render();
    return ptNu();
  }
  /* meteen delen, niet pas na een paar tellen: iemand sluit de app vaak direct */
  function ptNu() {
    var P = window.NRPartner, t = today(), d = partnerShareData(S.plan ? E.annotate(S.plan, S.acts, t) : null, t); clearTimeout(ptTimer);
    return P && d ? P.share(mijnNaam(), S.profile.partnerEmail, d).then(function (ok) { if (!ok) toast('Nog niet doorgegeven: geen verbinding. Open NickelRun straks nog een keer.'); return ok; }) : Promise.resolve(false);
  }
  function duoAct(a, b) {
    if (a === 'duo-mail') { S.duoAsk = null; S.tab = 'instellingen'; render(); var pm = document.querySelector('[data-pt=email]'); if (pm) { pm.scrollIntoView({ block: 'center' }); pm.focus({ preventScroll: true }); } return; }
    var t = today(), m = S.profile.duo, p = duoP(), v = p && p.data.duo, P = S.plan.paces, nm = duoWho();
    if (a === 'duo-open') { var od = b.getAttribute('data-d'); S.duoAsk = od ? { d: od, kal: true } : { d: t }; } else if (a === 'duo-close') S.duoAsk = null;
    else if (a === 'duo-day') S.duoAsk = { d: b.getAttribute('data-d') };
    else if (a === 'duo-km') S.duoAsk.km = duoKm({ km: duoKm(S.duoAsk, E.duoFit(S.plan, S.duoAsk.d, t, duoRan())) + +b.getAttribute('data-v') }, E.duoFit(S.plan, S.duoAsk.d, t, duoRan()));
    else if (a === 'duo-ok') { delete S.profile.duo; persist({ profile: true }); }
    else if (a === 'duo-ask') {
      var f = E.duoFit(S.plan, S.duoAsk.d, t, duoRan()); if (f.no) return;
      var id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), vr = { id: id, d: S.duoAsk.d, km: Math.round(duoKm(S.duoAsk, f) * 10) / 10, lo: Math.round(P.easyFast), hi: Math.round(P.easySlow), st: 'vraag', me: true }; S.duoAsk = null;
      return duoSave(vr).then(function (ok) { if (ok) toast('Gevraagd! ' + nm + ' ziet het bij het openen van NickelRun.'); });
    } else if (a === 'duo-yes') {
      if (!v) return;
      try {
        var lo = Math.max(v.lo, Math.round(P.easyFast)), hi = Math.max(v.hi, Math.round(P.easySlow)); S.plan = E.setDuo(S.plan, v.d, { km: v.km, lo: lo, hi: hi, who: nm }, t, duoRan());
        return duoSave({ id: v.id, d: v.d, km: duoMine(v.d).duo.km, lo: lo, hi: hi, st: 'ja' }, true).then(function (ok) { if (ok) toast('Leuk! Het staat in je schema.'); });
      } catch (e) { toast(e.message); return; }
    } else if (a === 'duo-no') { if (v) return duoSave({ id: v.id, d: v.d, km: v.km, lo: v.lo, hi: v.hi, st: 'nee' }).then(function (ok) { if (ok) toast('Doorgegeven.'); }); }
    else if (a === 'duo-off') {
      if (!m) return; var had = m.st === 'ja'; if (had) S.plan = E.clearDuo(S.plan, m.d, t);
      return duoSave(Object.assign({}, m, { st: 'weg' }), had).then(function (ok) { if (ok) toast(had ? 'Afgezegd. Je eigen training blijft staan.' : 'Vraag ingetrokken.'); });
    }
    render();
  }
  /* antwoord van de ander verwerken; loopt na elke keer tekenen, verandert alleen iets als er nieuws is */
  function duoTick() {
    var m = S.profile.duo, t = today(); if (!m || !S.plan) return;
    if (m.d < t) { delete S.profile.duo; persist({ profile: true }); return; }
    var p = duoP(), v = p && p.data.duo, nm = duoWho(), n = null, zeg = '', plan = false;
    if (!p) return;
    var md = m.st === 'ja' && duoMine(m.d);
    if (md && md.duo.who !== nm) { S.plan = E.duoName(S.plan, m.d, nm, t); persist({ plan: true }); render(); return; }
    if (v && v.id === m.id && m.me && m.st === 'vraag' && v.st === 'nee') n = { st: 'nee' };
    else if (v && v.id === m.id && m.me && m.st === 'vraag' && v.st === 'ja') {
      try { S.plan = E.setDuo(S.plan, m.d, { km: Math.min(v.km, m.km), lo: v.lo, hi: v.hi, who: nm }, t, duoRan()); plan = true; n = { st: 'ja', km: duoMine(m.d).duo.km, lo: v.lo, hi: v.hi }; zeg = nm + ' zegt ja! Jullie lopen ' + duoDag(m.d, t) + ' samen.'; }
      catch (e) { n = { st: 'weg' }; zeg = 'Samen lopen past niet meer: ' + e.message; }
    } else if (v && v.id === m.id && m.st === 'ja' && v.st === 'weg') { S.plan = E.clearDuo(S.plan, m.d, t); plan = true; n = { st: 'weg', by: 'p' }; }
    else if (m.st === 'ja' && !duoMine(m.d)) { n = { st: 'weg' }; zeg = 'Je training is verplaatst of weg. ' + nm + ' krijgt te zien dat samen lopen niet doorgaat.'; }
    if (n) duoSave(Object.assign({}, m, n), plan).then(function () { if (zeg) toast(zeg); });
  }
  var ptTimer = null;
  function partnerSync() {
    var P = window.NRPartner; if (!ptOn() || S.demo || !S.profile.partnerEmail) return;
    clearTimeout(ptTimer); setTimeout(function () { duoTick(); teamTick(); }, 0);
    ptTimer = setTimeout(function () { try { var t = today(), ann = S.plan ? E.annotate(S.plan, S.acts, t) : null, d = partnerShareData(ann, t); if (d) P.share(mijnNaam(), S.profile.partnerEmail, d); } catch (e) { /* later */ } }, 4000);
  }

  /* ---------- gegevens meenemen (back-up en terugzetten, bijvoorbeeld bij een nieuw webadres) ---------- */
  var BK_NAME = 'nickelrun-backup';
  function bkCollect(withKey) {
    var o = {};
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^(sr:|loopcoach:)/.test(k) && (withKey || k !== 'sr:icu:key')) o[k] = localStorage.getItem(k); } } catch (e) { /* geen opslag */ }
    if (!S.demo && S.plan !== undefined) o['loopcoach:v1'] = JSON.stringify({ profile: S.profile, plan: S.plan, acts: S.acts });
    return o;
  }
  async function bkMake() {
    var cb = document.querySelector('[data-bk="key"]'), withKey = !!(cb && cb.checked);
    if (S.demo) { toast('Je bekijkt de demo. Ga eerst terug naar je eigen gegevens.'); return; }
    var data = bkCollect(withKey), runs = S.acts.length;
    var json = JSON.stringify({ app: 'nickelrun', v: 1, at: new Date().toISOString(), from: location.host, runs: runs, data: data });
    var name = BK_NAME + '-' + today() + '.json';
    await browserSave(name, json);
  }
  function bkRead(file) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var j = JSON.parse(r.result);
        if (!j || j.app !== 'nickelrun' || !j.data || typeof j.data !== 'object') throw new Error('x');
        var core = j.data['loopcoach:v1'] ? JSON.parse(j.data['loopcoach:v1']) : null;
        if (!core || !core.profile) throw new Error('x');
        S.restore = j; S.confirm = 'restore'; render();
      } catch (e) { toast('Dit is geen NickelRun-back-up.'); }
    };
    r.readAsText(file);
  }
  function bkApply() {
    var j = S.restore; if (!j) return;
    try {
      Object.keys(j.data).forEach(function (k) { if (/^(sr:|loopcoach:)/.test(k) && typeof j.data[k] === 'string') localStorage.setItem(k, j.data[k]); });
    } catch (e) { toast('Terugzetten lukte niet (opslag vol of geblokkeerd).'); return; }
    S.restore = null; toast('Gegevens teruggezet. De app start opnieuw.');
    setTimeout(function () { location.href = location.pathname; }, 700);
  }
  function moveCard() {
    var h = '<div class="card" style="margin-top:14px"><h2>Gegevens meenemen</h2><p class="muted small" style="margin:0 0 10px">NickelRun bewaart alles in je browser, per webadres. Op een nieuw adres of een nieuwe telefoon begin je dus leeg. Maak hier een back-up en zet hem daar terug: je schema, runs, stickers, XP en instellingen komen mee.</p>' +
      '<div class="row"><button class="btn primary" data-a="bk-make">Back-up maken</button><label class="btn" style="cursor:pointer">Back-up terugzetten<input type="file" accept=".json,application/json" data-bk="file" style="display:none"></label></div>' +
      '<label class="check" style="margin-top:10px;display:flex;gap:8px;align-items:flex-start"><input type="checkbox" data-bk="key"><span class="small">Intervals.icu-sleutel meenemen <span class="muted">(staat dan leesbaar in het bestand; laat uit en voer hem op het nieuwe adres opnieuw in als je twijfelt)</span></span></label>';
    if (S.confirm === 'restore' && S.restore) {
      var j = S.restore, core = JSON.parse(j.data['loopcoach:v1']);
      h += '<div class="notice bad" style="margin-top:12px"><b class="k">Terugzetten?</b>Back-up van ' + esc(fmtD(String(j.at).slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })) + (j.from ? ' (' + esc(j.from) + ')' : '') + ' met ' + ((core.acts || []).length) + ' runs' + (core.plan ? ' en een schema' : '') + '. Wat nu op dit toestel staat, wordt vervangen. <div class="row" style="margin-top:8px"><button class="btn primary" data-a="bk-apply">Ja, terugzetten</button><button class="btn" data-a="bk-no">Annuleren</button></div></div>';
    }
    return h + '</div>';
  }

  /* ---------- extra's: koersboek, belasting, gevoel en schoenen ---------- */
  function feelLog() { if (!S.profile.feel || typeof S.profile.feel !== 'object') S.profile.feel = {}; return S.profile.feel; }
  function koersCard(plan) {
    var X = window.LCExtra, g = E.GOALS[plan.spec.goal], goal = plan.spec.goalTime || plan.predicted; if (!X || !g || !goal || g.open) return '';
    var k = X.koersboek(goal, g.dist);
    return '<details class="more"><summary>Koersboek: tempo per 5 km</summary><div class="card" style="border-top:0;border-radius:0 0 14px 14px"><p class="muted small">Voor ' + esc(plan.goalLabel) + ' in ' + esc(E.fmtTime(goal)) + (plan.spec.goalTime ? ' (je doel)' : ' (je voorspelling)') + '. Gemiddeld ' + esc(X.fmtPace(k.avg)) + '. Begin ± 4 sec/km rustiger, houd het midden op doeltempo en bewaar wat voor het laatste kwart.' + (plan.predicted && plan.spec.goalTime && plan.predicted > plan.spec.goalTime ? ' Je huidige voorspelling is ' + esc(E.fmtTime(plan.predicted)) + ', dus het doel is nog ' + esc(E.fmtDur(plan.predicted - plan.spec.goalTime)) + ' sneller.' : '') + '</p>' +
      '<ul class="steps">' + k.rows.map(function (r) { return '<li><span>' + esc(r.label) + '</span><b>' + esc(X.fmt(r.cum)) + ' <span class="muted" style="font-weight:400">· ' + esc(X.fmtPace(r.pace)) + '</span></b></li>'; }).join('') + '</ul></div></details>';
  }
  function loadCard(weekly, curWk, t) {
    var X = window.LCExtra; if (!X || S.acts.length < 5) return '';
    var r = X.loadAlert(weekly, curWk ? curWk.plannedKm : 0, feelLog(), t), cls = r.level === 2 ? ' bad' : r.level === 1 ? '' : ' ok';
    if (!r.level) return '<div class="notice ok"><b class="k">Belasting</b>In orde: ' + kmS(r.cur) + ' km deze week, ' + kmS(r.prev) + ' km vorige week.</div>';
    return '<div class="notice' + cls + '"><b class="k">' + (r.level === 2 ? 'Let op' : 'Opletten') + '</b>' + r.msgs.map(esc).join(' ') + ' <button class="btn" style="padding:2px 10px" data-a="rest-week">Een rustige week aanzetten</button></div>';
  }
  function feelCard(t) {
    var log = feelLog(), d0 = E.parseYmd(t), pick = null;
    S.acts.forEach(function (a) { if (a.sport !== 'run') return; var d = E.actYmd(a); if ((E.dayDiff(E.parseYmd(d), d0) <= 2) && !log[d] && (!pick || d > pick.d)) pick = { d: d, a: a }; });
    if (!pick) return '';
    var fd = S.fd && S.fd.d === pick.d ? S.fd : (S.fd = { d: pick.d, z: 0, p: 0, loc: '' });
    function seg(key, opts) { return '<div class="seg" role="group">' + opts.map(function (o) { return '<button data-a="fd" data-k="' + key + '" data-v="' + o[0] + '" aria-pressed="' + (fd[key] === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>'; }
    var h = '<div class="card" style="margin-top:14px"><div class="tag">Hoe ging je loop?</div><p class="muted small" style="margin:2px 0 8px">' + esc(fmtD(pick.d, { weekday: 'long', day: 'numeric', month: 'short' })) + ' · ' + kmS(pick.a.dist / 1000) + ' km</p>' +
      '<div class="small" style="margin-bottom:4px">Zwaarte</div>' + seg('z', [[1, 'Makkelijk'], [2, 'Goed'], [3, 'Zwaar']]) +
      '<div class="small" style="margin:10px 0 4px">Pijn of last</div>' + seg('p', [[0, 'Geen'], [1, 'Licht'], [2, 'Duidelijk']]);
    if (fd.p) h += '<div class="small" style="margin:10px 0 4px">Waar</div>' + seg('loc', ['rug', 'heup', 'knie', 'scheen', 'kuit', 'anders'].map(function (x) { return [x, x.charAt(0).toUpperCase() + x.slice(1)]; }));
    return h + '<div class="row" style="margin-top:12px"><button class="btn" data-a="fd-save"' + (fd.z ? '' : ' disabled') + '>Opslaan</button><button class="btn" data-a="fd-skip">Overslaan</button></div></div>';
  }
  function shoesCard() {
    var X = window.LCExtra, shoes = S.profile.shoes || [];
    var h = '<div class="card" style="margin-top:14px"><h2>Schoenen</h2><p class="muted small">Telt je kilometers per paar. Voer in welk paar je nu draagt; wissel je, tik dan op "Nu in gebruik" bij het andere paar. De meeste loopschoenen gaan 600 tot 800 km mee.</p>';
    if (shoes.length) h += '<ul class="steps">' + shoes.map(function (sh) {
      var km = X.shoeKm(sh, S.acts, E.actYmd), c = km >= 800 ? 'var(--bad)' : km >= 600 ? 'var(--warn)' : 'var(--ok)', pct = Math.min(100, Math.round(km / 8));
      return '<li style="flex-wrap:wrap"><span><b style="white-space:normal">' + esc(sh.name) + '</b>' + (!sh.to ? ' <span class="chip">in gebruik</span>' : '') + '</span><b style="color:' + c + '">' + kmS(km) + ' km' + (km >= 800 ? ' · vervangen' : km >= 600 ? ' · bijna op' : '') + '</b>' +
        '<span style="flex-basis:100%"><span class="bar" style="display:block"><i style="width:' + pct + '%"></i></span></span><span class="row" style="flex-basis:100%">' + (sh.to ? '<button class="btn" style="padding:4px 10px" data-a="shoe-use" data-i="' + esc(sh.id) + '">Nu in gebruik</button>' : '') + '<button class="btn" style="padding:4px 10px" data-a="shoe-del" data-i="' + esc(sh.id) + '">Verwijderen</button></span></li>';
    }).join('') + '</ul>';
    return h + '<div class="grid g2" style="margin-top:10px"><label class="f">Merk en model<input type="text" data-shoe="name" placeholder="bijv. Hoka Mach 7"></label><label class="f">Al gelopen km (optioneel)<input type="number" min="0" max="2000" data-shoe="base" placeholder="0"></label></div><div class="row" style="margin-top:8px"><button class="btn" data-a="shoe-add">Toevoegen en nu in gebruik nemen</button></div></div>';
  }
  function shoeAdd() {
    var nm = document.querySelector('[data-shoe="name"]'), bs = document.querySelector('[data-shoe="base"]');
    if (!nm || !nm.value.trim()) { toast('Vul eerst het merk en model in.'); return; }
    var list = S.profile.shoes = S.profile.shoes || [], t = today(), y = E.ymd(E.addDays(E.parseYmd(t), -1));
    list.forEach(function (x) { if (!x.to) x.to = y; });
    list.push({ id: 's' + Date.now().toString(36), name: nm.value.trim().slice(0, 40), from: t, to: null, base: Math.max(0, Math.round(+bs.value || 0)) });
    persist({ profile: true }); render();
  }
  function shoeUse(id) {
    var list = S.profile.shoes || [], t = today(), y = E.ymd(E.addDays(E.parseYmd(t), -1));
    list.forEach(function (x) { if (x.id === id) { x.from = t; x.to = null; } else if (!x.to) x.to = y; });
    persist({ profile: true }); render();
  }
  function shoeDel(id) { S.profile.shoes = (S.profile.shoes || []).filter(function (x) { return x.id !== id; }); persist({ profile: true }); render(); }
  function feelSave(skip) {
    var fd = S.fd; if (!fd) return; var log = feelLog();
    log[fd.d] = skip ? { s: 1 } : { z: fd.z, p: fd.p, loc: fd.p ? fd.loc : '' };
    S.fd = null; persist({ profile: true }); render();
    if (!skip && fd.p === 2) toast('Duidelijke pijn genoteerd. Houd de volgende loops rustig.');
  }

  /* ---------- kracht: avondroutine (thuis) en sportschool, gescheiden ---------- */
  var HARD = { long: 1, tempo: 1, intervals: 1, fartlek: 1, race: 1 };
  function krLog() { if (!S.profile.strength || typeof S.profile.strength !== 'object') S.profile.strength = {}; return S.profile.strength; }
  function krKg() { if (!S.profile.gymKg || typeof S.profile.gymKg !== 'object') S.profile.gymKg = {}; return S.profile.gymKg; }
  function krWeekCount(t, pred) {
    var mon = E.mondayOf(E.parseYmd(t)), log = krLog(), n = 0;
    for (var i = 0; i < 7; i++) { var d = E.ymd(E.addDays(mon, i)); n += (log[d] || []).filter(pred).length; }
    return n;
  }
  function isGym(id) { return id === 'G1' || id === 'G2'; }
  function krTypes() { var m = {}; if (S.plan) S.plan.weeks.forEach(function (w) { w.workouts.forEach(function (x) { m[x.date] = x; }); }); return m; }
  /* Sportschool 2× per week: niet op een zware loopdag en niet de dag ervoor, zo ver mogelijk uit elkaar. 1 en 2 wisselen af. */
  function krSchedule(mon, t) {
    var by = krTypes(), days = [], i, log = krLog();
    for (i = 0; i < 7; i++) days.push(E.ymd(E.addDays(mon, i)));
    function hard(d) { return !!(by[d] && HARD[by[d].type]); }
    var done = days.filter(function (d) { return (log[d] || []).some(isGym); });
    var cand = days.filter(function (d, k) { return d >= t && done.indexOf(d) < 0 && !hard(d) && !hard(days[k + 1] || E.ymd(E.addDays(mon, 7))); });
    if (cand.length < 2 - done.length) cand = days.filter(function (d) { return d >= t && done.indexOf(d) < 0 && !hard(d); });
    var pick = done.slice();
    while (pick.length < 2 && cand.length) {
      var best = null, bd = -1;
      cand.forEach(function (c) {
        if (pick.indexOf(c) >= 0) return;
        var dist = pick.length ? Math.min.apply(null, pick.map(function (p) { return Math.abs(Math.round((E.parseYmd(c) - E.parseYmd(p)) / 864e5)); })) : 99 - cand.indexOf(c);
        if (dist > bd) { bd = dist; best = c; }
      });
      if (!best || (pick.length && bd < 2)) break;
      pick.push(best);
    }
    pick.sort();
    var wkNo = Math.round((mon - E.mondayOf(new Date(2026, 0, 5))) / (7 * 864e5)), ids = wkNo % 2 ? ['G2', 'G1'] : ['G1', 'G2'];
    var used = pick.map(function (d) { return (log[d] || []).filter(isGym)[0]; }).filter(Boolean), free = ids.filter(function (x) { return used.indexOf(x) < 0; }).concat(ids);
    return pick.map(function (d) {
      var w = by[d], did = (log[d] || []).filter(isGym)[0];
      return { date: d, id: did || free.shift(), done: !!did, run: w && w.type !== 'race' ? w : null };
    });
  }
  function krWeeks(t) {
    var mon = E.mondayOf(E.parseYmd(t)), out = [];
    for (var k = 0; k < 2; k++) { var m = E.addDays(mon, 7 * k); out.push({ mon: m, items: krSchedule(m, k === 0 ? t : E.ymd(m)) }); }
    return out;
  }
  function krToday(t) {
    var it = krWeeks(t)[0].items.filter(function (x) { return x.date === t; })[0];
    return it && !it.done ? it : null;
  }
  function krAvondToday(t) { return (krLog()[t] || []).indexOf('AV') >= 0; }
  function krRoutine(r, kg) {
    return '<details class="more" data-k="kr-' + esc(r.id) + '" style="margin-top:8px"><summary>Bekijk de oefeningen (' + r.ex.length + ')</summary><ol class="kr-list">' +
      r.ex.map(function (x) {
        return '<li><b>' + esc(x.n) + '</b> <span class="chip">' + esc(x.d) + '</span><div class="muted small" style="margin-top:2px">' + esc(x.how) + '</div>' +
          (x.t ? '<div class="tmr"' + (x.sides ? ' data-sides="1"' : '') + '><span class="tmr-l small muted">Stopwatch</span>' + x.t.map(function (s) { return '<button class="btn" data-a="tmr" data-s="' + s + '">' + s + ' sec</button>'; }).join('') + '<b class="tmr-v" aria-live="polite"></b><button class="btn tmr-stop" data-a="tmr-stop" hidden>Stop</button></div>' : '') +
          (kg ? '<label class="kg small">Gewicht<input type="text" inputmode="decimal" data-kg="' + esc(x.n) + '" placeholder="bijv. 2 × 12 kg" value="' + esc(krKg()[x.n] || '') + '"></label>' : '') + '</li>';
      }).join('') + '</ol></details>';
  }
  function viewKracht() {
    var K = window.LCKracht, t = today(), log = krLog(), todayDone = log[t] || [];
    var nAv = krWeekCount(t, function (id) { return id === 'AV'; });
    var h = '<h1>Kracht</h1><p class="sub">Een korte avondroutine voor core en stabiliteit, 3 à 4 keer per week. Daaronder staan sportschooltrainingen, puur ter info.</p>';
    h += '<div class="tiles"><div class="tile"><span>Avondroutine, deze week</span><b>' + nAv + '<small> / 4</small></b></div></div>';

    // 1. avondroutine
    var av = K.AVOND, avDone = todayDone.indexOf('AV') >= 0;
    h += '<div class="card kr-avond" style="margin-top:14px"><div class="tag">🌙 Voor het slapen · ± ' + av.min + ' min · thuis</div><h2>' + esc(av.title) + '</h2><p class="muted small">' + esc(av.lead) + '</p>' +
      krRoutine(av, false) +
      '<div class="row" style="margin-top:12px"><button class="btn' + (avDone ? '' : ' primary') + '" data-a="kr-toggle" data-r="AV">' + (avDone ? '✓ Vanavond gedaan (tik om ongedaan te maken)' : 'Vanavond gedaan') + '</button></div></div>';

    // 2. sportschool: alleen ter info, niet gepland en niet bijgehouden
    h += '<details class="card kr-gym" style="margin-top:22px"><summary><b>🏋️ Sportschool (ter info)</b><span class="muted small" style="display:block;font-weight:400">Niet verplicht. Ga je naar de sportschool, dan zijn dit goede trainingen: nooit op een zware loopdag of de dag ervoor.</span></summary>';
    h += '<p class="muted small" style="margin:12px 0 0">' + esc(K.WARMUP) + '</p><div class="grid" style="margin-top:10px">';
    K.GYM.forEach(function (r) {
      h += '<div class="card"><div class="tag">' + esc(r.title) + ' · ± ' + r.min + ' min</div><p class="muted small">' + esc(r.lead) + '</p>' + krRoutine(r, true) + '</div>';
    });
    h += '</div></details>';
    h += '<p class="small" style="margin-top:14px"><b>' + esc(K.AVOID.split(':')[0]) + ':</b>' + esc(K.AVOID.slice(K.AVOID.indexOf(':') + 1)) + '</p><p class="muted small">' + esc(K.NOTE) + '</p>';
    return h;
  }
  /* stopwatch voor plank-oefeningen: 5 sec om in positie te komen, dan aftellen; trillen en piepje bij het eind */
  var TMR = null;
  function tmrBeep(f, ms) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!TMR) return; if (!TMR.ac) TMR.ac = new AC();
      var ac = TMR.ac, o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ac.destination); g.gain.value = 0.15;
      o.start(); o.stop(ac.currentTime + ms / 1000);
    } catch (e) { /* geen geluid */ }
  }
  function tmrStop(msg) {
    if (!TMR) return;
    clearInterval(TMR.iv); try { TMR.lock && TMR.lock.release(); } catch (e) { /* */ }
    var box = TMR.box; box.classList.remove('run');
    box.querySelector('.tmr-stop').hidden = true;
    box.querySelector('.tmr-v').textContent = msg || '';
    var ac = TMR.ac; TMR = null; if (S.later && msg) setTimeout(function () { if (S.later) softRender(); }, 3000); if (ac) setTimeout(function () { try { ac.close(); } catch (e) { /* */ } }, 800);
  }
  function tmrStart(btn) {
    var box = btn.closest('.tmr'), secs = +btn.getAttribute('data-s'), sides = box.hasAttribute('data-sides');
    if (TMR) tmrStop();
    TMR = { box: box, ac: null }; tmrBeep(660, 1);
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { if (TMR) TMR.lock = l; }).catch(function () {}); } catch (e) { /* */ }
    box.classList.add('run'); box.querySelector('.tmr-stop').hidden = false;
    var v = box.querySelector('.tmr-v'), prep = 5, left = secs, side = 1;
    function show() { v.textContent = prep > 0 ? 'In positie… ' + prep : (sides ? (side === 1 ? 'Kant 1: ' : 'Kant 2: ') : '') + left + ' sec'; }
    show();
    TMR.iv = setInterval(function () {
      if (prep > 0) { prep--; if (prep === 0) { tmrBeep(880, 200); try { navigator.vibrate && navigator.vibrate(150); } catch (e) { /* */ } } show(); return; }
      left--;
      if (left <= 3 && left > 0) tmrBeep(660, 90);
      if (left <= 0) {
        tmrBeep(990, 450); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { /* */ }
        if (sides && side === 1) { side = 2; prep = 5; left = secs; v.textContent = 'Wissel van kant…'; return; }
        tmrStop('Klaar! 💪'); return;
      }
      show();
    }, 1000);
  }
  function krToggle(id) {
    var log = krLog(), t = today(), cur = log[t] || [], i = cur.indexOf(id);
    if (i >= 0) cur.splice(i, 1); else { if (isGym(id)) cur = cur.filter(function (x) { return !isGym(x); }); cur.push(id); }
    if (cur.length) log[t] = cur; else delete log[t];
    persist({ profile: true }); render();
  }

  /* ---------- renderen ---------- */
  var NAV_ICO = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><circle cx="8.5" cy="13.5" r=".6"/><circle cx="12" cy="13.5" r=".6"/><circle cx="15.5" cy="13.5" r=".6"/><circle cx="8.5" cy="17" r=".6"/><circle cx="12" cy="17" r=".6"/>',
    chart: '<path d="M4 20.5h16M6 20.5v-6h3.5v6M10.25 20.5V9h3.5v11.5M14.5 20.5V4h3.5v16.5"/>',
    kr: '<path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11"/>',
    more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>'
  };
  function renderChrome() {
    if (needLogin()) return;
    var br = document.querySelector('.brand'), hat = br && br.querySelector('.xmas-hat'), em = xmasOn() ? '🎄' : winterOn() ? '❄️' : '';
    if (hat && hat.textContent !== em) { hat.remove(); hat = null; }
    if (br && em && !hat) br.insertAdjacentHTML('beforeend', '<span class="xmas-hat" aria-hidden="true">' + em + '</span>');
    if (S.tab === 'data') S.tab = 'voortgang';
    var tabs = [['overzicht', 'Vandaag', NAV_ICO.home], ['schema', 'Kalender', NAV_ICO.cal], ['voortgang', 'Voortgang', NAV_ICO.chart], ['kracht', 'Kracht', NAV_ICO.kr], ['instellingen', 'Meer', NAV_ICO.more]];
    $('#tabs').innerHTML = tabs.map(function (t) { return '<button data-a="tab" data-t="' + t[0] + '"' + (S.tab === t[0] ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true">' + t[2] + '</svg><span>' + t[1] + '</span></button>'; }).join('');
    var av = $('#mode'), em = cloudIn() && window.NRCloud.state.sess.email;
    av.className = 'avatar' + (cloudIn() ? ' in' : '');
    av.innerHTML = em ? esc(em.charAt(0).toUpperCase()) : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>';
    av.title = em ? 'Ingelogd als ' + em : 'Account en instellingen';
    $('#banner').innerHTML = S.demo ? '<div class="banner">Je bekijkt een voorbeeldprofiel met verzonnen data. Er wordt niets opgeslagen.<button data-a="demo-off">Terug naar mijn gegevens</button></div>' :
      cloudIn() && window.NRCloud.state.conflict ? '<div class="banner">Je account en dit toestel hebben andere gegevens. Tot je kiest, wordt er niets bewaard in je account.<button data-a="goto-acc">Kiezen</button></div>' : '';
  }
  /* verversen vanuit de achtergrond (synchroniseren, runs ophalen): nooit het toetsenbord of getypte tekst weghalen */
  function typing() { var a = document.activeElement; return !!(a && $('#view').contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|file)$/.test(a.type)); }
  function softRender() {
    if (typing() || TMR) { S.later = true; return; }
    var vast = [], same = S.lastTab === S.tab;
    if (same) document.querySelectorAll('#view input,#view textarea').forEach(function (el) {
      if (el.type === 'file' || !el.attributes.length) return;
      var vink = el.type === 'checkbox'; if (vink ? el.checked === el.defaultChecked : el.value === el.defaultValue) return;
      vast.push([Object.keys(el.dataset).map(function (k) { return '[data-' + k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); }) + '="' + CSS.escape(el.dataset[k]) + '"]'; }).join(''), vink ? el.checked : el.value, vink]);
    });
    render();
    vast.forEach(function (x) { var el = x[0] && document.querySelector('#view ' + x[0]); if (el) { if (x[2]) el.checked = x[1]; else el.value = x[1]; } });
  }
  document.addEventListener('focusout', function () { if (S.later) setTimeout(function () { if (S.later) softRender(); }, 400); });
  function brokenCard(e) {
    return '<div class="card" style="margin-top:24px"><h2>Dit scherm kan niet worden getoond</h2><p class="small">Je gegevens zijn niet weg. Sluit de app en open hem opnieuw. Blijft dit staan, maak dan een back-up en stuur een schermafdruk van deze melding.</p><p class="small muted">' + esc(e && e.message || 'fout') + '</p><button class="btn" data-a="backup">Back-up downloaden</button></div>';
  }
  function render() {
    S.later = false; S.day = today();
    if (needLogin()) { $('#tabs').innerHTML = ''; $('#banner').innerHTML = ''; $('#mode').innerHTML = ''; $('#view').innerHTML = loginWall(); return; }
    renderChrome();
    if (TMR) tmrStop();
    /* open/dicht van weken en trainingen bewaren, zodat je na een aanpassing gewoon verder kunt */
    var keep = {}, sameTab = S.lastTab === S.tab;
    if (sameTab) document.querySelectorAll('#view details[data-k]').forEach(function (el) { keep[el.getAttribute('data-k')] = el.open; });
    if (S.keepOpen) { if (S.keepOpen.from !== S.keepOpen.to) delete keep[S.keepOpen.from]; keep[S.keepOpen.to] = true; S.keepOpen = null; }
    S.lastTab = S.tab;
    var y = window.scrollY, v;
    try { v = S.tab === 'schema' ? viewSchema() : S.tab === 'kracht' ? viewKracht() : S.tab === 'voortgang' ? viewVoortgang() : S.tab === 'instellingen' ? viewSettings() : viewOverview(); }
    catch (e) { if (window.console) console.error(e); v = brokenCard(e); }
    $('#view').innerHTML = v;
    Object.keys(keep).forEach(function (k) { var el = document.querySelector('#view details[data-k="' + k + '"]'); if (el) el.open = keep[k]; });
    document.querySelectorAll('.chart').forEach(C.attachTip);
    var drop = $('#drop'); if (drop) wireDrop(drop);
    window.scrollTo(0, y);
    mcFloat();
    if (window.NR3D) window.NR3D.hydrate();
    partnerSync();
  }
  function wireDrop(drop) {
    var input = $('#file');
    drop.addEventListener('click', function () { if (!S.busy) input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', function () { importFiles(input.files); });
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) importFiles(e.dataTransfer.files); });
  }

  /* ---------- demo ---------- */
  function demoOn() {
    if (!S.demo) S.stash = { profile: S.profile, plan: S.plan, acts: S.acts, importLog: S.importLog };
    var d = window.LCDemo.make(today());
    S.demo = true; S.profile = d.profile; S.plan = d.plan; S.acts = d.acts; S.notes = d.plan.log && d.plan.log.length ? d.plan.log[d.plan.log.length - 1].notes : []; S.importLog = null; S.tab = 'overzicht'; render(); window.scrollTo(0, 0);
  }
  function demoOff() {
    if (S.stash) { S.profile = S.stash.profile; S.plan = S.stash.plan; S.acts = S.stash.acts; S.importLog = S.stash.importLog; }
    S.demo = false; S.stash = null; S.notes = []; S.tab = 'overzicht'; render();
  }


  /* ---------- trainingen slepen in de kalender (vasthouden en slepen, werkt met vinger en muis) ---------- */
  (function () {
    var D = null, HOLD = 380;
    function targets(tile) {
      var cd = tile.closest('.cd'), sec = tile.closest('.cw'), t = today(), from = tile.getAttribute('data-date');
      if (!cd || !sec) return [];
      return Array.prototype.filter.call(sec.querySelectorAll('.cd[data-d]'), function (r) { var d = r.getAttribute('data-d'); return d >= t && d !== from; });
    }
    function start(e) {
      var tile = D.tile, r = tile.getBoundingClientRect(), g = tile.cloneNode(true);
      g.removeAttribute('open'); g.classList.add('ghost'); g.style.width = r.width + 'px'; g.style.left = r.left + 'px'; g.style.top = r.top + 'px';
      document.body.appendChild(g);
      D.g = g; D.dx = D.x0 - r.left; D.dy = D.y0 - r.top; D.on = true; D.ok = targets(tile);
      tile.classList.add('dragging'); document.body.classList.add('dragmode');
      D.ok.forEach(function (x) { x.classList.add('drop-ok'); });
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (er) { /* niet ondersteund */ }
      move(e.clientX, e.clientY);
    }
    function move(x, y) {
      D.g.style.left = (x - D.dx) + 'px'; D.g.style.top = (y - D.dy) + 'px'; D.x = x; D.y = y;
      D.g.style.visibility = 'hidden'; var el = document.elementFromPoint(x, y); D.g.style.visibility = '';
      var row = el && el.closest('.cd.drop-ok');
      if (D.hover !== row) { if (D.hover) D.hover.classList.remove('drop-hover'); if (row) row.classList.add('drop-hover'); D.hover = row; }
      var m = 70, H = window.innerHeight;
      D.sv = y < m + 60 ? -Math.ceil((m + 60 - y) / 6) : y > H - m - 70 ? Math.ceil((y - (H - m - 70)) / 6) : 0;
      if (D.sv && !D.raf) D.raf = requestAnimationFrame(scroll);
    }
    function scroll() { D && (D.raf = 0); if (!D || !D.on || !D.sv) return; window.scrollBy(0, D.sv); move(D.x, D.y); }
    function end(drop) {
      if (!D) return;
      clearTimeout(D.timer);
      var d = D;
      D = null;
      if (!d.on) return;
      d.g.remove(); d.tile.classList.remove('dragging'); document.body.classList.remove('dragmode');
      document.querySelectorAll('.drop-ok,.drop-hover').forEach(function (x) { x.classList.remove('drop-ok', 'drop-hover'); });
      window.__noClick = Date.now();
      if (drop && d.hover) editWo(d.tile.getAttribute('data-o'), 'move', d.hover.getAttribute('data-d'), true);
      else if (drop) toast('Sleep naar een dag in dezelfde week, vanaf vandaag.');
    }
    document.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      var sum = e.target.closest('details.tl.drag>summary'); if (!sum || D) return;
      D = { tile: sum.parentNode, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, touch: e.pointerType !== 'mouse' };
      D.timer = setTimeout(function () { if (D && !D.on) start({ clientX: D.x, clientY: D.y }); }, D.touch ? HOLD : 250);
    });
    document.addEventListener('pointermove', function (e) {
      if (!D) return;
      if (!D.on) {
        var dist = Math.abs(e.clientX - D.x0) + Math.abs(e.clientY - D.y0);
        D.x = e.clientX; D.y = e.clientY;
        if (dist > 8) { if (D.touch) { clearTimeout(D.timer); D = null; } else start(e); }
        return;
      }
      move(e.clientX, e.clientY);
    });
    document.addEventListener('pointerup', function () { end(true); });
    document.addEventListener('pointercancel', function () { end(false); });
    // tijdens het slepen niet scrollen of tekst selecteren
    document.addEventListener('touchmove', function (e) { if (D && D.on) e.preventDefault(); }, { passive: false });
    document.addEventListener('contextmenu', function (e) { if (D || e.target.closest('details.tl.drag')) e.preventDefault(); });
    document.addEventListener('click', function (e) { if (window.__noClick && Date.now() - window.__noClick < 400 && e.target.closest('.tl,.cd')) { e.preventDefault(); e.stopPropagation(); } }, true);
  })();

  /* ---------- events ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]'); if (!b) return;
    var a = b.getAttribute('data-a');
    if (/^(cl|pt|icu|cal)-/.test(a) && typing()) document.activeElement.blur(); // anders blijft het antwoord wachten tot je klaar bent met typen
    switch (a) {
      case 'wo-link': woLink(b.getAttribute('data-o'), b.getAttribute('data-to')); break;
      case 'wo-unlink': woLink(b.getAttribute('data-o'), null); break;
      case 'goto-acc': S.tab = 'instellingen'; S.confirm = ''; render(); { var ga = document.getElementById('account'); if (ga) ga.scrollIntoView({ block: 'center' }); } break;
      case 'tab': S.tab = b.getAttribute('data-t'); S.confirm = ''; S.mcReveal = null; render(); window.scrollTo(0, 0); break;
      case 'mc-edit': { var m0 = mcData(); if (!m0.made) { m0.made = true; S.mcEdit = false; persist({ profile: true }); } else S.mcEdit = !S.mcEdit; render(); break; }
      case 'mc-sp': { var m1 = mcData(); m1.sp = b.getAttribute('data-v'); m1.col = ''; S.mcEdit = true; persist({ profile: true }); render(); break; }
      case 'mc-col': { var m2 = mcData(); m2.col = b.getAttribute('data-v') || ''; S.mcEdit = true; persist({ profile: true }); render(); break; }
      case 'mc-save': { var m3 = mcData(), ni2 = document.querySelector('[data-mc=name]'); m3.nm = ((ni2 && ni2.value) || '').trim().slice(0, 20); m3.made = true; S.mcEdit = false; persist({ profile: true }); partnerSync(); render(); toast('Opgeslagen.'); break; }
      case 'mc-slot': S.mcSlot = b.getAttribute('data-v'); render(); break;
      case 'mc-eq': { var m4 = mcData(), it4 = window.NRMascot.BY[b.getAttribute('data-v')]; if (it4) { if (m4.eq[it4.slot] === it4.id) delete m4.eq[it4.slot]; else m4.eq[it4.slot] = it4.id; persist({ profile: true }); partnerSync(); render(); if (it4.slot === 'emote' && m4.eq.emote && window.NR3D) setTimeout(function () { window.NR3D.play(); }, 300); } break; }
      case 'mc-open': {
        var tt = today(), cc = S.plan ? mcCtx(E.annotate(S.plan, S.acts, tt), tt) : null, ch = cc && cc.chests[0], it5 = ch && window.NRMascot.lootFor(ch, cc.ctx.km, cc.have);
        if (it5) { var m5 = mcData(); m5.opened[ch] = it5.id; if (!m5.eq[it5.slot]) m5.eq[it5.slot] = it5.id; if (m5.seen) m5.seen.push(it5.id); S.mcReveal = it5.id; S.mcSlot = it5.slot; persist({ profile: true }); partnerSync(); confetti(); render(); if (window.NR3D) setTimeout(function () { window.NR3D.play(m5.eq.emote || 'em_winst'); }, 400); }
        break;
      }
      case 'lg-v': S.lgV = +b.getAttribute('data-v'); render(); break;
      case 'lg-save': {
        var sp9 = JSON.parse(JSON.stringify(S.plan.spec)), v9 = S.lgV;
        if (v9 == null) break;
        sp9.startLong = v9;
        try { S.plan = E.rebuild(S.plan, sp9, today()); } catch (e) { toast(e.message); break; }
        S.lgV = null; persist({ plan: true }); render();
        var nx9 = null; S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (!nx9 && w.type === 'long' && w.date >= today()) nx9 = w; }); });
        toast('Lange duurloop begint nu bij ' + kmS(v9) + ' km.' + (nx9 ? ' Je volgende is ' + kmS(nx9.km) + ' km.' : '')); break;
      }
      case 'bk-day': { var bf = bkForm(), bd = +b.getAttribute('data-d'), bi = bf.days.indexOf(bd); if (bi >= 0) bf.days.splice(bi, 1); else { bf.days.push(bd); if (bf.days.length > 2) bf.days.shift(); } render(); break; }
      case 'bk-min': bkForm().mins = +b.getAttribute('data-v'); render(); break;
      case 'bk-tr': bkForm().trainer = b.getAttribute('data-v') === '1'; render(); break;
      case 'bk-save': bkSave(); break;
      case 'bk-off': S.profile.bike.on = false; S.bkF = null; persist({ profile: true }); bkPush(); render(); toast('Fietsen staat uit. Je gereden ritten blijven bewaard.'); break;
      case 'bk-ed': bkEdit(b.getAttribute('data-i'), b.getAttribute('data-x'), b.getAttribute('data-to')); break;
      case 'wx-vrij': try { localStorage.setItem('sr:wxvrij', wxVrij(today()) ? '' : today()); } catch (e2) { /* geen opslag */ } wxPaint(); break;
      case 'ex-open': S.exAdd = b.getAttribute('data-d'); S.exKm = 5; render(); break;
      case 'ex-cancel': S.exAdd = null; render(); break;
      case 'ex-km': S.exKm = +b.getAttribute('data-v'); render(); break;
      case 'ex-ok': {
        var dx = b.getAttribute('data-d');
        try { S.plan = E.addExtra(S.plan, dx, S.exKm || 5, today()); } catch (e) { toast(e.message); break; }
        S.exAdd = null; S.plan.weeks.forEach(function (wk) { if (dx >= wk.start && dx <= E.ymd(E.addDays(E.parseYmd(wk.start), 6))) S.openWk = wk.idx; });
        persist({ plan: true }); render(); toast('Extra rustige loop van ' + kmS(S.exKm || 5) + ' km toegevoegd. Veel plezier!'); break;
      }
      case 'mc-float': { var m7 = mcData(); m7.float = m7.float === false; persist({ profile: true }); render(); toast(m7.float ? 'Je mascotte staat weer op Vandaag. Sleep hem waar je wilt.' : 'Je mascotte staat niet meer op Vandaag.'); break; }
      case 'mc-lock': { var it6 = window.NRMascot.BY[b.getAttribute('data-v')]; if (it6) toast('🔒 ' + it6.name + ': ' + window.NRMascot.reqText(it6) + '.'); break; }
      case 'duo-open': case 'duo-close': case 'duo-day': case 'duo-km': case 'duo-ask': case 'duo-yes': case 'duo-no': case 'duo-off': case 'duo-ok': case 'duo-mail': duoAct(b.getAttribute('data-a'), b); break;
      case 'hf-geef': { var hp = duoP(), hr = hp && hp.data.lr, he = b.getAttribute('data-v'); if (!hr || !HF[he]) break; S.profile.hf = { d: hr.d, e: he }; persist({ profile: true }); render(); toast(duoWho() + ' ziet je ' + HF[he][1] + ' bij het openen van NickelRun. ' + HF[he][0]); break; }
      case 'hf-ok': { var hn = hfNieuw(today()); if (hn) { S.profile.hfOk = hn.d + hn.e; persist({ profile: true }); confetti(); } render(); break; }
      case 'pt-kijk': window.NRPartner.load().then(function () { if (!duoP()) toast('Nog niet gekoppeld. Laat je partner NickelRun openen en op "Ja, koppelen" tikken.'); }); break;
      case 'pt-nodig': ptNodig(); break;
      case 'pt-koppel': { var pv = ptVan(); if (!pv) break; S.profile.partnerEmail = pv.email; persist({ profile: true }); render(); ptNu().then(function (ok) { if (ok) toast(S.plan ? 'Gekoppeld!' : 'Gekoppeld! Maak nog een schema, dan kunnen jullie samen lopen.'); }); break; }
      case 'pt-nee': { var pn = ptVan(); try { if (pn) localStorage.setItem('sr:pt:nee', pn.email); } catch (e) { /* geen opslag */ } render(); break; }
      case 'pt-read': window.NRPartner.markRead(+b.getAttribute('data-id')); break;
      case 'pt-save': { var pe = (document.querySelector('[data-pt=email]') || {}).value || ''; pe = pe.trim().toLowerCase(); if (pe && !/^\S+@\S+\.\S+$/.test(pe)) { toast('Dat is geen geldig e-mailadres.'); break; } S.profile.partnerEmail = pe; persist({ profile: true }); if (pe) ptNu(); toast(pe ? 'Opgeslagen.' : 'Partner losgekoppeld.'); render(); break; }
      case 'pt-send': { var tx = document.querySelector('[data-pt=msg]'); window.NRPartner.send(S.profile.partnerEmail, tx && tx.value).then(function (ok) { if (ok) { var t2 = document.querySelector('[data-pt=msg]'); if (t2) t2.value = ''; } }); break; }
      case 'cl-google': window.NRCloud.google(); break;
      case 'cl-mail': window.NRCloud.mail((document.querySelector('[data-cl=email]') || {}).value); break;
      case 'cl-sync': window.NRCloud.sync(); break;
      case 'cl-out': window.NRCloud.out(); break;
      case 'cl-local': window.NRCloud.keepLocal(); break;
      case 'cl-cloud': window.NRCloud.keepCloud(); break;
      case 'bk-make': bkMake(); break;
      case 'bk-apply': bkApply(); break;
      case 'bk-no': S.restore = null; S.confirm = ''; render(); break;
      case 'goto-wo': var gd = b.getAttribute('data-d'); S.tab = 'schema'; S.keepOpen = { from: 'wo-' + gd, to: 'wo-' + gd }; render(); var ge = document.querySelector('[data-k="wo-' + gd + '"]'); if (ge) ge.scrollIntoView({ block: 'center' }); break;
      case 'vg-r': S.vg = { r: b.getAttribute('data-v'), off: 0 }; render(); break;
      case 'vg-off': var vg = S.vg || (S.vg = { r: 'M', off: 0 }); vg.off = Math.max(0, vg.off + (+b.getAttribute('data-n'))); render(); break;
      case 'demo': demoOn(); break;
      case 'demo-off': demoOff(); break;
      case 'day': var d = +b.getAttribute('data-d'), i = S.form.days.indexOf(d);
        if (i >= 0) S.form.days.splice(i, 1); else S.form.days.push(d);
        if (S.form.days.indexOf(S.form.longDay) < 0 && S.form.days.length) S.form.longDay = Math.max.apply(null, S.form.days);
        render(); break;
      case 'weeks': var n = +b.getAttribute('data-n'); S.form.date = E.ymd(E.addDays(E.mondayOf(new Date()), 7 * (n - 1) + 6)); render(); break;
      case 'makeplan': makePlan(); break;
      case 'cal-on': window.LCGcal.connect().then(function () { return calSync(true); }, function (e) { CAL.state = 'fout'; CAL.msg = 'Koppelen mislukt: ' + (e && e.message || 'fout'); toast(CAL.msg); render(); }); break;
      case 'cal-sync': calSync(true); break;
      case 'cal-off': window.LCGcal.disconnect(); CAL.state = ''; CAL.msg = ''; toast('Ontkoppeld. De bestaande agenda blijft staan; verwijder die zelf in Google Agenda als je wilt.'); render(); break;
      case 'cal-cid': var ci = document.querySelector('[data-cal="cid"]'); if (ci && ci.value.trim()) { window.LCGcal.setClientId(ci.value); render(); } break;
      case 'sd-day': var sdF = S.sdForm, sd = +b.getAttribute('data-d'), si = sdF.days.indexOf(sd);
        if (si >= 0) sdF.days.splice(si, 1); else sdF.days.push(sd);
        if (sdF.days.indexOf(sdF.longDay) < 0 && sdF.days.length) sdF.longDay = Math.max.apply(null, sdF.days);
        render(); break;
      case 'sd-apply': baseDaysApply(); break;
      case 'wo-km': kmSet(b.getAttribute('data-o'), +b.getAttribute('data-km')); break;
      case 'wo-instead': doInstead(b.getAttribute('data-o'), b.getAttribute('data-drop'), b.getAttribute('data-to')); break;
      case 'wo-edit': editWo(b.getAttribute('data-o'), b.getAttribute('data-x'), b.getAttribute('data-to')); break;
      case 'per-set': var pf = S.perForm || {}; setPeriod({ mode: pf.mode || 'rustig', from: pf.from || today(), to: pf.to || null }); break;
      case 'per-stop': setPeriod(null); break;
      case 'per-ext': var cp = E.activePeriod(S.plan, today()); if (cp) setPeriod({ mode: cp.mode, from: cp.from < today() ? today() : cp.from, to: E.ymd(E.addDays(E.parseYmd(cp.to), 7)) }); break;
      case 'notes-x': S.notes = []; render(); break;
      case 'icu-send': icuSync(true); break;
      case 'icu-import': icuImport(true); break;
      case 'season': try { localStorage.setItem('sr:season', b.getAttribute('data-v')); localStorage.removeItem('sr:xmas'); } catch (e) { /* geen opslag */ } applyXmas(); render(); break;
      case 'icu-off': window.LCIcu.disconnect(); ICU.state = ''; ICU.msg = ''; toast('Ontkoppeld. Trainingen die al in Intervals.icu staan blijven daar staan.'); render(); break;
      case 'icu-key': var ki = document.querySelector('[data-icu="key"]'); if (!ki || !ki.value.trim()) { toast('Plak eerst je API-sleutel.'); break; }
        window.LCIcu.setKey(ki.value); ICU.state = 'bezig'; ICU.msg = ''; render();
        window.LCIcu.test().then(function (who) { ICU.state = 'ok'; ICU.msg = 'Verbonden met Intervals.icu' + (typeof who === 'string' && who !== 'ok' ? ' (' + who + ')' : '') + '.'; toast(ICU.msg); render(); icuImport(true); },
          function (e) { window.LCIcu.disconnect(); ICU.state = ''; ICU.msg = ''; toast('Koppelen mislukt: ' + (e && e.message || 'fout')); render(); });
        break;
      case 'fd': if (S.fd) { var fk = b.getAttribute('data-k'), fv = b.getAttribute('data-v'); S.fd[fk] = fk === 'loc' ? fv : +fv; if (fk === 'p' && !+fv) S.fd.loc = ''; render(); } break;
      case 'fd-save': feelSave(false); break;
      case 'fd-skip': feelSave(true); break;
      case 'rest-week': setPeriod({ mode: 'rustig', from: today(), to: E.ymd(E.addDays(E.parseYmd(today()), 6)) }); break;
      case 'shoe-add': shoeAdd(); break;
      case 'shoe-use': shoeUse(b.getAttribute('data-i')); break;
      case 'shoe-del': shoeDel(b.getAttribute('data-i')); break;
      case 'icu-names': if (window.LCIcu) { window.LCIcu.setNames(b.checked); if (b.checked) icuRename(true); } break;
      case 'tmr': tmrStart(b); break;
      case 'tmr-stop': tmrStop('Gestopt'); break;
      case 'kr-toggle': krToggle(b.getAttribute('data-r')); break;
      case 'adapt': S.tab = 'schema'; adaptNow(); render(); window.scrollTo(0, 0); break;
      case 'goto-new':
      case 'goto-beheer': S.tab = 'instellingen'; S.confirm = a === 'goto-new' ? 'newplan' : ''; render(); var bh = document.getElementById('beheer'); if (bh) bh.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0); break;
      case 'wkday': toggleWeekDay(+b.getAttribute('data-w'), +b.getAttribute('data-d')); break;
      case 'wklong': setWeekLong(+b.getAttribute('data-w'), +b.getAttribute('data-d')); break;
      case 'ics': exportIcs(); break;
      case 'watch': exportWatch(); break;
      case 'backup': exportBackup(); break;
      case 'newplan': S.confirm = 'newplan'; render(); break;
      case 'newplan-yes': S.sdForm = null; nkArchive(); persist({ profile: true }); S.plan = null; S.notes = []; S.confirm = ''; S.tab = 'schema'; persist({ plan: true }); render(); window.scrollTo(0, 0);
        if (!S.demo && window.LCIcu && window.LCIcu.wanted()) window.LCIcu.clear(today()).catch(function () { /* volgende keer */ }); break;
      case 'wipe': if (S.demo) { toast('Je bekijkt het voorbeeld. Ga eerst terug naar je eigen gegevens.'); break; } S.confirm = 'wipe'; render(); break;
      case 'wipe-yes': S.confirm = ''; wipeAll().then(function (ok) { S.importLog = null; render(); toast(ok ? 'Alle gegevens gewist.' : 'Wissen in je account lukte niet. Er is niets gewist; probeer het opnieuw met internet.'); }); break;
      case 'confirm-no': S.confirm = ''; render(); break;
    }
  });
  document.addEventListener('input', function (e) {
    var el = e.target, f = el.getAttribute && el.getAttribute('data-f'), pr = el.getAttribute && el.getAttribute('data-per');
    if (pr) { S.perForm = S.perForm || {}; S.perForm[pr] = el.value; if (pr === 'mode') { var pi = document.getElementById('per-info'); if (pi) pi.textContent = PER_INFO[el.value]; } return; }
    if (f && f in S.form) S.form[f] = f === 'longDay' ? +el.value : el.value;
  });
  document.addEventListener('change', function (e) {
    var el = e.target, f = el.getAttribute('data-f'), p = el.getAttribute('data-p'), r = el.getAttribute('data-r');
    if (el.getAttribute('data-bk') === 'file') { bkRead(el.files && el.files[0]); el.value = ''; return; }
    if (f === 'exportScope') { S.exportScope = el.value; return; }
    if (el.getAttribute('data-min') && S.plan) {
      var sp3 = JSON.parse(JSON.stringify(S.plan.spec)); sp3.minKm = +el.value;
      S.plan = E.rebuild(S.plan, sp3, today()); persist({ plan: true }); render();
      toast('Kortste loop is nu ' + el.value + ' km. Je schema is vanaf vandaag opnieuw ingedeeld.'); return;
    }
    if (el.hasAttribute('data-kg')) { var kgn = el.getAttribute('data-kg'), kgv = String(el.value || '').trim().slice(0, 40); if (kgv) krKg()[kgn] = kgv; else delete krKg()[kgn]; persist({ profile: true }); return; }
    if (f === 'goal') { S.form.goal = el.value; render(); return; }
    if (el.getAttribute('data-sd') === 'long' && S.sdForm) { S.sdForm.longDay = +el.value; render(); return; }
    if (f === 'longDay') { S.form.longDay = +el.value; return; }
    if (p) {
      var v = el.value.trim(), gr = p === 'maxHr' ? [140, 230] : p === 'restHr' ? [30, 100] : null;
      if (gr && v !== '' && !(+v >= gr[0] && +v <= gr[1])) { toast((p === 'maxHr' ? 'Maximale hartslag' : 'Rusthartslag') + ' moet tussen ' + gr[0] + ' en ' + gr[1] + ' liggen.'); el.value = S.profile[p] || ''; return; }
      S.profile[p] = (p === 'name' || p === 'calTime') ? v : (v === '' ? null : Math.round(+v));
      persist({ profile: true });
      if (p === 'calTime') calSync(false);
      return;
    }
    if (r) {
      var q = $('[data-r=dist]').value, tm = parseTime($('[data-r=time]').value), dt = $('[data-r=date]').value;
      S.profile.race = (q && tm && dt) ? { dist: +q, time: tm, date: dt } : null;
      if (r === 'time' && el.value && !tm) toast('Tijd niet herkend. Gebruik bijvoorbeeld 24:30 of 1:45:00.');
      persist({ profile: true });
      if (S.profile.race) toast('Wedstrijdtijd opgeslagen; fitheid wordt hiermee herberekend.');
    }
  });

  /* ---------- start ---------- */
  function openVerlengen() { if (S.plan && !S.demo) { try { var ext = E.extendOpen(S.plan, today()); if (ext) { S.plan = ext; persist({ plan: true }); } } catch (e) { /* laat schema staan */ } } }
  /* app weer in beeld: nieuwe versie laden, of het scherm van gisteren verversen */
  function terug() {
    if (window.NRUpdate && !typing() && !TMR && !S.busy) { location.reload(); return; }
    if (S.day && S.day !== today()) { S.exAdd = null; S.perForm = null; openVerlengen(); softRender(); }
    icuImport(false).then(function () { nkCelebrate(); });
    if (document.getElementById('wx') || document.getElementById('wxw') || document.getElementById('wxb')) { wxPaint(); wxLoad(); }
  }
  (async function init() {
    applyXmas();
    await Store.init();
    await loadData();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* niet nodig */ }
    if (window.NRPartner) window.NRPartner.onChange(function () { if (!S.tab || S.tab === 'overzicht' || S.tab === 'schema' || S.tab === 'instellingen') softRender(); else partnerSync(); });
    if (window.NRCloud) window.NRCloud.onChange(function () { if (needLogin() || S.tab === 'instellingen') softRender(); if (!needLogin()) renderChrome(); });
    if (!S.acts.length && !S.plan && /[?&#]demo/.test(location.href)) { demoOn(); return; }
    render(); await cloudFirst(); if (window.NRCloud && window.NRCloud.state.reloading) return;
    // schema's van vóór de minimale afstand van 5 km: toekomstige weken eenmalig opnieuw opbouwen
    if (S.plan && !S.plan.spec.minKm) { try { var sp2 = JSON.parse(JSON.stringify(S.plan.spec)); sp2.minKm = 5; S.plan = E.rebuild(S.plan, sp2, today()); persist({ plan: true }); } catch (e) { /* laat schema staan */ } }
    openVerlengen();
    softRender();
    setTimeout(nkCelebrate, 600);
    icuImport(false).then(function () { nkCelebrate(); icuSync(false); });
    try {
      if (isNikki() && S.plan && localStorage.getItem('sr:cheer') !== today()) {
        var tw = null; S.plan.weeks.forEach(function (wk) { wk.workouts.forEach(function (w) { if (w.date === today()) tw = w; }); });
        if (tw) { localStorage.setItem('sr:cheer', today()); setTimeout(function () { toast('💛 ' + CHEER[(tw.date.charCodeAt(9) + tw.date.charCodeAt(6)) % CHEER.length] + ' – Célestin'); }, 800); }
      }
    } catch (e) { /* niets */ }
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') terug(); });
  })();
})();

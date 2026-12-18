/* NickelRun mascotte: gegevens en regels (welke dieren, welke spullen, wanneer je ze krijgt, kistjes).
   Het tekenen in 3D gebeurt in mascot3d.js. Alles is afgeleid van level, kilometers, trainingen, beste streak en
   geopende kistjes, zodat er weinig opgeslagen hoeft te worden. */
(function () {
  var SPECIES = {
    vos: { name: 'Vos', col: '#e8742c', emo: '🦊' },
    konijn: { name: 'Konijn', col: '#d9c7b4', emo: '🐰' },
    beer: { name: 'Beer', col: '#8a5a3b', emo: '🐻' },
    ijsbeer: { name: 'IJsbeer', col: '#f1efe8', emo: '🐻‍❄️' },
    golden: { name: 'Golden retriever', col: '#d4862f', emo: '🐕' },
    labrador: { name: 'Labrador', col: '#ecd3a0', emo: '🦮' },
    husky: { name: 'Husky', col: '#7b8593', emo: '🐺' }
  };
  var COLORS = ['#e8742c', '#d9984a', '#ecd3a0', '#f1efe8', '#7b8593', '#2b2b2b', '#6b4226', '#8a5a3b', '#d9c7b4', '#6fb7e8', '#c58bf2', '#ff8fa3', '#8bd17c'];
  var SLOTS = [['hat', 'Hoofd'], ['face', 'Gezicht'], ['neck', 'Hals'], ['back', 'Rug'], ['shoes', 'Schoenen'], ['aura', 'Aura'], ['skin', 'Vacht'], ['scene', 'Decor'], ['emote', 'Beweging']];

  /* [id, vak, naam, bron, eis, zeldzaam]
     bron: lvl = level, km = kilometers totaal, runs = trainingen gedaan, streak = beste reeks weken alles gedaan,
     loot = uit een kistje (eis = vanaf hoeveel km het in de kistjes kan zitten) */
  var RAW = [
    ['hoofdband', 'hat', 'Hoofdband', 'lvl', 2], ['zweetband', 'hat', 'Zweetband', 'runs', 5], ['pet', 'hat', 'Hardlooppet', 'lvl', 4],
    ['muts', 'hat', 'Wintermuts', 'lvl', 7], ['feesthoed', 'hat', 'Feesthoed', 'loot', 0], ['propellerpet', 'hat', 'Propellerpet', 'loot', 0],
    ['kerstmuts', 'hat', 'Kerstmuts', 'loot', 100], ['koptelefoon', 'hat', 'Koptelefoon', 'km', 150], ['bloemenkrans', 'hat', 'Bloemenkrans', 'streak', 6],
    ['cowboyhoed', 'hat', 'Cowboyhoed', 'loot', 300], ['gewei', 'hat', 'Gewei', 'loot', 600], ['vikinghelm', 'hat', 'Vikinghelm', 'lvl', 30],
    ['lauwerkrans', 'hat', 'Gouden lauwerkrans', 'km', 1000], ['hogehoed', 'hat', 'Hoge hoed', 'lvl', 45], ['tovenaar', 'hat', 'Tovenaarshoed', 'loot', 1000, 1],
    ['kroon', 'hat', 'Gouden kroon', 'lvl', 50], ['eenhoorn', 'hat', 'Eenhoornhoorn', 'loot', 2000, 1], ['streakhelm', 'hat', 'Vlammenhelm', 'streak', 12],
    ['astronaut', 'hat', 'Astronautenhelm', 'km', 3000], ['diamantkroon', 'hat', 'Diamanten kroon', 'km', 5000], ['aureool', 'hat', 'Aureool', 'lvl', 100],

    ['zonnebril', 'face', 'Zonnebril', 'lvl', 3], ['sportbril', 'face', 'Sportbril', 'km', 50], ['hartbril', 'face', 'Hartjesbril', 'loot', 0],
    ['snor', 'face', 'Dikke snor', 'loot', 0], ['sterbril', 'face', 'Sterrenbril', 'loot', 200], ['masker', 'face', 'Superheldenmasker', 'lvl', 20],
    ['skibril', 'face', 'Skibril', 'km', 400], ['clownsneus', 'face', 'Clownsneus', 'loot', 400], ['monocle', 'face', 'Monocle', 'loot', 800],
    ['goudbril', 'face', 'Gouden bril', 'lvl', 60], ['vizier', 'face', 'Cybervizier', 'km', 2000], ['laser', 'face', 'Laserogen', 'lvl', 80],

    ['sjaal', 'neck', 'Sjaal', 'streak', 2], ['medaille1', 'neck', 'Bronzen medaille', 'km', 10], ['halsband', 'neck', 'Halsband', 'runs', 10],
    ['bandana', 'neck', 'Bandana', 'loot', 0], ['strik', 'neck', 'Strikje', 'loot', 0], ['medaille2', 'neck', 'Zilveren medaille', 'km', 50],
    ['startnummer', 'neck', 'Startnummer', 'runs', 50], ['medaille3', 'neck', 'Gouden medaille', 'km', 100], ['belletje', 'neck', 'Halsband met belletje', 'loot', 150],
    ['hartslag', 'neck', 'Hartslagband', 'runs', 100], ['medaille4', 'neck', 'Platina medaille', 'km', 250], ['ketting', 'neck', 'Gouden ketting', 'lvl', 40],
    ['medaille5', 'neck', 'Saffieren medaille', 'km', 500], ['medaille6', 'neck', 'Robijnen medaille', 'km', 1000], ['medaille7', 'neck', 'Smaragden medaille', 'km', 2500],
    ['medaille8', 'neck', 'Diamanten medaille', 'km', 5000],

    ['rugzak', 'back', 'Rugzakje', 'loot', 0], ['cape', 'back', 'Superheldencape', 'lvl', 8], ['ballonnen', 'back', 'Ballonnen', 'loot', 100],
    ['drinkvest', 'back', 'Drinkvest', 'km', 300], ['schild', 'back', 'Schildpadschild', 'loot', 500], ['vleugels', 'back', 'Vleugels', 'lvl', 20],
    ['gitaar', 'back', 'Gitaar', 'loot', 1200], ['jetpack', 'back', 'Jetpack', 'lvl', 40], ['vlinder', 'back', 'Vlindervleugels', 'loot', 1500, 1],
    ['draak', 'back', 'Drakenvleugels', 'lvl', 70], ['goudvleugels', 'back', 'Gouden vleugels', 'km', 4000], ['goudcape', 'back', 'Gouden cape', 'lvl', 90],

    ['schoen_rood', 'shoes', 'Rode loopschoenen', 'lvl', 2], ['schoen_neon', 'shoes', 'Neonschoenen', 'lvl', 5], ['schoen_blauw', 'shoes', 'Blauwe racers', 'runs', 25],
    ['schoen_roze', 'shoes', 'Roze schoenen', 'loot', 0], ['schoen_vlam', 'shoes', 'Vlammenschoenen', 'streak', 4], ['schoen_goud', 'shoes', 'Gouden schoenen', 'lvl', 15],
    ['laarzen', 'shoes', 'Regenlaarzen', 'loot', 250], ['carbon', 'shoes', 'Carbonracers', 'km', 750], ['sloffen', 'shoes', 'Konijnensloffen', 'loot', 700],
    ['spikes', 'shoes', 'Spikes', 'runs', 200], ['schoen_ijs', 'shoes', 'IJsschoenen', 'km', 1500], ['schoen_regen', 'shoes', 'Regenboogschoenen', 'loot', 1000, 1],
    ['schoen_lava', 'shoes', 'Lavaschoenen', 'km', 2500], ['gevleugeld', 'shoes', 'Gevleugelde schoenen', 'lvl', 75], ['schoen_diamant', 'shoes', 'Diamanten schoenen', 'km', 4500],

    ['aura_ster', 'aura', 'Sterrenregen', 'lvl', 10], ['aura_sneeuw', 'aura', 'Sneeuwbui', 'streak', 3], ['aura_hart', 'aura', 'Hartjes', 'loot', 0],
    ['aura_bubbel', 'aura', 'Bubbels', 'loot', 50], ['aura_bliksem', 'aura', 'Bliksemaura', 'km', 200], ['aura_vuur', 'aura', 'Vuuraura', 'lvl', 25],
    ['aura_vlieg', 'aura', 'Vuurvliegjes', 'km', 600], ['aura_confetti', 'aura', 'Confetti', 'runs', 300], ['aura_regen', 'aura', 'Regenboog', 'loot', 900, 1],
    ['aura_noorder', 'aura', 'Noorderlicht', 'km', 2000], ['aura_goud', 'aura', 'Goudstof', 'km', 3500], ['aura_melkweg', 'aura', 'Sterrenstelsel', 'lvl', 85],

    ['skin_zilver', 'skin', 'Zilveren vacht', 'lvl', 35], ['skin_goud', 'skin', 'Gouden vacht', 'km', 1000], ['skin_glitter', 'skin', 'Glittervacht', 'loot', 1800, 1],
    ['skin_neon', 'skin', 'Neonvacht', 'lvl', 55], ['skin_lava', 'skin', 'Lavavacht', 'km', 2000], ['skin_ijs', 'skin', 'IJsvacht', 'km', 3000],
    ['skin_diamant', 'skin', 'Diamanten vacht', 'km', 4000], ['skin_melkweg', 'skin', 'Melkwegvacht', 'km', 5000], ['skin_holo', 'skin', 'Holografische vacht', 'lvl', 100],

    ['sc_strand', 'scene', 'Strand', 'runs', 30], ['sc_bergen', 'scene', 'Bergen', 'km', 300], ['sc_bos', 'scene', 'Bos', 'loot', 300],
    ['sc_sneeuw', 'scene', 'Sneeuwlandschap', 'streak', 8], ['sc_stad', 'scene', 'Stad bij nacht', 'km', 800], ['sc_baan', 'scene', 'Atletiekbaan', 'runs', 150],
    ['sc_woestijn', 'scene', 'Woestijn', 'loot', 1200], ['sc_stadion', 'scene', 'Stadion', 'runs', 500], ['sc_maan', 'scene', 'Maan', 'km', 3500], ['sc_ruimte', 'scene', 'Ruimte', 'lvl', 95],

    ['em_spring', 'emote', 'Springen', 'lvl', 5], ['em_sprint', 'emote', 'Sprinten', 'km', 25], ['em_dans', 'emote', 'Dansen', 'loot', 0],
    ['em_salto', 'emote', 'Salto', 'lvl', 25], ['em_pirouette', 'emote', 'Pirouette', 'runs', 75], ['em_moonwalk', 'emote', 'Moonwalk', 'lvl', 65], ['em_winst', 'emote', 'Overwinning', 'km', 1000]
  ];
  var ITEMS = RAW.map(function (r) { return { id: r[0], slot: r[1], name: r[2], src: r[3], req: r[4], rare: !!r[5] }; });
  var BY = {}; ITEMS.forEach(function (it) { BY[it.id] = it; });

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function nf(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function reqText(it) {
    if (it.src === 'lvl') return 'Level ' + it.req;
    if (it.src === 'streak') return it.req + ' weken op rij alles';
    if (it.src === 'km') return nf(it.req) + ' km';
    if (it.src === 'runs') return it.req + ' trainingen';
    return it.req ? 'Kistje, vanaf ' + nf(it.req) + ' km' : 'Uit een kistje';
  }
  function owned(ctx) {
    var o = {};
    ITEMS.forEach(function (it) {
      var v = it.src === 'lvl' ? ctx.lvl : it.src === 'streak' ? ctx.best : it.src === 'km' ? ctx.km : it.src === 'runs' ? ctx.runs : -1;
      if (v >= it.req) o[it.id] = 1;
    });
    Object.keys(ctx.opened || {}).forEach(function (d) { if (BY[ctx.opened[d]]) o[ctx.opened[d]] = 1; });
    return o;
  }
  /* kistjes: na een kwart van de trainingen (vast per datum, dus op elk apparaat gelijk). De inhoud wordt bij
     openen gekozen uit wat je bij je huidige kilometers kunt krijgen. Is er niets meer te halen, dan blijft het
     kistje bewaard tot er bij meer kilometers nieuwe spullen bijkomen. */
  function chests(dates, opened) {
    opened = opened || {};
    return dates.filter(function (d) { return !opened[d] && hash(d + 'L') % 100 < 25; }).sort();
  }
  function lootFor(date, km, have) {
    var pool = ITEMS.filter(function (i) { return i.src === 'loot' && i.req <= km && !have[i.id]; });
    if (!pool.length) return null;
    var rare = hash(date + 'R') % 100 < 20, p2 = pool.filter(function (i) { return i.rare === rare; });
    if (!p2.length) p2 = pool;
    return p2[hash(date + 'I') % p2.length];
  }
  function nextLoot(km) {
    var n = ITEMS.filter(function (i) { return i.src === 'loot' && i.req > km; }).sort(function (a, b) { return a.req - b.req; })[0];
    return n ? n.req : null;
  }
  /* de eerstvolgende beloningen per soort, met hoeveel je nog moet */
  function upcoming(ctx, have) {
    var out = [];
    ['lvl', 'km', 'runs', 'streak'].forEach(function (src) {
      var it = ITEMS.filter(function (i) { return i.src === src && !have[i.id]; }).sort(function (a, b) { return a.req - b.req; })[0];
      if (!it) return;
      var cur = src === 'lvl' ? ctx.lvl : src === 'km' ? ctx.km : src === 'runs' ? ctx.runs : ctx.best;
      out.push({ it: it, left: it.req - cur, pct: Math.max(0, Math.min(100, Math.round(cur / it.req * 100))) });
    });
    return out;
  }
  window.NRMascot = { SPECIES: SPECIES, COLORS: COLORS, SLOTS: SLOTS, ITEMS: ITEMS, BY: BY, hash: hash, reqText: reqText, owned: owned, chests: chests, lootFor: lootFor, nextLoot: nextLoot, upcoming: upcoming, nf: nf };
})();

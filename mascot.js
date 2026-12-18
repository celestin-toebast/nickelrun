/* NickelRun mascotte: een hardloop-wezen dat meegroeit met je level en uitrusting krijgt.
   Alles wordt als SVG getekend; er zijn geen plaatjes. De uitrusting is afgeleid van level, streak, kilometers
   en loot-kistjes, zodat er maar weinig opgeslagen hoeft te worden (alleen keuzes en geopende kistjes). */
(function () {
  var SPECIES = {
    vos: { name: 'Vos', col: '#f28c38' },
    konijn: { name: 'Konijn', col: '#d9c7b4' },
    beer: { name: 'Beer', col: '#a8744a' }
  };
  var COLORS = ['#f28c38', '#d9c7b4', '#a8744a', '#6fb7e8', '#8bd17c', '#c58bf2', '#ff8fa3', '#6b7a8f'];
  var SLOTS = [['hat', 'Hoofd'], ['face', 'Gezicht'], ['neck', 'Hals'], ['back', 'Rug'], ['shoes', 'Schoenen'], ['aura', 'Aura']];
  var uid = 0;

  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function sh(hex, a) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function f(x) { return Math.max(0, Math.min(255, Math.round(a < 0 ? x * (1 + a) : x + a * (255 - x)))); }
    return '#' + ((1 << 24) + (f(r) << 16) + (f(g) << 8) + f(b)).toString(16).slice(1);
  }
  function star(cx, cy, r, fill) {
    var p = [], i; for (i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; p.push((cx + Math.cos(a) * rr).toFixed(1) + ',' + (cy + Math.sin(a) * rr).toFixed(1)); }
    return '<polygon points="' + p.join(' ') + '" fill="' + fill + '"/>';
  }
  function heart(cx, cy, k, fill) {
    return '<path transform="translate(' + cx + ' ' + cy + ') scale(' + k + ')" d="M0 -4 C-8 -14 -18 -2 0 10 C18 -2 8 -14 0 -4Z" fill="' + fill + '"/>';
  }
  function tier(n) { return n < 3 ? 0 : n < 6 ? 1 : n < 10 ? 2 : n < 20 ? 3 : n < 35 ? 4 : 5; }

  /* req: level (lvl), weken op rij (streak), km totaal (km), of null (loot) */
  var ITEMS = [
    { id: 'hoofdband', slot: 'hat', name: 'Hoofdband', src: 'lvl', req: 2, draw: function () { return '<path d="M50 84 Q100 62 150 84" stroke="#e8433c" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M146 80 L166 70 M146 86 L168 90" stroke="#e8433c" stroke-width="5" stroke-linecap="round"/>'; } },
    { id: 'pet', slot: 'hat', name: 'Hardlooppet', src: 'lvl', req: 4, draw: function () { return '<path d="M56 82 Q100 34 144 82 Z" fill="#2a6fb0"/><path d="M128 78 L174 86 Q170 94 126 88Z" fill="#1d4f80"/><circle cx="100" cy="48" r="5" fill="#1d4f80"/>'; } },
    { id: 'muts', slot: 'hat', name: 'Wintermuts', src: 'lvl', req: 6, draw: function () { return '<path d="M58 84 Q60 40 100 40 Q140 40 142 84Z" fill="#c0392b"/><rect x="54" y="76" width="92" height="15" rx="7" fill="#f1f1f1"/><circle cx="100" cy="36" r="10" fill="#fff"/>'; } },
    { id: 'kroon', slot: 'hat', name: 'Gouden kroon', src: 'lvl', req: 12, draw: function () { return '<path d="M64 82 L68 46 L84 64 L100 38 L116 64 L132 46 L136 82Z" fill="#ffc93c" stroke="#e3a21a" stroke-width="3" stroke-linejoin="round"/><circle cx="100" cy="52" r="4" fill="#e8433c"/><circle cx="72" cy="58" r="3" fill="#2a6fb0"/><circle cx="128" cy="58" r="3" fill="#2a6fb0"/>'; } },
    { id: 'streakhelm', slot: 'hat', name: 'Vlammenhelm', src: 'streak', req: 8, draw: function () { return '<path d="M54 86 Q54 42 100 42 Q146 42 146 86Z" fill="#e8433c"/><path d="M62 78 Q100 60 138 78 L138 86 L62 86Z" fill="#1b2430" opacity=".75"/><path d="M100 14 Q112 30 104 42 Q112 42 114 52 Q100 48 86 52 Q90 40 98 36 Q92 28 100 14Z" fill="#ff8a3d"/><path d="M100 28 Q106 36 102 44 Q96 40 100 28Z" fill="#ffd34d"/>'; } },
    { id: 'feesthoed', slot: 'hat', name: 'Feesthoed', src: 'loot', draw: function () { return '<path d="M100 18 L130 82 L70 82Z" fill="#b388ff"/><path d="M88 52 L112 52 M82 66 L118 66" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="100" cy="16" r="8" fill="#ffc93c"/>'; } },
    { id: 'tovenaar', slot: 'hat', name: 'Tovenaarshoed', src: 'loot', rare: true, draw: function () { return '<path d="M100 6 L134 84 L66 84Z" fill="#2b2f6b"/><ellipse cx="100" cy="84" rx="48" ry="9" fill="#2b2f6b"/>' + star(100, 52, 9, '#ffd34d') + star(84, 70, 5, '#ffd34d') + star(118, 36, 4, '#fff'); } },

    { id: 'zonnebril', slot: 'face', name: 'Zonnebril', src: 'lvl', req: 3, draw: function () { return '<rect x="68" y="91" width="28" height="17" rx="7" fill="#111"/><rect x="104" y="91" width="28" height="17" rx="7" fill="#111"/><rect x="94" y="96" width="12" height="3.5" fill="#111"/><path d="M74 96 L82 96" stroke="#fff" stroke-width="2.5" opacity=".5" stroke-linecap="round"/><path d="M110 96 L118 96" stroke="#fff" stroke-width="2.5" opacity=".5" stroke-linecap="round"/>'; } },
    { id: 'goudbril', slot: 'face', name: 'Gouden bril', src: 'lvl', req: 30, draw: function () { return '<circle cx="82" cy="100" r="13" fill="#ffd34d" fill-opacity=".25" stroke="#e3b341" stroke-width="3.5"/><circle cx="118" cy="100" r="13" fill="#ffd34d" fill-opacity=".25" stroke="#e3b341" stroke-width="3.5"/><path d="M95 99 Q100 95 105 99" stroke="#e3b341" stroke-width="3.5" fill="none"/>'; } },
    { id: 'hartbril', slot: 'face', name: 'Hartjesbril', src: 'loot', draw: function () { return heart(83, 101, 0.85, '#ff5c8a') + heart(117, 101, 0.85, '#ff5c8a') + '<path d="M96 98 Q100 95 104 98" stroke="#ff5c8a" stroke-width="3" fill="none"/>'; } },
    { id: 'snor', slot: 'face', name: 'Dikke snor', src: 'loot', draw: function () { return '<path d="M82 120 Q90 110 100 117 Q110 110 118 120 Q109 126 100 121 Q91 126 82 120Z" fill="#3b2a20"/>'; } },

    { id: 'sjaal', slot: 'neck', name: 'Sjaal', src: 'streak', req: 2, draw: function () { return '<path d="M62 146 Q100 166 138 146 L140 160 Q100 180 60 160Z" fill="#e8433c"/><path d="M122 164 L138 196 L120 198 L112 168Z" fill="#c0392b"/>'; } },
    { id: 'medaille1', slot: 'neck', name: 'Bronzen medaille', src: 'km', req: 10, draw: function () { return '<path d="M88 148 L96 174 L106 174 L112 148Z" fill="#2a6fb0"/><circle cx="100" cy="182" r="12" fill="#cd7f32" stroke="#a15d1b" stroke-width="2.5"/><text x="100" y="186" font-size="11" font-weight="700" text-anchor="middle" fill="#fff">10</text>'; } },
    { id: 'medaille2', slot: 'neck', name: 'Zilveren medaille', src: 'km', req: 50, draw: function () { return '<path d="M88 148 L96 174 L106 174 L112 148Z" fill="#2a6fb0"/><circle cx="100" cy="182" r="12" fill="#cfd6df" stroke="#98a2b0" stroke-width="2.5"/><text x="100" y="186" font-size="11" font-weight="700" text-anchor="middle" fill="#4b5563">50</text>'; } },
    { id: 'medaille3', slot: 'neck', name: 'Gouden medaille', src: 'km', req: 100, draw: function () { return '<path d="M88 148 L96 174 L106 174 L112 148Z" fill="#e8433c"/><circle cx="100" cy="182" r="12.5" fill="#ffc93c" stroke="#e3a21a" stroke-width="2.5"/><text x="100" y="186" font-size="9.5" font-weight="700" text-anchor="middle" fill="#8a5a00">100</text>'; } },
    { id: 'strik', slot: 'neck', name: 'Strikje', src: 'loot', draw: function () { return '<path d="M100 152 L78 142 L78 162Z M100 152 L122 142 L122 162Z" fill="#ff5c8a"/><circle cx="100" cy="152" r="6" fill="#d63a6a"/>'; } },
    { id: 'bandana', slot: 'neck', name: 'Bandana', src: 'loot', draw: function () { return '<path d="M64 144 Q100 170 136 144 L100 180Z" fill="#2a6fb0"/><circle cx="92" cy="156" r="2.5" fill="#fff"/><circle cx="108" cy="156" r="2.5" fill="#fff"/><circle cx="100" cy="167" r="2.5" fill="#fff"/>'; } },

    { id: 'rugzak', slot: 'back', name: 'Rugzakje', src: 'loot', draw: function () { return '<rect x="128" y="90" width="42" height="56" rx="14" fill="#2f7a63"/><rect x="138" y="106" width="22" height="16" rx="5" fill="#245f4d"/><path d="M60 100 Q54 120 62 140" stroke="#245f4d" stroke-width="5" fill="none"/>'; } },
    { id: 'cape', slot: 'back', name: 'Superheldencape', src: 'lvl', req: 8, draw: function () { return '<path d="M58 88 L34 182 Q100 198 166 182 L142 88Z" fill="#c0392b"/><path d="M58 88 L34 182 Q50 186 62 186 L70 100Z" fill="#a52d22"/>'; } },
    { id: 'vleugels', slot: 'back', name: 'Vleugels', src: 'lvl', req: 20, draw: function () { var w = '<path d="M54 104 C10 56 -6 108 20 142 C30 128 40 128 54 130Z" fill="#fff" stroke="#cfd8e3" stroke-width="3"/><path d="M40 108 C26 96 18 112 28 128" fill="none" stroke="#dbe3ec" stroke-width="3"/>'; return w + '<g transform="translate(200 0) scale(-1 1)">' + w + '</g>'; } },
    { id: 'jetpack', slot: 'back', name: 'Jetpack', src: 'lvl', req: 40, draw: function () { var j = '<rect x="36" y="94" width="20" height="48" rx="9" fill="#9aa5b1"/><rect x="40" y="100" width="12" height="8" rx="3" fill="#6b7685"/><path d="M46 144 Q40 166 46 178 Q52 166 46 144Z" fill="#ff8a3d"/><path d="M46 146 Q43 160 46 168 Q49 160 46 146Z" fill="#ffd34d"/>'; return j + '<g transform="translate(200 0) scale(-1 1)">' + j + '</g>'; } },

    { id: 'schoen_rood', slot: 'shoes', name: 'Rode loopschoenen', src: 'lvl', req: 2, col: '#e8433c' },
    { id: 'schoen_neon', slot: 'shoes', name: 'Neonschoenen', src: 'lvl', req: 5, col: '#c6ff3d' },
    { id: 'schoen_goud', slot: 'shoes', name: 'Gouden schoenen', src: 'lvl', req: 15, col: '#ffc93c' },
    { id: 'schoen_vlam', slot: 'shoes', name: 'Vlammenschoenen', src: 'streak', req: 4, col: '#ff8a3d', flame: true },
    { id: 'schoen_regen', slot: 'shoes', name: 'Regenboogschoenen', src: 'loot', rare: true, col: 'rainbow' },

    { id: 'aura_ster', slot: 'aura', name: 'Sterrenregen', src: 'lvl', req: 10, draw: function () { return star(34, 60, 9, '#ffd34d') + star(168, 48, 7, '#fff3b0') + star(24, 130, 6, '#fff3b0') + star(176, 126, 9, '#ffd34d') + star(100, 14, 6, '#fff3b0'); } },
    { id: 'aura_vuur', slot: 'aura', name: 'Vuuraura', src: 'lvl', req: 25, draw: function () { return '<path d="M30 176 Q14 134 42 112 Q40 142 62 150Z" fill="#ff8a3d"/><path d="M170 176 Q186 134 158 112 Q160 142 138 150Z" fill="#ff8a3d"/><path d="M44 176 Q34 150 52 136 Q52 156 66 160Z" fill="#ffd34d"/><path d="M156 176 Q166 150 148 136 Q148 156 134 160Z" fill="#ffd34d"/>'; } },
    { id: 'aura_bliksem', slot: 'aura', name: 'Bliksemaura', src: 'km', req: 200, draw: function () { return '<circle cx="100" cy="112" r="86" fill="#ffe66d" opacity=".18"/><path d="M26 40 L44 40 L34 70 L50 70 L22 112 L30 80 L16 80Z" fill="#ffd34d"/><path d="M174 70 L190 70 L180 98 L196 98 L168 142 L176 108 L162 108Z" fill="#ffd34d"/>'; } },
    { id: 'aura_regen', slot: 'aura', name: 'Regenboogboog', src: 'loot', rare: true, draw: function () { var cs = ['#ff5c8a', '#ff8a3d', '#ffd34d', '#6fd3a6', '#6fb7e8', '#b388ff'], o = ''; for (var i = 0; i < cs.length; i++) { var r = 90 - i * 7; o += '<path d="M' + (100 - r) + ' 150 A' + r + ' ' + r + ' 0 0 1 ' + (100 + r) + ' 150" fill="none" stroke="' + cs[i] + '" stroke-width="7"/>'; } return o; } }
  ];
  var BY = {}; ITEMS.forEach(function (it) { BY[it.id] = it; });

  function reqText(it) {
    if (it.src === 'lvl') return 'Level ' + it.req;
    if (it.src === 'streak') return it.req + ' weken alles gedaan op rij';
    if (it.src === 'km') return it.req + ' km totaal';
    return 'Uit een kistje na een training';
  }

  /* kistjes: na een training is er een kans op een kistje. Welk item erin zit staat vast op datum, zodat dit op
     elk apparaat hetzelfde is. Geopend (date → itemId) wordt opgeslagen, zodat een geopend item nooit verandert. */
  function chests(dates, opened) {
    opened = opened || {};
    var taken = {}, out = [];
    Object.keys(opened).forEach(function (d) { taken[opened[d]] = 1; });
    var all = ITEMS.filter(function (i) { return i.src === 'loot'; });
    dates.slice().sort().forEach(function (d) {
      if (opened[d]) return;
      if (hash(d + 'L') % 100 >= 45) return;
      var rare = hash(d + 'R') % 100 < 18;
      var pool = all.filter(function (i) { return !taken[i.id] && !!i.rare === rare; });
      if (!pool.length) pool = all.filter(function (i) { return !taken[i.id]; });
      if (!pool.length) return;
      var it = pool[hash(d + 'I') % pool.length]; taken[it.id] = 1; out.push({ date: d, id: it.id });
    });
    return out;
  }

  /* wat je hebt, uit level, beste streak, totaal km en geopende kistjes */
  function owned(ctx) {
    var o = {};
    ITEMS.forEach(function (it) {
      if (it.src === 'lvl' && ctx.lvl >= it.req) o[it.id] = 1;
      else if (it.src === 'streak' && ctx.best >= it.req) o[it.id] = 1;
      else if (it.src === 'km' && ctx.km >= it.req) o[it.id] = 1;
    });
    Object.keys(ctx.opened || {}).forEach(function (d) { if (BY[ctx.opened[d]]) o[ctx.opened[d]] = 1; });
    return o;
  }

  /* de volgende beloning: laagste nog niet behaalde level-item */
  function nextReward(ctx, have) {
    var left = ITEMS.filter(function (it) { return it.src === 'lvl' && !have[it.id]; }).sort(function (a, b) { return a.req - b.req; });
    return left[0] || null;
  }

  function svg(cfg, level, px, opt) {
    cfg = cfg || {}; opt = opt || {};
    var sp = SPECIES[cfg.sp] ? cfg.sp : 'vos', c = /^#[0-9a-f]{6}$/i.test(cfg.col || '') ? cfg.col : SPECIES[sp].col, eq = cfg.eq || {}, t = tier(level || 1), id = 'mq' + (++uid);
    var d = sh(c, -0.22), l = sh(c, 0.75), s = 0.8 + 0.04 * t, o = '', inner = '#ffb3c1';
    function it(slot) { return eq[slot] && BY[eq[slot]] && BY[eq[slot]].slot === slot ? BY[eq[slot]] : null; }
    var defs = '<defs><linearGradient id="' + id + 'rb" x1="0" x2="1"><stop offset="0" stop-color="#ff5c8a"/><stop offset=".33" stop-color="#ffd34d"/><stop offset=".66" stop-color="#6fd3a6"/><stop offset="1" stop-color="#6fb7e8"/></linearGradient></defs>';
    var a = it('aura'), b = it('back'), n = it('neck'), f = it('face'), h = it('hat'), sx = it('shoes');
    if (t >= 4) o += '<circle cx="100" cy="112" r="90" fill="none" stroke="#ffd34d" stroke-width="2.5" stroke-dasharray="3 7" opacity=".6"/>';
    if (a) o += a.draw();
    if (b) o += b.draw();
    /* staart */
    if (sp === 'vos') o += '<path d="M146 146 C186 140 196 96 176 78 C172 104 162 116 142 124Z" fill="' + c + '"/><path d="M176 78 C190 98 186 118 172 130 C176 112 178 94 176 78Z" fill="#fff"/>';
    else if (sp === 'konijn') o += '<circle cx="152" cy="146" r="13" fill="#fff"/>';
    else o += '<circle cx="152" cy="148" r="10" fill="' + d + '"/>';
    /* oren */
    if (sp === 'vos') o += '<path d="M58 88 L54 40 L96 66Z" fill="' + c + '"/><path d="M142 88 L146 40 L104 66Z" fill="' + c + '"/><path d="M62 76 L60 52 L82 68Z" fill="' + inner + '" opacity=".75"/><path d="M138 76 L140 52 L118 68Z" fill="' + inner + '" opacity=".75"/>';
    else if (sp === 'konijn') o += '<ellipse cx="76" cy="36" rx="13" ry="34" transform="rotate(-8 76 36)" fill="' + c + '"/><ellipse cx="124" cy="36" rx="13" ry="34" transform="rotate(8 124 36)" fill="' + c + '"/><ellipse cx="76" cy="38" rx="6" ry="24" transform="rotate(-8 76 38)" fill="' + inner + '" opacity=".75"/><ellipse cx="124" cy="38" rx="6" ry="24" transform="rotate(8 124 38)" fill="' + inner + '" opacity=".75"/>';
    else o += '<circle cx="64" cy="64" r="17" fill="' + c + '"/><circle cx="136" cy="64" r="17" fill="' + c + '"/><circle cx="64" cy="64" r="9" fill="' + d + '"/><circle cx="136" cy="64" r="9" fill="' + d + '"/>';
    /* lijf, buik, armen */
    o += '<ellipse cx="100" cy="108" rx="54" ry="50" fill="' + c + '"' + (t >= 5 ? ' stroke="#ffc93c" stroke-width="3.5"' : '') + '/>';
    o += '<ellipse cx="100" cy="124" rx="32" ry="28" fill="' + l + '"/>';
    var aw = t >= 3 ? 12 : 10, ah = t >= 3 ? 19 : 16;
    o += '<ellipse cx="47" cy="122" rx="' + aw + '" ry="' + ah + '" transform="rotate(22 47 122)" fill="' + d + '"/><ellipse cx="153" cy="122" rx="' + aw + '" ry="' + ah + '" transform="rotate(-22 153 122)" fill="' + d + '"/>';
    /* voeten + schoenen */
    var sc = sx ? sx.col : '#f4f6f8', fill = sc === 'rainbow' ? 'url(#' + id + 'rb)' : sc;
    o += '<ellipse cx="76" cy="161" rx="21" ry="11" fill="' + fill + '"/><ellipse cx="124" cy="161" rx="21" ry="11" fill="' + fill + '"/>';
    o += '<rect x="56" y="167" width="42" height="4" rx="2" fill="#000" opacity=".18"/><rect x="102" y="167" width="42" height="4" rx="2" fill="#000" opacity=".18"/>';
    if (sx && sx.flame) o += '<path d="M60 160 Q56 150 64 144 Q64 154 72 156Z" fill="#e8433c"/><path d="M140 160 Q144 150 136 144 Q136 154 128 156Z" fill="#e8433c"/>';
    /* gezicht */
    o += '<circle cx="84" cy="100" r="6.5" fill="#1b2430"/><circle cx="116" cy="100" r="6.5" fill="#1b2430"/><circle cx="86.2" cy="97.8" r="2.3" fill="#fff"/><circle cx="118.2" cy="97.8" r="2.3" fill="#fff"/>';
    o += '<circle cx="68" cy="114" r="8" fill="#ff8fa3" opacity=".5"/><circle cx="132" cy="114" r="8" fill="#ff8fa3" opacity=".5"/>';
    o += '<ellipse cx="100" cy="109" rx="5.5" ry="4" fill="' + (sp === 'konijn' ? '#ff8fa3' : '#1b2430') + '"/>';
    o += '<path d="M91 116 Q100 126 109 116" stroke="#1b2430" stroke-width="3" fill="none" stroke-linecap="round"/>';
    if (t >= 3) o += '<path d="M75 88 L93 92" stroke="#1b2430" stroke-width="3.5" stroke-linecap="round"/><path d="M125 88 L107 92" stroke="#1b2430" stroke-width="3.5" stroke-linecap="round"/>';
    if (n) o += n.draw();
    if (f) o += f.draw();
    if (h) o += h.draw();
    if (t >= 2) o += star(166, 40, 8, '#ffd34d');
    var lab = (SPECIES[sp].name + (cfg.nm ? ' ' + cfg.nm : '')).replace(/[<>&"]/g, '');
    return '<svg class="mq' + (opt.bob ? ' mq-bob' : '') + '" viewBox="0 0 200 200" width="' + px + '" height="' + px + '" role="img" aria-label="Mascotte: ' + lab + '" xmlns="http://www.w3.org/2000/svg">' + defs +
      '<g transform="translate(100 176) scale(' + s.toFixed(2) + ') translate(-100 -176)">' + o + '</g></svg>';
  }

  window.NRMascot = { SPECIES: SPECIES, COLORS: COLORS, SLOTS: SLOTS, ITEMS: ITEMS, BY: BY, svg: svg, tier: tier, chests: chests, owned: owned, nextReward: nextReward, reqText: reqText, hash: hash };
})();

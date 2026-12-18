/* NickelRun mascotte in 3D (Three.js, geladen als three.min.js zodra hij nodig is).
   NR3D.thumb() geeft een <img> die later wordt gevuld met een 3D-plaatje; NR3D.stage() geeft een podium waar
   de mascotte live staat: draaien met je vinger, tikken voor een beweging. Zonder WebGL: een emoji. */
(function () {
  var N = window.NRMascot, T = null, ok = null, loadP = null, reg = {}, cache = {}, queue = [], pumping = false;
  var thumbR = null, live = { r: null, key: null, scene: null, cam: null, ch: null, raf: 0, yaw: -0.35, drag: null, last: 0, play: null, t: 0, sceneAnim: null };
  var MEDROT = Math.PI / 2, PI = Math.PI, GC = {}, MC = {}, TC = {};
  var BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  function supported() {
    if (ok !== null) return ok;
    try { var c = document.createElement('canvas'); ok = !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch (e) { ok = false; }
    return ok;
  }
  function load() {
    if (T) return Promise.resolve();
    if (!loadP) loadP = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = 'three.min.js';
      s.onload = function () { T = window.THREE; res(); };
      s.onerror = function () { ok = false; rej(new Error('three')); };
      document.head.appendChild(s);
    });
    return loadP;
  }
  function hx(s) { return N.hash(s).toString(36); }
  function valid(c) { return /^#[0-9a-f]{6}$/i.test(c || ''); }
  function sp(cfg) { return N.SPECIES[cfg && cfg.sp] ? cfg.sp : 'vos'; }
  function bucket(l) { return Math.min(20, Math.floor((l || 1) / 10)); }

  /* ---------- bouwstenen ---------- */
  function geo(k, f) { return GC[k] || (GC[k] = f()); }
  function mat(k, f) { return MC[k] || (MC[k] = f()); }
  function SPH() { return geo('s', function () { return new T.SphereGeometry(1, 32, 24); }); }
  function HEMI() { return geo('h', function () { return new T.SphereGeometry(1, 32, 16, 0, PI * 2, 0, PI / 2); }); }
  function CYL(a, b, h, n, open, ts, tl) { return geo(['c', a, b, h, n, open, ts, tl].join(), function () { return new T.CylinderGeometry(a, b, h, n || 32, 1, !!open, ts || 0, tl == null ? PI * 2 : tl); }); }
  function CONE(r, h, n) { return geo(['k', r, h, n].join(), function () { return new T.ConeGeometry(r, h, n || 24); }); }
  function CAP(r, l) { return geo(['p', r, l].join(), function () { return new T.CapsuleGeometry(r, l, 8, 16); }); }
  function TOR(r, t, arc, rs) { return geo(['t', r, t, arc, rs].join(), function () { return new T.TorusGeometry(r, t, rs || 12, 48, arc == null ? PI * 2 : arc); }); }
  function BOX(x, y, z) { return geo(['b', x, y, z].join(), function () { return new T.BoxGeometry(x, y, z); }); }
  function EXT(k, shapeF, depth) {
    return geo('e' + k + depth, function () { var g = new T.ExtrudeGeometry(shapeF(), { depth: depth || 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3 }); g.center(); return g; });
  }
  function starShape() { var s = new T.Shape(); for (var i = 0; i < 10; i++) { var a = -PI / 2 + i * PI / 5, r = i % 2 ? 0.45 : 1; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, -Math.sin(a) * r); } s.closePath(); return s; }
  function heartShape() { var s = new T.Shape(); s.moveTo(0, -0.9); s.bezierCurveTo(-1.4, 0, -0.9, 1.15, 0, 0.45); s.bezierCurveTo(0.9, 1.15, 1.4, 0, 0, -0.9); return s; }
  function boltShape() { var s = new T.Shape(); [[0.2, 1], [-0.5, 0], [0, 0], [-0.3, -1], [0.5, 0.15], [0, 0.15], [0.4, 1]].forEach(function (p, i) { s[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); s.closePath(); return s; }
  function wingShape() { var s = new T.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.4, 0.9, 1.4, 1.1); s.quadraticCurveTo(1.2, 0.6, 1.45, 0.35); s.quadraticCurveTo(1.05, 0.25, 1.1, -0.15); s.quadraticCurveTo(0.75, -0.1, 0.7, -0.45); s.quadraticCurveTo(0.35, -0.2, 0, 0); return s; }

  function std(c, r, m) { r = r == null ? 0.5 : r; m = m || 0; return mat('s' + c + r + m, function () { return new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); }); }
  function metal(c, r) { return std(c, r == null ? 0.28 : r, 1); }
  function glow(c, i) { return mat('g' + c + i, function () { return new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i || 1.4, roughness: 0.4 }); }); }
  function glass(c, o) { return mat('gl' + c + o, function () { return new T.MeshPhysicalMaterial({ color: c, roughness: 0.05, transparent: true, opacity: o || 0.3, clearcoat: 1, depthWrite: false }); }); }
  function gem(c) { return mat('gem' + c, function () { return new T.MeshPhysicalMaterial({ color: c, roughness: 0.04, metalness: 0.25, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.9, envMapIntensity: 2.6 }); }); }
  function irid(c, m) { return mat('ir' + c + m, function () { return new T.MeshPhysicalMaterial({ color: c, roughness: 0.12, metalness: m == null ? 0.9 : m, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [100, 900], envMapIntensity: 1.6 }); }); }
  function fur(c) {
    return mat('f' + c, function () {
      return new T.MeshPhysicalMaterial({ color: c, roughness: 0.8, sheen: 0.7, sheenRoughness: 0.6, sheenColor: new T.Color(c).lerp(new T.Color('#ffffff'), 0.25), envMapIntensity: 0.45 });
    });
  }
  function tint(c, a) { var o = new T.Color(c); return '#' + (a > 0 ? o.lerp(new T.Color('#ffffff'), a) : o.multiplyScalar(1 + a)).getHexString(); }

  function tex(k, w, h, draw, opt) {
    return TC[k] || (TC[k] = (function () {
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
      var t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
      if (opt && opt.repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(opt.repeat[0], opt.repeat[1]); }
      if (opt && opt.noflip) t.flipY = false;
      if (opt && opt.rot) { t.center.set(0.5, 0.5); t.rotation = opt.rot; }
      return t;
    })());
  }
  function rnd(seed) { var s = seed || 1; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function gradTex(a, b) { return tex('gr' + a + b, 4, 256, function (x, w, h) { var g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, w, h); }); }
  function stripeTex(cols, n) { return tex('st' + cols.join() + n, 256, 64, function (x, w, h) { var k = n || 8; for (var i = 0; i < k; i++) { x.fillStyle = cols[i % cols.length]; x.fillRect(i * w / k, 0, w / k + 1, h); } }); }
  function starsTex(neb) {
    return tex('sky' + neb, 1024, 512, function (x, w, h) {
      var g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#05040f'); g.addColorStop(1, neb ? '#1a0d3d' : '#0b0b18'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      var r = rnd(7);
      if (neb) for (var j = 0; j < 7; j++) { var gx = x.createRadialGradient(r() * w, r() * h, 0, r() * w, r() * h, 180); gx.addColorStop(0, j % 2 ? 'rgba(197,139,242,.35)' : 'rgba(111,183,232,.3)'); gx.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gx; x.fillRect(0, 0, w, h); }
      for (var i = 0; i < 700; i++) { x.fillStyle = 'rgba(255,255,255,' + (0.3 + r() * 0.7) + ')'; var s = r() < 0.06 ? 2.2 : 1.1; x.fillRect(r() * w, r() * h, s, s); }
    });
  }
  function windowsTex() {
    return tex('win', 128, 256, function (x, w, h) {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h); var r = rnd(3);
      for (var yy = 8; yy < h - 8; yy += 22) for (var xx = 8; xx < w - 8; xx += 20) if (r() < 0.55) { x.fillStyle = r() < 0.8 ? '#ffd27a' : '#9fd8ff'; x.fillRect(xx, yy, 11, 13); }
    }, { repeat: [1, 1] });
  }
  function numTex(n, bg, fg, k) {
    return tex('n' + n + bg + fg + k, 256, 256, function (x, w, h) {
      if (k === 'bib') { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8433c'; x.fillRect(0, 0, w, 46); x.fillStyle = '#fff'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center'; x.fillText('NICKELRUN', w / 2, 34); x.fillStyle = '#1b2430'; x.font = 'bold 140px sans-serif'; x.fillText(n, w / 2, 200); return; }
      var g = x.createRadialGradient(w * 0.35, h * 0.3, 10, w / 2, h / 2, w * 0.6); g.addColorStop(0, tint(bg, 0.45)); g.addColorStop(1, bg); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.strokeStyle = tint(bg, -0.25); x.lineWidth = 14; x.beginPath(); x.arc(w / 2, h / 2, w / 2 - 22, 0, 7); x.stroke();
      x.translate(0, h); x.scale(1, -1); x.fillStyle = fg; x.font = 'bold ' + (String(n).length > 3 ? 74 : 96) + 'px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, w / 2, h / 2 + 4);
    }, k === 'bib' ? null : { noflip: true, rot: MEDROT });
  }
  function crackTex() {
    return tex('lava', 512, 256, function (x, w, h) {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h); var r = rnd(11); x.strokeStyle = '#fff'; x.lineCap = 'round';
      for (var i = 0; i < 60; i++) { var px = r() * w, py = r() * h; x.lineWidth = 1 + r() * 4; x.beginPath(); x.moveTo(px, py); for (var j = 0; j < 5; j++) { px += (r() - 0.5) * 60; py += (r() - 0.5) * 40; x.lineTo(px, py); } x.stroke(); }
    });
  }
  function galaxyTex() {
    return tex('gal', 512, 256, function (x, w, h) {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h); var r = rnd(5);
      for (var j = 0; j < 12; j++) { var cx = r() * w, cy = r() * h, g = x.createRadialGradient(cx, cy, 0, cx, cy, 70); g.addColorStop(0, ['rgba(180,90,255,.55)', 'rgba(60,140,255,.5)', 'rgba(255,90,170,.45)'][j % 3]); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); }
      for (var i = 0; i < 500; i++) { x.fillStyle = '#fff'; var s = r() < 0.08 ? 2 : 1; x.fillRect(r() * w, r() * h, s, s); }
    });
  }
  function hexTex() {
    return tex('hex', 256, 256, function (x, w, h) {
      x.fillStyle = '#4f8a3c'; x.fillRect(0, 0, w, h); x.strokeStyle = '#d8c46a'; x.lineWidth = 6;
      for (var yy = 0; yy < 5; yy++) for (var xx = 0; xx < 5; xx++) { var cx = xx * 58 + (yy % 2) * 29, cy = yy * 50; x.beginPath(); for (var k = 0; k < 6; k++) { var a = PI / 3 * k + PI / 6; x[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); } x.closePath(); x.stroke(); }
    });
  }
  function crowdTex() {
    return tex('crowd', 512, 128, function (x, w, h) { x.fillStyle = '#3b4250'; x.fillRect(0, 0, w, h); var r = rnd(9), cs = ['#e8433c', '#ffd34d', '#2a6fb0', '#ffffff', '#6fd3a6', '#ff8fb8']; for (var i = 0; i < 1400; i++) { x.fillStyle = cs[Math.floor(r() * cs.length)]; x.fillRect(r() * w, r() * h, 3, 4); } }, { repeat: [3, 1] });
  }
  function earthTex() {
    return tex('earth', 256, 128, function (x, w, h) { x.fillStyle = '#2f6fd0'; x.fillRect(0, 0, w, h); var r = rnd(4); x.fillStyle = '#5bb36a'; for (var i = 0; i < 18; i++) { x.beginPath(); x.ellipse(r() * w, r() * h, 10 + r() * 26, 6 + r() * 14, r() * 3, 0, 7); x.fill(); } x.fillStyle = 'rgba(255,255,255,.7)'; for (var j = 0; j < 12; j++) { x.beginPath(); x.ellipse(r() * w, r() * h, 14 + r() * 20, 3 + r() * 4, 0, 0, 7); x.fill(); } });
  }
  function noiseTex() { return tex('noise', 256, 256, function (x, w, h) { var d = x.createImageData(w, h), r = rnd(13); for (var i = 0; i < d.data.length; i += 4) { var v = r() < 0.08 ? 20 : 200 + r() * 55; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); }, { repeat: [4, 4] }); }

  function mk(g, m, p, s, r, parent) {
    var o = new T.Mesh(g, m); if (p) o.position.set(p[0], p[1], p[2]);
    if (s != null) { if (typeof s === 'number') o.scale.setScalar(s); else o.scale.set(s[0], s[1], s[2]); }
    if (r) o.rotation.set(r[0], r[1], r[2]); o.castShadow = true; if (parent) parent.add(o); return o;
  }
  function grp(p, r, parent) { var g = new T.Group(); if (p) g.position.set(p[0], p[1], p[2]); if (r) g.rotation.set(r[0], r[1], r[2]); if (parent) parent.add(g); return g; }

  /* ---------- vachten (de 'camo's') ---------- */
  function skinMat(id, c, role) {
    var k = id + role + c;
    return mat('sk' + k, function () {
      var v = role === 'b' ? 0.35 : role === 'd' ? -0.25 : 0;
      switch (id) {
        case 'skin_zilver': return new T.MeshStandardMaterial({ color: tint('#cfd5dc', v), metalness: 1, roughness: 0.26 });
        case 'skin_goud': return new T.MeshStandardMaterial({ color: tint('#f0b93a', v * 0.6), metalness: 1, roughness: 0.28 });
        case 'skin_glitter': { var n = noiseTex(); return new T.MeshPhysicalMaterial({ color: tint(c, v), metalness: 0.7, roughness: 0.35, roughnessMap: n, iridescence: 1, iridescenceIOR: 1.7, envMapIntensity: 1.6 }); }
        case 'skin_neon': { var nc = new T.Color(c), hsl = {}; nc.getHSL(hsl); nc.setHSL(hsl.h, 1, role === 'b' ? 0.75 : 0.55); return new T.MeshStandardMaterial({ color: nc, emissive: nc, emissiveIntensity: 0.75, roughness: 0.35 }); }
        case 'skin_lava': return new T.MeshStandardMaterial({ color: role === 'b' ? '#4a2418' : '#2a1712', roughness: 0.85, emissive: '#ff5a14', emissiveMap: crackTex(), emissiveIntensity: 1.6 });
        case 'skin_ijs': return new T.MeshPhysicalMaterial({ color: tint('#bfe8ff', v * 0.5), roughness: 0.06, metalness: 0.05, clearcoat: 1, transparent: true, opacity: 0.82, envMapIntensity: 1.8, sheen: 1, sheenColor: '#ffffff' });
        case 'skin_diamant': return new T.MeshPhysicalMaterial({ color: '#eefaff', metalness: 0.3, roughness: 0.03, iridescence: 1, iridescenceIOR: 2.1, clearcoat: 1, envMapIntensity: 3.2 });
        case 'skin_melkweg': return new T.MeshStandardMaterial({ color: role === 'b' ? '#2e1c5e' : '#160c34', roughness: 0.45, emissive: '#ffffff', emissiveMap: galaxyTex(), emissiveIntensity: 1.1 });
        case 'skin_holo': return new T.MeshPhysicalMaterial({ color: '#ffffff', metalness: 1, roughness: 0.12, iridescence: 1, iridescenceIOR: 1.95, iridescenceThicknessRange: [100, 1000], envMapIntensity: 1.8 });
      }
      return fur(c);
    });
  }

  /* ---------- schoenen ---------- */
  var SHOE = {
    '': { up: '#f4f6f8', sole: '#d5dbe3', sw: '#2a6fb0' }, schoen_rood: { up: '#e8433c', sole: '#ffffff', sw: '#ffffff' }, schoen_neon: { up: '#c6ff3d', sole: '#222222', sw: '#ff3db4' },
    schoen_blauw: { up: '#2a6fb0', sole: '#ffffff', sw: '#ffd34d' }, schoen_roze: { up: '#ff8fb8', sole: '#ffffff', sw: '#ffffff' }, schoen_vlam: { up: '#1b1b1b', sole: '#ff8a3d', sw: '#ff8a3d', flame: 1 },
    schoen_goud: { upM: 'gold', sole: '#ffffff', sw: '#ffffff' }, laarzen: { boot: '#ffd34d' }, carbon: { up: '#202226', sole: '#ff4d2d', sw: '#3cf0ff', plate: 1 },
    sloffen: { slip: '#ffd0e0' }, spikes: { up: '#ffffff', sole: '#ff3d6e', sw: '#111111', spikes: 1 }, schoen_ijs: { upM: 'ice', sole: '#bfe8ff', sw: '#ffffff' },
    schoen_regen: { upM: 'rainbow', sole: '#ffffff', sw: '#ffffff' }, schoen_lava: { upM: 'lava', sole: '#2b1a14', sw: '#ff8a3d' }, gevleugeld: { up: '#ffffff', sole: '#f0b93a', sw: '#f0b93a', wings: 1 },
    schoen_diamant: { upM: 'gem', sole: '#cfd5dc', sw: '#ffffff' }
  };
  function shoeMat(st) {
    if (st.upM === 'gold') return metal('#f0b93a');
    if (st.upM === 'ice') return glass('#bfe8ff', 0.75);
    if (st.upM === 'gem') return gem('#e8f7ff');
    if (st.upM === 'lava') return skinMat('skin_lava', '#000000', 'a');
    if (st.upM === 'rainbow') return mat('rbshoe', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#ff5c8a', '#ff8a3d', '#ffd34d', '#6fd3a6', '#6fb7e8', '#b388ff'], 6), roughness: 0.35 }); });
    return std(st.up, 0.45);
  }
  function shoe(id, side, parent, anims) {
    var st = SHOE[id] || SHOE[''], g = grp([0, -0.38, 0.05], null, parent);
    if (st.boot) { mk(CYL(0.15, 0.16, 0.3, 24), std(st.boot, 0.25), [0, 0.12, -0.02], null, null, g); mk(SPH(), std(st.boot, 0.25), [0, 0, 0.02], [0.16, 0.11, 0.23], null, g); mk(SPH(), std('#3b3b3b', 0.8), [0, -0.06, 0.02], [0.17, 0.04, 0.24], null, g); return g; }
    if (st.slip) {
      mk(SPH(), std(st.slip, 0.9), [0, 0, 0.02], [0.17, 0.12, 0.25], null, g);
      [-1, 1].forEach(function (s) { mk(CAP(0.035, 0.12), std(st.slip, 0.9), [s * 0.06, 0.16, 0.12], null, [0, 0, s * 0.3], g); });
      mk(SPH(), std('#1b1b22', 0.2), [-0.05, 0.08, 0.24], 0.02, null, g); mk(SPH(), std('#1b1b22', 0.2), [0.05, 0.08, 0.24], 0.02, null, g); mk(SPH(), std('#ff8fa3', 0.5), [0, 0.06, 0.26], 0.025, null, g);
      return g;
    }
    mk(SPH(), shoeMat(st), [0, 0, 0], [0.15, 0.1, 0.22], null, g);
    mk(SPH(), std(st.sole, 0.7), [0, -0.06, 0.01], [0.165, 0.045, 0.235], null, g);
    mk(TOR(0.1, 0.012, PI * 0.8, 6), std(st.sw, 0.4), [side * 0.148, 0.0, -0.01], null, [0, side * PI / 2, -0.4], g);
    mk(SPH(), std(st.sw === '#ffffff' ? '#e9edf2' : st.sw, 0.5), [0, 0.07, 0.08], [0.07, 0.02, 0.08], null, g);
    if (st.plate) mk(BOX(0.2, 0.012, 0.36), std('#111111', 0.2, 0.4), [0, -0.035, 0.01], null, null, g);
    if (st.spikes) for (var i = 0; i < 4; i++) mk(CONE(0.018, 0.05, 6), metal('#cfd5dc'), [(i % 2 ? 1 : -1) * 0.06, -0.12, 0.12 - Math.floor(i / 2) * 0.08], null, [PI, 0, 0], g);
    if (st.flame) { var f = []; [-0.05, 0, 0.05].forEach(function (x, i) { f.push(mk(CONE(0.05, 0.18, 12), glow(i === 1 ? '#ffd34d' : '#ff8a3d', 1.6), [x, 0.04, -0.24], null, [-1.2, 0, 0], g)); }); anims.push(function (t) { f.forEach(function (m, i) { m.scale.y = 0.8 + Math.sin(t * 18 + i) * 0.25; }); }); }
    if (st.wings) [0, 1].forEach(function (k) { mk(SPH(), std('#ffffff', 0.6), [side * 0.17, 0.06 + k * 0.05, -0.1 - k * 0.03], [0.02, 0.05, 0.12 - k * 0.03], [-0.5, 0, side * 0.3], g); });
    return g;
  }

  /* ---------- het dier ---------- */
  var MUZ = {
    vos: { s: [0.2, 0.16, 0.3], z: 0.42, y: -0.12 }, husky: { s: [0.25, 0.19, 0.3], z: 0.42, y: -0.12 }, golden: { s: [0.26, 0.2, 0.3], z: 0.42, y: -0.12 },
    labrador: { s: [0.27, 0.21, 0.31], z: 0.42, y: -0.12 }, beer: { s: [0.25, 0.19, 0.2], z: 0.44, y: -0.12 }, ijsbeer: { s: [0.25, 0.19, 0.22], z: 0.44, y: -0.12 }, konijn: { s: [0.2, 0.14, 0.14], z: 0.47, y: -0.1 }
  };
  var TAIL = {
    vos: [[0, 0, -0.05, 0.12], [0, 0.08, -0.25, 0.19], [0, 0.22, -0.42, 0.24], [0, 0.4, -0.5, 0.23], [0, 0.58, -0.48, 0.17, 1]],
    golden: [[0, 0.02, -0.08, 0.08], [0, 0.1, -0.24, 0.11], [0, 0.24, -0.38, 0.12], [0, 0.4, -0.46, 0.11, 1], [0, 0.55, -0.5, 0.08, 1]],
    labrador: [[0, 0, -0.08, 0.1], [0, 0.07, -0.24, 0.085], [0, 0.16, -0.38, 0.07], [0, 0.27, -0.5, 0.05]],
    husky: [[0, 0, -0.06, 0.12], [0, 0.16, -0.24, 0.15], [0, 0.38, -0.32, 0.16], [0, 0.56, -0.24, 0.15], [0, 0.64, -0.06, 0.13, 1], [0, 0.6, 0.1, 0.11, 1]],
    konijn: [[0, 0.02, -0.1, 0.15, 1]], beer: [[0, 0, -0.06, 0.1]], ijsbeer: [[0, 0, -0.06, 0.1]]
  };
  function build(cfg, level, opt) {
    opt = opt || {}; cfg = cfg || {};
    var s0 = sp(cfg), c = valid(cfg.col) ? cfg.col : N.SPECIES[s0].col, eq = cfg.eq || {}, dog = s0 === 'golden' || s0 === 'labrador' || s0 === 'husky';
    var cB = s0 === 'vos' || s0 === 'husky' || s0 === 'konijn' ? '#fbf6ee' : tint(c, s0 === 'ijsbeer' ? 0.5 : 0.38), cD = s0 === 'vos' ? '#3b2a22' : tint(c, -0.18);
    var mA = fur(c), mB = fur(cB), mD = fur(cD), furs = [], anims = [], P = { arms: [], legs: [], ears: [] }, lvl = level || 1;
    function F(role, m) { furs.push([m, role]); return m; }
    var root = new T.Group(), spin = grp([0, 1.1, 0], null, root), body = grp([0, -1.1, 0], null, spin);
    body.scale.setScalar(0.92 + Math.min(0.16, lvl * 0.0016));
    P.root = root; P.spin = spin; P.body = body;

    F('a', mk(SPH(), mA, [0, 0.92, 0], [0.6, 0.62, 0.55], null, body));
    F('b', mk(SPH(), mB, [0, 0.86, 0.3], [0.42, 0.46, 0.3], null, body));
    [-1, 1].forEach(function (s) {
      var leg = grp([s * 0.24, 0.48, 0], null, body); P.legs.push(leg);
      F(s0 === 'vos' ? 'd' : 'a', mk(CAP(0.13, 0.2), s0 === 'vos' ? mD : mA, [0, -0.2, 0], null, null, leg));
      shoe(eq.shoes || '', s, leg, anims);
      var arm = grp([s * 0.5, 1.25, 0.02], [0, 0, s * 0.35], body); P.arms.push(arm); arm.userData.s = s;
      F(s0 === 'vos' ? 'd' : 'a', mk(CAP(0.1, 0.26), s0 === 'vos' ? mD : mA, [0, -0.2, 0], null, null, arm));
      F(s0 === 'vos' ? 'd' : 'a', mk(SPH(), s0 === 'vos' ? mD : mA, [0, -0.4, 0.02], 0.12, null, arm));
    });
    /* staart */
    var tail = grp([0, 0.72, -0.48], null, body); P.tail = tail;
    (TAIL[s0] || TAIL.beer).forEach(function (q) { F(q[4] ? 'b' : (s0 === 'golden' ? 'd' : 'a'), mk(SPH(), q[4] ? mB : (s0 === 'golden' ? mD : mA), [q[0], q[1], q[2]], [q[3] * (s0 === 'vos' ? 0.9 : 1), q[3], q[3]], null, tail)); });
    /* hoofd */
    var hg = grp([0, 1.78, 0], null, body); P.head = hg;
    F('a', mk(SPH(), mA, [0, 0, 0], [0.6, 0.56, 0.55], null, hg));
    var mz = MUZ[s0], front = mz.z + mz.s[2]; P.noseY = mz.y + mz.s[1] * 0.5; P.noseZ = front - 0.02;
    F('b', mk(SPH(), dog && s0 !== 'husky' ? fur(tint(c, 0.22)) : mB, [0, mz.y, mz.z], mz.s, null, hg));
    if (s0 === 'husky') { F('b', mk(SPH(), mB, [0, -0.1, 0.18], [0.46, 0.34, 0.4], null, hg)); [-1, 1].forEach(function (s) { F('b', mk(SPH(), mB, [s * 0.16, 0.19, 0.47], 0.045, null, hg)); }); }
    if (s0 === 'vos') [-1, 1].forEach(function (s) { F('b', mk(SPH(), mB, [s * 0.26, -0.13, 0.32], [0.22, 0.16, 0.2], null, hg)); });
    mk(SPH(), s0 === 'konijn' ? std('#ff8fa3', 0.35) : std('#17171d', 0.22), [0, P.noseY, P.noseZ], s0 === 'konijn' ? [0.05, 0.035, 0.035] : [dog ? 0.085 : 0.065, dog ? 0.06 : 0.048, 0.05], null, hg);
    mk(TOR(0.05, 0.011, PI, 8), std('#2a1d16', 0.6), [0, mz.y - mz.s[1] * 0.25, mz.z + mz.s[2] * 0.9], null, [0, 0, PI], hg);
    if (dog) { var tg = mk(SPH(), std('#ff7d9a', 0.45), [0, mz.y - mz.s[1] * 0.62, mz.z + mz.s[2] * 0.78], [0.055, 0.022, 0.075], [0.5, 0, 0], hg); P.tongue = tg; }
    var eyes = grp([0, 0.06, 0], null, hg); P.eyes = eyes;
    [-1, 1].forEach(function (s) {
      if (s0 === 'husky') { mk(SPH(), std('#4aa3df', 0.15), [s * 0.2, 0, 0.47], 0.075, null, eyes); mk(SPH(), std('#0d0d12', 0.1), [s * 0.2, 0, 0.53], 0.04, null, eyes); }
      else mk(SPH(), std('#1d140e', 0.1), [s * 0.2, 0, 0.47], 0.078, null, eyes);
      mk(SPH(), glow('#ffffff', 0.8), [s * 0.2 + 0.028, 0.03, 0.545], 0.022, null, eyes);
      mk(SPH(), mat('blush', function () { return new T.MeshStandardMaterial({ color: '#ff8fa3', transparent: true, opacity: 0.45, roughness: 0.8, depthWrite: false }); }), [s * 0.34, -0.1, 0.42], [0.09, 0.05, 0.03], [0, s * 0.6, 0], hg);
      if (lvl >= 10) mk(CAP(0.018, 0.08), std(tint(c, -0.45), 0.7), [s * 0.2, 0.18, 0.5], null, [0, 0, PI / 2 + s * 0.25], hg);
    });
    /* oren */
    [-1, 1].forEach(function (s) {
      var e;
      if (s0 === 'vos' || s0 === 'husky') {
        e = grp([s * 0.3, 0.36, -0.02], [0, 0, -s * 0.3], hg);
        F('a', mk(CONE(0.17, 0.42, 24), mA, [0, 0.2, 0], null, null, e));
        if (s0 === 'vos') mk(CONE(0.075, 0.16, 16), std('#2b1f1a', 0.8), [0, 0.35, 0], null, null, e);
        mk(CONE(0.1, 0.26, 16), s0 === 'vos' ? std('#ffc2cf', 0.8) : mB, [0, 0.14, 0.07], [1, 1, 0.4], null, e);
      } else if (s0 === 'konijn') {
        e = grp([s * 0.17, 0.42, -0.04], [0, 0, -s * 0.12], hg);
        F('a', mk(CAP(0.1, 0.5), mA, [0, 0.35, 0], [1, 1, 0.55], null, e));
        mk(CAP(0.06, 0.38), std('#ffc2cf', 0.8), [0, 0.35, 0.045], [1, 1, 0.3], null, e);
      } else if (dog) {
        e = grp([s * 0.5, 0.24, 0.04], [0, 0, s * 0.32], hg);
        F(s0 === 'golden' ? 'd' : 'a', mk(SPH(), s0 === 'golden' ? mD : mA, [0, -0.24, 0], [0.18, 0.34, 0.1], [0, s * 0.35, 0], e));
      } else {
        e = grp([s * 0.38, 0.36, -0.04], null, hg);
        F('a', mk(SPH(), mA, [0, 0, 0], [0.17, 0.17, 0.09], null, e));
        mk(SPH(), fur(tint(c, s0 === 'ijsbeer' ? -0.12 : -0.3)), [0, 0, 0.05], [0.1, 0.1, 0.04], null, e);
      }
      e.userData.s = s; e.userData.r = e.rotation.z; P.ears.push(e);
    });
    /* sokkel en sterren */
    if (!opt.noPed) {
    var pt = lvl < 10 ? 0 : lvl < 25 ? 1 : lvl < 50 ? 2 : lvl < 75 ? 3 : lvl < 100 ? 4 : 5;
    var pm = [std('#7cc36b', 0.9), std('#b07a46', 0.65), metal('#d6dbe2', 0.25), metal('#f0b93a', 0.25), gem('#dff6ff'), irid('#ffffff', 1)][pt];
    var ped = mk(CYL(0.95, 1.0, 0.16, 64), pm, [0, -0.08, 0], null, null, root); ped.receiveShadow = true; ped.castShadow = false;
    if (pt >= 2) mk(TOR(0.96, 0.03, null, 8), pm, [0, 0, 0], null, [PI / 2, 0, 0], root);
    var ns = Math.min(10, Math.floor(lvl / 10));
    if (ns) { var sg = grp([0, 2.9, 0], null, root); for (var i = 0; i < ns; i++) { var a = i / ns * PI * 2; mk(EXT('star', starShape, 0.25), glow('#ffd34d', 1), [Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55], 0.07, null, sg); } anims.push(function (t) { sg.rotation.y = t * 0.6; }); }
    }

    /* uitrusting */
    var X = { hg: hg, body: body, root: root, anims: anims, P: P, c: c, sp: s0, dog: dog };
    ['hat', 'face', 'neck', 'back', 'aura'].forEach(function (sl) { var id = eq[sl]; if (id && ITEM[id] && N.BY[id] && N.BY[id].slot === sl) ITEM[id](X); });
    if (eq.skin && N.BY[eq.skin]) furs.forEach(function (f) { f[0].material = skinMat(eq.skin, c, f[1]); });
    if (eq.skin === 'skin_lava') anims.push(function (t) { skinMat('skin_lava', c, 'a').emissiveIntensity = skinMat('skin_lava', c, 'b').emissiveIntensity = 1.2 + Math.sin(t * 2) * 0.5; });
    return { root: root, P: P, anims: anims, eq: eq, dog: dog };
  }

  /* ---------- spullen ---------- */
  function crown(X, band, gems) {
    var g = grp([0, 0.52, 0], [0.08, 0, 0], X.hg);
    mk(CYL(0.42, 0.4, 0.24, 48, true), band, [0, 0, 0], null, null, g).material.side = T.DoubleSide;
    for (var i = 0; i < 6; i++) { var a = i / 6 * PI * 2; mk(CONE(0.075, 0.22, 16), band, [Math.sin(a) * 0.41, 0.22, Math.cos(a) * 0.41], null, null, g); mk(SPH(), band, [Math.sin(a) * 0.41, 0.34, Math.cos(a) * 0.41], 0.035, null, g); mk(SPH(), gems[i % gems.length], [Math.sin(a) * 0.425, 0, Math.cos(a) * 0.425], 0.05, null, g); }
  }
  function capDome(X, m, y, s) { return mk(HEMI(), m, [0, y, 0], s, null, X.hg); }
  function glasses(X, m, shape) {
    [-1, 1].forEach(function (s) {
      if (shape === 'heart') mk(EXT('heart', heartShape, 0.15), m, [s * 0.2, 0.06, 0.58], 0.1, null, X.hg);
      else if (shape === 'star') mk(EXT('star', starShape, 0.15), m, [s * 0.2, 0.06, 0.58], 0.11, null, X.hg);
      else mk(SPH(), m, [s * 0.2, 0.06, 0.575], [0.11, 0.08, 0.03], null, X.hg);
      mk(CYL(0.012, 0.012, 0.4, 6), std('#1b1b22', 0.4), [s * 0.4, 0.08, 0.36], null, [PI / 2, 0, s * 0.0], X.hg).rotation.set(PI / 2, 0, 0);
    });
    mk(CAP(0.012, 0.08), m, [0, 0.09, 0.59], null, [0, 0, PI / 2], X.hg);
  }
  function wrap(X, m, h, y, from, len) { var w = mk(CYL(0.61, 0.61, h, 48, true, from, len), m, [0, y, 0], [1, 1, 1.04], null, X.hg); w.material.side = T.DoubleSide; return w; }
  function neckRing(X, m, r, t, y) { return mk(TOR(r || 0.41, t || 0.055, null, 12), m, [0, y || 1.42, 0.02], [1, 0.95, 1], [PI / 2 + 0.15, 0, 0], X.body); }
  function medal(X, n, rim, face, fg, ribbon) {
    [-1, 1].forEach(function (s) { mk(BOX(0.08, 0.42, 0.012), std(ribbon, 0.7), [s * 0.11, 1.2, 0.5], null, [-0.25, 0, s * 0.28], X.body); });
    var m = new T.Mesh(CYL(0.17, 0.17, 0.045, 48), [rim, mat('mf' + n + face, function () { return new T.MeshStandardMaterial({ map: numTex(n, face, fg), metalness: face === '#ffffff' ? 0 : 0.75, roughness: 0.3 }); }), rim]);
    m.position.set(0, 0.98, 0.6); m.rotation.set(PI / 2 - 0.2, 0, 0); m.castShadow = true; X.body.add(m);
  }
  function cape(X, m) {
    var g = grp([0, 1.42, -0.3], null, X.body), pg = new T.PlaneGeometry(1.15, 1.35, 10, 10), pos = pg.attributes.position;
    for (var i = 0; i < pos.count; i++) { var x = pos.getX(i), y = pos.getY(i); pos.setZ(i, -0.35 * x * x - 0.06 * (0.67 - y)); pos.setX(i, x * (0.75 + (0.67 - y) * 0.25)); }
    pg.computeVertexNormals(); var cm = m.clone(); cm.side = T.DoubleSide;
    mk(pg, cm, [0, -0.68, -0.22], null, [0.12, 0, 0], g); mk(TOR(0.3, 0.05, PI, 8), m, [0, 0, 0.1], null, [PI / 2 + 0.2, 0, PI], g);
    X.anims.push(function (t) { g.rotation.x = 0.06 + Math.sin(t * 2.2) * 0.05; });
  }
  function wings(X, m, kind) {
    [-1, 1].forEach(function (s) {
      var w = grp([s * 0.22, 1.2, -0.5], null, X.body);
      if (kind === 'draak') { var d = mk(EXT('wing', wingShape, 0.02), m, [s * 0.5, 0.35, 0], [0.75 * s, 0.75, 0.75], null, w); d.rotation.set(0, 0, 0); mk(CYL(0.025, 0.02, 1.1, 8), std('#2d1446', 0.5), [s * 0.5, 0.55, -0.03], null, [0, 0, -s * 1.1], w); }
      else if (kind === 'vlinder') { mk(SPH(), m, [s * 0.42, 0.25, 0], [0.38, 0.32, 0.02], [0, 0, -s * 0.4], w); mk(SPH(), mat('vl2', function () { return new T.MeshPhysicalMaterial({ color: '#6fb7e8', roughness: 0.2, transparent: true, opacity: 0.85, iridescence: 1, side: T.DoubleSide }); }), [s * 0.32, -0.15, 0], [0.24, 0.2, 0.02], [0, 0, s * 0.5], w); }
      else for (var i = 0; i < 6; i++) mk(SPH(), m, [s * (0.18 + i * 0.1), 0.18 + i * 0.07 - i * i * 0.012, -0.02 * i], [0.07, 0.34 - i * 0.03, 0.03], [0, 0, -s * (0.25 + i * 0.22)], w);
      w.userData.s = s;
      X.anims.push(function (t) { w.rotation.y = s * (0.35 + Math.sin(t * (kind === 'vlinder' ? 9 : 3)) * 0.3); });
    });
  }
  function particles(X, n, make, step) {
    var g = grp(null, null, X.root), ps = [];
    for (var i = 0; i < n; i++) { var o = make(i, g); o.userData.k = i / n; o.userData.r = (N.hash('p' + i) % 1000) / 1000; ps.push(o); }
    X.anims.push(function (t) { ps.forEach(function (o, i) { step(o, t, o.userData.k, o.userData.r, i); }); });
    return g;
  }
  var ITEM = {
    hoofdband: function (X) { mk(TOR(0.58, 0.055, null, 10), std('#e8433c', 0.6), [0, 0.2, 0], [1.03, 1, 0.98], [PI / 2 - 0.12, 0, 0], X.hg); [-1, 1].forEach(function (s) { mk(SPH(), std('#e8433c', 0.6), [s * 0.08, 0.12, -0.62], [0.06, 0.03, 0.16], [0.6, s * 0.4, 0], X.hg); }); },
    zweetband: function (X) { mk(TOR(0.585, 0.07, null, 10), std('#f4f6f8', 0.9), [0, 0.18, 0], [1.03, 1, 0.98], [PI / 2 - 0.1, 0, 0], X.hg); [0.13, 0.23].forEach(function (y) { mk(TOR(0.6, 0.018, null, 6), std('#2a6fb0', 0.6), [0, y, 0], [1.03, 1, 0.98], [PI / 2 - 0.1, 0, 0], X.hg); }); },
    pet: function (X) { capDome(X, std('#2a6fb0', 0.6), 0.12, [0.61, 0.5, 0.6]); mk(CYL(0.36, 0.36, 0.03, 40), std('#1d4f80', 0.6), [0, 0.18, 0.6], [1, 1, 1.25], [0.12, 0, 0], X.hg); mk(SPH(), std('#1d4f80'), [0, 0.62, 0], 0.05, null, X.hg); },
    muts: function (X) { capDome(X, std('#c0392b', 0.95), 0.06, [0.62, 0.62, 0.61]); mk(TOR(0.6, 0.1, null, 12), std('#f4f1ea', 0.95), [0, 0.1, 0], null, [PI / 2, 0, 0], X.hg); mk(SPH(), std('#f4f1ea', 1), [0, 0.72, 0], 0.14, null, X.hg); },
    feesthoed: function (X) { var g = grp([0.12, 0.5, 0], [0, 0, -0.2], X.hg); mk(CONE(0.24, 0.62, 32), mat('party', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#b388ff', '#ffffff', '#ff8fb8', '#ffffff'], 12), roughness: 0.5 }); }), [0, 0.28, 0], null, null, g); mk(SPH(), std('#ffc93c', 0.8), [0, 0.62, 0], 0.09, null, g); },
    propellerpet: function (X) { capDome(X, mat('prop', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#e8433c', '#ffd34d', '#2a6fb0', '#6fd3a6'], 4), roughness: 0.5 }); }), 0.12, [0.6, 0.48, 0.6]); mk(CYL(0.36, 0.36, 0.03, 40), std('#ffd34d'), [0, 0.18, 0.6], [1, 1, 1.2], [0.12, 0, 0], X.hg); mk(CYL(0.02, 0.02, 0.15, 8), metal('#cfd5dc'), [0, 0.66, 0], null, null, X.hg); var p = grp([0, 0.74, 0], null, X.hg); [0, 1].forEach(function (k) { mk(BOX(0.42, 0.015, 0.07), std(k ? '#e8433c' : '#2a6fb0'), [0, 0, 0], null, [0, k * PI / 2, 0.1], p); }); X.anims.push(function (t) { p.rotation.y = t * 12; }); },
    kerstmuts: function (X) { var g = grp([0, 0.18, -0.02], [-0.55, 0, 0.15], X.hg); mk(CONE(0.55, 0.85, 32), std('#d62f2f', 0.9), [0, 0.42, 0], null, null, g); mk(SPH(), std('#ffffff', 1), [0, 0.88, 0], 0.12, null, g); mk(TOR(0.57, 0.1, null, 12), std('#ffffff', 1), [0, 0.0, 0.02], null, [PI / 2 + 0.55, 0, 0], X.hg); },
    koptelefoon: function (X) { mk(TOR(0.64, 0.045, PI, 10), std('#1b1b22', 0.4), [0, 0.02, -0.05], null, [0, 0, 0], X.hg); [-1, 1].forEach(function (s) { mk(CYL(0.17, 0.17, 0.12, 32), std('#e8433c', 0.35), [s * 0.62, 0.02, -0.05], null, [0, 0, PI / 2], X.hg); mk(CYL(0.13, 0.13, 0.04, 32), std('#1b1b22', 0.8), [s * 0.56, 0.02, -0.05], null, [0, 0, PI / 2], X.hg); }); },
    bloemenkrans: function (X) { mk(TOR(0.56, 0.03, null, 8), std('#4f9a3c', 0.7), [0, 0.26, 0], null, [PI / 2 - 0.12, 0, 0], X.hg); var cs = ['#ff8fb8', '#ffd34d', '#ffffff', '#c58bf2']; for (var i = 0; i < 9; i++) { var a = i / 9 * PI * 2, x = Math.sin(a) * 0.57, z = Math.cos(a) * 0.55; mk(SPH(), std(cs[i % 4], 0.6), [x, 0.26 + z * 0.12, z], [0.085, 0.085, 0.03], [0, a, 0], X.hg).lookAt(x * 3, 0.6, z * 3); mk(SPH(), std('#ffb02e', 0.5), [x * 1.02, 0.27 + z * 0.12, z * 1.02], 0.032, null, X.hg); } },
    cowboyhoed: function (X) { var m = std('#8b5a2b', 0.85); mk(CYL(0.3, 0.38, 0.38, 32), m, [0, 0.5, 0], [1, 1, 0.9], null, X.hg); mk(CYL(0.85, 0.85, 0.03, 48), m, [0, 0.31, 0], [1, 1, 0.9], null, X.hg); mk(TOR(0.84, 0.04, null, 8), m, [0, 0.33, 0], [1, 0.9, 1], [PI / 2, 0, 0], X.hg); mk(CYL(0.385, 0.385, 0.07, 32), std('#2b1a10'), [0, 0.35, 0], [1, 1, 0.9], null, X.hg); },
    gewei: function (X) { var m = std('#c49a6c', 0.8); [-1, 1].forEach(function (s) { var g = grp([s * 0.26, 0.42, -0.05], [0, 0, -s * 0.45], X.hg); mk(CYL(0.035, 0.045, 0.5, 10), m, [0, 0.25, 0], null, null, g); [[0.18, 0.5], [0.32, -0.6], [0.44, 0.55]].forEach(function (b) { mk(CYL(0.025, 0.03, 0.2, 8), m, [s * 0.04 * (b[1] > 0 ? 1 : -1), b[0] + 0.05, 0], null, [0, 0, -b[1] * s], g); }); }); },
    vikinghelm: function (X) { capDome(X, metal('#9aa3ad', 0.35), 0.02, [0.64, 0.6, 0.63]); mk(TOR(0.63, 0.04, null, 8), metal('#f0b93a'), [0, 0.05, 0], null, [PI / 2, 0, 0], X.hg); mk(BOX(0.06, 0.24, 0.04), metal('#9aa3ad', 0.35), [0, 0.0, 0.6], null, null, X.hg); [-1, 1].forEach(function (s) { mk(CONE(0.09, 0.45, 16), std('#f2e6c9', 0.5), [s * 0.7, 0.32, 0], null, [0, 0, -s * 0.9], X.hg); }); },
    lauwerkrans: function (X) { var m = metal('#f0b93a', 0.3); mk(TOR(0.56, 0.02, null, 6), m, [0, 0.22, 0], null, [PI / 2 - 0.1, 0, 0], X.hg); for (var i = 0; i < 16; i++) { var a = (i / 16 - 0.5) * PI * 1.7 + PI; var x = Math.sin(a) * 0.57, z = Math.cos(a) * 0.56; mk(SPH(), m, [x, 0.24 + (i % 2) * 0.05, z], [0.07, 0.028, 0.035], [0, a, (i % 2 ? 0.5 : -0.5)], X.hg); } },
    hogehoed: function (X) { mk(CYL(0.34, 0.34, 0.6, 40), std('#17171d', 0.35), [0, 0.7, 0], null, [0.08, 0, 0], X.hg); mk(CYL(0.6, 0.6, 0.03, 48), std('#17171d', 0.35), [0, 0.4, 0], null, [0.08, 0, 0], X.hg); mk(CYL(0.345, 0.345, 0.1, 40), std('#c0392b', 0.5), [0, 0.47, 0], null, [0.08, 0, 0], X.hg); },
    tovenaar: function (X) { var g = grp([0, 0.35, 0], [0, 0, 0.12], X.hg), m = std('#2b2f6b', 0.75); mk(CONE(0.5, 1.15, 40), m, [0, 0.58, 0], null, null, g); mk(CYL(0.85, 0.85, 0.03, 48), m, [0, 0, 0], null, null, g); [[0.12, 0.55, 0.36, 0.09], [-0.18, 0.35, 0.38, 0.06], [0.05, 0.85, 0.22, 0.05]].forEach(function (q) { mk(EXT('star', starShape, 0.15), glow('#ffd34d', 1.2), [q[0], q[1], q[2]], q[3], null, g); }); },
    kroon: function (X) { crown(X, metal('#f0b93a', 0.22), [gem('#e8433c'), gem('#2a6fb0'), gem('#6fd3a6')]); },
    diamantkroon: function (X) { crown(X, gem('#e6f7ff'), [gem('#ff8fd0'), gem('#9fd8ff')]); },
    eenhoorn: function (X) { var g = grp([0, 0.5, 0.28], [0.55, 0, 0], X.hg), m = irid('#fff4fb', 0.4); mk(CONE(0.09, 0.62, 32), m, [0, 0.28, 0], null, null, g); for (var i = 0; i < 4; i++) mk(TOR(0.08 - i * 0.017, 0.012, null, 6), m, [0, 0.06 + i * 0.13, 0], null, [PI / 2 + 0.3, 0, 0], g); },
    streakhelm: function (X) { capDome(X, std('#e8433c', 0.25), 0.0, [0.64, 0.62, 0.63]); wrap(X, glass('#1b2430', 0.55), 0.18, 0.06, -1.2, 2.4); var f = []; [[0, 0.62, 0.22], [-0.12, 0.55, 0.16], [0.12, 0.55, 0.16]].forEach(function (q, i) { f.push(mk(CONE(q[2] * 0.5, q[2] * 1.6, 16), glow(i ? '#ff8a3d' : '#ffd34d', 1.6), [q[0], q[1] + 0.12, -0.05], null, [-0.4, 0, 0], X.hg)); }); X.anims.push(function (t) { f.forEach(function (m, i) { m.scale.y = 0.85 + Math.sin(t * 14 + i * 2) * 0.2; }); }); },
    astronaut: function (X) { mk(SPH(), glass('#cfefff', 0.22), [0, 0.02, 0.04], 0.86, null, X.hg); mk(TOR(0.58, 0.09, null, 12), std('#f4f6f8', 0.5), [0, -0.6, 0], null, [PI / 2, 0, 0], X.hg); mk(CYL(0.012, 0.012, 0.3, 6), metal('#cfd5dc'), [0.3, 0.9, 0], null, [0, 0, -0.3], X.hg); mk(SPH(), glow('#e8433c', 1.5), [0.35, 1.04, 0], 0.04, null, X.hg); },
    aureool: function (X) { var h = mk(TOR(0.36, 0.045, null, 12), glow('#ffd34d', 1.6), [0, 0.92, 0], null, [PI / 2, 0, 0], X.hg); X.anims.push(function (t) { h.position.y = 0.92 + Math.sin(t * 2) * 0.04; }); },

    zonnebril: function (X) { glasses(X, std('#111216', 0.1)); },
    sportbril: function (X) { wrap(X, irid('#5b6cff', 0.9), 0.15, 0.08, -1.05, 2.1); },
    hartbril: function (X) { glasses(X, std('#ff5c8a', 0.25), 'heart'); },
    sterbril: function (X) { glasses(X, std('#ffd34d', 0.25), 'star'); },
    snor: function (X) { [-1, 1].forEach(function (s) { mk(SPH(), std('#3b2a20', 0.8), [s * 0.1, X.P.noseY - 0.08, X.P.noseZ - 0.03], [0.12, 0.045, 0.05], [0, -s * 0.3, s * 0.35], X.hg); mk(SPH(), std('#3b2a20', 0.8), [s * 0.2, X.P.noseY - 0.04, X.P.noseZ - 0.08], 0.04, null, X.hg); }); },
    masker: function (X) { [-1, 1].forEach(function (s) { mk(TOR(0.095, 0.04, null, 10), std('#c0392b', 0.4), [s * 0.2, 0.06, 0.5], null, null, X.hg); }); wrap(X, std('#c0392b', 0.4), 0.08, 0.06, 1.05, PI * 2 - 2.1); },
    skibril: function (X) { wrap(X, irid('#ff8a3d', 0.9), 0.2, 0.08, -1.05, 2.1); wrap(X, std('#1b1b22', 0.7), 0.08, 0.08, 1.05, PI * 2 - 2.1); },
    clownsneus: function (X) { mk(SPH(), std('#ff2a2a', 0.15), [0, X.P.noseY, X.P.noseZ + 0.03], 0.1, null, X.hg); },
    monocle: function (X) { mk(TOR(0.1, 0.013, null, 8), metal('#f0b93a'), [0.2, 0.06, 0.56], null, null, X.hg); mk(CYL(0.1, 0.1, 0.005, 24), glass('#ffffff', 0.25), [0.2, 0.06, 0.56], null, [PI / 2, 0, 0], X.hg); mk(CYL(0.006, 0.006, 0.4, 6), metal('#f0b93a'), [0.32, -0.12, 0.48], null, [0, 0, 0.5], X.hg); },
    goudbril: function (X) { [-1, 1].forEach(function (s) { mk(TOR(0.1, 0.014, null, 8), metal('#f0b93a'), [s * 0.2, 0.06, 0.565], null, null, X.hg); mk(CYL(0.1, 0.1, 0.005, 24), glass('#ffe9a8', 0.3), [s * 0.2, 0.06, 0.565], null, [PI / 2, 0, 0], X.hg); }); mk(TOR(0.05, 0.012, PI, 6), metal('#f0b93a'), [0, 0.07, 0.585], null, null, X.hg); },
    vizier: function (X) { wrap(X, glow('#3cf0ff', 2.2), 0.13, 0.07, -1.0, 2.0); wrap(X, std('#1b1b22', 0.4), 0.05, 0.07, 1.0, PI * 2 - 2.0); },
    laser: function (X) { [-1, 1].forEach(function (s) { mk(SPH(), glow('#ff2a2a', 2.2), [s * 0.2, 0.06, 0.48], 0.088, null, X.hg); mk(SPH(), mat('lz', function () { return new T.MeshBasicMaterial({ color: '#ff5a5a', transparent: true, opacity: 0.35, depthWrite: false }); }), [s * 0.2, 0.06, 0.5], 0.14, null, X.hg); }); },

    sjaal: function (X) { var m = mat('sjaal', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#e8433c', '#ffffff'], 10), roughness: 0.95 }); }); neckRing(X, m, 0.4, 0.11); mk(CAP(0.09, 0.35), m, [0.2, 1.18, 0.42], [1, 1, 0.45], [0.1, 0, 0.15], X.body); },
    halsband: function (X) { neckRing(X, std('#e8433c', 0.4)); mk(CYL(0.07, 0.07, 0.02, 24), metal('#f0b93a'), [0, 1.29, 0.44], null, [PI / 2 - 0.2, 0, 0], X.body); },
    belletje: function (X) { neckRing(X, std('#2a6fb0', 0.4)); mk(SPH(), metal('#f0b93a', 0.2), [0, 1.27, 0.45], 0.085, null, X.body); mk(BOX(0.1, 0.012, 0.02), std('#2b1a10'), [0, 1.24, 0.53], null, null, X.body); },
    bandana: function (X) { var m = mat('band', function () { return new T.MeshStandardMaterial({ color: '#2a6fb0', roughness: 0.9, side: T.DoubleSide }); }); neckRing(X, m, 0.41, 0.05); var sh = new T.Shape(); sh.moveTo(-0.35, 0); sh.lineTo(0.35, 0); sh.lineTo(0, -0.38); sh.closePath(); mk(new T.ShapeGeometry(sh), m, [0, 1.44, 0.5], null, [-0.35, 0, 0], X.body); [[0, 1.3, 0.47], [-0.1, 1.39, 0.5], [0.1, 1.39, 0.5]].forEach(function (p) { mk(SPH(), std('#ffffff'), p, [0.025, 0.025, 0.01], null, X.body); }); },
    strik: function (X) { [-1, 1].forEach(function (s) { mk(CONE(0.1, 0.17, 20), std('#ff5c8a', 0.4), [s * 0.1, 1.36, 0.47], [1, 1, 0.6], [0, 0, s * PI / 2], X.body); }); mk(SPH(), std('#d63a6a', 0.4), [0, 1.36, 0.49], 0.05, null, X.body); },
    ketting: function (X) { mk(TOR(0.42, 0.016, null, 6), metal('#f0b93a', 0.2), [0, 1.36, 0.06], [1, 1, 1], [PI / 2 + 0.45, 0, 0], X.body); mk(EXT('heart', heartShape, 0.15), metal('#f0b93a', 0.2), [0, 1.16, 0.55], 0.075, [-0.3, 0, 0], X.body); },
    startnummer: function (X) { var b = new T.Mesh(BOX(0.44, 0.32, 0.01), [std('#ffffff'), std('#ffffff'), std('#ffffff'), std('#ffffff'), mat('bib', function () { return new T.MeshStandardMaterial({ map: numTex('1', '#fff', '#000', 'bib'), roughness: 0.8 }); }), std('#ffffff')]); b.position.set(0, 0.98, 0.585); b.rotation.x = -0.18; X.body.add(b); [-1, 1].forEach(function (s) { mk(SPH(), metal('#cfd5dc'), [s * 0.19, 1.12, 0.6], 0.015, null, X.body); }); },
    hartslag: function (X) { mk(TOR(0.6, 0.03, null, 6), std('#1b1b22', 0.6), [0, 1.0, 0], [1, 1.0, 0.92], [PI / 2, 0, 0], X.body); mk(SPH(), std('#1b1b22', 0.3), [0, 1.0, 0.555], [0.16, 0.06, 0.04], null, X.body); var l = mk(SPH(), glow('#ff2a2a', 2), [0.08, 1.0, 0.59], 0.015, null, X.body); X.anims.push(function (t) { l.visible = (t * 2.2) % 1 < 0.3; }); },
    medaille1: function (X) { medal(X, '10', metal('#cd7f32'), '#cd7f32', '#ffffff', '#2a6fb0'); },
    medaille2: function (X) { medal(X, '50', metal('#d0d6de'), '#c4ccd6', '#4b5563', '#2a6fb0'); },
    medaille3: function (X) { medal(X, '100', metal('#f2b632'), '#f2b632', '#7a4b00', '#e8433c'); },
    medaille4: function (X) { medal(X, '250', metal('#e8eef2', 0.15), '#dfe7ee', '#3b4a5c', '#1b2430'); },
    medaille5: function (X) { medal(X, '500', metal('#f2b632'), '#2f5fd0', '#ffffff', '#2f5fd0'); },
    medaille6: function (X) { medal(X, '1000', metal('#f2b632'), '#d22f4a', '#ffffff', '#1b2430'); },
    medaille7: function (X) { medal(X, '2500', metal('#f2b632'), '#1f9e63', '#ffffff', '#1f9e63'); },
    medaille8: function (X) { medal(X, '5000', gem('#e8f7ff'), '#b9e6ff', '#1b2430', '#b388ff'); },

    rugzak: function (X) { mk(SPH(), std('#2f7a63', 0.8), [0, 1.0, -0.58], [0.34, 0.38, 0.2], null, X.body); mk(SPH(), std('#245f4d', 0.8), [0, 0.86, -0.74], [0.22, 0.15, 0.08], null, X.body); [-1, 1].forEach(function (s) { mk(TOR(0.3, 0.03, PI * 1.1, 6), std('#245f4d', 0.8), [s * 0.28, 1.15, -0.05], null, [0, PI / 2, PI * 0.45], X.body); }); },
    drinkvest: function (X) { mk(SPH(), std('#2a6fb0', 0.7), [0, 1.0, -0.55], [0.3, 0.32, 0.14], null, X.body); [-1, 1].forEach(function (s) { mk(CAP(0.06, 0.14), std('#ffffff', 0.2), [s * 0.22, 1.08, 0.5], null, [0.2, 0, 0], X.body); mk(CYL(0.04, 0.04, 0.03, 12), std('#2a6fb0'), [s * 0.22, 1.25, 0.53], null, null, X.body); }); },
    cape: function (X) { cape(X, std('#c0392b', 0.6)); },
    goudcape: function (X) { cape(X, metal('#f0b93a', 0.3)); },
    vleugels: function (X) { wings(X, std('#ffffff', 0.6)); },
    goudvleugels: function (X) { wings(X, metal('#f0b93a', 0.25)); },
    draak: function (X) { wings(X, mat('dr', function () { return new T.MeshStandardMaterial({ color: '#6a2fa3', roughness: 0.5, side: T.DoubleSide }); }), 'draak'); },
    vlinder: function (X) { wings(X, mat('vl1', function () { return new T.MeshPhysicalMaterial({ color: '#ff8fd0', roughness: 0.2, transparent: true, opacity: 0.85, iridescence: 1, side: T.DoubleSide }); }), 'vlinder'); },
    jetpack: function (X) { var f = []; [-1, 1].forEach(function (s) { mk(CYL(0.13, 0.13, 0.5, 24), metal('#aab3bd', 0.3), [s * 0.16, 1.02, -0.66], null, null, X.body); mk(CONE(0.13, 0.16, 24), std('#e8433c', 0.4), [s * 0.16, 1.35, -0.66], null, null, X.body); f.push(mk(CONE(0.1, 0.35, 16), glow('#ff8a3d', 1.8), [s * 0.16, 0.6, -0.66], null, [PI, 0, 0], X.body)); f.push(mk(CONE(0.05, 0.22, 12), glow('#ffd34d', 2), [s * 0.16, 0.66, -0.66], null, [PI, 0, 0], X.body)); }); X.anims.push(function (t) { f.forEach(function (m, i) { m.scale.y = 0.8 + Math.sin(t * 25 + i) * 0.25; }); }); },
    ballonnen: function (X) { var cs = ['#e8433c', '#ffd34d', '#2a6fb0'], g = grp([0.55, 1.2, -0.35], null, X.body), up = new T.Vector3(0, 1, 0); [[0.1, 1.45, 0], [0.42, 1.65, -0.15], [-0.15, 1.75, -0.2]].forEach(function (q, i) { mk(SPH(), std(cs[i], 0.15), q, [0.22, 0.27, 0.22], null, g); var b = new T.Vector3(q[0], q[1] - 0.26, q[2]), l = b.length(), str = mk(CYL(0.005, 0.005, 1, 4), std('#ffffff'), [b.x / 2, b.y / 2, b.z / 2], [1, l, 1], null, g); str.quaternion.setFromUnitVectors(up, b.clone().normalize()); }); X.anims.push(function (t) { g.rotation.z = Math.sin(t * 1.3) * 0.08; g.rotation.x = Math.sin(t * 1.1) * 0.05; }); },
    schild: function (X) { mk(HEMI(), mat('hex', function () { return new T.MeshStandardMaterial({ map: hexTex(), roughness: 0.5 }); }), [0, 0.95, -0.45], [0.52, 0.58, 0.38], [-PI / 2, 0, 0], X.body); mk(TOR(0.52, 0.05, null, 10), std('#3c6e2d', 0.6), [0, 0.95, -0.45], [1, 1.1, 1], null, X.body); },
    gitaar: function (X) { var g = grp([0, 0.95, -0.62], [0, 0, 0.7], X.body), w = std('#c8743a', 0.25); mk(SPH(), w, [0, -0.18, 0], [0.24, 0.26, 0.07], null, g); mk(SPH(), w, [0, 0.1, 0], [0.18, 0.18, 0.07], null, g); mk(CYL(0.06, 0.06, 0.02, 24), std('#1b1b22'), [0, -0.05, -0.07], null, [PI / 2, 0, 0], g); mk(BOX(0.07, 0.6, 0.04), std('#5a3a1e', 0.5), [0, 0.5, 0], null, null, g); mk(BOX(0.1, 0.12, 0.05), std('#2b1a10', 0.5), [0, 0.84, 0], null, null, g); mk(TOR(0.62, 0.02, null, 6), std('#2b1a10'), [0, 1.0, 0], [1, 1.1, 0.9], [PI / 2, 0, 0.7], X.body); },

    aura_ster: function (X) { particles(X, 7, function (i, g) { return mk(EXT('star', starShape, 0.25), glow('#ffd34d', 1.4), null, 0.09, null, g); }, function (o, t, k, r) { var a = k * PI * 2 + t * 0.6; o.position.set(Math.cos(a) * 1.15, 0.6 + r * 2 + Math.sin(t * 2 + r * 6) * 0.1, Math.sin(a) * 1.15); o.rotation.y = t * 2; o.scale.setScalar(0.07 + Math.abs(Math.sin(t * 3 + r * 9)) * 0.05); }); },
    aura_sneeuw: function (X) { particles(X, 40, function (i, g) { return mk(SPH(), std('#ffffff', 1), null, 0.035, null, g); }, function (o, t, k, r) { var y = 3.2 - ((t * 0.35 + r) % 1) * 3.4; o.position.set(Math.cos(k * 40) * (0.6 + r * 0.8), y, Math.sin(k * 40) * (0.6 + r * 0.8) + Math.sin(t + k * 9) * 0.1); }); },
    aura_hart: function (X) { particles(X, 9, function (i, g) { return mk(EXT('heart', heartShape, 0.25), std('#ff5c8a', 0.35), null, 0.08, null, g); }, function (o, t, k, r) { var p = (t * 0.25 + k) % 1; o.position.set(Math.cos(k * 20) * (0.9 + r * 0.3), 0.3 + p * 3, Math.sin(k * 20) * (0.7 + r * 0.3)); o.scale.setScalar(0.1 * Math.sin(p * PI)); o.rotation.y = Math.sin(t + k * 9) * 0.6; }); },
    aura_bubbel: function (X) { particles(X, 16, function (i, g) { return mk(SPH(), irid('#ffffff', 0.1), null, 0.08, null, g); }, function (o, t, k, r) { var p = (t * 0.2 + k) % 1; o.position.set(Math.cos(k * 33) * 1.0 + Math.sin(t * 2 + k * 9) * 0.1, p * 3.3, Math.sin(k * 33) * 0.8); o.scale.setScalar((0.05 + r * 0.08) * Math.min(1, Math.sin(p * PI) * 3)); }); },
    aura_bliksem: function (X) { particles(X, 5, function (i, g) { return mk(EXT('bolt', boltShape, 0.15), glow('#ffe66d', 2.2), null, 0.28, null, g); }, function (o, t, k, r) { var a = k * PI * 2; o.position.set(Math.cos(a) * 1.2, 1.4 + r, Math.sin(a) * 1.0); o.visible = Math.sin(t * (7 + r * 5) + k * 20) > 0.3; o.rotation.y = -a + PI / 2; }); },
    aura_vuur: function (X) { particles(X, 14, function (i, g) { return mk(CONE(0.12, 0.5, 12), glow(i % 2 ? '#ff8a3d' : '#ffd34d', 1.8), null, null, null, g); }, function (o, t, k, r) { var a = k * PI * 2; o.position.set(Math.cos(a) * 0.82, 0.2, Math.sin(a) * 0.82); o.scale.set(1, 0.6 + Math.abs(Math.sin(t * 9 + r * 20)) * 0.9, 1); o.position.y = 0.12 + o.scale.y * 0.22; }); },
    aura_vlieg: function (X) { particles(X, 16, function (i, g) { return mk(SPH(), glow('#d8ff6b', 2.5), null, 0.03, null, g); }, function (o, t, k, r) { o.position.set(Math.sin(t * (0.4 + r * 0.5) + k * 20) * 1.3, 0.5 + r * 2.3 + Math.sin(t * 1.3 + k * 9) * 0.25, Math.cos(t * (0.3 + r * 0.4) + k * 13) * 1.1); o.scale.setScalar(0.025 + Math.abs(Math.sin(t * 3 + k * 30)) * 0.025); }); },
    aura_confetti: function (X) { var cs = ['#ff5c8a', '#ffc93c', '#2a6fb0', '#6fd3a6', '#b388ff', '#ff8a3d']; particles(X, 45, function (i, g) { return mk(BOX(0.07, 0.035, 0.005), std(cs[i % cs.length], 0.5), null, null, null, g); }, function (o, t, k, r) { var y = 3.3 - ((t * 0.3 + r) % 1) * 3.5; o.position.set(Math.cos(k * 50) * (0.4 + r * 1.0), y, Math.sin(k * 50) * (0.4 + r * 0.9)); o.rotation.set(t * 4 + k * 9, t * 3 + r * 9, 0); }); },
    aura_regen: function (X) { var cs = ['#ff5c8a', '#ff8a3d', '#ffd34d', '#6fd3a6', '#6fb7e8', '#b388ff']; cs.forEach(function (c, i) { mk(TOR(1.55 - i * 0.09, 0.045, PI, 8), std(c, 0.5), [0, 0.05, -0.75], null, null, X.root); }); },
    aura_noorder: function (X) {
      var g = grp([0, 2.1, -1.3], null, X.root), ms = [];
      ['#5dffb0', '#b06bff', '#5dd6ff'].forEach(function (c, i) { var pg = new T.PlaneGeometry(4.2, 0.9, 40, 1), m = new T.Mesh(pg, new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.32, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false })); m.position.y = i * 0.32; m.userData.base = pg.attributes.position.array.slice(); g.add(m); ms.push(m); });
      X.anims.push(function (t) { ms.forEach(function (m, j) { var a = m.geometry.attributes.position, b = m.userData.base; for (var i = 0; i < a.count; i++) { var x = b[i * 3]; a.setZ(i, Math.sin(x * 1.4 + t * (0.8 + j * 0.3)) * 0.45); a.setY(i, b[i * 3 + 1] + Math.sin(x * 2 + t + j) * 0.12); } a.needsUpdate = true; }); });
    },
    aura_goud: function (X) { particles(X, 40, function (i, g) { return mk(geo('oct', function () { return new T.OctahedronGeometry(1); }), metal('#ffd34d', 0.15), null, 0.03, null, g); }, function (o, t, k, r) { var a = k * PI * 2 * 3 + t * 0.3; o.position.set(Math.cos(a) * (0.8 + r * 0.6), 0.2 + ((k * 7) % 1) * 2.8, Math.sin(a) * (0.7 + r * 0.6)); o.rotation.set(t * 2, t * 3 + k, 0); o.scale.setScalar(0.015 + Math.abs(Math.sin(t * 2.5 + r * 30)) * 0.035); }); },
    aura_melkweg: function (X) {
      var n = 600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), r = rnd(21), cc = [new T.Color('#b388ff'), new T.Color('#6fb7e8'), new T.Color('#ffffff'), new T.Color('#ff8fd0')];
      for (var i = 0; i < n; i++) { var arm = i % 3, d = 0.9 + r() * 0.9, a = d * 3 + arm * PI * 2 / 3 + r() * 0.5; pos[i * 3] = Math.cos(a) * d; pos[i * 3 + 1] = (r() - 0.5) * 0.12; pos[i * 3 + 2] = Math.sin(a) * d; var c = cc[Math.floor(r() * 4)]; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      var g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3));
      var p = new T.Points(g, new T.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false })); p.position.y = 1.1; p.rotation.x = 0.35; X.root.add(p);
      X.anims.push(function (t) { p.rotation.y = t * 0.35; });
    }
  };

  /* ---------- decors ---------- */
  function tree(g, x, z, s, pine, snow) {
    if (pine) { mk(CYL(0.08, 0.1, 0.5, 8), std('#6b4a2e', 0.9), [x, 0.1, z], s, null, g); for (var i = 0; i < 3; i++) { mk(CONE(0.7 - i * 0.18, 0.8, 16), std('#2f6b3d', 0.85), [x, (0.6 + i * 0.45) * s, z], s, null, g); if (snow) mk(CONE((0.7 - i * 0.18) * 0.55, 0.4, 16), std('#ffffff', 0.9), [x, (0.82 + i * 0.45) * s, z], s, null, g); } return; }
    mk(CYL(0.1, 0.14, 1, 8), std('#7a5434', 0.9), [x, 0.4 * s, z], s, null, g); mk(SPH(), std('#5fae4f', 0.9), [x, 1.3 * s, z], 0.7 * s, null, g); mk(SPH(), std('#6cbf5a', 0.9), [x + 0.35 * s, 1.1 * s, z + 0.2], 0.45 * s, null, g);
  }
  function ground(g, c, r, y) { var m = mk(CYL(r || 7, r || 7, 0.1, 64), std(c, 0.95), [0, y == null ? -0.21 : y, 0], null, null, g); m.receiveShadow = true; m.castShadow = false; return m; }
  function buildScene(id, scene, anims) {
    var g = grp(null, null, scene);
    function sky(a, b) { scene.background = gradTex(a, b); }
    switch (id) {
      case 'sc_strand': sky('#7fd0ff', '#fff3d6'); ground(g, '#f3dca0', 3.6); ground(g, '#3fa7d6', 40, -0.3); mk(SPH(), glow('#ffe066', 1.4), [-6, 5, -16], 1.4, null, g);
        (function () { var x = 2.7, z = -2.2; for (var i = 0; i < 7; i++) mk(CYL(0.09, 0.11, 0.45, 10), std('#9b6b3d', 0.9), [x + i * i * 0.012, i * 0.42, z], null, [0, 0, -i * 0.04], g); for (var j = 0; j < 7; j++) { var a = j / 7 * PI * 2; mk(SPH(), std('#3f9a4a', 0.8), [x + 0.1 + Math.cos(a) * 0.55, 2.85, z + Math.sin(a) * 0.55], [0.6, 0.05, 0.17], [0, -a, -0.35], g); } })();
        mk(CONE(0.9, 0.35, 16), mat('para', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#e8433c', '#ffffff'], 16), roughness: 0.7 }); }), [-2.4, 1.6, -1.8], null, null, g); mk(CYL(0.025, 0.025, 1.6, 6), std('#ffffff'), [-2.4, 0.8, -1.8], null, null, g); break;
      case 'sc_bergen': sky('#9ccff5', '#f4f9ff'); ground(g, '#9cc48a');
        [[-4.5, -9, 3.2, 5.5], [3.5, -10, 3.8, 6.5], [0, -14, 4.5, 8]].forEach(function (q) { mk(CONE(q[2], q[3], 7), std('#7d8794', 0.95), [q[0], q[3] / 2 - 0.2, q[1]], null, null, g); mk(CONE(q[2] * 0.35, q[3] * 0.35, 7), std('#ffffff', 0.9), [q[0], q[3] * 0.83 - 0.2, q[1]], null, null, g); });
        [[-2.6, -2.5], [2.8, -3], [-3.6, -0.5]].forEach(function (q) { tree(g, q[0], q[1], 1, true); }); break;
      case 'sc_sneeuw': sky('#cfe3f5', '#f7fbff'); ground(g, '#ffffff');
        [[-2.8, -2.6], [2.6, -2.8], [-3.8, -0.6], [3.7, -0.9], [0.8, -4.6]].forEach(function (q) { tree(g, q[0], q[1], 1.1, true, true); });
        mk(SPH(), std('#ffffff', 0.9), [-2.1, 0.25, -1.4], 0.45, null, g); mk(SPH(), std('#ffffff', 0.9), [-2.1, 0.85, -1.4], 0.33, null, g); mk(SPH(), std('#ffffff', 0.9), [-2.1, 1.3, -1.4], 0.24, null, g); mk(CONE(0.05, 0.25, 10), std('#ff8a3d'), [-2.1, 1.3, -1.12], null, [PI / 2, 0, 0], g);
        (function () { var fl = []; for (var i = 0; i < 60; i++) fl.push(mk(SPH(), std('#ffffff', 1), [0, 0, 0], 0.03, null, g)); anims.push(function (t) { fl.forEach(function (o, i) { var r = (N.hash('s' + i) % 1000) / 1000; o.position.set(Math.cos(i * 7) * (1.5 + r * 3), 4.5 - ((t * 0.3 + r) % 1) * 5, Math.sin(i * 7) * (1 + r * 2) - 1.5); }); }); })(); break;
      case 'sc_stad': sky('#0b1330', '#2b2f6b'); ground(g, '#3a3f4b'); mk(SPH(), glow('#fff7d6', 1.2), [4.5, 5.5, -12], 0.9, null, g);
        [[-4, -6, 1.6, 4], [-2.2, -7, 1.4, 6], [0, -8, 2, 5], [2.3, -6.5, 1.5, 7], [4.4, -6, 1.6, 4.5], [-5.5, -4, 1.2, 3], [5.6, -4, 1.3, 3.2]].forEach(function (q) { var wt = windowsTex().clone(); wt.needsUpdate = true; wt.repeat.set(q[2] / 1.2, q[3] / 2.4); mk(BOX(q[2], q[3], 1.2), new T.MeshStandardMaterial({ color: '#1d2236', roughness: 0.7, emissive: '#ffffff', emissiveMap: wt, emissiveIntensity: 1 }), [q[0], q[3] / 2 - 0.2, q[1]], null, null, g); });
        mk(CYL(0.04, 0.05, 2.2, 8), std('#2b2f3a'), [2.2, 0.9, -1.6], null, null, g); mk(SPH(), glow('#ffe9a8', 2), [2.2, 2.05, -1.6], 0.14, null, g); break;
      case 'sc_bos': sky('#bfe7c9', '#eef9f0'); ground(g, '#5e9c4f');
        [[-2.5, -2.4, 1, 1], [2.6, -2.6, 1.1, 0], [-3.9, -0.8, 1.2, 0], [3.8, -0.4, 1, 1], [0.9, -4.6, 1.3, 1], [-1.4, -5, 1.2, 0], [4.6, -3.8, 1.3, 1], [-4.8, -3.6, 1.4, 1]].forEach(function (q) { tree(g, q[0], q[1], q[2], !!q[3]); });
        [[1.6, -1.3], [-1.7, -1.0]].forEach(function (q) { mk(CYL(0.06, 0.07, 0.22, 10), std('#f4efe2'), [q[0], -0.05, q[1]], null, null, g); mk(HEMI(), std('#e8433c', 0.5), [q[0], 0.05, q[1]], [0.2, 0.15, 0.2], null, g); }); break;
      case 'sc_baan': sky('#a8d8ff', '#f0f8ff'); ground(g, '#6cbf5a');
        var rg = mk(geo('ring', function () { return new T.RingGeometry(2.3, 3.7, 96); }), std('#c8553d', 0.9), [0, -0.15, 0], null, [-PI / 2, 0, 0], g); rg.receiveShadow = true;
        [2.3, 2.75, 3.2, 3.68].forEach(function (r) { mk(geo('rl' + r, function () { return new T.RingGeometry(r - 0.025, r + 0.025, 96); }), std('#ffffff'), [0, -0.14, 0], null, [-PI / 2, 0, 0], g); });
        [-1.2, 1.2].forEach(function (x) { mk(BOX(0.7, 0.06, 0.04), std('#ffffff'), [x, 0.6, -3], null, null, g); mk(BOX(0.04, 0.7, 0.04), std('#1b1b22'), [x - 0.33, 0.25, -3], null, null, g); mk(BOX(0.04, 0.7, 0.04), std('#1b1b22'), [x + 0.33, 0.25, -3], null, null, g); }); break;
      case 'sc_woestijn': sky('#ffd08a', '#fff1d6'); ground(g, '#e9b872'); mk(SPH(), glow('#fff0b0', 1.5), [5, 5, -15], 1.6, null, g);
        [[-5, -8, 4], [4, -9, 5], [0, -13, 6]].forEach(function (q) { mk(SPH(), std('#e3a95e', 0.95), [q[0], -0.4, q[1]], [q[2], 1.4, q[2] * 0.6], null, g); });
        [[2.5, -2.2], [-2.8, -2.8], [3.9, -0.5]].forEach(function (q) { var m = std('#4f9a3c', 0.7); mk(CAP(0.18, 0.9), m, [q[0], 0.55, q[1]], null, null, g); mk(CAP(0.1, 0.3), m, [q[0] + 0.28, 0.75, q[1]], null, null, g); mk(CAP(0.1, 0.25), m, [q[0] - 0.28, 0.6, q[1]], null, null, g); mk(CYL(0.06, 0.06, 0.2, 8), m, [q[0] + 0.18, 0.55, q[1]], null, [0, 0, PI / 2], g); }); break;
      case 'sc_stadion': sky('#2b1d4a', '#ff8a5c'); ground(g, '#4caf50');
        mk(geo('pitch', function () { return new T.RingGeometry(1.4, 1.46, 64); }), std('#ffffff'), [0, -0.15, 0], null, [-PI / 2, 0, 0], g);
        var stand = mk(CYL(7, 8, 3, 64, true, PI * 0.62, PI * 0.76), mat('stand', function () { return new T.MeshStandardMaterial({ map: crowdTex(), roughness: 0.9, side: T.DoubleSide }); }), [0, 1.3, 1], null, null, g); stand.castShadow = false;
        [-5, 5].forEach(function (x) { mk(CYL(0.08, 0.1, 5, 8), std('#9aa3ad'), [x, 2.3, -5], null, null, g); mk(BOX(0.9, 0.5, 0.15), glow('#ffffff', 2.4), [x, 4.9, -4.9], null, null, g); }); break;
      case 'sc_maan': scene.background = starsTex(false); ground(g, '#9aa0a6');
        [[1.8, -1.5, 0.5], [-2.2, -2.5, 0.7], [3.2, -3.5, 0.9], [-3.5, -0.8, 0.4]].forEach(function (q) { mk(TOR(q[2], q[2] * 0.15, null, 8), std('#82888f', 1), [q[0], -0.16, q[1]], [1, 1, 0.3], [PI / 2, 0, 0], g); mk(CYL(q[2], q[2], 0.02, 24), std('#7a8087', 1), [q[0], -0.16, q[1]], null, null, g); });
        mk(SPH(), new T.MeshStandardMaterial({ map: earthTex(), emissive: '#ffffff', emissiveMap: earthTex(), emissiveIntensity: 0.35, roughness: 0.7 }), [-4, 4.5, -11], 1.5, null, g);
        mk(CYL(0.02, 0.02, 1.4, 6), std('#cfd5dc'), [2.2, 0.55, -1.2], null, null, g); mk(BOX(0.55, 0.35, 0.01), mat('flag', function () { return new T.MeshStandardMaterial({ map: stripeTex(['#ae1c28', '#ffffff', '#21468b'], 3), roughness: 0.8, side: T.DoubleSide }); }), [2.5, 1.05, -1.2], null, [0, 0, PI / 2], g); break;
      case 'sc_ruimte': scene.background = starsTex(true);
        var pl = mk(SPH(), std('#e9935a', 0.8), [3.8, 3.2, -9], 1.7, null, g); mk(geo('pring', function () { return new T.RingGeometry(2.3, 3.4, 96); }), mat('pring', function () { return new T.MeshStandardMaterial({ color: '#f3d3a3', roughness: 0.8, transparent: true, opacity: 0.8, side: T.DoubleSide }); }), [3.8, 3.2, -9], null, [-1.2, 0.3, 0], g);
        var rocks = []; for (var i = 0; i < 8; i++) rocks.push(mk(geo('dod', function () { return new T.DodecahedronGeometry(1); }), std('#7d7a85', 0.95), [Math.cos(i * 2.1) * (2.2 + i * 0.2), 0.4 + (i % 4) * 0.7, -1.5 - (i % 3)], 0.1 + (i % 3) * 0.08, null, g));
        anims.push(function (t) { pl.rotation.y = t * 0.1; rocks.forEach(function (r, i) { r.rotation.set(t * 0.3 + i, t * 0.2, 0); r.position.y += Math.sin(t + i) * 0.0015; }); }); break;
      default: sky('#bfe3ff', '#f2f9ff'); ground(g, '#8fd07a');
        [[-2.5, -2.6, 1], [2.8, -3.2, 1.2], [-3.9, -1.0, 1.1], [3.7, -0.7, 0.9], [0.6, -4.6, 1.3]].forEach(function (q) { tree(g, q[0], q[1], q[2]); });
        [[-1.6, -1.2], [1.7, -1.4], [-0.9, -2.1], [2.2, -0.6]].forEach(function (q, i) { mk(SPH(), std(['#ff8fb8', '#ffd34d', '#ffffff', '#c58bf2'][i], 0.6), [q[0], -0.1, q[1]], 0.07, null, g); });
        [[-4, 5, -12], [3, 6, -14]].forEach(function (q) { [0, 0.8, 1.5].forEach(function (d, i) { mk(SPH(), std('#ffffff', 1), [q[0] + d, q[1] + (i === 1 ? 0.3 : 0), q[2]], 0.7 + (i === 1 ? 0.3 : 0), null, g); }); });
    }
    g.traverse(function (o) { if (o.isMesh) o.castShadow = false; });
    return g;
  }

  /* ---------- bewegingen ---------- */
  function ease(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
  function pose(ch, name, p) {
    var P = ch.P, e = Math.sin(p * PI), A = P.arms, L = P.legs;
    switch (name) {
      case 'em_spring': P.spin.position.y = 1.1 + Math.abs(Math.sin(p * PI * 2)) * 0.55; A.forEach(function (a) { a.rotation.z = a.userData.s * (0.35 + 1.6 * e); }); L.forEach(function (l, i) { l.rotation.x = Math.sin(p * PI * 4) * 0.3 * (i ? 1 : -1); }); break;
      case 'em_sprint': P.spin.rotation.x = 0.22 * e; L.forEach(function (l, i) { l.rotation.x = Math.sin(p * 40 + i * PI) * 0.9 * e; }); A.forEach(function (a, i) { a.rotation.x = -Math.sin(p * 40 + i * PI) * 1.0 * e; }); P.spin.position.y = 1.1 + Math.abs(Math.sin(p * 40)) * 0.08 * e; break;
      case 'em_dans': P.spin.rotation.z = Math.sin(p * PI * 8) * 0.18 * e; P.spin.position.y = 1.1 + Math.abs(Math.sin(p * PI * 8)) * 0.12 * e; A.forEach(function (a, i) { a.rotation.z = a.userData.s * (0.35 + (Math.sin(p * PI * 8 + i * PI) * 0.5 + 0.9) * 1.6 * e); }); P.head.rotation.z = Math.sin(p * PI * 8 + 1) * 0.2 * e; break;
      case 'em_salto': P.spin.position.y = 1.1 + Math.sin(p * PI) * 1.1; P.spin.rotation.x = -PI * 2 * ease(p); A.forEach(function (a) { a.rotation.z = a.userData.s * (0.35 + 2.2 * e); }); break;
      case 'em_pirouette': P.spin.rotation.y = PI * 2 * ease(p); A.forEach(function (a) { a.rotation.z = a.userData.s * (0.35 + 1.2 * e); }); P.spin.position.y = 1.1 + 0.08 * e; L[0].rotation.x = -0.9 * e; break;
      case 'em_moonwalk': P.spin.position.z = -Math.sin(p * PI) * 0.7; L.forEach(function (l, i) { l.rotation.x = Math.sin(p * PI * 8 + i * PI) * 0.45 * e; }); A.forEach(function (a, i) { a.rotation.x = Math.sin(p * PI * 8 + i * PI) * 0.4 * e; }); P.spin.rotation.x = -0.1 * e; break;
      case 'em_winst': P.spin.position.y = 1.1 + Math.abs(Math.sin(p * PI * 3)) * 0.35 * e; A.forEach(function (a) { a.rotation.z = a.userData.s * (0.35 + 2.5 * Math.min(1, e * 1.5)); }); P.head.rotation.x = -0.25 * e; break;
      default: A[0].rotation.z = A[0].userData.s * (0.35 + 2.4 * Math.min(1, e * 1.6)) + Math.sin(p * 30) * 0.3 * e; P.head.rotation.z = 0.15 * e;
    }
  }
  function idle(ch, t) {
    var P = ch.P;
    P.spin.position.set(0, 1.1 + Math.sin(t * 2) * 0.015, 0); P.spin.rotation.set(0, 0, 0);
    P.head.rotation.set(Math.sin(t * 0.9) * 0.04, 0, Math.sin(t * 0.7) * 0.06);
    P.arms.forEach(function (a, i) { a.rotation.set(Math.sin(t * 1.5 + i * PI) * 0.08, 0, a.userData.s * 0.35); });
    P.legs.forEach(function (l) { l.rotation.set(0, 0, 0); });
    P.tail.rotation.set(0, Math.sin(t * (ch.dog ? 9 : 3)) * (ch.dog ? 0.45 : 0.25), 0);
    P.ears.forEach(function (e) { e.rotation.z = e.userData.r + Math.sin(t * (ch.dog ? 2.4 : 1.2) + e.userData.s) * (ch.dog ? 0.07 : 0.04) + (Math.sin(t * 0.37) > 0.97 ? e.userData.s * 0.2 : 0); });
    var bl = (t % 3.7) < 0.12; P.eyes.scale.y = bl ? 0.12 : 1;
    if (P.tongue) P.tongue.scale.y = 0.022 * (1 + Math.sin(t * 7) * 0.15);
  }

  /* ---------- tekenen ---------- */
  function setup(r) {
    r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    var pm = new T.PMREMGenerator(r); r.__nrEnv = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; pm.dispose();
  }
  function makeScene(r, cfg, level, opt) {
    var scene = new T.Scene(), anims = []; scene.environment = r.__nrEnv; scene.environmentIntensity = 0.6;
    scene.add(new T.HemisphereLight('#ffffff', '#b9a68a', 0.75));
    var d = new T.DirectionalLight('#fff6ea', 2.0); d.position.set(3, 6, 4); d.castShadow = true; d.shadow.mapSize.set(opt.big ? 1024 : 512, opt.big ? 1024 : 512); d.shadow.radius = 4; d.shadow.bias = -0.0005;
    var sc = d.shadow.camera; sc.left = sc.bottom = -3; sc.right = sc.top = 3.5; sc.near = 1; sc.far = 15; scene.add(d);
    var f = new T.DirectionalLight('#cfe3ff', 0.7); f.position.set(-4, 3, -3); scene.add(f);
    var eq = (cfg && cfg.eq) || {};
    if (opt.scene) buildScene(eq.scene || '', scene, anims);
    var ch = build(cfg, level, opt); scene.add(ch.root);
    anims.forEach(function (a) { ch.anims.push(a); });
    var cam = new T.PerspectiveCamera(30, 1, 0.1, 80); cam.position.set(0, 1.8, 6.7); cam.lookAt(0, 1.32, 0);
    return { scene: scene, ch: ch, cam: cam };
  }
  function renderThumb(job) {
    if (!thumbR) { thumbR = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); setup(thumbR); }
    var px = Math.round(job.px * Math.min(2, window.devicePixelRatio || 1));
    thumbR.setSize(px, px, false);
    var o = job.opt || {}, S = makeScene(thumbR, job.cfg, job.level, o), ch = S.ch, t = 1.3;
    idle(ch, t); ch.anims.forEach(function (a) { a(t, 0); });
    if (o.pose) pose(ch, o.pose, o.pose === 'em_salto' ? 0.25 : 0.42);
    ch.root.rotation.y = o.view === 'back' ? PI * 0.93 : o.view === 'side' ? -0.9 : -0.35;
    var cl = { head: [2.0, 4.0, 1.78], chest: [1.45, 4.0, 1.15], feet: [0.75, 3.0, 0.28] }[o.close];
    if (cl) { S.cam.position.set(0, cl[0], cl[1]); S.cam.lookAt(0, cl[2], 0); }
    thumbR.setClearColor(0x000000, 0); thumbR.render(S.scene, S.cam);
    return thumbR.domElement.toDataURL('image/png');
  }
  function pump() {
    if (pumping) return; pumping = true;
    (function step() {
      var n = 0;
      while (queue.length && n < 3) {
        var k = queue.shift(), job = reg[k];
        if (job && !cache[k]) { try { cache[k] = renderThumb(job); } catch (e) { console.error('3d', e); cache[k] = BLANK; } }
        document.querySelectorAll('img.mq3[data-k="' + k + '"]').forEach(function (im) { im.src = cache[k]; im.classList.add('on'); });
        n++;
      }
      if (queue.length) requestAnimationFrame(step); else pumping = false;
    })();
  }

  /* ---------- het live podium ---------- */
  function mountLive(el) {
    var k = el.getAttribute('data-k'), job = reg[k]; if (!job) return;
    if (!live.r) {
      live.r = new T.WebGLRenderer({ antialias: true, alpha: false }); setup(live.r);
      var cv = live.r.domElement; cv.className = 'mc-cv'; cv.style.touchAction = 'pan-y';
      cv.addEventListener('pointerdown', function (e) { live.drag = { x: e.clientX, y: e.clientY, yaw: live.yaw, moved: false }; });
      cv.addEventListener('pointermove', function (e) { var d = live.drag; if (!d) return; var dx = e.clientX - d.x; if (Math.abs(dx) > 5) d.moved = true; if (d.moved) { live.yaw = d.yaw + dx * 0.012; live.last = live.t; } });
      function up() { var d = live.drag; live.drag = null; if (d && !d.moved) NR3D.play(); }
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', function () { live.drag = null; });
      cv.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); NR3D.play(); } if (e.key === 'ArrowLeft') live.yaw -= 0.3; if (e.key === 'ArrowRight') live.yaw += 0.3; });
      cv.tabIndex = 0; cv.setAttribute('role', 'img');
    }
    var cv2 = live.r.domElement; cv2.setAttribute('aria-label', el.getAttribute('data-label') || 'Mascotte');
    if (cv2.parentNode !== el) el.appendChild(cv2);
    var w = el.clientWidth || 300, h = el.clientHeight || 300;
    live.r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); live.r.setSize(w, h, false); cv2.style.width = '100%'; cv2.style.height = '100%';
    if (live.key !== k) {
      var S = makeScene(live.r, job.cfg, job.level, { scene: true, big: true }); live.scene = S.scene; live.ch = S.ch; live.cam = S.cam; live.key = k;
      if (job.play) { live.play = { name: job.play, t0: null }; }
    }
    live.cam.aspect = w / h; live.cam.updateProjectionMatrix();
    if (!live.raf) loop();
  }
  function loop() {
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now() / 1000 - live.t;
    function f() {
      var cv = live.r && live.r.domElement;
      if (!cv || !cv.isConnected) { live.raf = 0; return; }
      live.raf = requestAnimationFrame(f);
      if (document.visibilityState !== 'visible') return;
      var t = reduce ? 1.3 : performance.now() / 1000 - t0; live.t = t;
      var ch = live.ch; idle(ch, t);
      if (live.play) { if (live.play.t0 == null) live.play.t0 = t; var p = (t - live.play.t0) / 1.8; if (p >= 1) live.play = null; else pose(ch, live.play.name, reduce ? 0.5 : p); }
      ch.anims.forEach(function (a) { a(t); });
      var free = !live.drag && t - live.last > 4;
      if (free && !reduce) live.yaw += ((-0.35 + Math.sin(t * 0.35) * 0.35) - live.yaw) * 0.02;
      ch.root.rotation.y = live.yaw;
      live.r.render(live.scene, live.cam);
    }
    f();
  }

  function keyOf(cfg, level, px, opt) { return 'm' + hx(JSON.stringify([sp(cfg), cfg.col || '', cfg.eq || {}, bucket(level), px, opt || {}])); }
  var NR3D = {
    supported: supported,
    thumb: function (cfg, level, px, opt) {
      cfg = cfg || {}; var s0 = sp(cfg);
      if (!supported()) return '<span class="mq-fb" style="font-size:' + Math.round(px * 0.6) + 'px;width:' + px + 'px;height:' + px + 'px" aria-hidden="true">' + N.SPECIES[s0].emo + '</span>';
      var k = keyOf(cfg, level, px, opt); reg[k] = { cfg: JSON.parse(JSON.stringify(cfg)), level: level, px: px, opt: opt || {} };
      return '<img class="mq3' + (cache[k] ? ' on' : '') + '" data-k="' + k + '" src="' + (cache[k] || BLANK) + '" width="' + px + '" height="' + px + '" alt="" aria-hidden="true">';
    },
    stage: function (cfg, level, label) {
      cfg = cfg || {};
      if (!supported()) return '<div class="mc-stage mc-stage-fb"><span style="font-size:110px" aria-hidden="true">' + N.SPECIES[sp(cfg)].emo + '</span></div>';
      var k = 'L' + keyOf(cfg, level, 0, { live: 1 }); reg[k] = { cfg: JSON.parse(JSON.stringify(cfg)), level: level };
      return '<div class="mc-stage" data-k="' + k + '" data-label="' + String(label || 'Mascotte').replace(/"/g, '') + '. Sleep om te draaien, tik voor een beweging."></div>';
    },
    hydrate: function () {
      if (!supported()) return;
      var ims = document.querySelectorAll('img.mq3:not(.on)'), st = document.querySelector('.mc-stage[data-k]');
      if (!ims.length && !st) return;
      load().then(function () {
        if (st && st.isConnected) { try { mountLive(st); } catch (e) { console.error('3d', e); } }
        document.querySelectorAll('img.mq3:not(.on)').forEach(function (im) { var k = im.getAttribute('data-k'); if (cache[k]) { im.src = cache[k]; im.classList.add('on'); } else if (queue.indexOf(k) < 0) queue.push(k); });
        if (queue.length) pump();
      }).catch(function () { /* geen 3D */ });
    },
    play: function (name) { if (!live.ch) return; var eq = live.ch.eq || {}; live.play = { name: name || eq.emote || 'wave', t0: null }; }
  };
  window.NR3D = NR3D;
})();

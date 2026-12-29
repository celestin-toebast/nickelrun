/* NickelRun — kleine SVG-grafieken (staaf en lijn) met tooltip en tabelweergave */
(function (root) {
  'use strict';
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* op een telefoon even breed als het scherm tekenen, anders krimpt de tekst mee tot onleesbaar */
  function breedte() { return Math.max(280, Math.min(640, (root.innerWidth || 640) - 66)); }
  var M = { l: 38, r: 12, t: 16, b: 28 };

  function niceMax(max) {
    if (max <= 0) return 1;
    var exp = Math.pow(10, Math.floor(Math.log10(max))), f = max / exp;
    var nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nf * exp;
  }
  function ticks(max, n) { var out = []; for (var i = 0; i <= n; i++) out.push(max * i / n); return out; }
  function fmt(v) { return (Math.round(v * 10) / 10).toString().replace('.', ','); }

  function topRounded(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h));
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }

  // data: [{label, value, planned?, tip}]
  function bar(data, o) {
    o = o || {}; var W = breedte(), H = o.height || 230, n = data.length;
    var maxV = 0; data.forEach(function (d) { maxV = Math.max(maxV, d.value || 0, d.planned || 0); });
    var top = niceMax(maxV * 1.05), pw = W - M.l - M.r, ph = H - M.t - M.b, slot = pw / Math.max(1, n);
    var bw = Math.min(24, slot * 0.62), y = function (v) { return M.t + ph - (v / top) * ph; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.label || 'Staafgrafiek') + '">';
    ticks(top, 4).forEach(function (t) {
      s += '<line x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="var(--line)" stroke-width="1"/>';
      s += '<text x="' + (M.l - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + fmt(t) + '</text>';
    });
    data.forEach(function (d, i) {
      var cx = M.l + slot * (i + 0.5), x = cx - bw / 2, v = d.value || 0, h = Math.max(0, (v / top) * ph);
      if (h > 0.5) s += '<path d="' + topRounded(x, y(v), bw, h, 4) + '" fill="var(--series-1)"/>';
      if (d.planned) s += '<line x1="' + (cx - bw / 2 - 3) + '" x2="' + (cx + bw / 2 + 3) + '" y1="' + y(d.planned) + '" y2="' + y(d.planned) + '" stroke="var(--text)" stroke-width="2" stroke-linecap="round"/>';
      if (((n - 1 - i) % (n > 10 ? 2 : 1)) === 0) s += '<text x="' + cx + '" y="' + (H - 9) + '" text-anchor="middle">' + esc(d.label) + '</text>';
      if (i === n - 1 && v > 0) s += '<text x="' + cx + '" y="' + (y(v) - 5) + '" text-anchor="middle" style="fill:var(--text);font-weight:700">' + fmt(v) + '</text>';
      s += '<rect class="hit" x="' + (cx - slot / 2) + '" y="' + M.t + '" width="' + slot + '" height="' + ph + '" data-tip="' + esc(d.tip || d.label + ': ' + fmt(v)) + '"/>';
    });
    return s + '</svg>';
  }

  // data: [{label, value|null, tip}]
  function line(data, o) {
    o = o || {}; var W = breedte(), H = o.height || 200, n = data.length;
    var vals = data.map(function (d) { return d.value; }).filter(function (v) { return v !== null && v !== undefined; });
    if (!vals.length) return '<p class="muted small">Nog geen data voor deze grafiek.</p>';
    var lo = Math.floor(Math.min.apply(null, vals) - 1), hi = Math.ceil(Math.max.apply(null, vals) + 1);
    if (hi - lo < 4) { hi = lo + 4; }
    var pw = W - M.l - M.r, ph = H - M.t - M.b, slot = pw / Math.max(1, n);
    var x = function (i) { return M.l + slot * (i + 0.5); }, y = function (v) { return M.t + ph - ((v - lo) / (hi - lo)) * ph; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.label || 'Lijngrafiek') + '">';
    ticks(hi - lo, 4).forEach(function (t) {
      var v = lo + t;
      s += '<line x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--line)" stroke-width="1"/>';
      s += '<text x="' + (M.l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + fmt(v) + '</text>';
    });
    var path = '', pen = false;
    data.forEach(function (d, i) {
      if (d.value === null || d.value === undefined) { pen = false; return; }
      path += (pen ? 'L' : 'M') + x(i) + ',' + y(d.value); pen = true;
    });
    s += '<path d="' + path + '" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    var lastI = -1;
    data.forEach(function (d, i) {
      if (d.value !== null && d.value !== undefined) {
        lastI = i;
        s += '<circle cx="' + x(i) + '" cy="' + y(d.value) + '" r="4" fill="var(--series-1)" stroke="var(--surface)" stroke-width="2"/>';
      }
      if (((n - 1 - i) % (n > 10 ? 3 : 1)) === 0) s += '<text x="' + x(i) + '" y="' + (H - 9) + '" text-anchor="middle">' + esc(d.label) + '</text>';
    });
    if (lastI >= 0) s += '<text x="' + x(lastI) + '" y="' + (y(data[lastI].value) - 10) + '" text-anchor="middle" style="fill:var(--text);font-weight:700">' + fmt(data[lastI].value) + '</text>';
    data.forEach(function (d, i) {
      s += '<rect class="hit" x="' + (x(i) - slot / 2) + '" y="' + M.t + '" width="' + slot + '" height="' + ph + '" data-tip="' + esc(d.tip || d.label) + '"/>';
    });
    return s + '</svg>';
  }

  function table(head, rows) {
    return '<details class="tbl"><summary>Toon als tabel</summary><div class="tw"><table><thead><tr>' + head.map(function (h, i) { return '<th' + (i ? ' class="n"' : '') + '>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (i ? ' class="n"' : '') + '>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div></details>';
  }

  // tooltip: één keer per container koppelen (events blijven werken na herrenderen van de SVG)
  function attachTip(box) {
    if (box._tip) return; box._tip = true;
    var tip = document.createElement('div'); tip.className = 'tip'; box.appendChild(tip);
    function show(e) {
      var t = e.target.closest ? e.target.closest('.hit') : null;
      if (!t) { tip.style.display = 'none'; return; }
      var r = box.getBoundingClientRect(); tip.textContent = t.getAttribute('data-tip'); tip.style.display = 'block';
      var left = e.clientX - r.left + 12; if (left + tip.offsetWidth > r.width) left = e.clientX - r.left - tip.offsetWidth - 12;
      tip.style.left = Math.max(0, left) + 'px'; tip.style.top = Math.max(0, e.clientY - r.top - 34) + 'px';
    }
    box.addEventListener('pointermove', show); box.addEventListener('pointerdown', show);
    box.addEventListener('pointerleave', function () { tip.style.display = 'none'; });
  }

  root.LCCharts = { bar: bar, line: line, table: table, attachTip: attachTip, esc: esc };
})(window);

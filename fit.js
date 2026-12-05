/* StokvisRunning — bestandslezers: FIT, TCX, GPX en Garmin Connect CSV.
   Alles geeft "activiteiten" terug in één vorm (zie buildActivity). */
(function (root) {
  'use strict';
  var FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in unix-seconden
  var BEST_DISTANCES = [1000, 3000, 5000, 10000, 21097, 42195];

  /* ---------- gemeenschappelijke verwerking van meetpunten ---------- */
  function haversine(a, b) {
    var R = 6371000, p = Math.PI / 180;
    var dLat = (b.lat - a.lat) * p, dLon = (b.lon - a.lon) * p;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  // samples: [{ts (s), d (m, optioneel), lat, lon, hr, alt}], meta: {sport, sub, start, timer, elapsed, dist, avgHr, maxHr, asc, name}
  function buildActivity(samples, meta) {
    meta = meta || {};
    samples = (samples || []).filter(function (s) { return s && isFinite(s.ts); }).sort(function (a, b) { return a.ts - b.ts; });
    var i, n = samples.length;
    // afstand afleiden als die ontbreekt
    var haveD = n > 1 && samples.some(function (s) { return isFinite(s.d); });
    if (!haveD && n > 1) {
      var acc = 0, prev = null;
      for (i = 0; i < n; i++) {
        var s = samples[i];
        if (isFinite(s.lat) && isFinite(s.lon)) {
          if (prev) acc += haversine(prev, s);
          prev = s;
        }
        s.d = acc;
      }
      haveD = acc > 0;
    }
    // cumulatieve "bewegende" tijd (pauzes eruit) en afstand
    var tm = [], dd = [], hrSum = 0, hrN = 0, hrMax = 0, asc = 0, lastAlt = null;
    var movT = 0, lastD = 0, lastTs = null;
    for (i = 0; i < n; i++) {
      var p = samples[i];
      var d = isFinite(p.d) ? Math.max(p.d, lastD) : lastD;
      if (lastTs !== null) {
        var dt = p.ts - lastTs, ddv = d - lastD;
        if (dt > 0 && !(dt > 8 && ddv / dt < 0.5)) movT += dt;
      }
      tm.push(movT); dd.push(d);
      lastD = d; lastTs = p.ts;
      if (isFinite(p.hr) && p.hr > 30 && p.hr < 230) { hrSum += p.hr; hrN++; if (p.hr > hrMax) hrMax = p.hr; }
      if (isFinite(p.alt)) {
        if (lastAlt !== null && p.alt - lastAlt > 0.5 && p.alt - lastAlt < 20) asc += p.alt - lastAlt;
        if (lastAlt === null || Math.abs(p.alt - lastAlt) > 0.5) lastAlt = p.alt;
      }
    }
    var dist = isFinite(meta.dist) && meta.dist > 0 ? meta.dist : (n ? dd[n - 1] : 0);
    var timer = isFinite(meta.timer) && meta.timer > 0 ? meta.timer : (n ? movT : 0);
    var elapsed = isFinite(meta.elapsed) && meta.elapsed > 0 ? meta.elapsed : (n > 1 ? samples[n - 1].ts - samples[0].ts : timer);
    var start = isFinite(meta.start) ? meta.start : (n ? samples[0].ts : NaN);
    var act = {
      id: 'a' + Math.round(start),
      start: Math.round(start),
      sport: meta.sport || 'run',
      sub: meta.sub || '',
      name: meta.name || '',
      dist: Math.round(dist),
      dur: Math.round(timer),
      elapsed: Math.round(elapsed),
      avgHr: isFinite(meta.avgHr) && meta.avgHr > 0 ? Math.round(meta.avgHr) : (hrN ? Math.round(hrSum / hrN) : 0),
      maxHr: isFinite(meta.maxHr) && meta.maxHr > 0 ? Math.round(meta.maxHr) : hrMax,
      asc: isFinite(meta.asc) ? Math.round(meta.asc) : Math.round(asc),
      bests: {}, splits: [], src: meta.src || 'fit'
    };
    if (act.sport === 'run' && n > 20 && haveD) {
      act.bests = bestEfforts(tm, dd);
      act.splits = kmSplits(tm, dd);
    }
    return act;
  }

  // snelste tijd over elke vaste afstand (twee-wijzers-methode, met interpolatie)
  function bestEfforts(tm, dd) {
    var out = {}, n = tm.length;
    function timeAtDist(d, from) { // interpolatie
      var k = from;
      while (k < n - 1 && dd[k] < d) k++;
      if (k === 0) return tm[0];
      var d0 = dd[k - 1], d1 = dd[k];
      if (d1 === d0) return tm[k];
      return tm[k - 1] + (tm[k] - tm[k - 1]) * (d - d0) / (d1 - d0);
    }
    BEST_DISTANCES.forEach(function (D) {
      if (!n || dd[n - 1] < D) return;
      var best = Infinity, k = 0;
      for (var i = 0; i < n; i++) {
        var target = dd[i] + D;
        if (target > dd[n - 1]) break;
        // verschuif k tot dd[k] >= target
        if (k < i) k = i;
        while (k < n - 1 && dd[k] < target) k++;
        var t1;
        if (dd[k] === dd[k - 1 < 0 ? 0 : k - 1]) t1 = tm[k];
        else t1 = tm[k - 1] + (tm[k] - tm[k - 1]) * (target - dd[k - 1]) / (dd[k] - dd[k - 1]);
        var t = t1 - tm[i];
        if (t > 0 && t < best) best = t;
      }
      if (isFinite(best)) out[D] = Math.round(best);
    });
    return out;
  }

  function kmSplits(tm, dd) {
    var res = [], n = tm.length, km = 1, prevT = 0, k = 1;
    for (; k < n && res.length < 100; k++) {
      while (dd[k] >= km * 1000 && res.length < 100) {
        var f = (km * 1000 - dd[k - 1]) / ((dd[k] - dd[k - 1]) || 1);
        var t = tm[k - 1] + (tm[k] - tm[k - 1]) * f;
        res.push(Math.round(t - prevT)); prevT = t; km++;
      }
    }
    return res;
  }

  /* ---------- FIT ---------- */
  var BASE = { // basistype -> [bytes, lezer, ongeldige waarde]
    0: [1, 'u8', 0xFF], 1: [1, 's8', 0x7F], 2: [1, 'u8', 0xFF], 3: [2, 's16', 0x7FFF], 4: [2, 'u16', 0xFFFF],
    5: [4, 's32', 0x7FFFFFFF], 6: [4, 'u32', 0xFFFFFFFF], 7: [1, 'str', 0], 8: [4, 'f32', null], 9: [8, 'f64', null],
    10: [1, 'u8', 0], 11: [2, 'u16', 0], 12: [4, 'u32', 0], 13: [1, 'u8', 0xFF], 14: [8, 's64', null], 15: [8, 'u64', null], 16: [8, 'u64', 0]
  };

  function parseFit(buf) {
    var dv = new DataView(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
    var len = dv.byteLength;
    if (len < 14) throw new Error('Bestand te klein voor FIT');
    var hs = dv.getUint8(0);
    var sig = String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11));
    if (sig !== '.FIT') throw new Error('Geen geldig FIT-bestand');
    var dataSize = dv.getUint32(4, true);
    var end = Math.min(len, hs + dataSize);
    var pos = hs, defs = {}, lastTs = 0;
    var records = [], sessions = [], laps = [], fileType = null;

    function readVal(off, size, bt, little) {
      var info = BASE[bt & 0x1F] || BASE[13];
      var bytes = info[0];
      if (bt === 7 || (bt & 0x1F) === 7) { // string
        var s = '';
        for (var q = 0; q < size; q++) { var c = dv.getUint8(off + q); if (!c) break; s += String.fromCharCode(c); }
        return s;
      }
      if (size < bytes) return undefined;
      var v;
      switch (info[1]) {
        case 'u8': v = dv.getUint8(off); break;
        case 's8': v = dv.getInt8(off); break;
        case 'u16': v = dv.getUint16(off, little); break;
        case 's16': v = dv.getInt16(off, little); break;
        case 'u32': v = dv.getUint32(off, little); break;
        case 's32': v = dv.getInt32(off, little); break;
        case 'f32': v = dv.getFloat32(off, little); return isFinite(v) ? v : undefined;
        case 'f64': v = dv.getFloat64(off, little); return isFinite(v) ? v : undefined;
        default: return undefined; // 64-bit niet nodig
      }
      if (info[2] !== null && v === info[2] && bt !== 0 && bt !== 2) return undefined;
      if ((bt & 0x1F) === 2 && v === 0xFF) return undefined;
      if ((bt & 0x1F) === 0 && v === 0xFF) return undefined;
      return v;
    }

    while (pos < end) {
      var h = dv.getUint8(pos++);
      var local, isDef = false, compressed = false, timeOff = 0;
      if (h & 0x80) { compressed = true; local = (h >> 5) & 3; timeOff = h & 0x1F; }
      else { isDef = !!(h & 0x40); local = h & 0x0F; }
      if (isDef) {
        var hasDev = !!(h & 0x20);
        pos++; // reserved
        var arch = dv.getUint8(pos++); var little = arch === 0;
        var gmn = dv.getUint16(pos, little); pos += 2;
        var nf = dv.getUint8(pos++), fields = [], total = 0;
        for (var f = 0; f < nf; f++) {
          var fnum = dv.getUint8(pos), fsize = dv.getUint8(pos + 1), fbt = dv.getUint8(pos + 2); pos += 3;
          fields.push({ num: fnum, size: fsize, bt: fbt, off: total }); total += fsize;
        }
        var devSize = 0;
        if (hasDev) {
          var nd = dv.getUint8(pos++);
          for (var g = 0; g < nd; g++) { devSize += dv.getUint8(pos + 1); pos += 3; }
        }
        defs[local] = { gmn: gmn, little: little, fields: fields, size: total + devSize };
      } else {
        var def = defs[local];
        if (!def) throw new Error('FIT-data zonder definitie');
        var msg = {};
        for (var k = 0; k < def.fields.length; k++) {
          var fd = def.fields[k];
          msg[fd.num] = readVal(pos + fd.off, fd.size, fd.bt, def.little);
        }
        pos += def.size;
        if (compressed) {
          var base = lastTs;
          var ts = (base & ~0x1F) + timeOff; if (ts < base) ts += 0x20;
          msg[253] = ts;
        }
        if (isFinite(msg[253])) lastTs = msg[253];
        if (def.gmn === 20) records.push(msg);
        else if (def.gmn === 18) sessions.push(msg);
        else if (def.gmn === 19) laps.push(msg);
        else if (def.gmn === 0) fileType = msg[0];
      }
    }
    if (fileType !== null && fileType !== undefined && fileType !== 4) throw new Error('Dit FIT-bestand is geen activiteit');

    var samples = records.map(function (r) {
      var sp = r[73] !== undefined ? r[73] : r[6];
      var alt = r[78] !== undefined ? r[78] / 5 - 500 : (r[2] !== undefined ? r[2] / 5 - 500 : undefined);
      return {
        ts: isFinite(r[253]) ? r[253] + FIT_EPOCH : NaN,
        d: r[5] !== undefined ? r[5] / 100 : undefined,
        lat: r[0] !== undefined ? r[0] * (180 / 2147483648) : undefined,
        lon: r[1] !== undefined ? r[1] * (180 / 2147483648) : undefined,
        hr: r[3], alt: alt, sp: sp
      };
    });

    var out = [];
    var sportName = function (s, sub) {
      if (s === 1) return { sport: 'run', sub: sub === 1 ? 'treadmill' : sub === 3 ? 'trail' : '' };
      if (s === 11 || s === 17) return { sport: 'walk', sub: '' };
      if (s === 2) return { sport: 'bike', sub: '' };
      return { sport: 'other', sub: '' };
    };
    if (sessions.length) {
      sessions.forEach(function (s) {
        var st = isFinite(s[2]) ? s[2] + FIT_EPOCH : NaN;
        var el = isFinite(s[7]) ? s[7] / 1000 : NaN;
        var sp = sportName(s[5], s[6]);
        var sub = samples.filter(function (x) { return isFinite(x.ts) && (isNaN(st) || (x.ts >= st - 1 && x.ts <= st + (el || 1e9) + 5)); });
        out.push(buildActivity(sub, {
          sport: sp.sport, sub: sp.sub, start: st,
          timer: isFinite(s[8]) ? s[8] / 1000 : NaN, elapsed: el,
          dist: isFinite(s[9]) ? s[9] / 100 : NaN,
          avgHr: s[16], maxHr: s[17], asc: s[22], src: 'fit'
        }));
      });
    } else if (samples.length) {
      out.push(buildActivity(samples, { sport: 'run', src: 'fit' }));
    }
    return out.filter(function (a) { return a.dist > 0 && a.dur > 0 && isFinite(a.start); });
  }

  /* ---------- TCX / GPX (zonder DOM, zodat het ook in Node test) ---------- */
  function tag(s, name) {
    var m = new RegExp('<' + name + '(?:\\s[^>]*)?>([^<]*)</' + name + '>', 'i').exec(s);
    return m ? m[1].trim() : undefined;
  }
  function parseTime(str) { var t = Date.parse(str); return isFinite(t) ? t / 1000 : NaN; }
  function sportFromText(t) {
    t = (t || '').toLowerCase();
    if (/run|hardloop|running/.test(t)) return 'run';
    if (/walk|wandel|hik/.test(t)) return 'walk';
    if (/bik|cycl|fiets/.test(t)) return 'bike';
    return t ? 'other' : 'run';
  }

  function parseTcx(text) {
    var out = [], re = /<Activity\s+Sport="([^"]*)"[^>]*>([\s\S]*?)<\/Activity>/gi, m;
    while ((m = re.exec(text))) {
      var samples = [], tp = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/gi, t;
      while ((t = tp.exec(m[2]))) {
        var b = t[1];
        var hrBlock = /<HeartRateBpm[^>]*>([\s\S]*?)<\/HeartRateBpm>/i.exec(b);
        var pos = /<Position>([\s\S]*?)<\/Position>/i.exec(b);
        samples.push({
          ts: parseTime(tag(b, 'Time')),
          d: parseFloat(tag(b, 'DistanceMeters')),
          hr: hrBlock ? parseFloat(tag(hrBlock[1], 'Value')) : undefined,
          alt: parseFloat(tag(b, 'AltitudeMeters')),
          lat: pos ? parseFloat(tag(pos[1], 'LatitudeDegrees')) : undefined,
          lon: pos ? parseFloat(tag(pos[1], 'LongitudeDegrees')) : undefined
        });
      }
      var startLap = /<Lap\s+StartTime="([^"]*)"/i.exec(m[2]);
      var sport = sportFromText(m[1]);
      if (samples.length > 1) {
        out.push(buildActivity(samples, { sport: sport, src: 'tcx', start: startLap ? parseTime(startLap[1]) : undefined }));
      }
    }
    return out.filter(function (a) { return a.dist > 0 && a.dur > 0 && isFinite(a.start); });
  }

  function parseGpx(text) {
    var samples = [], re = /<trkpt\s+([^>]*)>([\s\S]*?)<\/trkpt>/gi, m;
    while ((m = re.exec(text))) {
      var lat = /lat="([^"]+)"/.exec(m[1]), lon = /lon="([^"]+)"/.exec(m[1]);
      var hr = /<(?:\w+:)?hr>([^<]+)<\/(?:\w+:)?hr>/i.exec(m[2]);
      samples.push({
        ts: parseTime(tag(m[2], 'time')), lat: lat ? parseFloat(lat[1]) : undefined, lon: lon ? parseFloat(lon[1]) : undefined,
        alt: parseFloat(tag(m[2], 'ele')), hr: hr ? parseFloat(hr[1]) : undefined
      });
    }
    var type = tag(text, 'type') || (/<trk>[\s\S]*?<type>([^<]*)/i.exec(text) || [])[1];
    if (samples.length < 2) return [];
    var a = buildActivity(samples, { sport: sportFromText(type), src: 'gpx', name: tag(text, 'name') || '' });
    return a.dist > 0 && a.dur > 0 && isFinite(a.start) ? [a] : [];
  }

  /* ---------- Garmin Connect CSV ---------- */
  function splitCsv(text) {
    text = text.replace(/^﻿/, '');
    var first = text.split(/\r?\n/, 1)[0];
    var delim = (first.split(';').length > first.split(',').length) ? ';' : ',';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || (r[0] || '').trim(); });
  }
  function num(s) {
    if (s === undefined || s === null) return NaN;
    s = String(s).trim();
    if (!s || s === '--') return NaN;
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
    return parseFloat(s);
  }
  function hms(s) {
    s = String(s || '').trim();
    if (!s || s === '--') return NaN;
    var p = s.split(':').map(function (x) { return parseFloat(x.replace(',', '.')); });
    if (p.some(isNaN)) return NaN;
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    if (p.length === 2) return p[0] * 60 + p[1];
    return p[0];
  }

  function parseCsv(text) {
    var rows = splitCsv(text);
    if (rows.length < 2) return [];
    var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    function col(re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; }
    var cType = col(/^(activity ?type|activiteit ?type|type activiteit|activiteittype)$/);
    var cDate = col(/^(date|datum)$/);
    var cTitle = col(/^(title|titel)$/);
    var cDist = col(/^(distance|afstand)$/);
    var cTime = col(/^(time|tijd|moving time|bewegingstijd)$/);
    var cAvgHr = col(/^(avg hr|gem\.? ?(hs|hf|hartslag)|average heart rate|gemiddelde hartslag)/);
    var cMaxHr = col(/^(max hr|max\.? ?(hs|hf|hartslag)|maximale hartslag)/);
    var cAsc = col(/^(total ascent|totale stijging|stijging)/);
    if (cDate < 0 || cDist < 0 || cTime < 0) throw new Error('Dit CSV-bestand lijkt niet op een Garmin Connect-export (kolommen Datum, Afstand en Tijd ontbreken)');
    var out = [];
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var type = cType >= 0 ? (row[cType] || '') : 'Running';
      var lower = type.toLowerCase();
      var sport = /walk|wandel|hik/.test(lower) ? 'walk' : /run|hardloop|loop|jog|lopen/.test(lower) ? 'run' : /cycl|bik|fiets/.test(lower) ? 'bike' : 'other';
      var dm = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec((row[cDate] || '').trim());
      var dm2 = !dm && /^(\d{2})[-\/](\d{2})[-\/](\d{4})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec((row[cDate] || '').trim());
      var d;
      if (dm) d = new Date(+dm[1], +dm[2] - 1, +dm[3], +dm[4], +dm[5], +(dm[6] || 0));
      else if (dm2) d = new Date(+dm2[3], +dm2[2] - 1, +dm2[1], +dm2[4], +dm2[5], +(dm2[6] || 0));
      else continue;
      var distKm = num(row[cDist]);
      var dur = hms(row[cTime]);
      if (!(distKm > 0) || !(dur > 0)) continue;
      out.push({
        id: 'a' + Math.round(d.getTime() / 1000), start: Math.round(d.getTime() / 1000), sport: sport,
        sub: /loopband|treadmill/.test(lower) ? 'treadmill' : /trail/.test(lower) ? 'trail' : '',
        name: cTitle >= 0 ? (row[cTitle] || '') : '', dist: Math.round(distKm * 1000), dur: Math.round(dur), elapsed: Math.round(dur),
        avgHr: cAvgHr >= 0 && num(row[cAvgHr]) > 0 ? Math.round(num(row[cAvgHr])) : 0,
        maxHr: cMaxHr >= 0 && num(row[cMaxHr]) > 0 ? Math.round(num(row[cMaxHr])) : 0,
        asc: cAsc >= 0 && num(row[cAsc]) > 0 ? Math.round(num(row[cAsc])) : 0,
        bests: {}, splits: [], src: 'csv'
      });
    }
    return out;
  }

  var api = {
    parseFit: parseFit, parseTcx: parseTcx, parseGpx: parseGpx, parseCsv: parseCsv,
    buildActivity: buildActivity, bestEfforts: bestEfforts, FIT_EPOCH: FIT_EPOCH
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LCFit = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* Inti pemrosesan: baca data -> agregasi per obat -> Min-Max -> K-Means / K-Medoids -> DBI.
   Murni JavaScript tanpa dependensi, sehingga bisa diuji di Node dan dipakai di halaman web. */
(function (root) {
  'use strict';

  /* ---------- utilitas ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function dist(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) { var d = a[i] - b[i]; s += d * d; }
    return Math.sqrt(s);
  }
  function mean(arr) { return arr.length ? arr.reduce(function (s, v) { return s + v; }, 0) / arr.length : 0; }
  function comb(n, k) {
    var r = 1;
    for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
  }

  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    if (v == null) return NaN;
    var s = String(v).trim().replace(/rp/gi, '').replace(/\s/g, '');
    if (!s) return NaN;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.');
    else s = s.replace(/,/g, '');
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /* ---------- pembacaan tabel ---------- */
  function findHeader(rows) {
    var lim = Math.min(rows.length, 40);
    for (var r = 0; r < lim; r++) {
      var cells = (rows[r] || []).map(norm);
      var hasNama = cells.some(function (c) { return /nama/.test(c); });
      var hasNum = cells.some(function (c) { return /terjual|unit|harga|pendapatan/.test(c); });
      if (hasNama && hasNum) return r;
    }
    return -1;
  }
  function idxOf(h, fn) {
    for (var i = 0; i < h.length; i++) if (fn(h[i])) return i;
    return -1;
  }

  /* rows: larik berisi larik sel (hasil sheet_to_json header:1 atau parser CSV) */
  function parseRows(rows) {
    var hr = findHeader(rows);
    if (hr < 0) throw new Error('Baris judul kolom tidak ditemukan. Pastikan ada kolom "Nama Obat", "Jumlah Terjual", "Harga Satuan" dan "Total Pendapatan".');
    var h = rows[hr].map(norm);
    var ix = {
      nama: idxOf(h, function (c) { return /nama/.test(c); }),
      kategori: idxOf(h, function (c) { return /kategori/.test(c); }),
      totalUnit: idxOf(h, function (c) { return /total.*unit|unit.*total/.test(c); }),
      unit: idxOf(h, function (c) { return /jumlah|terjual|qty|unit/.test(c) && !/total|harga/.test(c); }),
      harga: idxOf(h, function (c) { return /harga/.test(c); }),
      pendapatan: idxOf(h, function (c) { return /pendapatan|omzet|revenue/.test(c); }),
      periode: idxOf(h, function (c) { return /periode|bulan/.test(c); })
    };
    var mode = ix.totalUnit >= 0 ? 'rekap' : 'transaksi';
    var unitCol = mode === 'rekap' ? ix.totalUnit : ix.unit;
    var missing = [];
    if (ix.nama < 0) missing.push('Nama Obat');
    if (unitCol < 0) missing.push(mode === 'rekap' ? 'Total Unit Terjual' : 'Jumlah Terjual (Unit)');
    if (ix.harga < 0) missing.push('Harga Satuan');
    if (ix.pendapatan < 0 && mode === 'rekap') missing.push('Total Pendapatan');
    if (missing.length) throw new Error('Kolom yang dibutuhkan belum ada: ' + missing.join(', ') + '.');

    var q = { baris: 0, dilewati: 0, duplikat: 0, selisihPendapatan: 0, obatKurang12: 0, kategoriGanda: 0 };
    var recs = [];
    var seen = {};
    for (var r = hr + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var nama = String(row[ix.nama] == null ? '' : row[ix.nama]).trim();
      if (!nama || /^total\b/i.test(nama)) continue;
      q.baris++;
      var unit = parseNum(row[unitCol]);
      var harga = parseNum(row[ix.harga]);
      var pend = ix.pendapatan >= 0 ? parseNum(row[ix.pendapatan]) : NaN;
      if (isNaN(pend) && mode === 'transaksi' && !isNaN(unit) && !isNaN(harga)) pend = unit * harga;
      if (isNaN(unit) || isNaN(harga) || isNaN(pend)) { q.dilewati++; continue; }
      var kat = ix.kategori >= 0 ? String(row[ix.kategori] == null ? '' : row[ix.kategori]).trim() : '';
      var per = ix.periode >= 0 ? String(row[ix.periode] == null ? '' : row[ix.periode]).trim() : '';
      if (mode === 'transaksi') {
        var key = nama + '|' + per;
        if (per && seen[key]) q.duplikat++;
        seen[key] = true;
        if (Math.abs(unit * harga - pend) > 0.5) q.selisihPendapatan++;
      }
      recs.push({ nama: nama, kategori: kat, unit: unit, harga: harga, pendapatan: pend, periode: per });
    }
    if (!recs.length) throw new Error('Tidak ada baris data yang valid di bawah judul kolom.');

    var map = {}, order = [];
    recs.forEach(function (x) {
      if (!map[x.nama]) { map[x.nama] = { nama: x.nama, kategori: x.kategori, unit: 0, hargaSum: 0, pendapatan: 0, n: 0, periods: {} }; order.push(x.nama); }
      var g = map[x.nama];
      if (x.kategori && g.kategori && x.kategori !== g.kategori) q.kategoriGanda++;
      if (!g.kategori) g.kategori = x.kategori;
      g.unit += x.unit; g.hargaSum += x.harga; g.pendapatan += x.pendapatan; g.n++;
      if (x.periode) g.periods[x.periode] = true;
    });
    var maxMonths = 0;
    order.forEach(function (n) { maxMonths = Math.max(maxMonths, Object.keys(map[n].periods).length); });
    var drugs = order.map(function (n) {
      var g = map[n];
      var months = Object.keys(g.periods).length || (mode === 'rekap' ? 12 : g.n);
      if (mode === 'transaksi' && maxMonths && months < maxMonths) q.obatKurang12++;
      return { nama: g.nama, kategori: g.kategori || '-', totalUnit: g.unit, hargaRata: g.hargaSum / g.n, totalPendapatan: g.pendapatan, bulan: months };
    });
    return { drugs: drugs, meta: { mode: mode, quality: q, rowCount: mode === 'rekap' ? drugs.length : recs.length } };
  }

  /* CSV sederhana (cadangan bila SheetJS tidak termuat). Mendukung tanda kutip dan pemisah , atau ; */
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, '');
    var first = text.split(/\r?\n/, 1)[0] || '';
    var delim = (first.split(';').length > first.split(',').length) ? ';' : ',';
    var rows = [], row = [], cur = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
        else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  /* ---------- normalisasi ---------- */
  function minMax(M) {
    var d = M[0].length, mn = [], mx = [];
    for (var j = 0; j < d; j++) {
      mn[j] = Infinity; mx[j] = -Infinity;
      for (var i = 0; i < M.length; i++) { if (M[i][j] < mn[j]) mn[j] = M[i][j]; if (M[i][j] > mx[j]) mx[j] = M[i][j]; }
    }
    return M.map(function (r) { return r.map(function (v, j) { return mx[j] === mn[j] ? 0 : (v - mn[j]) / (mx[j] - mn[j]); }); });
  }

  /* ---------- K-Means (k-means++, beberapa inisialisasi, seed tetap) ---------- */
  function kmeans(X, k, opt) {
    opt = opt || {};
    var seed = opt.seed == null ? 42 : opt.seed, nInit = opt.nInit || 10, maxIter = opt.maxIter || 300;
    var n = X.length, d = X[0].length, best = null;
    var rnd = mulberry32(seed);
    for (var run = 0; run < nInit; run++) {
      var C = [X[Math.floor(rnd() * n)].slice()];
      while (C.length < k) {
        var dd = X.map(function (p) { var m = Infinity; C.forEach(function (c) { var v = dist(p, c); if (v < m) m = v; }); return m * m; });
        var tot = dd.reduce(function (a, b) { return a + b; }, 0);
        var pick = n - 1;
        if (tot > 0) { var t = rnd() * tot, acc = 0; for (var i = 0; i < n; i++) { acc += dd[i]; if (acc >= t) { pick = i; break; } } }
        else pick = Math.floor(rnd() * n);
        C.push(X[pick].slice());
      }
      var labels = new Array(n).fill(-1), iters = 0;
      for (var it = 0; it < maxIter; it++) {
        iters = it + 1;
        var changed = false;
        for (var a = 0; a < n; a++) {
          var bi = 0, bd = Infinity;
          for (var c = 0; c < k; c++) { var v = dist(X[a], C[c]); if (v < bd) { bd = v; bi = c; } }
          if (labels[a] !== bi) { labels[a] = bi; changed = true; }
        }
        var S = [], cnt = [];
        for (var c2 = 0; c2 < k; c2++) { S.push(new Array(d).fill(0)); cnt.push(0); }
        for (var a2 = 0; a2 < n; a2++) { cnt[labels[a2]]++; for (var j = 0; j < d; j++) S[labels[a2]][j] += X[a2][j]; }
        for (var c3 = 0; c3 < k; c3++) {
          if (cnt[c3] === 0) {
            var far = 0, fd = -1;
            for (var a3 = 0; a3 < n; a3++) { var v3 = dist(X[a3], C[labels[a3]]); if (v3 > fd) { fd = v3; far = a3; } }
            C[c3] = X[far].slice(); changed = true;
          } else for (var j2 = 0; j2 < d; j2++) C[c3][j2] = S[c3][j2] / cnt[c3];
        }
        if (!changed) break;
      }
      var inertia = 0;
      for (var a4 = 0; a4 < n; a4++) { var dv = dist(X[a4], C[labels[a4]]); inertia += dv * dv; }
      if (!best || inertia < best.inertia - 1e-12) best = { labels: labels.slice(), centers: C.map(function (c) { return c.slice(); }), inertia: inertia, iterations: iters };
    }
    return best;
  }

  /* ---------- K-Medoids (PAM; untuk data kecil dicari kombinasi medoid terbaik secara menyeluruh) ---------- */
  function kmedoids(X, k, opt) {
    opt = opt || {};
    var seed = opt.seed == null ? 42 : opt.seed, n = X.length;
    var D = X.map(function (a) { return X.map(function (b) { return dist(a, b); }); });
    function cost(m) {
      var s = 0;
      for (var i = 0; i < n; i++) { var b = Infinity; for (var j = 0; j < m.length; j++) { var v = D[i][m[j]]; if (v < b) b = v; } s += b; }
      return s;
    }
    var bestMed = null, bestCost = Infinity, method;
    if (comb(n, k) <= 120000) {
      method = 'pencarian menyeluruh';
      var cur = [];
      (function rec(start) {
        if (cur.length === k) { var c = cost(cur); if (c < bestCost - 1e-12) { bestCost = c; bestMed = cur.slice(); } return; }
        for (var i = start; i <= n - (k - cur.length); i++) { cur.push(i); rec(i + 1); cur.pop(); }
      })(0);
    } else {
      method = 'PAM, 10 inisialisasi acak';
      var rnd = mulberry32(seed);
      for (var run = 0; run < 10; run++) {
        var pool = []; for (var p = 0; p < n; p++) pool.push(p);
        for (var s = n - 1; s > 0; s--) { var t = Math.floor(rnd() * (s + 1)); var tmp = pool[s]; pool[s] = pool[t]; pool[t] = tmp; }
        var med = pool.slice(0, k), c0 = cost(med), improved = true;
        while (improved) {
          improved = false;
          for (var mi = 0; mi < k; mi++) for (var h = 0; h < n; h++) {
            if (med.indexOf(h) >= 0) continue;
            var cand = med.slice(); cand[mi] = h;
            var cc = cost(cand);
            if (cc < c0 - 1e-12) { med = cand; c0 = cc; improved = true; }
          }
        }
        if (c0 < bestCost - 1e-12) { bestCost = c0; bestMed = med.slice(); }
      }
    }
    var labels = X.map(function (_, i) {
      var bi = 0, bd = Infinity;
      for (var j = 0; j < bestMed.length; j++) { if (D[i][bestMed[j]] < bd) { bd = D[i][bestMed[j]]; bi = j; } }
      return bi;
    });
    return { labels: labels, medoids: bestMed, centers: bestMed.map(function (i) { return X[i].slice(); }), cost: bestCost, method: method };
  }

  function centroidsOf(X, labels, k) {
    var d = X[0].length, S = [], c = [];
    for (var i = 0; i < k; i++) { S.push(new Array(d).fill(0)); c.push(0); }
    X.forEach(function (p, idx) { c[labels[idx]]++; for (var j = 0; j < d; j++) S[labels[idx]][j] += p[j]; });
    return S.map(function (s, i) { return c[i] ? s.map(function (v) { return v / c[i]; }) : null; });
  }

  /* ---------- Davies-Bouldin Index (rumus proposal: Si, d(ci,cj), Rij, Ri) ---------- */
  function dbi(X, labels, centers) {
    var ids = [];
    centers.forEach(function (c, i) { if (c && labels.indexOf(i) >= 0) ids.push(i); });
    if (ids.length < 2) return null;
    var S = {};
    ids.forEach(function (i) {
      var ds = [];
      X.forEach(function (p, idx) { if (labels[idx] === i) ds.push(dist(p, centers[i])); });
      S[i] = mean(ds);
    });
    var tot = 0;
    ids.forEach(function (i) {
      var R = 0;
      ids.forEach(function (j) {
        if (i === j) return;
        var m = dist(centers[i], centers[j]);
        var r = m === 0 ? Infinity : (S[i] + S[j]) / m;
        if (r > R) R = r;
      });
      tot += R;
    });
    return tot / ids.length;
  }

  /* ---------- pelabelan klaster: urut menurut rata-rata total pendapatan ---------- */
  function levelNames(k) {
    if (k === 3) return ['Rendah', 'Sedang', 'Tinggi'];
    var out = [];
    for (var i = 0; i < k; i++) out.push('Level ' + (i + 1) + (i === 0 ? ' (terendah)' : i === k - 1 ? ' (tertinggi)' : ''));
    return out;
  }
  function rankLevels(drugs, labels, k) {
    var sums = [], cnt = [];
    for (var i = 0; i < k; i++) { sums.push(0); cnt.push(0); }
    drugs.forEach(function (d, idx) { sums[labels[idx]] += d.totalPendapatan; cnt[labels[idx]]++; });
    var means = sums.map(function (s, i) { return cnt[i] ? s / cnt[i] : -1; });
    var order = means.map(function (m, i) { return i; }).sort(function (a, b) { return means[a] - means[b]; });
    var toLevel = {};
    order.forEach(function (cl, lv) { toLevel[cl] = lv; });
    return labels.map(function (l) { return toLevel[l]; });
  }
  function profiles(drugs, levels, k) {
    var totalRev = drugs.reduce(function (s, d) { return s + d.totalPendapatan; }, 0);
    var out = [];
    for (var lv = 0; lv < k; lv++) {
      var m = drugs.filter(function (d, i) { return levels[i] === lv; });
      out.push({
        level: lv, jumlah: m.length,
        avgUnit: mean(m.map(function (d) { return d.totalUnit; })),
        avgHarga: mean(m.map(function (d) { return d.hargaRata; })),
        avgPendapatan: mean(m.map(function (d) { return d.totalPendapatan; })),
        shareRevenue: totalRev ? m.reduce(function (s, d) { return s + d.totalPendapatan; }, 0) / totalRev : 0,
        anggota: m.map(function (d) { return d.nama; })
      });
    }
    return out;
  }

  /* ---------- alur lengkap ---------- */
  function analyze(drugs, opt) {
    opt = opt || {};
    var k = opt.k || 3, seed = opt.seed == null ? 42 : opt.seed;
    if (drugs.length < k + 1) throw new Error('Jumlah obat (' + drugs.length + ') terlalu sedikit untuk K = ' + k + '.');
    var X = minMax(drugs.map(function (d) { return [d.totalUnit, d.hargaRata, d.totalPendapatan]; }));

    function run(kk) {
      var km = kmeans(X, kk, { seed: seed });
      var kd = kmedoids(X, kk, { seed: seed });
      return {
        km: km, kd: kd,
        dbiKm: dbi(X, km.labels, km.centers),
        dbiKd: dbi(X, kd.labels, kd.centers),
        dbiKdCentroid: dbi(X, kd.labels, centroidsOf(X, kd.labels, kk))
      };
    }
    var main = run(k);
    var lvKm = rankLevels(drugs, main.km.labels, k);
    var lvKd = rankLevels(drugs, main.kd.labels, k);
    var sweep = [];
    for (var kk = 2; kk <= Math.min(6, drugs.length - 1); kk++) {
      if (kk === k) { sweep.push({ k: kk, dbiKm: main.dbiKm, dbiKd: main.dbiKd }); continue; }
      var r = run(kk); sweep.push({ k: kk, dbiKm: r.dbiKm, dbiKd: r.dbiKd });
    }
    var best = main.dbiKm <= main.dbiKd ? 'kmeans' : 'kmedoids';
    if (Math.abs(main.dbiKm - main.dbiKd) < 1e-9) best = 'seri';
    return {
      k: k, seed: seed, X: X, names: levelNames(k),
      kmeans: { levels: lvKm, centers: main.km.centers, dbi: main.dbiKm, iterations: main.km.iterations, profiles: profiles(drugs, lvKm, k) },
      kmedoids: { levels: lvKd, medoids: main.kd.medoids, centers: main.kd.centers, dbi: main.dbiKd, dbiCentroid: main.dbiKdCentroid, method: main.kd.method, profiles: profiles(drugs, lvKd, k) },
      best: best, sweep: sweep
    };
  }

  var api = { parseRows: parseRows, parseCSV: parseCSV, parseNum: parseNum, minMax: minMax, kmeans: kmeans, kmedoids: kmedoids, dbi: dbi, centroidsOf: centroidsOf, analyze: analyze, levelNames: levelNames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LilyCore = api;
})(typeof window !== 'undefined' ? window : this);

/* ==========================================================
   Antarmuka halaman: unggah, tampilan hasil, menu, tema
   ========================================================== */
(function () {
  'use strict';
  var Core = window.LilyCore;
  /* Data bawaan: Data Penjualan Obat Apotek Lily, Januari-Desember 2025 (40 obat x 12 bulan = 480 baris).
     Tiap baris: [nama obat, kategori, harga satuan, unit terjual per bulan]. Pendapatan = unit x harga. */
  var PERIODE = ["Jan 2025", "Feb 2025", "Mar 2025", "Apr 2025", "Mei 2025", "Jun 2025", "Jul 2025", "Agu 2025", "Sep 2025", "Okt 2025", "Nov 2025", "Des 2025"];
  var DATA_BAWAAN = [
    ["Amoxicillin 500mg", "Obat Keras", 3500, [24,14,12,17,17,16,14,14,22,14,23,20]],
    ["Ciprofloxacin 500mg", "Obat Keras", 5000, [13,12,14,16,16,22,23,12,23,16,22,20]],
    ["Azithromycin 500mg", "Obat Keras", 12000, [16,20,23,17,12,15,20,18,17,15,16,18]],
    ["Metformin 850mg", "Obat Keras", 2500, [14,14,19,14,19,19,23,17,13,21,22,14]],
    ["Glimepiride 2mg", "Obat Keras", 4000, [19,14,23,17,24,24,19,23,16,13,13,16]],
    ["Lisinopril 10mg", "Obat Keras", 2800, [17,14,16,14,19,17,21,24,19,15,19,19]],
    ["Bisoprolol 5mg", "Obat Keras", 3500, [16,17,13,23,24,15,22,17,15,21,19,17]],
    ["Cefadroxil 500mg", "Obat Keras", 6500, [24,23,16,18,13,16,13,18,20,17,13,16]],
    ["Paracetamol 500mg", "Obat Generik", 1200, [46,51,36,32,49,43,39,49,41,29,34,29]],
    ["Metformin 500mg", "Obat Generik", 1800, [33,53,45,44,34,53,46,40,46,39,38,32]],
    ["Amlodipine 5mg", "Obat Generik", 2500, [29,44,43,27,53,26,28,30,48,30,50,40]],
    ["Omeprazole 20mg", "Obat Generik", 4000, [47,26,39,38,47,42,44,34,45,24,50,52]],
    ["Atorvastatin 10mg", "Obat Generik", 3200, [28,50,44,53,34,53,49,37,28,35,41,30]],
    ["Captopril 25mg", "Obat Generik", 1500, [41,24,52,52,34,43,53,31,43,28,48,35]],
    ["Furosemide 40mg", "Obat Generik", 900, [48,43,47,32,30,38,53,30,45,54,44,24]],
    ["Glibenclamide 5mg", "Obat Generik", 1200, [47,36,43,25,28,38,36,33,26,33,46,27]],
    ["Sanmol 500mg", "Obat Branded", 2500, [9,17,9,18,10,10,20,17,18,11,12,17]],
    ["Ponstan 500mg", "Obat Branded", 5000, [19,16,11,18,21,11,21,13,15,20,20,14]],
    ["Neurobion 5000", "Obat Branded", 8500, [16,17,16,10,12,12,9,14,8,19,18,12]],
    ["Voltaren 50mg", "Obat Branded", 7500, [19,12,8,9,21,20,8,12,9,8,14,9]],
    ["Glucophage 500mg", "Obat Branded", 9000, [17,12,13,20,17,11,18,10,18,18,17,12]],
    ["Norvask 5mg", "Obat Branded", 12000, [17,15,11,9,9,20,16,14,16,15,16,8]],
    ["Nexium 20mg", "Obat Branded", 15000, [20,20,20,9,8,15,14,9,12,11,11,18]],
    ["Adalat Oros 30mg", "Obat Branded", 13000, [16,10,16,11,13,16,12,9,16,18,9,8]],
    ["Vitamin C 1000mg", "Suplemen", 2500, [43,39,18,21,27,24,34,37,36,26,33,20]],
    ["Vitamin D3 1000IU", "Suplemen", 3500, [24,32,18,33,28,35,29,34,45,39,43,37]],
    ["Vitamin B Complex", "Suplemen", 4000, [24,25,29,26,20,40,39,20,30,20,20,40]],
    ["Zinc 20mg", "Suplemen", 3000, [36,37,38,24,20,38,21,25,20,41,20,44]],
    ["Omega 3 Fish Oil", "Suplemen", 12000, [27,33,23,40,27,40,41,20,42,21,34,43]],
    ["Calcium 500mg", "Suplemen", 5000, [40,40,38,30,28,26,44,30,27,28,33,23]],
    ["Imboost", "Suplemen", 12000, [44,43,29,35,30,21,18,35,42,40,22,21]],
    ["Curcuma Plus", "Suplemen", 7500, [38,26,37,28,23,31,20,27,32,29,24,35]],
    ["Ibuprofen 400mg", "Obat Bebas", 2000, [36,26,38,35,15,36,26,19,20,25,19,19]],
    ["Cetirizine 10mg", "Obat Bebas", 2000, [36,21,25,26,38,23,28,23,25,34,34,25]],
    ["Ranitidin 150mg", "Obat Bebas", 1800, [17,18,31,26,17,15,28,20,25,21,32,36]],
    ["Domperidone 10mg", "Obat Bebas", 3000, [31,36,15,19,18,21,36,16,29,37,36,20]],
    ["OBH Combi Batuk", "Obat Bebas", 15000, [32,20,17,27,29,17,29,23,24,19,29,36]],
    ["Betamethasone Krim", "Obat Bebas", 8000, [31,39,21,24,21,22,31,16,22,28,31,24]],
    ["Bisacodyl 5mg", "Obat Bebas", 1500, [25,21,19,29,16,33,23,23,32,28,27,24]],
    ["Loratadine 10mg", "Obat Bebas", 2500, [23,16,22,30,28,26,17,26,28,35,30,35]]
  ];
  var $ = function (s) { return document.querySelector(s); };
  var nf0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  var nf4 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4, minimumFractionDigits: 4 });
  var nf3 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3, minimumFractionDigits: 3 });
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rp(v) { return 'Rp ' + nf0.format(Math.round(v)); }
  function rpJt(v) { return 'Rp ' + nf1.format(v / 1e6) + ' jt'; }

  var COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
  function color(l) { return COLORS[l % COLORS.length]; }
  function shapeSvg(l, cx, cy, r, extra) {
    var t = l % 5, c = color(l), a = extra || '';
    if (t === 0) return '<circle class="shape" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + c + '" ' + a + '/>';
    if (t === 1) { var q = r * 1.25; return '<polygon class="shape" points="' + cx + ',' + (cy - q) + ' ' + (cx + q) + ',' + cy + ' ' + cx + ',' + (cy + q) + ' ' + (cx - q) + ',' + cy + '" fill="' + c + '" ' + a + '/>'; }
    if (t === 2) { var s = r * 0.92; return '<rect class="shape" x="' + (cx - s) + '" y="' + (cy - s) + '" width="' + (2 * s) + '" height="' + (2 * s) + '" fill="' + c + '" ' + a + '/>'; }
    if (t === 3) { var u = r * 1.3; return '<polygon class="shape" points="' + cx + ',' + (cy - u) + ' ' + (cx + u) + ',' + (cy + u * 0.75) + ' ' + (cx - u) + ',' + (cy + u * 0.75) + '" fill="' + c + '" ' + a + '/>'; }
    var pts = []; for (var i = 0; i < 6; i++) { var an = Math.PI / 3 * i; pts.push((cx + r * 1.15 * Math.cos(an)).toFixed(1) + ',' + (cy + r * 1.15 * Math.sin(an)).toFixed(1)); }
    return '<polygon class="shape" points="' + pts.join(' ') + '" fill="' + c + '" ' + a + '/>';
  }
  function glyph(l) { return '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">' + shapeSvg(l, 7, 7, 5) + '</svg>'; }

  var S = { drugs: [], meta: null, source: '', k: 3, seed: 42, res: null, view: 'kmeans', sel: 0, sortKey: 'totalPendapatan', sortDir: -1, q: '', fl: 'all' };

  /* ---------- menu, scrollspy, tema ---------- */
  function setupChrome() {
    var nav = $('#nav'), btn = $('#menuBtn');
    function closeMenu() { nav.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Buka menu'); }
    btn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    document.addEventListener('click', function (e) { if (!e.target.closest('.site-header')) closeMenu(); });
    window.addEventListener('resize', function () { if (window.innerWidth > 860) closeMenu(); });

    var links = Array.prototype.slice.call(nav.querySelectorAll('a[data-sec]'));
    var secs = links.map(function (a) { return document.getElementById(a.getAttribute('data-sec')); });
    function spy() {
      var y = window.scrollY + 110, idx = 0;
      secs.forEach(function (s, i) { if (s && s.offsetTop <= y) idx = i; });
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) idx = secs.length - 1;
      links.forEach(function (a, i) { if (i === idx) a.classList.add('active'); else a.classList.remove('active'); });
    }
    var tick = false;
    window.addEventListener('scroll', function () { if (tick) return; tick = true; requestAnimationFrame(function () { tick = false; spy(); }); }, { passive: true });
    spy();

    var root = document.documentElement;
    try { var saved = localStorage.getItem('lily-theme'); if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved); } catch (e) { /* abaikan */ }
    $('#theme').addEventListener('click', function () {
      var dark = root.getAttribute('data-theme') === 'dark' || (!root.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
      var next = dark ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('lily-theme', next); } catch (e) { /* abaikan */ }
      var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', next === 'dark' ? '#15362F' : '#0E4A40');
      if (S.res) drawPlot();
    });
  }

  /* ---------- memuat data ---------- */
  function showError(msg) {
    $('#errbox').innerHTML = '<div class="err" role="alert"><b>Berkas belum bisa dibaca.</b> ' + esc(msg) + '</div>';
  }
  function clearError() { $('#errbox').innerHTML = ''; }

  function setData(drugs, meta, source) {
    S.drugs = drugs; S.meta = meta; S.source = source; clearError();
    S.sel = 0; var mx = -1; drugs.forEach(function (d, i) { if (d.totalPendapatan > mx) { mx = d.totalPendapatan; S.sel = i; } });
    run();
  }
  function useSample() {
    var rows = [['No', 'Nama Obat', 'Kategori Obat', 'Jumlah Terjual (Unit)', 'Harga Satuan (Rp)', 'Total Pendapatan (Rp)', 'Periode Penjualan']], no = 0;
    DATA_BAWAAN.forEach(function (d) {
      d[3].forEach(function (u, m) { rows.push([++no, d[0], d[1], u, d[2], u * d[2], PERIODE[m]]); });
    });
    var r = Core.parseRows(rows);
    setData(r.drugs, r.meta, 'Data bawaan: Penjualan Obat Apotek Lily, Jan-Des 2025');
  }
  function sheetOrder(names) {
    var pref = ['Data Penjualan Obat', 'Rekap Per Obat'];
    var out = pref.filter(function (n) { return names.indexOf(n) >= 0; });
    names.forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); });
    return out;
  }
  function loadFile(f) {
    if (!f) return;
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    var rd = new FileReader();
    rd.onerror = function () { showError('Berkas tidak dapat dibuka. Coba simpan ulang lalu unggah lagi.'); };
    try {
      if (ext === 'csv' || ext === 'txt') {
        rd.onload = function () {
          try { var r = Core.parseRows(Core.parseCSV(rd.result)); setData(r.drugs, r.meta, f.name); scrollToResults(); } catch (e) { showError(e.message); }
        };
        rd.readAsText(f);
      } else {
        if (!window.XLSX) { showError('Pembaca Excel belum termuat. Simpan berkas sebagai .csv lalu unggah lagi, atau periksa koneksi internet.'); return; }
        rd.onload = function () {
          try {
            var wb = XLSX.read(rd.result, { type: 'array' });
            var errs = [], done = false;
            sheetOrder(wb.SheetNames).forEach(function (sn) {
              if (done) return;
              try {
                var rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null, raw: true });
                var r = Core.parseRows(rows);
                done = true; setData(r.drugs, r.meta, f.name + ' › ' + sn); scrollToResults();
              } catch (e) { errs.push(sn + ': ' + e.message); }
            });
            if (!done) showError('Tidak ada lembar yang cocok. ' + (errs[0] || ''));
          } catch (e) { showError('Berkas Excel tidak valid. ' + e.message); }
        };
        rd.readAsArrayBuffer(f);
      }
    } catch (e) { showError(e.message); }
  }
  function scrollToResults() {
    var el = $('#status'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- hitung & gambar ---------- */
  function run() {
    try {
      S.res = Core.analyze(S.drugs, { k: S.k, seed: S.seed });
    } catch (e) { showError(e.message); return; }
    if (S.res.best === 'kmeans' || S.res.best === 'kmedoids') S.view = S.res.best;
    renderAll();
  }
  function cur() { return S.res[S.view]; }
  function algName(a) { return a === 'kmeans' ? 'K-Means' : 'K-Medoids'; }
  function levelName(l) { return S.res.names[l]; }

  function renderAll() {
    renderStatus(); renderVerdict(); renderSweep(); renderPlotShell(); drawPlot(); renderReadout();
    renderCards(); renderFilter(); renderTable(); renderHow();
  }

  function renderStatus() {
    var m = S.meta, q = m.quality, h = '<span class="source">' + esc(S.source) + '</span>';
    h += '<span class="chip"><b>' + nf0.format(S.drugs.length) + '</b> obat</span>';
    if (m.mode === 'transaksi') {
      h += '<span class="chip"><b>' + nf0.format(m.rowCount) + '</b> baris bulanan</span>';
      var items = [['Nilai kosong atau tidak valid', q.dilewati], ['Baris ganda (obat + periode)', q.duplikat], ['Pendapatan tidak sama dengan unit x harga', q.selisihPendapatan], ['Obat dengan bulan kurang', q.obatKurang12], ['Obat berkategori ganda', q.kategoriGanda]];
      items.forEach(function (it) { h += '<span class="chip' + (it[1] ? ' warn' : '') + '">' + (it[1] ? '! ' : '&#10003; ') + esc(it[0]) + ': <b>' + it[1] + '</b></span>'; });
    } else if (m.mode === 'rekap') h += '<span class="chip">Berkas berupa rekap total per obat</span>';
    else h += '<span class="chip">Data contoh bawaan, unggah berkas Anda untuk menggantinya</span>';
    $('#status').innerHTML = h;
  }

  function renderVerdict() {
    var r = S.res, a = r.kmeans.dbi, b = r.kmedoids.dbi, best = r.best;
    var max = Math.max(a, b), axis = Math.ceil(max * 1.25 * 10) / 10;
    var title = best === 'seri' ? 'Kedua algoritma seimbang' : algName(best) + ' lebih baik';
    var sub = best === 'seri' ? 'DBI kedua algoritma sama.' : 'DBI ' + nf4.format(best === 'kmeans' ? a : b) + ' lebih kecil dari ' + algName(best === 'kmeans' ? 'kmedoids' : 'kmeans') + ' (' + nf4.format(best === 'kmeans' ? b : a) + ') pada K = ' + r.k + '.';
    function bar(key, name, v) {
      var isBest = best === key;
      return '<div class="bar' + (isBest ? ' best' : '') + '"><div class="nm">' + name + '</div><div class="tr"><div class="fl" style="width:' + (v / axis * 100).toFixed(1) + '%"></div></div><div class="vl">' + nf4.format(v) + '</div></div>';
    }
    $('#verdict').innerHTML =
      '<div class="eyebrow">Putusan menurut DBI terendah</div>' +
      '<div class="verdict" style="margin-top:6px">' + esc(title) + '<small>' + esc(sub) + '</small></div>' +
      '<div class="bars" role="img" aria-label="Perbandingan DBI: K-Means ' + nf4.format(a) + ', K-Medoids ' + nf4.format(b) + '">' + bar('kmeans', 'K-Means', a) + bar('kmedoids', 'K-Medoids', b) + '</div>' +
      '<p class="note">Rumus mengikuti proposal: <code>Si</code> dan jarak antar pusat memakai pusat klaster algoritma itu sendiri (centroid untuk K-Means, medoid untuk K-Medoids). Bila K-Medoids dihitung dengan <code>davies_bouldin_score</code> scikit-learn, yang memakai rata-rata anggota, hasilnya ' + nf4.format(r.kmedoids.dbiCentroid) + '.</p>';
  }

  function renderSweep() {
    var r = S.res, minKm = Infinity, minKd = Infinity;
    r.sweep.forEach(function (s) { minKm = Math.min(minKm, s.dbiKm); minKd = Math.min(minKd, s.dbiKd); });
    var h = '<div class="eyebrow">Pemeriksaan nilai K</div><p class="note" style="margin-top:6px">DBI untuk beberapa jumlah klaster. Angka tebal adalah yang terendah di kolomnya.</p><div class="scroll"><table><thead><tr><th>K</th><th class="num">K-Means</th><th class="num">K-Medoids</th></tr></thead><tbody>';
    r.sweep.forEach(function (s) {
      h += '<tr class="' + (s.k === r.k ? 'cur' : '') + '"><td>' + s.k + (s.k === r.k ? ' (dipakai)' : '') + '</td><td class="num ' + (s.dbiKm === minKm ? 'low' : '') + '">' + nf3.format(s.dbiKm) + '</td><td class="num ' + (s.dbiKd === minKd ? 'low' : '') + '">' + nf3.format(s.dbiKd) + '</td></tr>';
    });
    h += '</tbody></table></div><p class="note">K = 3 dipilih karena tujuan bisnisnya tiga tingkat penjualan. DBI yang lebih kecil di K lain tidak otomatis lebih berguna bagi pengelola.</p>';
    $('#sweep').innerHTML = h;
  }

  function renderPlotShell() {
    $('#alg-km').checked = S.view === 'kmeans'; $('#alg-kd').checked = S.view === 'kmedoids';
    var r = S.res, p = cur().profiles, h = '';
    for (var l = r.k - 1; l >= 0; l--) h += '<span>' + glyph(l) + esc(levelName(l)) + ' (' + p[l].jumlah + ')</span>';
    h += S.view === 'kmeans' ? '<span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7h10M7 2v10" stroke="currentColor" stroke-width="2"/></svg>centroid</span>' : '<span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>medoid</span>';
    $('#legend').innerHTML = h;
  }

  function niceTicks(max, count) {
    var raw = max / count, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    var top = Math.ceil(max / step) * step, t = [];
    for (var v = 0; v <= top + step * 0.001; v += step) t.push(Math.round(v * 1e6) / 1e6);
    return { max: top, ticks: t };
  }

  function drawPlot() {
    if (!S.res) return;
    var wrap = $('#plot'), W = Math.max(300, wrap.clientWidth || 640), H = W < 520 ? 340 : 430;
    var m = { l: W < 520 ? 50 : 62, r: 14, t: 14, b: 48 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    var D = S.drugs, ys = D.map(function (d) { return d.totalPendapatan / 1e6; }), xs = D.map(function (d) { return d.totalUnit; });
    var xt = niceTicks(Math.max.apply(null, xs), W < 520 ? 4 : 6), yt = niceTicks(Math.max.apply(null, ys), 5);
    var X = function (v) { return m.l + v / xt.max * iw; }, Y = function (v) { return m.t + ih - v / yt.max * ih; };
    var hs = D.map(function (d) { return d.hargaRata; }), hmin = Math.min.apply(null, hs), hmax = Math.max.apply(null, hs);
    var R = function (h) { return 5 + 6 * Math.sqrt(hmax === hmin ? 0.5 : (h - hmin) / (hmax - hmin)); };
    var lv = cur().levels, svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="Diagram sebaran obat menurut klaster. Isi yang sama tersedia pada tabel di bawah.">';
    svg += '<g class="axis">';
    yt.ticks.forEach(function (t) {
      svg += '<line class="grid" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Y(t) + '" y2="' + Y(t) + '"/><text x="' + (m.l - 8) + '" y="' + (Y(t) + 4) + '" text-anchor="end">' + nf0.format(t) + '</text>';
    });
    xt.ticks.forEach(function (t) {
      svg += '<line class="grid" y1="' + m.t + '" y2="' + (m.t + ih) + '" x1="' + X(t) + '" x2="' + X(t) + '"/><text x="' + X(t) + '" y="' + (m.t + ih + 18) + '" text-anchor="middle">' + nf0.format(t) + '</text>';
    });
    svg += '<text class="axl" x="' + (m.l + iw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Total unit terjual setahun</text>';
    svg += '<text class="axl" transform="translate(13 ' + (m.t + ih / 2) + ') rotate(-90)" text-anchor="middle">Total pendapatan setahun (juta Rp)</text></g>';
    var order = D.map(function (_, i) { return i; }).sort(function (a, b) { return (a === S.sel) - (b === S.sel); });
    order.forEach(function (i) {
      var d = D[i], cx = X(d.totalUnit), cy = Y(d.totalPendapatan / 1e6), r = R(d.hargaRata), l = lv[i];
      var isSel = i === S.sel;
      var ring = (S.view === 'kmedoids' && S.res.kmedoids.medoids.indexOf(i) >= 0) ? '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r + 5) + '" fill="none" stroke="var(--ink)" stroke-width="1.6"/>' : '';
      svg += '<g class="pt" data-i="' + i + '" tabindex="0" role="img" aria-label="' + esc(d.nama + ', klaster ' + levelName(l) + ', ' + nf0.format(d.totalUnit) + ' unit, ' + rp(d.totalPendapatan)) + '">' + ring +
        shapeSvg(l, cx, cy, r, 'fill-opacity=".92" stroke="' + (isSel ? 'var(--ink)' : 'var(--surface)') + '" stroke-width="' + (isSel ? 2.6 : 1.8) + '"') +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r + 6) + '" fill="transparent"/></g>';
    });
    if (S.view === 'kmeans') {
      var umin = Math.min.apply(null, xs), umax = Math.max.apply(null, xs);
      var pmin = Math.min.apply(null, D.map(function (d) { return d.totalPendapatan; })), pmax = Math.max.apply(null, D.map(function (d) { return d.totalPendapatan; }));
      S.res.kmeans.centers.forEach(function (c) {
        var cx = X(umin + c[0] * (umax - umin)), cy = Y((pmin + c[2] * (pmax - pmin)) / 1e6);
        svg += '<path d="M' + (cx - 8) + ' ' + cy + 'H' + (cx + 8) + 'M' + cx + ' ' + (cy - 8) + 'V' + (cy + 8) + '" stroke="var(--ink)" stroke-width="2.4" stroke-linecap="round"><title>Centroid</title></path>';
      });
    }
    svg += '</svg>';
    var tip = $('#tip'); wrap.innerHTML = svg; wrap.appendChild(tip);
    var nodes = wrap.querySelectorAll('.pt');
    Array.prototype.forEach.call(nodes, function (g) {
      var i = +g.getAttribute('data-i');
      function show(ev) {
        var d = S.drugs[i], l = lv[i], box = wrap.getBoundingClientRect();
        var px, py;
        if (ev && ev.clientX != null && ev.type !== 'focus') { px = ev.clientX - box.left; py = ev.clientY - box.top; }
        else { var gb = g.getBoundingClientRect(); px = gb.left - box.left + gb.width / 2; py = gb.top - box.top; }
        tip.innerHTML = '<b>' + esc(d.nama) + '</b>' + esc(d.kategori) + '<br>Klaster ' + esc(levelName(l)) + '<br>' + nf0.format(d.totalUnit) + ' unit &middot; ' + rp(d.totalPendapatan);
        tip.hidden = false;
        var tw = tip.offsetWidth, th = tip.offsetHeight;
        var left = Math.min(Math.max(4, px + 14), box.width - tw - 4), top = py - th - 12; if (top < 0) top = py + 16;
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
      }
      g.addEventListener('pointerenter', show); g.addEventListener('pointermove', show);
      g.addEventListener('pointerleave', function () { tip.hidden = true; });
      g.addEventListener('focus', show); g.addEventListener('blur', function () { tip.hidden = true; });
      g.addEventListener('click', function () { S.sel = i; drawPlot(); renderReadout(); });
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.sel = i; drawPlot(); renderReadout(); var again = $('#plot .pt[data-i="' + i + '"]'); if (again) again.focus(); } });
    });
  }

  function renderReadout() {
    var d = S.drugs[S.sel]; if (!d) return;
    var r = S.res, a = r.kmeans.levels[S.sel], b = r.kmedoids.levels[S.sel];
    $('#readout').innerHTML =
      '<div class="who">' + esc(d.nama) + ' <span class="eyebrow">' + esc(d.kategori) + '</span></div>' +
      '<div><div class="k">K-Means</div><div class="v lv">' + glyph(a) + esc(levelName(a)) + '</div></div>' +
      '<div><div class="k">K-Medoids</div><div class="v lv">' + glyph(b) + esc(levelName(b)) + '</div></div>' +
      '<div><div class="k">Unit setahun</div><div class="v">' + nf0.format(d.totalUnit) + '</div></div>' +
      '<div><div class="k">Harga rata-rata</div><div class="v">' + rp(d.hargaRata) + '</div></div>' +
      '<div><div class="k">Pendapatan setahun</div><div class="v">' + rp(d.totalPendapatan) + '</div></div>';
  }

  function recText(l, p, all) {
    var r = S.res, k = r.k, share = Math.round(p.shareRevenue * 100);
    var avgU = all.reduce(function (s, d) { return s + d.totalUnit; }, 0) / all.length;
    var vol = p.avgUnit >= avgU * 1.15 ? 'tinggi' : p.avgUnit <= avgU * 0.85 ? 'rendah' : 'menengah';
    if (l === k - 1) {
      return 'Prioritas stok. Kelompok ini menyumbang sekitar ' + share + '% pendapatan, jadi kehabisan stok paling mahal akibatnya. Jaga persediaan dan pantau tiap minggu.' +
        (vol === 'rendah' ? ' Volume unitnya rendah karena harganya tinggi: pesan dalam jumlah kecil tetapi lebih sering agar modal tidak mengendap.' : vol === 'tinggi' ? ' Volumenya tinggi, siapkan stok pengaman.' : '');
    }
    if (l === 0) {
      return 'Batasi stok. Kelompok ini menyumbang sekitar ' + share + '% pendapatan. Pesan sesuai permintaan untuk menghindari overstock.' +
        (vol === 'tinggi' ? ' Unit yang terjual cukup banyak karena harganya murah, tetap sediakan secukupnya.' : '');
    }
    return 'Stok menengah. Kelompok ini menyumbang sekitar ' + share + '% pendapatan. Pesan berkala mengikuti pola penjualan bulanan dan tinjau ulang bila ada obat yang bergeser ke kelompok atas.';
  }

  function renderCards() {
    var r = S.res, p = cur().profiles, h = '';
    $('#rec-sub').textContent = 'Menurut ' + algName(S.view) + '. Klaster diberi nama dari rata-rata total pendapatan anggotanya. Rekomendasi ini bahan tinjauan pengelola apotek.';
    for (var l = r.k - 1; l >= 0; l--) {
      var q = p[l];
      h += '<article class="card"><div class="lab"><div class="eyebrow">Klaster &middot; ' + q.jumlah + ' obat</div><div class="eyebrow">' + Math.round(q.shareRevenue * 100) + '% pendapatan</div></div>' +
        '<h3>' + glyph(l).replace('width="14" height="14"', 'width="22" height="22"') + esc(levelName(l)) + '</h3>' +
        '<div class="stats"><div><div class="k">Unit/obat</div><div class="v">' + nf0.format(q.avgUnit) + '</div></div><div><div class="k">Harga</div><div class="v">' + rp(q.avgHarga) + '</div></div><div><div class="k">Pendapatan</div><div class="v">' + rpJt(q.avgPendapatan) + '</div></div></div>' +
        '<p class="rec">' + esc(recText(l, q, S.drugs)) + '</p>' +
        '<div class="members">' + q.anggota.map(function (n) { return '<span>' + esc(n) + '</span>'; }).join('') + '</div></article>';
    }
    $('#cards').innerHTML = h;
  }

  function renderFilter() {
    var r = S.res, h = '<option value="all">Semua klaster</option>';
    for (var l = r.k - 1; l >= 0; l--) h += '<option value="' + l + '">' + esc(levelName(l)) + '</option>';
    $('#fl').innerHTML = h; $('#fl').value = String(S.fl).match(/^\d+$/) && +S.fl < r.k ? S.fl : 'all'; S.fl = $('#fl').value;
  }

  function renderTable() {
    var r = S.res, lvA = r.kmeans.levels, lvB = r.kmedoids.levels, q = S.q.trim().toLowerCase();
    var rows = S.drugs.map(function (d, i) { return { i: i, d: d }; }).filter(function (x) {
      if (q && (x.d.nama + ' ' + x.d.kategori).toLowerCase().indexOf(q) < 0) return false;
      if (S.fl !== 'all') { var lv = (S.view === 'kmeans' ? lvA : lvB)[x.i]; if (String(lv) !== S.fl) return false; }
      return true;
    });
    var key = S.sortKey, dir = S.sortDir;
    rows.sort(function (a, b) {
      var va = key === 'nama' || key === 'kategori' ? String(a.d[key]).toLowerCase() : a.d[key], vb = key === 'nama' || key === 'kategori' ? String(b.d[key]).toLowerCase() : b.d[key];
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
    });
    function th(label, k2, num) {
      var arrow = S.sortKey === k2 ? (S.sortDir === 1 ? '&#9650;' : '&#9660;') : '';
      return '<th class="' + (num ? 'num' : '') + '" aria-sort="' + (S.sortKey === k2 ? (S.sortDir === 1 ? 'ascending' : 'descending') : 'none') + '"><button type="button" data-sort="' + k2 + '">' + label + ' ' + arrow + '</button></th>';
    }
    var h = '<thead><tr>' + th('Obat', 'nama') + th('Kategori', 'kategori') + th('Unit', 'totalUnit', true) + th('Harga rata-rata', 'hargaRata', true) + th('Pendapatan', 'totalPendapatan', true) + '<th>K-Means</th><th>K-Medoids</th></tr></thead><tbody>';
    rows.forEach(function (x) {
      var a = lvA[x.i], b = lvB[x.i];
      h += '<tr><td>' + esc(x.d.nama) + '</td><td>' + esc(x.d.kategori) + '</td><td class="num">' + nf0.format(x.d.totalUnit) + '</td><td class="num">' + rp(x.d.hargaRata) + '</td><td class="num">' + rp(x.d.totalPendapatan) + '</td>' +
        '<td><span class="lv">' + glyph(a) + esc(levelName(a)) + '</span></td><td><span class="lv">' + glyph(b) + esc(levelName(b)) + '</span>' + (a !== b ? '<span class="diff" title="K-Means dan K-Medoids menempatkan obat ini di klaster berbeda">beda</span>' : '') + '</td></tr>';
    });
    if (!rows.length) h += '<tr><td colspan="7">Tidak ada obat yang cocok dengan pencarian.</td></tr>';
    $('#tbl').innerHTML = h + '</tbody>';
  }

  function renderHow() {
    var r = S.res;
    $('#how').innerHTML =
      '<li>Atribut yang dihitung: total unit terjual setahun, rata-rata harga satuan, dan total pendapatan setahun per obat (' + S.drugs.length + ' obat).</li>' +
      '<li>Ketiga atribut dinormalisasi Min-Max ke rentang 0 sampai 1 supaya pendapatan yang nilainya besar tidak mendominasi jarak Euclidean.</li>' +
      '<li>K-Means: centroid awal dipilih dengan k-means++ memakai seed ' + r.seed + ', 10 kali percobaan, dipakai yang jumlah kuadrat jaraknya terkecil. Konvergen dalam ' + r.kmeans.iterations + ' iterasi.</li>' +
      '<li>K-Medoids (PAM): medoid dicari dengan ' + esc(r.kmedoids.method) + ' sehingga total jarak ke medoid sudah yang terkecil. Medoid: ' + r.kmedoids.medoids.map(function (i) { return esc(S.drugs[i].nama); }).join(', ') + '.</li>' +
      '<li>DBI = rata-rata dari Ri, dengan Ri = nilai terbesar dari (Si + Sj) / d(ci, cj) terhadap klaster lain. Semakin kecil semakin baik.</li>' +
      '<li>Nama Rendah, Sedang, Tinggi diberikan menurut urutan rata-rata total pendapatan anggota tiap klaster.</li>';
  }

  /* ---------- salin hasil ---------- */
  function toast(t) { var el = $('#toast'); el.textContent = t; clearTimeout(toast._t); toast._t = setTimeout(function () { el.textContent = ''; }, 3500); }
  function copyText(t) {
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return fallback(); });
    return Promise.resolve(fallback());
  }

  /* ---------- peristiwa ---------- */
  $('#pick').addEventListener('click', function () { $('#file').click(); });
  $('#file').addEventListener('change', function (e) { loadFile(e.target.files[0]); e.target.value = ''; });
  $('#sample').addEventListener('click', function () { useSample(); scrollToResults(); });
  var drop = $('#drop');
  ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });
  $('#k').addEventListener('change', function (e) { S.k = +e.target.value; if (S.drugs.length) run(); });
  $('#seed').addEventListener('change', function (e) { var v = parseInt(e.target.value, 10); S.seed = isNaN(v) ? 42 : v; if (S.drugs.length) run(); });
  Array.prototype.forEach.call(document.querySelectorAll('input[name=alg]'), function (el) {
    el.addEventListener('change', function () { S.view = el.value; renderPlotShell(); drawPlot(); renderCards(); renderTable(); });
  });
  $('#q').addEventListener('input', function (e) { S.q = e.target.value; renderTable(); });
  $('#fl').addEventListener('change', function (e) { S.fl = e.target.value; renderTable(); });
  $('#tbl').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-sort]'); if (!b) return;
    var k2 = b.getAttribute('data-sort');
    if (S.sortKey === k2) S.sortDir = -S.sortDir; else { S.sortKey = k2; S.sortDir = (k2 === 'nama' || k2 === 'kategori') ? 1 : -1; }
    renderTable();
  });
  $('#copy').addEventListener('click', function () {
    if (!S.res) return;
    var r = S.res, lines = [['Obat', 'Kategori', 'Total unit', 'Harga rata-rata', 'Total pendapatan', 'K-Means', 'K-Medoids'].join('\t')];
    S.drugs.forEach(function (d, i) { lines.push([d.nama, d.kategori, Math.round(d.totalUnit), Math.round(d.hargaRata), Math.round(d.totalPendapatan), r.names[r.kmeans.levels[i]], r.names[r.kmedoids.levels[i]]].join('\t')); });
    lines.push(''); lines.push('DBI K-Means\t' + r.kmeans.dbi.toFixed(4)); lines.push('DBI K-Medoids\t' + r.kmedoids.dbi.toFixed(4));
    copyText(lines.join('\n')).then(function (ok) { toast(ok ? 'Hasil tersalin. Tempel di Excel atau Word.' : 'Penyalinan diblokir browser. Pilih isi tabel secara manual.'); });
  });
  var rafId = 0, lastW = 0;
  if (window.ResizeObserver) new ResizeObserver(function () {
    var w = $('#plot').clientWidth; if (w === lastW) return; lastW = w;
    cancelAnimationFrame(rafId); rafId = requestAnimationFrame(drawPlot);
  }).observe($('#plot'));

  setupChrome();
  useSample();
})();

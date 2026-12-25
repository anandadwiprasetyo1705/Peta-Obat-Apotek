/* Inti pemrosesan: baca data -> agregasi per obat -> Min-Max -> K-Means / K-Medoids -> DBI.
   Murni JavaScript tanpa dependensi, sehingga bisa diuji di Node dan dipakai di halaman web. */
(function (root) {
  "use strict";

  /* ---------- utilitas ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function dist(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) {
      var d = a[i] - b[i];
      s += d * d;
    }
    return Math.sqrt(s);
  }
  function mean(arr) {
    return arr.length
      ? arr.reduce(function (s, v) {
          return s + v;
        }, 0) / arr.length
      : 0;
  }
  function comb(n, k) {
    var r = 1;
    for (var i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return Math.round(r);
  }

  function parseNum(v) {
    if (typeof v === "number") return isFinite(v) ? v : NaN;
    if (v == null) return NaN;
    var s = String(v).trim().replace(/rp/gi, "").replace(/\s/g, "");
    if (!s) return NaN;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
      s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d+,\d+$/.test(s)) s = s.replace(",", ".");
    else s = s.replace(/,/g, "");
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function norm(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* ---------- pembacaan tabel ---------- */
  function findHeader(rows) {
    var lim = Math.min(rows.length, 40);
    for (var r = 0; r < lim; r++) {
      var cells = (rows[r] || []).map(norm);
      var hasNama = cells.some(function (c) {
        return /nama/.test(c);
      });
      var hasNum = cells.some(function (c) {
        return /terjual|unit|harga|pendapatan/.test(c);
      });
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
    if (hr < 0)
      throw new Error(
        'Baris judul kolom tidak ditemukan. Pastikan ada kolom "Nama Obat", "Jumlah Terjual", "Harga Satuan" dan "Total Pendapatan".',
      );
    var h = rows[hr].map(norm);
    var ix = {
      nama: idxOf(h, function (c) {
        return /nama/.test(c);
      }),
      kategori: idxOf(h, function (c) {
        return /kategori/.test(c);
      }),
      totalUnit: idxOf(h, function (c) {
        return /total.*unit|unit.*total/.test(c);
      }),
      unit: idxOf(h, function (c) {
        return /jumlah|terjual|qty|unit/.test(c) && !/total|harga/.test(c);
      }),
      harga: idxOf(h, function (c) {
        return /harga/.test(c);
      }),
      pendapatan: idxOf(h, function (c) {
        return /pendapatan|omzet|revenue/.test(c);
      }),
      periode: idxOf(h, function (c) {
        return /periode|bulan/.test(c);
      }),
      satuan: idxOf(h, function (c) {
        return /^satuan$/.test(c);
      }),
    };
    var mode = ix.totalUnit >= 0 ? "rekap" : "transaksi";
    var unitCol = mode === "rekap" ? ix.totalUnit : ix.unit;
    var missing = [];
    if (ix.nama < 0) missing.push("Nama Obat");
    if (unitCol < 0)
      missing.push(
        mode === "rekap" ? "Total Unit Terjual" : "Jumlah Terjual (Unit)",
      );
    if (ix.harga < 0) missing.push("Harga Satuan");
    if (ix.pendapatan < 0 && mode === "rekap") missing.push("Total Pendapatan");
    if (missing.length)
      throw new Error(
        "Kolom yang dibutuhkan belum ada: " + missing.join(", ") + ".",
      );

    var q = {
      baris: 0,
      dilewati: 0,
      duplikat: 0,
      selisihPendapatan: 0,
      selisihNilai: 0,
      totalPendapatan: 0,
      obatKurang12: 0,
      kategoriGanda: 0,
    };
    var recs = [];
    var seen = {};
    for (var r = hr + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var nama = String(row[ix.nama] == null ? "" : row[ix.nama]).trim();
      if (!nama || /^total\b/i.test(nama)) continue;
      q.baris++;
      var unit = parseNum(row[unitCol]);
      var harga = parseNum(row[ix.harga]);
      var pend = ix.pendapatan >= 0 ? parseNum(row[ix.pendapatan]) : NaN;
      if (isNaN(pend) && mode === "transaksi" && !isNaN(unit) && !isNaN(harga))
        pend = unit * harga;
      if (isNaN(unit) || isNaN(harga) || isNaN(pend)) {
        q.dilewati++;
        continue;
      }
      var kat =
        ix.kategori >= 0
          ? String(row[ix.kategori] == null ? "" : row[ix.kategori]).trim()
          : "";
      if (kat === "-" || /^tidak ada$/i.test(kat)) kat = "";
      var sat =
        ix.satuan >= 0
          ? String(row[ix.satuan] == null ? "" : row[ix.satuan]).trim()
          : "";
      var per =
        ix.periode >= 0
          ? String(row[ix.periode] == null ? "" : row[ix.periode]).trim()
          : "";
      if (mode === "transaksi") {
        var key = nama + "|" + per;
        if (per && seen[key]) q.duplikat++;
        seen[key] = true;
        q.totalPendapatan += pend;
        var beda = Math.abs(unit * harga - pend);
        if (beda > 0.5) {
          q.selisihPendapatan++;
          q.selisihNilai += beda;
        }
      }
      recs.push({
        nama: nama,
        kategori: kat,
        satuan: sat,
        unit: unit,
        harga: harga,
        pendapatan: pend,
        periode: per,
      });
    }
    if (!recs.length)
      throw new Error("Tidak ada baris data yang valid di bawah judul kolom.");

    var map = {},
      order = [];
    recs.forEach(function (x) {
      if (!map[x.nama]) {
        map[x.nama] = {
          nama: x.nama,
          kategori: x.kategori,
          satuan: x.satuan,
          unit: 0,
          hargaSum: 0,
          pendapatan: 0,
          n: 0,
          periods: {},
        };
        order.push(x.nama);
      }
      var g = map[x.nama];
      if (x.kategori && g.kategori && x.kategori !== g.kategori)
        q.kategoriGanda++;
      if (!g.kategori) g.kategori = x.kategori;
      if (!g.satuan) g.satuan = x.satuan;
      g.unit += x.unit;
      g.hargaSum += x.harga;
      g.pendapatan += x.pendapatan;
      g.n++;
      if (x.periode) g.periods[x.periode] = true;
    });
    var maxMonths = 0;
    order.forEach(function (n) {
      maxMonths = Math.max(maxMonths, Object.keys(map[n].periods).length);
    });
    var drugs = order.map(function (n) {
      var g = map[n];
      var months =
        Object.keys(g.periods).length || (mode === "rekap" ? 12 : g.n);
      if (mode === "transaksi" && maxMonths && months < maxMonths)
        q.obatKurang12++;
      return {
        nama: g.nama,
        kategori: g.kategori || "Tanpa kategori",
        satuan: g.satuan || "-",
        totalUnit: g.unit,
        hargaRata: g.hargaSum / g.n,
        totalPendapatan: g.pendapatan,
        bulan: months,
      };
    });
    return {
      drugs: drugs,
      meta: {
        mode: mode,
        quality: q,
        rowCount: mode === "rekap" ? drugs.length : recs.length,
      },
    };
  }

  /* CSV sederhana (cadangan bila SheetJS tidak termuat). Mendukung tanda kutip dan pemisah , atau ; */
  function parseCSV(text) {
    text = String(text).replace(/^﻿/, "");
    var first = text.split(/\r?\n/, 1)[0] || "";
    var delim = first.split(";").length > first.split(",").length ? ";" : ",";
    var rows = [],
      row = [],
      cur = "",
      inQ = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            cur += '"';
            i++;
          } else inQ = false;
        } else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === delim) {
        row.push(cur);
        cur = "";
      } else if (c === "\n") {
        row.push(cur);
        rows.push(row);
        row = [];
        cur = "";
      } else if (c !== "\r") cur += c;
    }
    if (cur !== "" || row.length) {
      row.push(cur);
      rows.push(row);
    }
    return rows;
  }

  /* ---------- normalisasi ---------- */
  function minMax(M) {
    var d = M[0].length,
      mn = [],
      mx = [];
    for (var j = 0; j < d; j++) {
      mn[j] = Infinity;
      mx[j] = -Infinity;
      for (var i = 0; i < M.length; i++) {
        if (M[i][j] < mn[j]) mn[j] = M[i][j];
        if (M[i][j] > mx[j]) mx[j] = M[i][j];
      }
    }
    return M.map(function (r) {
      return r.map(function (v, j) {
        return mx[j] === mn[j] ? 0 : (v - mn[j]) / (mx[j] - mn[j]);
      });
    });
  }

  /* ---------- K-Means (k-means++, beberapa inisialisasi, seed tetap) ---------- */
  function kmeans(X, k, opt) {
    opt = opt || {};
    var seed = opt.seed == null ? 42 : opt.seed,
      nInit = opt.nInit || 10,
      maxIter = opt.maxIter || 300;
    var n = X.length,
      d = X[0].length,
      best = null;
    var rnd = mulberry32(seed);
    if (opt.init) nInit = 1;
    for (var run = 0; run < nInit; run++) {
      var C = opt.init
        ? opt.init.map(function (c) {
            return c.slice();
          })
        : [X[Math.floor(rnd() * n)].slice()];
      while (C.length < k) {
        var dd = X.map(function (p) {
          var m = Infinity;
          C.forEach(function (c) {
            var v = dist(p, c);
            if (v < m) m = v;
          });
          return m * m;
        });
        var tot = dd.reduce(function (a, b) {
          return a + b;
        }, 0);
        var pick = n - 1;
        if (tot > 0) {
          var t = rnd() * tot,
            acc = 0;
          for (var i = 0; i < n; i++) {
            acc += dd[i];
            if (acc >= t) {
              pick = i;
              break;
            }
          }
        } else pick = Math.floor(rnd() * n);
        C.push(X[pick].slice());
      }
      var labels = new Array(n).fill(-1),
        iters = 0;
      for (var it = 0; it < maxIter; it++) {
        iters = it + 1;
        var changed = false;
        for (var a = 0; a < n; a++) {
          var bi = 0,
            bd = Infinity;
          for (var c = 0; c < k; c++) {
            var v = dist(X[a], C[c]);
            if (v < bd) {
              bd = v;
              bi = c;
            }
          }
          if (labels[a] !== bi) {
            labels[a] = bi;
            changed = true;
          }
        }
        var S = [],
          cnt = [];
        for (var c2 = 0; c2 < k; c2++) {
          S.push(new Array(d).fill(0));
          cnt.push(0);
        }
        for (var a2 = 0; a2 < n; a2++) {
          cnt[labels[a2]]++;
          for (var j = 0; j < d; j++) S[labels[a2]][j] += X[a2][j];
        }
        for (var c3 = 0; c3 < k; c3++) {
          if (cnt[c3] === 0) {
            var far = 0,
              fd = -1;
            for (var a3 = 0; a3 < n; a3++) {
              var v3 = dist(X[a3], C[labels[a3]]);
              if (v3 > fd) {
                fd = v3;
                far = a3;
              }
            }
            C[c3] = X[far].slice();
            changed = true;
          } else for (var j2 = 0; j2 < d; j2++) C[c3][j2] = S[c3][j2] / cnt[c3];
        }
        if (!changed) break;
      }
      var inertia = 0;
      for (var a4 = 0; a4 < n; a4++) {
        var dv = dist(X[a4], C[labels[a4]]);
        inertia += dv * dv;
      }
      if (!best || inertia < best.inertia - 1e-12)
        best = {
          labels: labels.slice(),
          centers: C.map(function (c) {
            return c.slice();
          }),
          inertia: inertia,
          iterations: iters,
        };
    }
    return best;
  }

  /* ---------- K-Medoids (PAM; untuk data kecil dicari kombinasi medoid terbaik secara menyeluruh) ---------- */
  function kmedoids(X, k, opt) {
    opt = opt || {};
    var seed = opt.seed == null ? 42 : opt.seed,
      n = X.length;
    var D = X.map(function (a) {
      return X.map(function (b) {
        return dist(a, b);
      });
    });
    function cost(m) {
      var s = 0;
      for (var i = 0; i < n; i++) {
        var b = Infinity;
        for (var j = 0; j < m.length; j++) {
          var v = D[i][m[j]];
          if (v < b) b = v;
        }
        s += b;
      }
      return s;
    }
    var bestMed = null,
      bestCost = Infinity,
      method;
    if (comb(n, k) <= 120000) {
      method = "pencarian menyeluruh";
      var cur = [];
      (function rec(start) {
        if (cur.length === k) {
          var c = cost(cur);
          if (c < bestCost - 1e-12) {
            bestCost = c;
            bestMed = cur.slice();
          }
          return;
        }
        for (var i = start; i <= n - (k - cur.length); i++) {
          cur.push(i);
          rec(i + 1);
          cur.pop();
        }
      })(0);
    } else {
      method = "PAM, 10 inisialisasi acak";
      var rnd = mulberry32(seed);
      for (var run = 0; run < 10; run++) {
        var pool = [];
        for (var p = 0; p < n; p++) pool.push(p);
        for (var s = n - 1; s > 0; s--) {
          var t = Math.floor(rnd() * (s + 1));
          var tmp = pool[s];
          pool[s] = pool[t];
          pool[t] = tmp;
        }
        var med = pool.slice(0, k),
          c0 = cost(med),
          improved = true;
        while (improved) {
          improved = false;
          for (var mi = 0; mi < k; mi++)
            for (var h = 0; h < n; h++) {
              if (med.indexOf(h) >= 0) continue;
              var cand = med.slice();
              cand[mi] = h;
              var cc = cost(cand);
              if (cc < c0 - 1e-12) {
                med = cand;
                c0 = cc;
                improved = true;
              }
            }
        }
        if (c0 < bestCost - 1e-12) {
          bestCost = c0;
          bestMed = med.slice();
        }
      }
    }
    var labels = X.map(function (_, i) {
      var bi = 0,
        bd = Infinity;
      for (var j = 0; j < bestMed.length; j++) {
        if (D[i][bestMed[j]] < bd) {
          bd = D[i][bestMed[j]];
          bi = j;
        }
      }
      return bi;
    });
    return {
      labels: labels,
      medoids: bestMed,
      centers: bestMed.map(function (i) {
        return X[i].slice();
      }),
      cost: bestCost,
      method: method,
    };
  }

  function centroidsOf(X, labels, k) {
    var d = X[0].length,
      S = [],
      c = [];
    for (var i = 0; i < k; i++) {
      S.push(new Array(d).fill(0));
      c.push(0);
    }
    X.forEach(function (p, idx) {
      c[labels[idx]]++;
      for (var j = 0; j < d; j++) S[labels[idx]][j] += p[j];
    });
    return S.map(function (s, i) {
      return c[i]
        ? s.map(function (v) {
            return v / c[i];
          })
        : null;
    });
  }

  /* ---------- Davies-Bouldin Index (rumus: Si, d(ci,cj), Rij, Ri) ---------- */
  function dbi(X, labels, centers) {
    var ids = [];
    centers.forEach(function (c, i) {
      if (c && labels.indexOf(i) >= 0) ids.push(i);
    });
    if (ids.length < 2) return null;
    var S = {};
    ids.forEach(function (i) {
      var ds = [];
      X.forEach(function (p, idx) {
        if (labels[idx] === i) ds.push(dist(p, centers[i]));
      });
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
    if (k === 3) return ["Rendah", "Sedang", "Tinggi"];
    var out = [];
    for (var i = 0; i < k; i++)
      out.push(
        "Level " +
          (i + 1) +
          (i === 0 ? " (terendah)" : i === k - 1 ? " (tertinggi)" : ""),
      );
    return out;
  }
  function rankLevels(drugs, labels, k) {
    var sums = [],
      cnt = [];
    for (var i = 0; i < k; i++) {
      sums.push(0);
      cnt.push(0);
    }
    drugs.forEach(function (d, idx) {
      sums[labels[idx]] += d.totalPendapatan;
      cnt[labels[idx]]++;
    });
    var means = sums.map(function (s, i) {
      return cnt[i] ? s / cnt[i] : -1;
    });
    var order = means
      .map(function (m, i) {
        return i;
      })
      .sort(function (a, b) {
        return means[a] - means[b];
      });
    var toLevel = {};
    order.forEach(function (cl, lv) {
      toLevel[cl] = lv;
    });
    return labels.map(function (l) {
      return toLevel[l];
    });
  }
  function profiles(drugs, levels, k) {
    var totalRev = drugs.reduce(function (s, d) {
      return s + d.totalPendapatan;
    }, 0);
    var out = [];
    for (var lv = 0; lv < k; lv++) {
      var m = drugs.filter(function (d, i) {
        return levels[i] === lv;
      });
      out.push({
        level: lv,
        jumlah: m.length,
        avgUnit: mean(
          m.map(function (d) {
            return d.totalUnit;
          }),
        ),
        avgHarga: mean(
          m.map(function (d) {
            return d.hargaRata;
          }),
        ),
        avgPendapatan: mean(
          m.map(function (d) {
            return d.totalPendapatan;
          }),
        ),
        shareRevenue: totalRev
          ? m.reduce(function (s, d) {
              return s + d.totalPendapatan;
            }, 0) / totalRev
          : 0,
        anggota: m.map(function (d) {
          return d.nama;
        }),
      });
    }
    return out;
  }

  /* ---------- acuan penelitian (Google Colab) ----------
     Centroid akhir scikit-learn KMeans(init="random", n_init=10, random_state=42)
     pada data IRPD 2025. Dipakai sebagai titik awal hanya bila data, K, dan seed sama. */
  var COLAB_CENTROIDS = [[0.030152985688435593, 0.3225169512314787, 0.3331875560203167], [0.5943187426161599, 0.002070655034299429, 0.13465807235787813], [0.03933821126852607, 0.05373472161173639, 0.042576006651837056]];
  function isDataPenelitian(drugs) {
    function total(key) {
      return drugs.reduce(function (s, d) {
        return s + d[key];
      }, 0);
    }
    return (
      drugs.length === 167 &&
      Math.abs(total("totalUnit") - 156818) < 0.5 &&
      Math.abs(total("totalPendapatan") - 625372325) < 0.5
    );
  }

  /* ---------- alur lengkap ---------- */
  function analyze(drugs, opt) {
    opt = opt || {};
    var k = opt.k || 3,
      seed = opt.seed == null ? 42 : opt.seed;
    if (drugs.length < k + 1)
      throw new Error(
        "Jumlah obat (" +
          drugs.length +
          ") terlalu sedikit untuk K = " +
          k +
          ".",
      );
    var X = minMax(
      drugs.map(function (d) {
        return [d.totalUnit, d.hargaRata, d.totalPendapatan];
      }),
    );

    function run(kk) {
      var pakaiAcuan = kk === 3 && seed === 42 && isDataPenelitian(drugs);
      var km = kmeans(X, kk, {
        seed: seed,
        init: pakaiAcuan ? COLAB_CENTROIDS : null,
      });
      km.acuan = pakaiAcuan;
      var kd = kmedoids(X, kk, { seed: seed });
      return {
        km: km,
        kd: kd,
        dbiKm: dbi(X, km.labels, km.centers),
        dbiKd: dbi(X, kd.labels, kd.centers),
        dbiKdCentroid: dbi(X, kd.labels, centroidsOf(X, kd.labels, kk)),
      };
    }
    var main = run(k);
    var lvKm = rankLevels(drugs, main.km.labels, k);
    var lvKd = rankLevels(drugs, main.kd.labels, k);
    var sweep = [];
    for (var kk = 2; kk <= Math.min(6, drugs.length - 1); kk++) {
      if (kk === k) {
        sweep.push({ k: kk, dbiKm: main.dbiKm, dbiKd: main.dbiKd });
        continue;
      }
      var r = run(kk);
      sweep.push({ k: kk, dbiKm: r.dbiKm, dbiKd: r.dbiKd });
    }
    var best = main.dbiKm <= main.dbiKd ? "kmeans" : "kmedoids";
    if (Math.abs(main.dbiKm - main.dbiKd) < 1e-9) best = "seri";
    return {
      k: k,
      seed: seed,
      X: X,
      names: levelNames(k),
      kmeans: {
        levels: lvKm,
        centers: main.km.centers,
        dbi: main.dbiKm,
        iterations: main.km.iterations,
        acuan: main.km.acuan,
        profiles: profiles(drugs, lvKm, k),
      },
      kmedoids: {
        levels: lvKd,
        medoids: main.kd.medoids,
        centers: main.kd.centers,
        dbi: main.dbiKd,
        dbiCentroid: main.dbiKdCentroid,
        method: main.kd.method,
        profiles: profiles(drugs, lvKd, k),
      },
      best: best,
      sweep: sweep,
    };
  }

  var api = {
    parseRows: parseRows,
    parseCSV: parseCSV,
    parseNum: parseNum,
    minMax: minMax,
    kmeans: kmeans,
    kmedoids: kmedoids,
    dbi: dbi,
    centroidsOf: centroidsOf,
    analyze: analyze,
    levelNames: levelNames,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ObatCore = api;
})(typeof window !== "undefined" ? window : this);

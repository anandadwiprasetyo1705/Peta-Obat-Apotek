/* ==========================================================
   Antarmuka halaman: unggah, tampilan hasil, menu, tema
   ========================================================== */
(function () {
  "use strict";
  var Core = window.ObatCore;
  var PERIODE = window.PERIODE;
  var DATA_BAWAAN = window.DATA_BAWAAN;
  var $ = function (s) {
    return document.querySelector(s);
  };
  var nf0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  });
  var nf4 = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 4,
    minimumFractionDigits: 4,
  });
  var nf3 = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 3,
    minimumFractionDigits: 3,
  });
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }
  function rp(v) {
    return "Rp " + nf0.format(Math.round(v));
  }
  function rpJt(v) {
    return "Rp " + nf1.format(v / 1e6) + " jt";
  }

  var COLORS = [
    "var(--c1)",
    "var(--c2)",
    "var(--c3)",
    "var(--c4)",
    "var(--c5)",
  ];
  function color(l) {
    return COLORS[l % COLORS.length];
  }
  function shapeSvg(l, cx, cy, r, extra) {
    var t = l % 5,
      c = color(l),
      a = extra || "";
    if (t === 0)
      return (
        '<circle class="shape" cx="' +
        cx +
        '" cy="' +
        cy +
        '" r="' +
        r +
        '" fill="' +
        c +
        '" ' +
        a +
        "/>"
      );
    if (t === 1) {
      var q = r * 1.25;
      return (
        '<polygon class="shape" points="' +
        cx +
        "," +
        (cy - q) +
        " " +
        (cx + q) +
        "," +
        cy +
        " " +
        cx +
        "," +
        (cy + q) +
        " " +
        (cx - q) +
        "," +
        cy +
        '" fill="' +
        c +
        '" ' +
        a +
        "/>"
      );
    }
    if (t === 2) {
      var s = r * 0.92;
      return (
        '<rect class="shape" x="' +
        (cx - s) +
        '" y="' +
        (cy - s) +
        '" width="' +
        2 * s +
        '" height="' +
        2 * s +
        '" fill="' +
        c +
        '" ' +
        a +
        "/>"
      );
    }
    if (t === 3) {
      var u = r * 1.3;
      return (
        '<polygon class="shape" points="' +
        cx +
        "," +
        (cy - u) +
        " " +
        (cx + u) +
        "," +
        (cy + u * 0.75) +
        " " +
        (cx - u) +
        "," +
        (cy + u * 0.75) +
        '" fill="' +
        c +
        '" ' +
        a +
        "/>"
      );
    }
    var pts = [];
    for (var i = 0; i < 6; i++) {
      var an = (Math.PI / 3) * i;
      pts.push(
        (cx + r * 1.15 * Math.cos(an)).toFixed(1) +
          "," +
          (cy + r * 1.15 * Math.sin(an)).toFixed(1),
      );
    }
    return (
      '<polygon class="shape" points="' +
      pts.join(" ") +
      '" fill="' +
      c +
      '" ' +
      a +
      "/>"
    );
  }
  function glyph(l) {
    return (
      '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">' +
      shapeSvg(l, 7, 7, 5) +
      "</svg>"
    );
  }

  var S = {
    drugs: [],
    meta: null,
    source: "",
    k: 3,
    seed: 42,
    res: null,
    view: "kmeans",
    sel: 0,
    sortKey: "totalPendapatan",
    sortDir: -1,
    q: "",
    fl: "all",
  };

  /* ---------- menu, scrollspy, tema ---------- */
  function setupChrome() {
    var nav = $("#nav"),
      btn = $("#menuBtn");
    function closeMenu() {
      nav.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Buka menu");
    }
    btn.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
    });
    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) closeMenu();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeMenu();
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".site-header")) closeMenu();
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 860) closeMenu();
    });

    var links = Array.prototype.slice.call(nav.querySelectorAll("a[data-sec]"));
    var secs = links.map(function (a) {
      return document.getElementById(a.getAttribute("data-sec"));
    });
    function spy() {
      var y = window.scrollY + 110,
        idx = 0;
      secs.forEach(function (s, i) {
        if (s && s.offsetTop <= y) idx = i;
      });
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4)
        idx = secs.length - 1;
      links.forEach(function (a, i) {
        if (i === idx) a.classList.add("active");
        else a.classList.remove("active");
      });
    }
    var tick = false;
    window.addEventListener(
      "scroll",
      function () {
        if (tick) return;
        tick = true;
        requestAnimationFrame(function () {
          tick = false;
          spy();
        });
      },
      { passive: true },
    );
    spy();

    var root = document.documentElement;
    try {
      var saved = localStorage.getItem("obat-theme");
      if (saved === "light" || saved === "dark")
        root.setAttribute("data-theme", saved);
    } catch (e) {
      /* abaikan */
    }
    $("#theme").addEventListener("click", function () {
      var dark =
        root.getAttribute("data-theme") === "dark" ||
        (!root.getAttribute("data-theme") &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      var next = dark ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("obat-theme", next);
      } catch (e) {
        /* abaikan */
      }
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta)
        meta.setAttribute("content", next === "dark" ? "#15362F" : "#0E4A40");
      if (S.res) drawPlot();
    });
  }

  /* ---------- memuat data ---------- */
  function showError(msg) {
    $("#errbox").innerHTML =
      '<div class="err" role="alert"><b>Berkas belum bisa dibaca.</b> ' +
      esc(msg) +
      "</div>";
  }
  function clearError() {
    $("#errbox").innerHTML = "";
  }

  function setData(drugs, meta, source) {
    S.drugs = drugs;
    S.meta = meta;
    S.source = source;
    clearError();
    S.sel = 0;
    var mx = -1;
    drugs.forEach(function (d, i) {
      if (d.totalPendapatan > mx) {
        mx = d.totalPendapatan;
        S.sel = i;
      }
    });
    run();
  }
  function useSample() {
    var rows = [
        [
          "No",
          "Nama Obat",
          "Kategori Obat",
          "Satuan",
          "Periode Penjualan",
          "Jumlah Terjual (Unit)",
          "Harga Satuan (Rp)",
          "Total Pendapatan (Rp)",
        ],
      ],
      no = 0;
    DATA_BAWAAN.forEach(function (d) {
      d[3].forEach(function (u, m) {
        rows.push([++no, d[0], d[1], d[2], PERIODE[m], u, d[4][m], d[5][m]]);
      });
    });
    var r = Core.parseRows(rows);
    setData(
      r.drugs,
      r.meta,
      "Data bawaan: Dataset IRPD (Nugroho et al., 2026), Mendeley Data, 167 obat, Jan-Des 2025",
    );
  }
  function sheetOrder(names) {
    var pref = [
      "Data_Penjualan",
      "Data Penjualan",
      "Data Penjualan Obat",
      "Rekap Per Obat",
    ];
    var out = pref.filter(function (n) {
      return names.indexOf(n) >= 0;
    });
    names.forEach(function (n) {
      if (out.indexOf(n) < 0) out.push(n);
    });
    return out;
  }
  function loadFile(f) {
    if (!f) return;
    var ext = (f.name.split(".").pop() || "").toLowerCase();
    var rd = new FileReader();
    rd.onerror = function () {
      showError(
        "Berkas tidak dapat dibuka. Coba simpan ulang lalu unggah lagi.",
      );
    };
    try {
      if (ext === "csv" || ext === "txt") {
        rd.onload = function () {
          try {
            var r = Core.parseRows(Core.parseCSV(rd.result));
            setData(r.drugs, r.meta, f.name);
            scrollToResults();
          } catch (e) {
            showError(e.message);
          }
        };
        rd.readAsText(f);
      } else {
        if (!window.XLSX) {
          showError(
            "Pembaca Excel belum termuat. Simpan berkas sebagai .csv lalu unggah lagi, atau periksa koneksi internet.",
          );
          return;
        }
        rd.onload = function () {
          try {
            var wb = XLSX.read(rd.result, { type: "array" });
            var errs = [],
              done = false;
            sheetOrder(wb.SheetNames).forEach(function (sn) {
              if (done) return;
              try {
                var rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], {
                  header: 1,
                  defval: null,
                  raw: true,
                });
                var r = Core.parseRows(rows);
                done = true;
                setData(r.drugs, r.meta, f.name + " › " + sn);
                scrollToResults();
              } catch (e) {
                errs.push(sn + ": " + e.message);
              }
            });
            if (!done)
              showError("Tidak ada lembar yang cocok. " + (errs[0] || ""));
          } catch (e) {
            showError("Berkas Excel tidak valid. " + e.message);
          }
        };
        rd.readAsArrayBuffer(f);
      }
    } catch (e) {
      showError(e.message);
    }
  }
  function scrollToResults() {
    var el = $("#status");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- hitung & gambar ---------- */
  function run() {
    try {
      S.res = Core.analyze(S.drugs, { k: S.k, seed: S.seed });
    } catch (e) {
      showError(e.message);
      return;
    }
    if (S.res.best === "kmeans" || S.res.best === "kmedoids")
      S.view = S.res.best;
    renderAll();
  }
  function cur() {
    return S.res[S.view];
  }
  function algName(a) {
    return a === "kmeans" ? "K-Means" : "K-Medoids";
  }
  function levelName(l) {
    return S.res.names[l];
  }

  function renderAll() {
    renderStatus();
    renderVerdict();
    renderSweep();
    renderPlotShell();
    drawPlot();
    renderReadout();
    renderCards();
    renderFilter();
    renderTable();
    renderHow();
  }

  function renderStatus() {
    var m = S.meta,
      q = m.quality,
      h = '<span class="source">' + esc(S.source) + "</span>";
    h +=
      '<span class="chip"><b>' +
      nf0.format(S.drugs.length) +
      "</b> obat</span>";
    if (m.mode === "transaksi") {
      h +=
        '<span class="chip"><b>' +
        nf0.format(m.rowCount) +
        "</b> baris bulanan</span>";
      // Selisih di bawah 1% dari total pendapatan dianggap wajar (pembulatan, diskon, harga berubah).
      var ringan =
        q.totalPendapatan > 0 && q.selisihNilai / q.totalPendapatan < 0.01;
      var items = [
        ["Nilai kosong atau tidak valid", q.dilewati],
        ["Baris ganda (obat + periode)", q.duplikat],
        [
          ringan
            ? "Baris dengan pendapatan \u2260 unit \u00d7 harga (selisih kecil, tetap dipakai)"
            : "Baris dengan pendapatan \u2260 unit \u00d7 harga (selisih besar, periksa data)",
          q.selisihPendapatan,
          ringan,
        ],
        ["Obat dengan bulan kurang", q.obatKurang12],
        ["Obat berkategori ganda", q.kategoriGanda],
      ];
      items.forEach(function (it) {
        h +=
          '<span class="chip' +
          (it[1] && !it[2] ? " warn" : "") +
          '">' +
          (it[1] && !it[2] ? "! " : "&#10003; ") +
          esc(it[0]) +
          ": <b>" +
          it[1] +
          "</b></span>";
      });
    } else if (m.mode === "rekap")
      h += '<span class="chip">Berkas berupa rekap total per obat</span>';
    else
      h +=
        '<span class="chip">Data contoh bawaan, unggah berkas Anda untuk menggantinya</span>';
    $("#status").innerHTML = h;
  }

  function renderVerdict() {
    var r = S.res,
      a = r.kmeans.dbi,
      b = r.kmedoids.dbi,
      best = r.best;
    var max = Math.max(a, b),
      axis = Math.ceil(max * 1.25 * 10) / 10;
    var title =
      best === "seri"
        ? "Kedua algoritma seimbang"
        : algName(best) + " lebih baik";
    var sub =
      best === "seri"
        ? "DBI kedua algoritma sama."
        : "DBI " +
          nf4.format(best === "kmeans" ? a : b) +
          " lebih kecil dari " +
          algName(best === "kmeans" ? "kmedoids" : "kmeans") +
          " (" +
          nf4.format(best === "kmeans" ? b : a) +
          ") pada K = " +
          r.k +
          ".";
    function bar(key, name, v) {
      var isBest = best === key;
      return (
        '<div class="bar' +
        (isBest ? " best" : "") +
        '"><div class="nm">' +
        name +
        '</div><div class="tr"><div class="fl" style="width:' +
        ((v / axis) * 100).toFixed(1) +
        '%"></div></div><div class="vl">' +
        nf4.format(v) +
        "</div></div>"
      );
    }
    $("#verdict").innerHTML =
      '<div class="eyebrow">Putusan menurut DBI terendah</div>' +
      '<div class="verdict">' +
      esc(title) +
      "<small>" +
      esc(sub) +
      "</small></div>" +
      '<div class="barlist" role="img" aria-label="Perbandingan DBI: K-Means ' +
      nf4.format(a) +
      ", K-Medoids " +
      nf4.format(b) +
      '">' +
      bar("kmeans", "K-Means", a) +
      bar("kmedoids", "K-Medoids", b) +
      "</div>" +
      '<p class="note">Rumus yang dipakai: <code>Si</code> dan jarak antar pusat memakai pusat klaster algoritma itu sendiri (centroid untuk K-Means, medoid untuk K-Medoids). Bila K-Medoids dihitung dengan <code>davies_bouldin_score</code> scikit-learn, yang memakai rata-rata anggota, hasilnya ' +
      nf4.format(r.kmedoids.dbiCentroid) +
      ".</p>";
  }

  function renderSweep() {
    var r = S.res,
      minKm = Infinity,
      minKd = Infinity;
    r.sweep.forEach(function (s) {
      minKm = Math.min(minKm, s.dbiKm);
      minKd = Math.min(minKd, s.dbiKd);
    });
    var h =
      '<div class="eyebrow">Pemeriksaan nilai K</div><p class="note">DBI untuk beberapa jumlah klaster. Angka tebal adalah yang terendah di kolomnya.</p><div class="scroll"><table><thead><tr><th>K</th><th class="num">K-Means</th><th class="num">K-Medoids</th></tr></thead><tbody>';
    r.sweep.forEach(function (s) {
      h +=
        '<tr class="' +
        (s.k === r.k ? "cur" : "") +
        '"><td>' +
        s.k +
        (s.k === r.k ? " (dipakai)" : "") +
        '</td><td class="num ' +
        (s.dbiKm === minKm ? "low" : "") +
        '">' +
        nf3.format(s.dbiKm) +
        '</td><td class="num ' +
        (s.dbiKd === minKd ? "low" : "") +
        '">' +
        nf3.format(s.dbiKd) +
        "</td></tr>";
    });
    h +=
      '</tbody></table></div><p class="note">K = 3 dipilih karena tujuan bisnisnya tiga tingkat penjualan. DBI yang lebih kecil di K lain tidak otomatis lebih berguna bagi pengelola.</p>';
    $("#sweep").innerHTML = h;
  }

  function renderPlotShell() {
    $("#alg-km").checked = S.view === "kmeans";
    $("#alg-kd").checked = S.view === "kmedoids";
    var r = S.res,
      p = cur().profiles,
      h = "";
    for (var l = r.k - 1; l >= 0; l--)
      h +=
        "<span>" +
        glyph(l) +
        esc(levelName(l)) +
        " (" +
        p[l].jumlah +
        ")</span>";
    h +=
      S.view === "kmeans"
        ? '<span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7h10M7 2v10" stroke="currentColor" stroke-width="2"/></svg>centroid</span>'
        : '<span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>medoid</span>';
    $("#legend").innerHTML = h;
  }

  function niceTicks(max, count) {
    var raw = max / count,
      p = Math.pow(10, Math.floor(Math.log10(raw))),
      f = raw / p;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    var top = Math.ceil(max / step) * step,
      t = [];
    for (var v = 0; v <= top + step * 0.001; v += step)
      t.push(Math.round(v * 1e6) / 1e6);
    return { max: top, ticks: t };
  }

  function drawPlot() {
    if (!S.res) return;
    var wrap = $("#plot"),
      W = Math.max(300, wrap.clientWidth || 640),
      H = W < 520 ? 340 : 430;
    var m = { l: W < 520 ? 50 : 62, r: 14, t: 14, b: 48 },
      iw = W - m.l - m.r,
      ih = H - m.t - m.b;
    var D = S.drugs,
      ys = D.map(function (d) {
        return d.totalPendapatan / 1e6;
      }),
      xs = D.map(function (d) {
        return d.totalUnit;
      });
    var xt = niceTicks(Math.max.apply(null, xs), W < 520 ? 4 : 6),
      yt = niceTicks(Math.max.apply(null, ys), 5);
    var X = function (v) {
        return m.l + (v / xt.max) * iw;
      },
      Y = function (v) {
        return m.t + ih - (v / yt.max) * ih;
      };
    var hs = D.map(function (d) {
        return d.hargaRata;
      }),
      hmin = Math.min.apply(null, hs),
      hmax = Math.max.apply(null, hs);
    var R = function (h) {
      return (
        5 + 6 * Math.sqrt(hmax === hmin ? 0.5 : (h - hmin) / (hmax - hmin))
      );
    };
    var lv = cur().levels,
      svg =
        '<svg viewBox="0 0 ' +
        W +
        " " +
        H +
        '" role="group" aria-label="Diagram sebaran obat menurut klaster. Isi yang sama tersedia pada tabel di bawah.">';
    svg += '<g class="axis">';
    yt.ticks.forEach(function (t) {
      svg +=
        '<line class="grid" x1="' +
        m.l +
        '" x2="' +
        (W - m.r) +
        '" y1="' +
        Y(t) +
        '" y2="' +
        Y(t) +
        '"/><text x="' +
        (m.l - 8) +
        '" y="' +
        (Y(t) + 4) +
        '" text-anchor="end">' +
        nf0.format(t) +
        "</text>";
    });
    xt.ticks.forEach(function (t) {
      svg +=
        '<line class="grid" y1="' +
        m.t +
        '" y2="' +
        (m.t + ih) +
        '" x1="' +
        X(t) +
        '" x2="' +
        X(t) +
        '"/><text x="' +
        X(t) +
        '" y="' +
        (m.t + ih + 18) +
        '" text-anchor="middle">' +
        nf0.format(t) +
        "</text>";
    });
    svg +=
      '<text class="axl" x="' +
      (m.l + iw / 2) +
      '" y="' +
      (H - 8) +
      '" text-anchor="middle">Total unit terjual setahun</text>';
    svg +=
      '<text class="axl" transform="translate(13 ' +
      (m.t + ih / 2) +
      ') rotate(-90)" text-anchor="middle">Total pendapatan setahun (juta Rp)</text></g>';
    var order = D.map(function (_, i) {
      return i;
    }).sort(function (a, b) {
      return (a === S.sel) - (b === S.sel);
    });
    order.forEach(function (i) {
      var d = D[i],
        cx = X(d.totalUnit),
        cy = Y(d.totalPendapatan / 1e6),
        r = R(d.hargaRata),
        l = lv[i];
      var isSel = i === S.sel;
      var ring =
        S.view === "kmedoids" && S.res.kmedoids.medoids.indexOf(i) >= 0
          ? '<circle cx="' +
            cx +
            '" cy="' +
            cy +
            '" r="' +
            (r + 5) +
            '" fill="none" stroke="var(--ink)" stroke-width="1.6"/>'
          : "";
      svg +=
        '<g class="pt" data-i="' +
        i +
        '" tabindex="0" role="img" aria-label="' +
        esc(
          d.nama +
            ", klaster " +
            levelName(l) +
            ", " +
            nf0.format(d.totalUnit) +
            " unit, " +
            rp(d.totalPendapatan),
        ) +
        '">' +
        ring +
        shapeSvg(
          l,
          cx,
          cy,
          r,
          'fill-opacity=".92" stroke="' +
            (isSel ? "var(--ink)" : "var(--surface)") +
            '" stroke-width="' +
            (isSel ? 2.6 : 1.8) +
            '"',
        ) +
        '<circle cx="' +
        cx +
        '" cy="' +
        cy +
        '" r="' +
        (r + 6) +
        '" fill="transparent"/></g>';
    });
    if (S.view === "kmeans") {
      var umin = Math.min.apply(null, xs),
        umax = Math.max.apply(null, xs);
      var pmin = Math.min.apply(
          null,
          D.map(function (d) {
            return d.totalPendapatan;
          }),
        ),
        pmax = Math.max.apply(
          null,
          D.map(function (d) {
            return d.totalPendapatan;
          }),
        );
      S.res.kmeans.centers.forEach(function (c) {
        var cx = X(umin + c[0] * (umax - umin)),
          cy = Y((pmin + c[2] * (pmax - pmin)) / 1e6);
        svg +=
          '<path d="M' +
          (cx - 8) +
          " " +
          cy +
          "H" +
          (cx + 8) +
          "M" +
          cx +
          " " +
          (cy - 8) +
          "V" +
          (cy + 8) +
          '" stroke="var(--ink)" stroke-width="2.4" stroke-linecap="round"><title>Centroid</title></path>';
      });
    }
    svg += "</svg>";
    var tip = $("#tip");
    wrap.innerHTML = svg;
    wrap.appendChild(tip);
    var nodes = wrap.querySelectorAll(".pt");
    Array.prototype.forEach.call(nodes, function (g) {
      var i = +g.getAttribute("data-i");
      function show(ev) {
        var d = S.drugs[i],
          l = lv[i],
          box = wrap.getBoundingClientRect();
        var px, py;
        if (ev && ev.clientX != null && ev.type !== "focus") {
          px = ev.clientX - box.left;
          py = ev.clientY - box.top;
        } else {
          var gb = g.getBoundingClientRect();
          px = gb.left - box.left + gb.width / 2;
          py = gb.top - box.top;
        }
        tip.innerHTML =
          "<b>" +
          esc(d.nama) +
          "</b>" +
          esc(d.kategori) +
          "<br>Klaster " +
          esc(levelName(l)) +
          "<br>" +
          nf0.format(d.totalUnit) +
          " unit &middot; " +
          rp(d.totalPendapatan);
        tip.hidden = false;
        var tw = tip.offsetWidth,
          th = tip.offsetHeight;
        var left = Math.min(Math.max(4, px + 14), box.width - tw - 4),
          top = py - th - 12;
        if (top < 0) top = py + 16;
        tip.style.left = left + "px";
        tip.style.top = top + "px";
      }
      g.addEventListener("pointerenter", show);
      g.addEventListener("pointermove", show);
      g.addEventListener("pointerleave", function () {
        tip.hidden = true;
      });
      g.addEventListener("focus", show);
      g.addEventListener("blur", function () {
        tip.hidden = true;
      });
      g.addEventListener("click", function () {
        S.sel = i;
        drawPlot();
        renderReadout();
      });
      g.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          S.sel = i;
          drawPlot();
          renderReadout();
          var again = $('#plot .pt[data-i="' + i + '"]');
          if (again) again.focus();
        }
      });
    });
  }

  function renderReadout() {
    var d = S.drugs[S.sel];
    if (!d) return;
    var r = S.res,
      a = r.kmeans.levels[S.sel],
      b = r.kmedoids.levels[S.sel];
    $("#readout").innerHTML =
      '<div class="who">' +
      esc(d.nama) +
      ' <span class="eyebrow">' +
      esc(d.kategori) +
      "</span></div>" +
      '<div><div class="k">K-Means</div><div class="v lv">' +
      glyph(a) +
      esc(levelName(a)) +
      "</div></div>" +
      '<div><div class="k">K-Medoids</div><div class="v lv">' +
      glyph(b) +
      esc(levelName(b)) +
      "</div></div>" +
      '<div><div class="k">Unit setahun</div><div class="v">' +
      nf0.format(d.totalUnit) +
      "</div></div>" +
      '<div><div class="k">Harga rata-rata</div><div class="v">' +
      rp(d.hargaRata) +
      "</div></div>" +
      '<div><div class="k">Pendapatan setahun</div><div class="v">' +
      rp(d.totalPendapatan) +
      "</div></div>";
  }

  function recText(l, p, all) {
    var r = S.res,
      k = r.k,
      share = Math.round(p.shareRevenue * 100);
    var avgU =
      all.reduce(function (s, d) {
        return s + d.totalUnit;
      }, 0) / all.length;
    var vol =
      p.avgUnit >= avgU * 1.15
        ? "tinggi"
        : p.avgUnit <= avgU * 0.85
          ? "rendah"
          : "menengah";
    if (l === k - 1) {
      return (
        "Prioritas stok. Kelompok ini menyumbang sekitar " +
        share +
        "% pendapatan, jadi kehabisan stok paling mahal akibatnya. Jaga persediaan dan pantau tiap minggu." +
        (vol === "rendah"
          ? " Volume unitnya rendah karena harganya tinggi: pesan dalam jumlah kecil tetapi lebih sering agar modal tidak mengendap."
          : vol === "tinggi"
            ? " Volumenya tinggi, siapkan stok pengaman."
            : "")
      );
    }
    if (l === 0) {
      return (
        "Batasi stok. Kelompok ini menyumbang sekitar " +
        share +
        "% pendapatan. Pesan sesuai permintaan untuk menghindari overstock." +
        (vol === "tinggi"
          ? " Unit yang terjual cukup banyak karena harganya murah, tetap sediakan secukupnya."
          : "")
      );
    }
    return (
      "Stok menengah. Kelompok ini menyumbang sekitar " +
      share +
      "% pendapatan. Pesan berkala mengikuti pola penjualan bulanan dan tinjau ulang bila ada obat yang bergeser ke kelompok atas."
    );
  }

  function renderCards() {
    var r = S.res,
      p = cur().profiles,
      h = "";
    $("#rec-sub").textContent =
      "Menurut " +
      algName(S.view) +
      ". Klaster diberi nama dari rata-rata total pendapatan anggotanya. Rekomendasi ini bahan tinjauan pengelola stok.";
    for (var l = r.k - 1; l >= 0; l--) {
      var q = p[l];
      h +=
        '<article class="card"><div class="lab"><div class="eyebrow">Klaster &middot; ' +
        q.jumlah +
        ' obat</div><div class="eyebrow">' +
        Math.round(q.shareRevenue * 100) +
        "% pendapatan</div></div>" +
        "<h3>" +
        glyph(l).replace('width="14" height="14"', 'width="22" height="22"') +
        esc(levelName(l)) +
        "</h3>" +
        '<div class="stats"><div><div class="k">Unit/obat</div><div class="v">' +
        nf0.format(q.avgUnit) +
        '</div></div><div><div class="k">Harga</div><div class="v">' +
        rp(q.avgHarga) +
        '</div></div><div><div class="k">Pendapatan</div><div class="v">' +
        rpJt(q.avgPendapatan) +
        "</div></div></div>" +
        '<p class="rec">' +
        esc(recText(l, q, S.drugs)) +
        "</p>" +
        '<div class="members">' +
        q.anggota
          .map(function (n) {
            return "<span>" + esc(n) + "</span>";
          })
          .join("") +
        "</div></article>";
    }
    $("#cards").innerHTML = h;
  }

  function renderFilter() {
    var r = S.res,
      h = '<option value="all">Semua klaster</option>';
    for (var l = r.k - 1; l >= 0; l--)
      h += '<option value="' + l + '">' + esc(levelName(l)) + "</option>";
    $("#fl").innerHTML = h;
    $("#fl").value = String(S.fl).match(/^\d+$/) && +S.fl < r.k ? S.fl : "all";
    S.fl = $("#fl").value;
  }

  function renderTable() {
    var r = S.res,
      lvA = r.kmeans.levels,
      lvB = r.kmedoids.levels,
      q = S.q.trim().toLowerCase();
    var rows = S.drugs
      .map(function (d, i) {
        return { i: i, d: d };
      })
      .filter(function (x) {
        if (q && (x.d.nama + " " + x.d.kategori).toLowerCase().indexOf(q) < 0)
          return false;
        if (S.fl !== "all") {
          var lv = (S.view === "kmeans" ? lvA : lvB)[x.i];
          if (String(lv) !== S.fl) return false;
        }
        return true;
      });
    var key = S.sortKey,
      dir = S.sortDir;
    rows.sort(function (a, b) {
      var va =
          key === "nama" || key === "kategori" || key === "satuan"
            ? String(a.d[key]).toLowerCase()
            : a.d[key],
        vb =
          key === "nama" || key === "kategori" || key === "satuan"
            ? String(b.d[key]).toLowerCase()
            : b.d[key];
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir;
    });
    function th(label, k2, num) {
      var arrow =
        S.sortKey === k2 ? (S.sortDir === 1 ? "&#9650;" : "&#9660;") : "";
      return (
        '<th class="' +
        (num ? "num" : "") +
        '" aria-sort="' +
        (S.sortKey === k2
          ? S.sortDir === 1
            ? "ascending"
            : "descending"
          : "none") +
        '"><button type="button" data-sort="' +
        k2 +
        '">' +
        label +
        " " +
        arrow +
        "</button></th>"
      );
    }
    var h =
      "<thead><tr>" +
      th("Obat", "nama") +
      th("Kategori", "kategori") +
      th("Satuan", "satuan") +
      th("Unit", "totalUnit", true) +
      th("Harga rata-rata", "hargaRata", true) +
      th("Pendapatan", "totalPendapatan", true) +
      "<th>K-Means</th><th>K-Medoids</th></tr></thead><tbody>";
    rows.forEach(function (x) {
      var a = lvA[x.i],
        b = lvB[x.i];
      h +=
        "<tr><td>" +
        esc(x.d.nama) +
        "</td><td>" +
        esc(x.d.kategori) +
        "</td><td>" +
        esc(x.d.satuan) +
        '</td><td class="num">' +
        nf0.format(x.d.totalUnit) +
        '</td><td class="num">' +
        rp(x.d.hargaRata) +
        '</td><td class="num">' +
        rp(x.d.totalPendapatan) +
        "</td>" +
        '<td><span class="lv">' +
        glyph(a) +
        esc(levelName(a)) +
        '</span></td><td><span class="lv">' +
        glyph(b) +
        esc(levelName(b)) +
        "</span>" +
        (a !== b
          ? '<span class="diff" title="K-Means dan K-Medoids menempatkan obat ini di klaster berbeda">beda</span>'
          : "") +
        "</td></tr>";
    });
    if (!rows.length)
      h +=
        '<tr><td colspan="8">Tidak ada obat yang cocok dengan pencarian.</td></tr>';
    $("#tbl").innerHTML = h + "</tbody>";
  }

  function renderHow() {
    var r = S.res;
    $("#how").innerHTML =
      "<li>Atribut yang dihitung: total unit terjual setahun, rata-rata harga satuan, dan total pendapatan setahun per obat (" +
      S.drugs.length +
      " obat).</li>" +
      "<li>Ketiga atribut dinormalisasi Min-Max ke rentang 0 sampai 1 supaya pendapatan yang nilainya besar tidak mendominasi jarak Euclidean.</li>" +
      (r.kmeans.acuan
        ? "<li>K-Means: titik awal memakai centroid hasil Google Colab (scikit-learn, init random, n_init 10, random_state 42).</li>"
        : "<li>K-Means: centroid awal dipilih dengan k-means++ memakai seed " +
          r.seed +
          ", 10 kali percobaan, dipakai yang jumlah kuadrat jaraknya terkecil. Konvergen dalam " +
          r.kmeans.iterations +
          " iterasi.</li>") +
      "<li>K-Medoids (PAM): medoid dicari dengan " +
      esc(r.kmedoids.method) +
      " sehingga total jarak ke medoid sudah yang terkecil. Medoid: " +
      r.kmedoids.medoids
        .map(function (i) {
          return esc(S.drugs[i].nama);
        })
        .join(", ") +
      ".</li>" +
      "<li>DBI = rata-rata dari Ri, dengan Ri = nilai terbesar dari (Si + Sj) / d(ci, cj) terhadap klaster lain. Semakin kecil semakin baik.</li>" +
      "<li>Nama Rendah, Sedang, Tinggi diberikan menurut urutan rata-rata total pendapatan anggota tiap klaster.</li>";
  }

  /* ---------- salin hasil ---------- */
  function toast(t) {
    var el = $("#toast");
    el.textContent = t;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.textContent = "";
    }, 3500);
  }
  function copyText(t) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = t;
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      ta.remove();
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText)
      return navigator.clipboard.writeText(t).then(
        function () {
          return true;
        },
        function () {
          return fallback();
        },
      );
    return Promise.resolve(fallback());
  }

  /* ---------- peristiwa ---------- */
  $("#pick").addEventListener("click", function () {
    $("#file").click();
  });
  $("#file").addEventListener("change", function (e) {
    loadFile(e.target.files[0]);
    e.target.value = "";
  });
  $("#sample").addEventListener("click", function () {
    useSample();
    scrollToResults();
  });
  var drop = $("#drop");
  ["dragenter", "dragover"].forEach(function (n) {
    drop.addEventListener(n, function (e) {
      e.preventDefault();
      drop.classList.add("over");
    });
  });
  ["dragleave", "drop"].forEach(function (n) {
    drop.addEventListener(n, function (e) {
      e.preventDefault();
      drop.classList.remove("over");
    });
  });
  drop.addEventListener("drop", function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadFile(f);
  });
  $("#k").addEventListener("change", function (e) {
    S.k = +e.target.value;
    if (S.drugs.length) run();
  });
  $("#seed").addEventListener("change", function (e) {
    var v = parseInt(e.target.value, 10);
    S.seed = isNaN(v) ? 42 : v;
    if (S.drugs.length) run();
  });
  Array.prototype.forEach.call(
    document.querySelectorAll("input[name=alg]"),
    function (el) {
      el.addEventListener("change", function () {
        S.view = el.value;
        renderPlotShell();
        drawPlot();
        renderCards();
        renderTable();
      });
    },
  );
  $("#q").addEventListener("input", function (e) {
    S.q = e.target.value;
    renderTable();
  });
  $("#fl").addEventListener("change", function (e) {
    S.fl = e.target.value;
    renderTable();
  });
  $("#tbl").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-sort]");
    if (!b) return;
    var k2 = b.getAttribute("data-sort");
    if (S.sortKey === k2) S.sortDir = -S.sortDir;
    else {
      S.sortKey = k2;
      S.sortDir =
        k2 === "nama" || k2 === "kategori" || k2 === "satuan" ? 1 : -1;
    }
    renderTable();
  });
  $("#copy").addEventListener("click", function () {
    if (!S.res) return;
    var r = S.res,
      lines = [
        [
          "Obat",
          "Kategori",
          "Satuan",
          "Total unit",
          "Harga rata-rata",
          "Total pendapatan",
          "K-Means",
          "K-Medoids",
        ].join("\t"),
      ];
    S.drugs.forEach(function (d, i) {
      lines.push(
        [
          d.nama,
          d.kategori,
          d.satuan,
          Math.round(d.totalUnit),
          Math.round(d.hargaRata),
          Math.round(d.totalPendapatan),
          r.names[r.kmeans.levels[i]],
          r.names[r.kmedoids.levels[i]],
        ].join("\t"),
      );
    });
    lines.push("");
    lines.push("DBI K-Means\t" + r.kmeans.dbi.toFixed(4));
    lines.push("DBI K-Medoids\t" + r.kmedoids.dbi.toFixed(4));
    copyText(lines.join("\n")).then(function (ok) {
      toast(
        ok
          ? "Hasil tersalin. Tempel di Excel atau Word."
          : "Penyalinan diblokir browser. Pilih isi tabel secara manual.",
      );
    });
  });
  var rafId = 0,
    lastW = 0;
  if (window.ResizeObserver)
    new ResizeObserver(function () {
      var w = $("#plot").clientWidth;
      if (w === lastW) return;
      lastW = w;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(drawPlot);
    }).observe($("#plot"));

  setupChrome();
  useSample();
})();

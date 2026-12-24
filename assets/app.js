/* =====================================================================
   বাইতুস সালাম জামে মসজিদ — Smart Financial Transparency & Portal App
   100% compatible with existing Supabase schema (table: site, id=1,
   storage bucket: docs) and preserves every existing entry & link.
   ===================================================================== */

(() => {
  "use strict";

  const CFG = window.MOSQUE_CONFIG || {};
  const IC = window.ISLAMIC_CONTENT || { HIJRI_MONTHS: [], OCCASIONS: {}, DAILY_NOTES: [], EDUCATION: {} };
  const CACHE_KEY = "baitus_salam_site_cache_v2";
  const THEME_KEY = "baitus_salam_theme";
  const PRAYER_CUSTOM_KEY = "baitus_salam_prayer_custom_v1";
  const HIJRI_OFFSET_KEY = "baitus_salam_hijri_offset_v1";
  const GALLERY_PENDING_KEY = "baitus_salam_gallery_pending_v1";
  const GOV = "সরকারি অনুদান";
  const MEMBER_LABEL = "মুসল্লি মাসিক চাঁদা";
  const MS = ["জানু", "ফেব্রু", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টে", "অক্টো", "নভে", "ডিসে"];
  const DONUT_COLORS = ["#0e5a3e", "#1d5b9b", "#a97b22", "#2d8a68", "#4d7fb8", "#c28f33", "#648b7c", "#9e5446"];

  const FIX = {
    mosque: CFG.MOSQUE_NAME || "বাইতুস সালাম জামে মসজিদ",
    address: CFG.MOSQUE_ADDRESS || "রামজীবন, মন্ডলপাড়া, সদর, লালমনিরহাট"
  };

  const sb = window.supabase && window.supabase.createClient && CFG.SB_URL && CFG.SB_KEY
    ? window.supabase.createClient(CFG.SB_URL, CFG.SB_KEY)
    : null;

  /* ---------- Safe State Init (Cache -> Embedded Fallback -> Live Supabase) ---------- */
  const clone = obj => JSON.parse(JSON.stringify(obj));

  function loadInitialState() {
    let base = clone(CFG.INITIAL_STATE || {});
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.entries) && parsed.entries.length >= 0) {
          base = Object.assign({}, base, parsed);
        }
      }
    } catch (_) { /* ignore storage errors */ }
    return base;
  }

  let S = loadInitialState();
  let dataSource = "cached"; // "cached" | "live" | "offline"
  let isSyncing = true;

  function norm() {
    Object.assign(S, FIX);
    ["entries", "staff", "committee", "assets", "donate", "docs", "subs", "folders", "members", "pays", "gallery"].forEach(k => {
      if (!Array.isArray(S[k])) S[k] = [];
    });
    if (S.docs.length) {
      S.folders.push({ name: "পুরনো নথি", files: S.docs });
      S.docs = [];
    }
    S.folders.forEach(f => { if (!Array.isArray(f.files)) f.files = []; });
    if (S.subs.length) {
      S.subs.forEach(s => {
        let m = S.members.find(x => x.name === s.name);
        if (!m) {
          m = { id: "m" + Date.now().toString(36) + S.members.length, name: s.name, phone: "", address: "", monthly: Number(s.amount) || 0 };
          S.members.push(m);
        }
        S.pays.push({ mid: m.id, month: s.month, amount: Number(s.amount) || 0, date: s.month + "-01" });
      });
      S.subs = [];
    }
    if (!S.mapUrl) S.mapUrl = CFG.MAP_URL;
    S.target = Number(S.target) || 0;
    S.about = S.about || "";
    S.cashier = S.cashier || CFG.DEFAULT_CASHIER;
    if (S.sig === undefined) S.sig = CFG.DEFAULT_SIG || "";
    if (S.govLogo === undefined) S.govLogo = CFG.DEFAULT_LOGO || "";
    if (!S.rates || typeof S.rates !== "object") S.rates = { gold: 11976, silver: 150 };
    S.rates.gold = Number(S.rates.gold) || 11976;
    S.rates.silver = Number(S.rates.silver) || 150;
    S.subsPublic = !!S.subsPublic;
    S.sample = false;
  }
  norm();

  /* ---------- UI State ---------- */
  let view = "dash";
  let edit = false;
  let dashMode = "all"; // "all" | "year:<yyyy>" | "m3"
  let mode = "month";   // "week" | "month" | "year" | "all"
  let selectedPeriod = "";
  let ledgerSearch = "";
  let ledgerType = "all"; // "all" | "i" | "s" | "e"
  let docFolder = -1;
  let mSearch = "";
  let mFilter = "all"; // "all" | "paid" | "due"
  let msYear = new Date().getFullYear();
  let msQ = Math.floor(new Date().getMonth() / 3);
  let adminSearch = "";
  let eduTab = "namaz"; // "namaz" | "wudu" | "roza" | "zakat"
  let previewOccasion = ""; // "" (auto) | occasion id | "none"
  let welcomePopupShown = false;
  let activeNoteOffset = 0;
  let galleryRemote = [];
  let galleryRemoteReady = false; // true when Supabase public.gallery table exists
  let galleryLoading = false;

  /* ---------- DOM Helpers ---------- */
  const $ = id => document.getElementById(id);

  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "string") el.setAttribute("style", v);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
    kids.flat(Infinity).forEach(c => {
      if (c === undefined || c === null || c === false) return;
      el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return el;
  }

  function svgEl(tag, attrs = {}, ...kids) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v !== undefined && v !== null) el.setAttribute(k, String(v));
    }
    kids.forEach(c => { if (c) el.appendChild(c); });
    return el;
  }

  /* ---------- Formatting Helpers ---------- */
  const fmt = n => "৳ " + Math.round(Number(n) || 0).toLocaleString("bn-BD");
  const fmtExact = n => {
    const num = Number(n) || 0;
    return "৳ " + num.toLocaleString("bn-BD", Number.isInteger(num) ? {} : { maximumFractionDigits: 2 });
  };
  const bn = n => Number(n).toLocaleString("bn-BD");
  const yb = y => Number(y).toLocaleString("bn-BD", { useGrouping: false });
  const tot = arr => arr.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const p2 = n => String(n).padStart(2, "0");
  const P = s => { const [a, b, c] = String(s).split("-").map(Number); return new Date(a, b - 1, c); };
  const iso = d => d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
  const dmyStr = d => p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear();
  const digitsEn = s => String(s).trim().replace(/[০-৯]/g, c => "০১২৩৪৫৬৭৮৯".indexOf(c));
  const parseDMY = s => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(digitsEn(s));
    if (!m) return null;
    const d = +m[1], mo = +m[2], y = +m[3];
    const dt = new Date(y, mo - 1, d);
    if (dt.getDate() !== d || dt.getMonth() !== mo - 1) return null;
    return iso(dt);
  };
  const dm = d => d.toLocaleDateString("bn-BD", { day: "numeric", month: "long" });
  const dmy = d => d.toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" });
  const shortMonth = ym => {
    const [y, m] = ym.split("-").map(Number);
    return MS[(m - 1) % 12] + " '" + yb(String(y).slice(-2));
  };

  const toArDigits = s => String(s).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[+d]);
  const toBnDigits = s => String(s).replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[+d]);

  function getDhakaParts(date = new Date()) {
    try {
      const f = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Dhaka",
        year: "numeric", month: "numeric", day: "numeric",
        hour: "numeric", minute: "numeric", second: "numeric",
        weekday: "short", hour12: false
      });
      const map = {};
      f.formatToParts(date).forEach(p => { if (p.type !== "literal") map[p.type] = p.value; });
      const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      return {
        year: Number(map.year),
        month: Number(map.month),
        day: Number(map.day),
        hour: Number(map.hour) % 24,
        minute: Number(map.minute),
        second: Number(map.second),
        weekday: wdMap[map.weekday] ?? date.getDay()
      };
    } catch (_) {
      return {
        year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(),
        hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds(),
        weekday: date.getDay()
      };
    }
  }

  function getHijriOffset() {
    try {
      const local = localStorage.getItem(HIJRI_OFFSET_KEY);
      if (local !== null && local !== "" && !isNaN(Number(local))) return Number(local);
    } catch (_) {}
    if (typeof S.hijriOffset === "number" && !isNaN(S.hijriOffset)) return S.hijriOffset;
    return -1; // Bangladesh moon-sighting default relative to Umm al-Qura
  }

  function setHijriOffset(val) {
    const n = Math.max(-2, Math.min(2, Number(val) || 0));
    S.hijriOffset = n;
    try { localStorage.setItem(HIJRI_OFFSET_KEY, String(n)); } catch (_) {}
  }

  // Fallback Kuwaiti tabular Islamic calendar (used only if Intl lacks islamic-umalqura)
  function gregorianToHijriFallback(y, m, d) {
    let jd = Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4)
      + Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12)
      - Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4)
      + d - 32075;
    let l = jd - 1948440 + 10632;
    let n = Math.floor((l - 1) / 10631);
    l = l - 10631 * n + 354;
    let j = (Math.floor((10985 - l) / 5316)) * (Math.floor((50 * l) / 17719))
      + (Math.floor(l / 5670)) * (Math.floor((43 * l) / 15238));
    l = l - (Math.floor((30 - j) / 15)) * (Math.floor((17719 * j) / 50))
      - (Math.floor(j / 16)) * (Math.floor((15238 * j) / 43)) + 29;
    const hm = Math.floor((24 * l) / 709);
    const hd = l - Math.floor((709 * hm) / 24);
    const hy = 30 * n + j - 30;
    return { day: hd, month: hm, year: hy };
  }

  function getHijriParts(date = new Date()) {
    const offset = getHijriOffset();
    const adj = new Date(date.getTime() + offset * 86400000);
    let hDay = 1, hMonth = 1, hYear = 1448;
    try {
      const f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
        timeZone: "Asia/Dhaka", day: "numeric", month: "numeric", year: "numeric"
      });
      const map = {};
      f.formatToParts(adj).forEach(p => { if (p.type !== "literal") map[p.type] = p.value; });
      if (map.day && map.month && map.year) {
        hDay = Number(map.day);
        hMonth = Number(map.month);
        hYear = Number(String(map.year).replace(/[^\d]/g, ""));
      } else {
        throw new Error("missing parts");
      }
    } catch (_) {
      const dp = getDhakaParts(adj);
      const fb = gregorianToHijriFallback(dp.year, dp.month, dp.day);
      hDay = fb.day; hMonth = fb.month; hYear = fb.year;
    }
    const mObj = (IC.HIJRI_MONTHS && IC.HIJRI_MONTHS[hMonth - 1]) || { bn: "রজব", ar: "رَجَب", note: "" };
    return { day: hDay, month: hMonth, year: hYear, monthBn: mObj.bn, monthAr: mObj.ar, monthNote: mObj.note || "" };
  }

  function hijriDateStr(date = new Date()) {
    const p = getHijriParts(date);
    return `${toBnDigits(p.day)} ${p.monthBn} ${toBnDigits(p.year)} হিজরি`;
  }

  function hijriArabicStr(date = new Date()) {
    const p = getHijriParts(date);
    return `${toArDigits(p.day)} ${p.monthAr} ${toArDigits(p.year)} هـ`;
  }

  function hijriDualStr(date = new Date()) {
    const p = getHijriParts(date);
    return `${toBnDigits(p.day)} ${p.monthBn}, ${toBnDigits(p.year)} হিজরি · ${toArDigits(p.day)} ${p.monthAr} ${toArDigits(p.year)} هـ`;
  }

  function detectOccasion(date = new Date()) {
    if (edit && previewOccasion === "none") return null;
    if (edit && previewOccasion && IC.OCCASIONS && IC.OCCASIONS[previewOccasion]) {
      return IC.OCCASIONS[previewOccasion];
    }
    const hp = getHijriParts(date);
    const dp = getDhakaParts(date);
    const occ = IC.OCCASIONS || {};
    if (hp.month === 10 && hp.day >= 1 && hp.day <= 3) return occ["eid-fitr"] || null;
    if (hp.month === 12 && hp.day >= 10 && hp.day <= 13) return occ["eid-adha"] || null;
    if (hp.month === 12 && hp.day === 9) return occ["arafah"] || null;
    if (hp.month === 9 && [21, 23, 25, 27, 29].includes(hp.day)) return occ["shab-e-qadr"] || occ["ramadan"] || null;
    if (hp.month === 9) return occ["ramadan"] || null;
    if (hp.month === 3 && hp.day === 12) return occ["milad"] || null;
    if (hp.month === 8 && hp.day === 15) return occ["shab-e-barat"] || null;
    if (hp.month === 7 && hp.day === 27) return occ["shab-e-miraj"] || null;
    if (hp.month === 1 && hp.day === 10) return occ["ashura"] || null;
    if (hp.month === 1 && hp.day === 1) return occ["muharram"] || null;
    if (dp.weekday === 5) return occ["jumuah"] || null;
    return null;
  }

  function applyOccasionTheme() {
    const occ = detectOccasion(new Date());
    if (occ && occ.theme) document.documentElement.setAttribute("data-occasion", occ.theme);
    else document.documentElement.removeAttribute("data-occasion");
    return occ;
  }

  function getDayOfYearDhaka(date = new Date()) {
    const dp = getDhakaParts(date);
    const utcNow = Date.UTC(dp.year, dp.month - 1, dp.day);
    const utcStart = Date.UTC(dp.year, 0, 0);
    return Math.floor((utcNow - utcStart) / 86400000);
  }

  function getDailyNote(offset = 0) {
    const notes = IC.DAILY_NOTES || [];
    if (!notes.length) return null;
    const base = getDayOfYearDhaka(new Date());
    const idx = (((base + offset) % notes.length) + notes.length) % notes.length;
    return { note: notes[idx], index: idx, total: notes.length };
  }

  const key = {
    week: s => { const d = P(s); d.setDate(d.getDate() - (d.getDay() + 1) % 7); return iso(d); },
    month: s => s.slice(0, 7),
    year: s => s.slice(0, 4),
    all: () => "all"
  };

  const label = {
    week: k => { const a = P(k), b = new Date(a); b.setDate(b.getDate() + 6); return dm(a) + " – " + dm(b); },
    month: k => P(k + "-01").toLocaleDateString("bn-BD", { month: "long", year: "numeric" }),
    year: k => yb(k) + " সাল",
    all: () => "শুরু থেকে সর্বমোট"
  };

  const MN = { week: "সাপ্তাহিক", month: "মাসিক", year: "বাৎসরিক", all: "সম্পূর্ণ" };
  const RN = { week: "সাপ্তাহিক", month: "মাসিক", year: "বাৎসরিক", m3: "গত ৩ মাস", m6: "গত ৬ মাস", all: "সর্বমোট (সম্পূর্ণ)" };
  const TYPE = { s: "বেতন", e: "খরচ", i: "আয়" };
  const INC = [
    { v: "kouta", l: "কৌটা থেকে কালেকশন" },
    { v: "dhaka", l: "ঢাকা থেকে কালেকশন" },
    { v: "chal", l: "চাল থেকে কালেকশন", ask: "কত কেজি চাল বা বিবরণ?" },
    { v: "jomi", l: "জমি থেকে আয়", ask: "সংগ্রাহকের নাম (ঐচ্ছিক)", pre: "সংগ্রাহক: ", opt: true },
    { v: "chada", l: "মাসিক চাঁদা", ask: "কার মাধ্যমে কালেকশন হলো (নাম)?", pre: "সংগ্রাহক: " },
    { v: "govt", l: GOV, ask: "কোন দপ্তর/প্রকল্প থেকে?" },
    { v: "other", l: "অন্যান্য", ask: "কোথা থেকে এসেছে?" }
  ];

  /* ---------- Smart Display Name Normalization (ZERO math changes!) ---------- */
  function normalizeRole(role) {
    const r = String(role || "").trim();
    if (r === "ক্যাসিয়ার" || r === "ক্যাসিয়ার") return "ক্যাশিয়ার";
    if (r === "সাবেক ক্যাশিয়ার" || r === "সাবেক ক্যাশিয়ার") return "সাবেক ক্যাশিয়ার";
    if (r === "মুয়াজ্জিন") return "মুয়াজ্জিন";
    if (r === "পেশ") return "পেশ ইমাম";
    return r;
  }

  function normalizePersonName(name) {
    const n = String(name || "").trim();
    if (n === "আয়ুব আলি" || n === "আয়ুব আলি") return "মোঃ আয়ুব আলী";
    if (n === "মোঃ আয়ুব আলী") return "মোঃ আয়ুব আলী";
    if (n === "হাবিবুল্লাহ") return "মোঃ হাবিবুল্লাহ";
    if (n === "জয়নাল আবেদীন") return "জয়নাল আবেদীন";
    return n;
  }

  function cleanEntry(raw, idx = -1, isMemberPay = false) {
    const date = String(raw[0] || "");
    const type = String(raw[1] || "i");
    const rawCat = String(raw[2] || "").trim();
    const amount = Number(raw[3]) || 0;
    const rawNote = String(raw[4] || "").trim();

    let cat = rawCat;
    let note = rawNote;

    if (type === "i") {
      if (rawCat === "ঢাকা") cat = "ঢাকা থেকে কালেকশন";
      else if (rawCat === "জমি থেকে আয় এরশাদুল" || rawCat === "জমি থেকে আয় এরশাদুল") {
        cat = "জমি থেকে আয়";
        note = note || "সংগ্রাহক: এরশাদুল";
      } else if (rawCat === "আগের ক্যাশিয়ার ক্যাশ দিয়েছে" || rawCat === "আগের ক্যাশিয়ার ক্যাশ দিয়েছে") {
        cat = "সাবেক ক্যাশিয়ার থেকে প্রাপ্ত জের";
      } else if (rawCat === "মুয়াজ্জিন কালেকশন") {
        cat = "মুয়াজ্জিন কালেকশন";
      } else if (rawCat === "চাল থেকে কালেকশন") {
        cat = "চাল থেকে কালেকশন";
      } else if (rawCat === "কৌটা থেকে কালেকশন") {
        cat = "কৌটা থেকে কালেকশন";
      }
      if (note) note = note.replace(/আয়/g, "আয়");
    } else if (type === "s") {
      if (rawCat === "খতিব" || rawCat === "ইমাম খতিব") {
        cat = "ইমাম খতিব";
        note = normalizePersonName(rawNote);
      } else if (rawCat === "পেশ") {
        cat = "পেশ ইমাম";
        note = rawNote === "ইমাম" ? "পেশ ইমাম" : normalizePersonName(rawNote);
      } else if (rawCat === "আগস্টের ২০০০+১৫০০") {
        cat = "পেশ ইমাম";
        note = "আগস্টের ২০০০+১৫০০";
      } else if (rawCat === "মুয়াজ্জিন" || rawCat === "মুয়াজ্জিন") {
        cat = "মুয়াজ্জিন";
        note = normalizePersonName(rawNote);
      } else {
        cat = normalizeRole(rawCat);
        note = normalizePersonName(rawNote);
      }
    } else if (type === "e") {
      if (rawCat === "মুয়াজ্জিন কালেকশন এর পার্সেন্টেজ") cat = "মুয়াজ্জিন কালেকশন পার্সেন্টেজ";
      else if (rawCat === "মাইক ভালো করতে") cat = "মাইক মেরামত";
    }

    return { date, type, rawCat, rawNote, cat, note, amount, idx, isMemberPay };
  }

  function ALL() {
    const base = S.entries.map((e, i) => cleanEntry(e, i, false));
    const by = new Map();
    S.pays.forEach(p => {
      const cur = by.get(p.date) || { sum: 0, count: 0 };
      cur.sum += Number(p.amount) || 0;
      cur.count++;
      by.set(p.date, cur);
    });
    const extra = [...by].map(([d, { sum, count }]) =>
      cleanEntry([d, "i", MEMBER_LABEL, sum, bn(count) + " জন"], -1, true)
    );
    return base.concat(extra);
  }

  function groupCats(rows) {
    const m = new Map();
    rows.forEach(r => {
      const g = m.get(r.cat) || { label: r.cat, amount: 0, count: 0, notes: new Set() };
      g.amount += r.amount;
      g.count++;
      if (r.note) g.notes.add(r.note);
      m.set(r.cat, g);
    });
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }

  function getMonthlyTarget() {
    if (S.target > 0) return S.target;
    return S.staff.reduce((s, x) => s + (Number(x.salary) || 0), 0);
  }

  /* ---------- Accurate Solar Prayer Times + Open Custom Editor (Lalmonirhat Sadar, UTC+6, Hanafi) ---------- */
  const PRAYER_META = [
    { id: "fajr", name: "ফজর", gen: "ফজরের", icon: "🌅" },
    { id: "dhuhr", name: "যোহর", gen: "যোহরের", icon: "☀️" },
    { id: "asr", name: "আসর", gen: "আসরের", icon: "🌤️" },
    { id: "maghrib", name: "মাগরিব", gen: "মাগরিবের", icon: "🌇" },
    { id: "isha", name: "এশা", gen: "এশার", icon: "🌙" }
  ];

  function hijriDualNode(date = new Date()) {
    const frag = document.createDocumentFragment();
    frag.append(
      h("span", { dir: "ltr" }, hijriDateStr(date)),
      h("span", { class: "hijri-sep", "aria-hidden": "true" }, " · "),
      h("span", { dir: "rtl", lang: "ar", class: "ar-font" }, hijriArabicStr(date))
    );
    return frag;
  }

  const minToHHMM = m => {
    const wrap = ((Math.round(m) % 1440) + 1440) % 1440;
    return p2(Math.floor(wrap / 60)) + ":" + p2(wrap % 60);
  };

  const hhmmToMin = str => {
    if (!str || typeof str !== "string") return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
    if (!m) return null;
    const hh = Number(m[1]), mm = Number(m[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  };

  const fmtMinBn = (m, withPeriod = false) => {
    const wrap = ((Math.round(m) % 1440) + 1440) % 1440;
    const hh = Math.floor(wrap / 60), mm = wrap % 60;
    const h12 = hh % 12 || 12;
    const time = toBnDigits(h12) + ":" + toBnDigits(p2(mm));
    if (!withPeriod) return time;
    const per = hh < 4 ? "রাত" : hh < 6 ? "ভোর" : hh < 12 ? "সকাল" : hh < 15 ? "দুপুর" : hh < 18 ? "বিকাল" : hh < 20 ? "সন্ধ্যা" : "রাত";
    return per + " " + time;
  };

  const fmtDurBn = mins => {
    const m = Math.max(0, Math.round(mins));
    const h = Math.floor(m / 60), r = m % 60;
    if (h > 0 && r > 0) return `${toBnDigits(h)} ঘণ্টা ${toBnDigits(r)} মিনিট`;
    if (h > 0) return `${toBnDigits(h)} ঘণ্টা`;
    return `${toBnDigits(r)} মিনিট`;
  };

  function calcDefaultPrayerMinutes(date = new Date()) {
    const lat = Number(CFG.LAT) || 25.9165;
    const lng = Number(CFG.LNG) || 89.4500;
    const tz = 6; // Asia/Dhaka UTC+6

    const dayOfYear = getDayOfYearDhaka(date);
    const D2R = Math.PI / 180;
    const R2D = 180 / Math.PI;

    const gamma = (2 * Math.PI / 365) * (dayOfYear - 1);
    const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma)
      - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
    const decl = (0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma)
      - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma)
      - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma)) * R2D;

    const solarNoonMin = 720 - 4 * lng - eqTime + tz * 60;

    function hourAngle(altDeg) {
      const cosH = (Math.sin(altDeg * D2R) - Math.sin(lat * D2R) * Math.sin(decl * D2R)) /
        (Math.cos(lat * D2R) * Math.cos(decl * D2R));
      return Math.acos(Math.max(-1, Math.min(1, cosH))) * R2D * 4;
    }

    const asrAlt = Math.atan(1 / (2 + Math.tan(Math.abs(lat - decl) * D2R))) * R2D;
    const fajr = Math.round(solarNoonMin - hourAngle(-18));
    const sunrise = Math.round(solarNoonMin - hourAngle(-0.833));
    const dhuhr = Math.round(solarNoonMin + 2);
    const asr = Math.round(solarNoonMin + hourAngle(asrAlt));
    const maghrib = Math.round(solarNoonMin + hourAngle(-0.833) + 1);
    const isha = Math.round(solarNoonMin + hourAngle(-18));

    return {
      fajr: { start: fajr, end: sunrise, jamaat: "" },
      sunrise: { start: sunrise },
      dhuhr: { start: dhuhr, end: asr, jamaat: "" },
      asr: { start: asr, end: maghrib, jamaat: "" },
      maghrib: { start: maghrib, end: isha, jamaat: "" },
      isha: { start: isha, end: 30, jamaat: "" } // 00:30 AM default end time (customizable by anyone)
    };
  }

  function loadCustomPrayerTimes() {
    try {
      const raw = localStorage.getItem(PRAYER_CUSTOM_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (_) {}
    if (S.prayerTimes && typeof S.prayerTimes === "object") return S.prayerTimes;
    return null;
  }

  function saveCustomPrayerTimes(obj) {
    try { localStorage.setItem(PRAYER_CUSTOM_KEY, JSON.stringify(obj)); } catch (_) {}
    S.prayerTimes = obj;
  }

  function resetCustomPrayerTimes() {
    try { localStorage.removeItem(PRAYER_CUSTOM_KEY); } catch (_) {}
    delete S.prayerTimes;
  }

  function isInInterval(nowMin, startMin, endMin) {
    if (startMin === endMin) return false;
    if (startMin < endMin) return nowMin >= startMin && nowMin < endMin;
    // Crosses midnight (e.g. Isha 18:39 -> 00:30)
    return nowMin >= startMin || nowMin < endMin;
  }

  function minutesUntil(fromMin, toMin) {
    return ((toMin - fromMin) % 1440 + 1440) % 1440;
  }

  function calcPrayerTimes(date = new Date()) {
    const def = calcDefaultPrayerMinutes(date);
    const custom = loadCustomPrayerTimes();
    const isCustom = !!(custom && Object.keys(custom).length);

    const resolve = (id, field) => {
      if (custom && custom[id] && custom[id][field]) {
        const m = hhmmToMin(custom[id][field]);
        if (m !== null) return m;
      }
      return def[id][field];
    };

    const sunriseMin = resolve("sunrise", "start");
    const prayers = PRAYER_META.map(meta => {
      const start = resolve(meta.id, "start");
      const end = resolve(meta.id, "end");
      const jamaat = (custom && custom[meta.id] && custom[meta.id].jamaat) ? String(custom[meta.id].jamaat).trim() : "";
      const jamaatMin = hhmmToMin(jamaat);
      return {
        id: meta.id,
        name: meta.name,
        gen: meta.gen,
        icon: meta.icon,
        start, end,
        startHHMM: minToHHMM(start),
        endHHMM: minToHHMM(end),
        label: fmtMinBn(start),
        startFull: fmtMinBn(start, true),
        endLabel: fmtMinBn(end),
        endFull: fmtMinBn(end, true),
        jamaatHHMM: jamaat,
        jamaatLabel: jamaatMin !== null ? fmtMinBn(jamaatMin) : jamaat
      };
    });

    const dp = getDhakaParts(date);
    const nowMin = dp.hour * 60 + dp.minute;

    // Determine active prayer waqt (supports midnight wrap like Isha 18:39 -> 00:30)
    let current = prayers.find(p => isInInterval(nowMin, p.start, p.end)) || null;
    // Determine next upcoming prayer start (chronologically soonest start strictly after nowMin)
    let next = null;
    if (current) {
      const cIdx = prayers.findIndex(p => p.id === current.id);
      next = prayers[(cIdx + 1) % prayers.length];
    } else {
      let bestDist = 9999;
      prayers.forEach(p => {
        const d = minutesUntil(nowMin, p.start);
        if (d > 0 && d < bestDist) { bestDist = d; next = p; }
      });
      if (!next) next = prayers[0];
    }

    const remMin = current ? minutesUntil(nowMin, current.end) : minutesUntil(nowMin, next.start);
    const remText = fmtDurBn(remMin);

    let statusTitle = "";
    let statusSub = "";
    let chipText = "";
    if (current) {
      statusTitle = `এখন ${current.gen} ওয়াক্ত চলছে (${current.endFull} পর্যন্ত)`;
      statusSub = `ওয়াক্ত শেষ হলে ${next.gen} ওয়াক্ত শুরু ${next.startFull} টায় · বাকি ${remText}`;
      chipText = `এখন ${current.gen} ওয়াক্ত চলছে — ${current.endLabel} পর্যন্ত · বাকি ${remText}`;
    } else {
      const afterText = (nowMin >= hhmmToMin(prayers[4].endHHMM) && nowMin < prayers[0].start)
        ? "এশার ওয়াক্ত শেষ হয়েছে"
        : (nowMin >= sunriseMin && nowMin < prayers[1].start)
          ? "ফজরের ওয়াক্ত শেষ (সূর্যোদয়)"
          : "পরবর্তী ওয়াক্তের অপেক্ষায়";
      statusTitle = `${afterText} · এরপর ${next.gen} ওয়াক্ত শুরু ${next.startFull} টায়`;
      statusSub = `${next.name} শুরু হতে বাকি ${remText}`;
      chipText = `${next.name} শুরু: ${next.label} · বাকি ${remText}`;
    }

    // Also provide 6-slot list (5 prayers + sunrise) for the Prayer Times card
    const list = [
      Object.assign({}, prayers[0], { isCurrent: current?.id === "fajr", isNext: !current && next?.id === "fajr" }),
      { id: "sunrise", name: "সূর্যোদয়", icon: "🌄", start: sunriseMin, label: fmtMinBn(sunriseMin), startFull: fmtMinBn(sunriseMin, true), endLabel: "", endFull: "", jamaatLabel: "", isCurrent: false, isNext: false },
      Object.assign({}, prayers[1], { isCurrent: current?.id === "dhuhr", isNext: !current && next?.id === "dhuhr" }),
      Object.assign({}, prayers[2], { isCurrent: current?.id === "asr", isNext: !current && next?.id === "asr" }),
      Object.assign({}, prayers[3], { isCurrent: current?.id === "maghrib", isNext: !current && next?.id === "maghrib" }),
      Object.assign({}, prayers[4], { isCurrent: current?.id === "isha", isNext: !current && next?.id === "isha" })
    ];

    return {
      list, prayers, sunriseMin, sunriseLabel: fmtMinBn(sunriseMin),
      sunriseHHMM: minToHHMM(sunriseMin),
      current, next, remMin, remText,
      statusTitle, statusSub, chipText,
      nowLabel: fmtMinBn(nowMin, true),
      isCustom
    };
  }

  function openPrayerEditModal() {
    const pt = calcPrayerTimes(new Date());
    const isAdmin = !!edit;
    const rows = pt.prayers.map(p => ({
      id: p.id,
      name: p.name,
      start: h("input", { type: "time", value: p.startHHMM, disabled: !isAdmin }),
      end: h("input", { type: "time", value: p.endHHMM, disabled: !isAdmin }),
      jamaat: h("input", { type: "time", value: p.jamaatHHMM || "" })
    }));
    const sunriseIn = h("input", { type: "time", value: pt.sunriseHHMM, disabled: !isAdmin });
    const hijriOffSel = h("select", { disabled: !isAdmin },
      [[-2, "−২ দিন"], [-1, "−১ দিন (বাংলাদেশ ডিফল্ট)"], [0, "০ (সৌদি/উম্মুল কুরা)"], [1, "+১ দিন"], [2, "+২ দিন"]].map(([v, l]) =>
        h("option", { value: String(v), selected: getHijriOffset() === v }, l)
      )
    );

    const grid = h("div", { class: "pt-edit-grid" },
      h("div", { class: "pt-edit-head" }, h("span", {}, "ওয়াক্ত"), h("span", {}, "শুরু"), h("span", {}, "শেষ"), h("span", {}, "জামাত")),
      ...rows.map(r => h("div", { class: "pt-edit-row" }, h("strong", {}, r.name), r.start, r.end, r.jamaat)),
      h("div", { class: "pt-edit-row" }, h("strong", {}, "সূর্যোদয়"), sunriseIn, h("span", { class: "nm", style: "grid-column:span 2;align-self:center" }, "ফজর শেষের সূচক"))
    );

    const resetBtn = isAdmin ? h("button", { type: "button", class: "btn sm", onclick: () => {
      resetCustomPrayerTimes();
      setHijriOffset(-1);
      save();
      document.querySelectorAll(".mdl").forEach(m => m.remove());
      toast("লালমনিরহাটের স্বয়ংক্রিয় ডিফল্ট সময় ফিরিয়ে আনা হয়েছে ✓");
    } }, "↺ ডিফল্ট সময়ে ফিরুন") : "";

    const bodyNodes = [
      h("p", { class: "sub-note", style: "margin:0" },
        isAdmin
          ? "এডমিন মোড: ওয়াক্তের শুরু, শেষ, জামাত, সূর্যোদয় ও হিজরি তারিখ সবই পরিবর্তন করতে পারবেন।"
          : "এই মসজিদের জামাতের সময় ঠিক করুন। (শুরু, শেষ, সূর্যোদয় ও হিজরি সমন্বয় শুধু এডমিন পরিবর্তন করতে পারবেন।)"
      ),
      grid
    ];
    if (isAdmin) {
      bodyNodes.push(h("label", { class: "fl mt-12" }, "হিজরি তারিখ সমন্বয় (চাঁদ দেখা অনুযায়ী)", hijriOffSel));
    }
    bodyNodes.push(
      h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" },
        resetBtn || h("span", {}),
        h("span", { class: "nm", style: "font-size:0.8rem" }, isAdmin ? "এডমিন মোড: সবার জন্য ডেটাবেসে সেভ হবে" : "জামাতের সময় এই ডিভাইসে সংরক্ষণ হবে")
      )
    );

    modal(isAdmin ? "নামাজের সময় পরিবর্তন (এডমিন)" : "মসজিদের জামাতের সময় ঠিক করুন", bodyNodes, "সংরক্ষণ করুন", () => {
      const prevCustom = loadCustomPrayerTimes() || {};
      const customObj = Object.assign({}, prevCustom);
      if (isAdmin) {
        customObj.sunrise = { start: sunriseIn.value || pt.sunriseHHMM };
        for (const r of rows) {
          if (!r.start.value || !r.end.value) return `${r.name} এর শুরু ও শেষের সময় দিন।`;
          customObj[r.id] = { start: r.start.value, end: r.end.value, jamaat: r.jamaat.value || "" };
        }
        saveCustomPrayerTimes(customObj);
        setHijriOffset(Number(hijriOffSel.value));
        save();
      } else {
        for (const r of rows) {
          const orig = pt.prayers.find(p => p.id === r.id);
          const prevRow = (prevCustom && prevCustom[r.id]) || {};
          customObj[r.id] = {
            start: prevRow.start || (orig ? orig.startHHMM : r.start.value),
            end: prevRow.end || (orig ? orig.endHHMM : r.end.value),
            jamaat: r.jamaat.value || ""
          };
        }
        saveCustomPrayerTimes(customObj);
        render();
        toast("মসজিদের জামাতের সময় সংরক্ষণ হয়েছে ✓");
      }
    });
  }

  /* ---------- Theme Handling (Automatic for Public) ---------- */
  function getTheme() {
    if (!edit) return "auto";
    try { return localStorage.getItem(THEME_KEY) || "auto"; } catch (_) { return "auto"; }
  }

  function applyTheme(t) {
    if (edit && (t === "light" || t === "dark")) document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    if (edit) {
      try { localStorage.setItem(THEME_KEY, t); } catch (_) {}
    }
  }
  document.documentElement.removeAttribute("data-theme");

  function cycleTheme() {
    if (!edit) return;
    const cur = getTheme();
    const isDarkNow = cur === "dark" || (cur === "auto" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const next = isDarkNow ? "light" : "dark";
    applyTheme(next);
    updateThemeBtn();
    toast(next === "dark" ? "ডার্ক মোড চালু হয়েছে" : "লাইট মোড চালু হয়েছে");
  }

  function themeIconSvg() {
    const cur = getTheme();
    const isDarkNow = cur === "dark" || (cur === "auto" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    return isDarkNow
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  }

  function updateThemeBtn() {
    const btn = $("themeBtn");
    if (btn) btn.innerHTML = themeIconSvg();
  }

  /* ---------- Notifications ---------- */
  function toast(text) {
    document.querySelectorAll(".toast").forEach(n => n.remove());
    const el = h("div", { class: "toast", role: "status" }, text);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  const msg = t => {
    const m = $("msg");
    if (view === "edit" && m) m.textContent = t;
    else toast(t);
  };

  /* ---------- Supabase Persistence (100% compatible with existing schema) ---------- */
  async function save() {
    S.updated = dmy(new Date());
    try {
      if (!sb) throw new Error("ডেটাবেসের সংযোগ নেই");
      const { img, ...d } = S;
      const r = await sb.from("site").upsert({ id: 1, data: d });
      if (r.error) throw r.error;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch (_) {}
      render();
      msg("ডেটাবেসে সেভ হয়েছে ✓");
    } catch (e) {
      msg("সেভ হয়নি: " + ((e && e.message) || "ত্রুটি"));
    }
  }

  async function uploadDoc(file) {
    if (!sb) throw new Error("স্টোরেজ সংযোগ নেই");
    const safe = file.name.replace(/[^\w.-]/g, "_");
    const path = Date.now() + "-" + safe;
    const up = await sb.storage.from("docs").upload(path, file);
    if (up.error) throw up.error;
    return sb.storage.from("docs").getPublicUrl(path).data.publicUrl;
  }

  function imgData(file, maxW, type) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const k = Math.min(1, maxW / im.width);
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * k);
        c.height = Math.round(im.height * k);
        const x = c.getContext("2d");
        if (type === "image/jpeg") { x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); }
        x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        res(c.toDataURL(type, 0.88));
      };
      im.onerror = () => rej(new Error("ছবি পড়া যায়নি"));
      im.src = u;
    });
  }

  function dl(blob, name) {
    const u = URL.createObjectURL(blob);
    const a = h("a", { href: u, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }

  /* ---------- Avatars & Icons ---------- */
  const av = man =>
    '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<circle cx="32" cy="32" r="32" fill="var(--green-soft)"/>' +
    '<path d="M10 60c2-14 12-19 22-19s20 5 22 19z" fill="var(--green)"/>' +
    '<circle cx="32" cy="29" r="11" fill="#c89b72"/>' +
    (man
      ? '<path d="M19 26c-1-11 6-17 13-17s14 6 13 17c-4-3-8-4-13-4s-9 1-13 4z" fill="#f4efe3"/><path d="M20 22c4-2 8-3 12-3s8 1 12 3M21 17c4-2 7-3 11-3s7 1 11 3" stroke="#b9ae96" fill="none"/>'
      : '<path d="M21 26c0-9 5-13 11-13s11 4 11 13c-3-3-7-4-11-4s-8 1-11 4z" fill="#3b2f2a"/>') +
    '</svg>';

  const FOLDER_ICON =
    '<svg class="fi" viewBox="0 0 64 64" aria-hidden="true">' +
    '<path d="M6 18a4 4 0 0 1 4-4h16l6 7h22a4 4 0 0 1 4 4v25a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="var(--gold)"/>' +
    '<path d="M6 27h52v22a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="var(--green)"/></svg>';

  /* ---------- Modal Helper ---------- */
  function modal(title, nodes, okText, onOk) {
    const bg = h("div", { class: "mdl" });
    const err = h("div", { class: "msg", role: "alert" });
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };
    const box = h("div", { class: "mbox", role: "dialog", "aria-modal": "true" },
      h("div", { class: "mbox-title" }, title),
      ...nodes,
      err,
      h("div", { class: "mbt" },
        h("button", { class: "btn", onclick: close }, "বাতিল"),
        h("button", { class: "pri", onclick: () => {
          const r = onOk();
          if (typeof r === "string") { err.textContent = r; return; }
          close();
        } }, okText)
      )
    );
    bg.append(box);
    bg.addEventListener("click", e => { if (e.target === bg) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
    const f = box.querySelector("input,select,textarea");
    if (f) f.focus();
  }

  /* ---------- Lightbox Viewer for Documents ---------- */
  function openLightbox(files, startIdx) {
    let idx = startIdx;
    let zoomed = false;
    const img = h("img", { alt: "", style: "transition:transform .2s;cursor:zoom-in" });
    const titleEl = h("strong", {});
    const counter = h("span", { class: "nm" });
    const openLink = h("a", { class: "btn sm", target: "_blank", rel: "noopener" }, "↗ মূল ফাইল");
    const zoomBtn = h("button", { class: "btn sm", onclick: () => {
      zoomed = !zoomed;
      img.style.maxHeight = zoomed ? "none" : "74vh";
      img.style.maxWidth = zoomed ? "none" : "100%";
      img.style.width = zoomed ? "160%" : "auto";
      img.style.cursor = zoomed ? "zoom-out" : "zoom-in";
      zoomBtn.textContent = zoomed ? "− ছোট করুন" : "🔍 বড় করে দেখুন";
    } }, "🔍 বড় করে দেখুন");
    img.addEventListener("click", () => zoomBtn.click());

    const bg = h("div", { class: "mdl" });
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const showIdx = n => {
      idx = (n + files.length) % files.length;
      zoomed = false;
      img.style.maxHeight = "74vh";
      img.style.maxWidth = "100%";
      img.style.width = "auto";
      img.style.cursor = "zoom-in";
      zoomBtn.textContent = "🔍 বড় করে দেখুন";
      const item = files[idx];
      img.src = item.img || item.url;
      img.alt = item.title || "নথি";
      titleEl.textContent = item.title || "নথি";
      counter.textContent = bn(idx + 1) + " / " + bn(files.length);
      openLink.href = item.img || item.url;
    };
    const onKey = e => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") showIdx(idx + 1);
      else if (e.key === "ArrowLeft") showIdx(idx - 1);
    };

    const box = h("div", { class: "lightbox-box", role: "dialog", "aria-modal": "true" },
      h("div", { class: "lightbox-head" },
        h("div", {}, titleEl, counter),
        h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, zoomBtn, h("button", { class: "btn sm", onclick: close }, "✕ বন্ধ"))
      ),
      h("div", { class: "lightbox-img-wrap" }, img),
      h("div", { class: "lightbox-foot" },
        h("button", { class: "btn sm", onclick: () => showIdx(idx - 1), disabled: files.length < 2 }, "← আগেরটি"),
        openLink,
        h("button", { class: "btn sm", onclick: () => showIdx(idx + 1), disabled: files.length < 2 }, "পরেরটি →")
      )
    );
    bg.append(box);
    bg.addEventListener("click", e => { if (e.target === bg) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
    showIdx(startIdx);
  }

  /* ---------- Interactive SVG Charts ---------- */
  function buildMonthlyBarChart(rows) {
    const map = new Map();
    rows.forEach(r => {
      const m = r.date.slice(0, 7);
      const cur = map.get(m) || { m, inc: 0, out: 0 };
      if (r.type === "i") cur.inc += r.amount;
      else cur.out += r.amount;
      map.set(m, cur);
    });
    const data = [...map.values()].sort((a, b) => a.m.localeCompare(b.m));
    if (!data.length) return h("div", { class: "empty" }, "চার্ট দেখানোর মতো তথ্য নেই।");

    const rawMax = Math.max(100, ...data.flatMap(d => [d.inc, d.out]));
    const unit = rawMax > 20000 ? 4000 : rawMax > 4000 ? 4000 : rawMax > 1000 ? 1000 : 400;
    const maxV = Math.ceil(rawMax / unit) * unit;
    const W = 520, H = 228;
    const pad = { l: 62, r: 16, t: 18, b: 40 };
    const cw = W - pad.l - pad.r;
    const ch = H - pad.t - pad.b;

    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "svg-chart", role: "img", "aria-label": "মাসিক আয় ও ব্যয় তুলনা চার্ট" });

    // Gridlines
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ch - (ch * i) / 4;
      const val = Math.round((maxV * i) / 4);
      svg.appendChild(svgEl("line", { x1: pad.l, x2: W - pad.r, y1: y, y2: y, stroke: "var(--line)", "stroke-dasharray": i ? "3 3" : "" }));
      const lbl = svgEl("text", { x: pad.l - 8, y: y + 4, "text-anchor": "end", fill: "var(--muted)", "font-size": "12.5" });
      lbl.textContent = bn(val);
      svg.appendChild(lbl);
    }

    const slot = cw / data.length;
    const barW = Math.min(36, Math.max(12, slot * 0.28));
    const tip = h("div", { class: "sub-note tabular", style: "min-height:1.4em;margin:6px 0 0;font-weight:600;color:var(--ink-secondary)" }, "যেকোনো মাসের বারে মাউস বা ট্যাপ করলে বিস্তারিত দেখবেন।");

    data.forEach((d, idx) => {
      const cx = pad.l + slot * idx + slot / 2;
      const hi = (d.inc / maxV) * ch;
      const ho = (d.out / maxV) * ch;

      const rIn = svgEl("rect", { x: cx - barW - 3, y: pad.t + ch - hi, width: barW, height: Math.max(2, hi), rx: 4, fill: "var(--green)", style: "cursor:pointer" });
      const rOut = svgEl("rect", { x: cx + 3, y: pad.t + ch - ho, width: barW, height: Math.max(2, ho), rx: 4, fill: "var(--red)", style: "cursor:pointer" });

      const showTip = () => {
        const net = d.inc - d.out;
        tip.textContent = `${label.month(d.m)}: আয় ${fmt(d.inc)} · ব্যয় ${fmt(d.out)} · নিট ${net >= 0 ? "+" : ""}${fmt(net)}`;
      };
      [rIn, rOut].forEach(el => {
        el.addEventListener("mouseenter", showTip);
        el.addEventListener("click", showTip);
      });

      const titleTag = svgEl("title", {});
      titleTag.textContent = `${label.month(d.m)} — আয়: ${fmt(d.inc)}, ব্যয়: ${fmt(d.out)}`;
      rIn.appendChild(titleTag);

      const xLbl = svgEl("text", { x: cx, y: H - 14, "text-anchor": "middle", fill: "var(--muted)", "font-size": "13", "font-weight": "600" });
      xLbl.textContent = shortMonth(d.m);

      svg.append(rIn, rOut, xLbl);
    });

    const legend = h("div", { class: "chart-legend" },
      h("span", { class: "legend-chip" }, h("span", { class: "legend-swatch", style: "background:var(--green)" }), "আয়"),
      h("span", { class: "legend-chip" }, h("span", { class: "legend-swatch", style: "background:var(--red)" }), "ব্যয় (বেতন ও অন্যান্য)")
    );

    return h("div", {}, svg, legend, tip);
  }

  function buildIncomeDonut(incRows) {
    const groups = groupCats(incRows);
    const total = tot(incRows);
    if (!groups.length || !total) return h("div", { class: "empty" }, "আয়ের তথ্য নেই।");

    const top = groups.slice(0, 6);
    if (groups.length > 6) {
      top.push({ label: "অন্যান্য খাত", amount: groups.slice(6).reduce((s, g) => s + g.amount, 0) });
    }

    const r = 54, cx = 75, cy = 75, circ = 2 * Math.PI * r;
    const svg = svgEl("svg", { viewBox: "0 0 150 150", width: "150", height: "150", role: "img", "aria-label": "আয়ের উৎসের অনুপাত" });
    let offset = 0;

    top.forEach((g, i) => {
      const pct = g.amount / total;
      const dash = pct * circ;
      const seg = svgEl("circle", {
        cx, cy, r,
        fill: "none",
        stroke: DONUT_COLORS[i % DONUT_COLORS.length],
        "stroke-width": "22",
        "stroke-dasharray": `${dash} ${circ - dash}`,
        "stroke-dashoffset": -offset,
        transform: `rotate(-90 ${cx} ${cy})`
      });
      const t = svgEl("title", {});
      t.textContent = `${g.label}: ${fmt(g.amount)} (${bn(Math.round(pct * 100))}%)`;
      seg.appendChild(t);
      svg.appendChild(seg);
      offset += dash;
    });

    const centerLbl = svgEl("text", { x: cx, y: cy - 4, "text-anchor": "middle", fill: "var(--muted)", "font-size": "10.5" });
    centerLbl.textContent = "মোট আয়";
    const centerVal = svgEl("text", { x: cx, y: cy + 14, "text-anchor": "middle", fill: "var(--ink)", "font-size": "13.5", "font-weight": "700" });
    centerVal.textContent = fmt(total);
    svg.append(centerLbl, centerVal);

    const list = h("div", { class: "donut-list" }, top.map((g, i) => {
      const pct = Math.round((g.amount / total) * 100);
      return h("div", { class: "donut-row" },
        h("div", { class: "donut-name" },
          h("span", { class: "legend-swatch", style: `background:${DONUT_COLORS[i % DONUT_COLORS.length]}` }),
          h("span", { title: g.label }, g.label)
        ),
        h("span", { class: "donut-val" }, fmt(g.amount) + " (" + bn(pct) + "%)")
      );
    }));

    return h("div", { class: "donut-wrap" }, svg, list);
  }

  function buildCategoryCard(title, rows, barColor, isOut = false) {
    const groups = groupCats(rows);
    const total = tot(rows);
    const card = h("div", { class: "cat-list" },
      h("div", { class: "cat-head" }, h("span", {}, title), h("span", { class: "badge " + (isOut ? "e" : "i") }, bn(rows.length) + " টি"))
    );
    if (!groups.length) {
      card.append(h("div", { class: "empty" }, "কোনো তথ্য নেই।"));
      return card;
    }
    groups.forEach(g => {
      const pct = total ? Math.round((g.amount / total) * 100) : 0;
      const subText = [
        g.count > 1 ? bn(g.count) + " বার" : "",
        g.notes.size ? [...g.notes].slice(0, 2).join(", ") : ""
      ].filter(Boolean).join(" · ");
      card.append(h("div", { class: "cat-row" },
        h("div", { class: "cat-row-top" },
          h("div", {}, h("span", { class: "cat-row-title" }, g.label), subText ? h("span", { class: "cat-row-sub" }, subText) : ""),
          h("span", { class: "cat-row-amt" }, fmt(g.amount))
        ),
        h("div", { class: "cat-bar" }, h("span", { style: `width:${Math.max(4, pct)}%;background:${barColor}` }))
      ));
    });
    card.append(h("div", { class: "cat-total" + (isOut ? " out" : "") }, h("span", {}, "মোট"), h("span", {}, fmt(total))));
    return card;
  }

  /* ---------- Views Navigation ---------- */
  const viewList = () => {
    const v = [
      ["dash", "ড্যাশবোর্ড"],
      ["home", "হিসাব ও রিপোর্ট"],
      ["doc", "নথি (" + bn(S.folders.reduce((s, f) => s + f.files.length, 0)) + ")"],
      ["gallery", "গ্যালারি"],
      ["asset", "সম্পদ"],
      ["team", "স্টাফ ও কমিটি"],
      ["don", "ডোনেশন"],
      ["govt", GOV]
    ];
    if (S.subsPublic || edit) v.push(["subs", "মুসল্লি চাঁদা"]);
    v.push(["about", "নামাজের সময়"]);
    v.push(["edu", "শিক্ষা"]);
    if (edit) v.push(["edit", "⚙ সম্পাদনা"]);
    return v;
  };

  function go(v, shouldScroll = true) {
    if (v === "subs" && !(S.subsPublic || edit)) v = "dash";
    if (v === "edit" && !edit) v = "dash";
    view = v;
    const isDash = v === "dash";
    const heroWrap = $("dashHeaderWrap");
    if (heroWrap) heroWrap.hidden = !isDash;
    document.querySelectorAll("section[data-v]").forEach(s => { s.hidden = s.dataset.v !== v; });
    document.querySelectorAll("#nav button").forEach(b => b.setAttribute("aria-current", String(b.dataset.v === v)));
    if (v === "gallery") renderGallery();
    if (shouldScroll) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Dashboard ---------- */
  function renderDashboard() {
    const all = ALL();
    const years = [...new Set(all.map(e => e.date.slice(0, 4)))].sort().reverse();
    const dtabs = $("dtabs");
    if (dtabs) {
      const opts = [["all", "সর্বমোট"]];
      years.forEach(y => opts.push(["year:" + y, yb(y) + " সাল"]));
      opts.push(["m3", "গত ৩ মাস"]);
      dtabs.replaceChildren(...opts.map(([val, lbl]) =>
        h("button", { "aria-pressed": String(dashMode === val), onclick: () => { dashMode = val; renderDashboard(); } }, lbl)
      ));
    }

    let rows = all;
    let subtitle = "শুরু থেকে এ পর্যন্ত সকল হিসাব";
    if (dashMode.startsWith("year:")) {
      const y = dashMode.slice(5);
      rows = all.filter(e => e.date.slice(0, 4) === y);
      subtitle = yb(y) + " সালের সকল হিসাব";
    } else if (dashMode === "m3") {
      const months = [...new Set(all.map(e => e.date.slice(0, 7)))].sort().slice(-3);
      rows = all.filter(e => months.includes(e.date.slice(0, 7)));
      subtitle = months.length ? `${label.month(months[0])} – ${label.month(months[months.length - 1])}` : "গত ৩ মাস";
    }

    const incRows = rows.filter(e => e.type === "i");
    const salRows = rows.filter(e => e.type === "s");
    const expRows = rows.filter(e => e.type === "e");
    const I = tot(incRows), S_tot = tot(salRows), E_tot = tot(expRows);
    const O = S_tot + E_tot, BAL = I - O;

    // Target progress based on latest active month (or current month if it has entries)
    const need = getMonthlyTarget();
    const curMonth = iso(new Date()).slice(0, 7);
    const monthsAll = [...new Set(all.map(e => e.date.slice(0, 7)))].sort();
    const targetMonth = monthsAll.includes(curMonth) ? curMonth : (monthsAll[monthsAll.length - 1] || curMonth);
    const targetInc = tot(all.filter(e => e.type === "i" && e.date.slice(0, 7) === targetMonth));
    const targetPct = need ? Math.min(100, Math.round((targetInc / need) * 100)) : 0;

    // Smart weekly Kouta insight
    const koutaRows = rows.filter(e => e.type === "i" && e.cat === "কৌটা থেকে কালেকশন");
    const koutaSum = tot(koutaRows);
    const koutaAvg = koutaRows.length ? Math.round(koutaSum / koutaRows.length) : 0;
    const dates = rows.map(e => e.date).sort();
    const rangeStr = dates.length ? `${dmy(P(dates[0]))} – ${dmy(P(dates[dates.length - 1]))}` : "তথ্য নেই";

    const kpis = h("div", { class: "kpi-grid" },
      h("div", { class: "kpi-card" },
        h("div", { class: "kpi-label" }, h("span", {}, "মোট আয়"), h("span", { class: "kpi-dot in" })),
        h("div", { class: "kpi-value in" }, fmt(I)),
        h("div", { class: "kpi-sub" }, bn(incRows.length) + " টি জমা এন্ট্রি")
      ),
      h("div", { class: "kpi-card" },
        h("div", { class: "kpi-label" }, h("span", {}, "মোট ব্যয়"), h("span", { class: "kpi-dot out" })),
        h("div", { class: "kpi-value out" }, fmt(O)),
        h("div", { class: "kpi-sub" }, `বেতন ${fmt(S_tot)} · অন্যান্য ${fmt(E_tot)}`)
      ),
      h("div", { class: "kpi-card" },
        h("div", { class: "kpi-label" }, h("span", {}, "বর্তমান জমা (ব্যালেন্স)"), h("span", { class: "kpi-dot bal" })),
        h("div", { class: "kpi-value " + (BAL < 0 ? "neg" : "bal") }, fmt(BAL)),
        h("div", { class: "kpi-sub" }, BAL >= 0 ? "উদ্বৃত্ত তহবিল" : "ঘাটতি তহবিল")
      ),
      h("div", { class: "kpi-card" },
        h("div", { class: "kpi-label" }, h("span", {}, "মাসিক বেতন লক্ষ্য"), h("span", { class: "kpi-dot tgt" })),
        h("div", { class: "kpi-value" }, need ? fmt(need) : "নির্ধারিত নয়"),
        h("div", { class: "kpi-sub" }, need ? `${label.month(targetMonth)}: ${fmt(targetInc)} (${bn(targetPct)}%)` : "স্টাফ যোগ করলে হিসাব হবে"),
        need ? h("div", { class: "prog-track" }, h("div", { class: "prog-fill " + (targetPct >= 100 ? "" : "warn"), style: `width:${targetPct}%` })) : ""
      )
    );

    const insights = h("div", { class: "insight-grid" },
      h("div", { class: "insight-item" },
        h("small", {}, "হিসাবের সময়কাল"),
        h("strong", {}, rangeStr)
      ),
      h("div", { class: "insight-item" },
        h("small", {}, "কৌটা কালেকশন (গড়)"),
        h("strong", {}, koutaRows.length ? `${bn(koutaRows.length)} সপ্তাহে ${fmt(koutaSum)} (গড় ${fmt(koutaAvg)})` : "তথ্য নেই")
      ),
      h("div", { class: "insight-item" },
        h("small", {}, "যাচাইকৃত মোট এন্ট্রি"),
        h("strong", {}, `${bn(rows.length)} টি লেনদেন · ${bn(S.folders.reduce((s, f) => s + f.files.length, 0))} টি নথি`)
      )
    );

    const charts = h("div", { class: "charts-grid" },
      h("div", { class: "chart-box" },
        h("h3", { class: "sub-title" }, "মাসিক আয় ও ব্যয় তুলনা"),
        buildMonthlyBarChart(rows)
      ),
      h("div", { class: "chart-box" },
        h("h3", { class: "sub-title" }, "আয়ের উৎসের অনুপাত"),
        buildIncomeDonut(incRows)
      )
    );

    const cats = h("div", { class: "three-col" },
      buildCategoryCard("আয়ের খাত", incRows, "var(--green)", false),
      buildCategoryCard("ইমাম ও স্টাফের বেতন", salRows, "var(--blue)", true),
      buildCategoryCard("অন্যান্য খরচ", expRows, "var(--red)", true)
    );

    const quick = h("div", { class: "quick-actions" },
      h("button", { class: "btn primary pill", onclick: () => openReportPreview("all") }, "🖨 সম্পূর্ণ A4 রিপোর্ট / PDF"),
      h("button", { class: "btn", onclick: () => go("home") }, "বিস্তারিত হিসাব দেখুন"),
      h("button", { class: "btn", onclick: () => exportLedgerExcel(all, "baitus-salam-hisab-all") }, "⬇ এক্সেল ডাউনলোড"),
      h("button", { class: "btn", onclick: () => go("doc") }, "📁 পুরনো খাতার ছবি দেখুন")
    );

    $("dashbox").replaceChildren(
      h("p", { class: "sub-note" }, subtitle),
      kpis, insights, charts, cats, quick
    );
  }

  /* ---------- Full Accounting Ledger ---------- */
  function setMode(m) {
    mode = m;
    document.querySelectorAll("#tabs button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.m === m)));
    populatePeriods();
  }

  function populatePeriods() {
    const perSel = $("per");
    if (!perSel) return;
    const all = ALL();
    if (mode === "all") {
      perSel.replaceChildren(h("option", { value: "all" }, "শুরু থেকে সর্বমোট"));
      perSel.disabled = true;
      selectedPeriod = "all";
    } else {
      perSel.disabled = false;
      const ks = [...new Set(all.map(e => key[mode](e.date)))].sort().reverse();
      perSel.replaceChildren(...ks.map(k => h("option", { value: k }, label[mode](k))));
      if (ks.includes(selectedPeriod)) perSel.value = selectedPeriod;
      else selectedPeriod = ks[0] || "";
    }
    showLedger();
  }

  function showLedger() {
    const all = ALL().sort((a, b) => a.date.localeCompare(b.date));
    const perSel = $("per");
    const k = perSel ? perSel.value : selectedPeriod;
    selectedPeriod = k;

    const periodRows = mode === "all" ? all : all.filter(e => key[mode](e.date) === k);

    // Opening balance (all entries strictly before the first day of the selected period)
    let opening = 0;
    if (mode !== "all" && k) {
      let startISO = k;
      if (mode === "month") startISO = k + "-01";
      else if (mode === "year") startISO = k + "-01-01";
      all.forEach(e => {
        if (e.date < startISO) opening += e.type === "i" ? e.amount : -e.amount;
      });
    }

    const incAll = periodRows.filter(e => e.type === "i");
    const outAll = periodRows.filter(e => e.type !== "i");
    const I = tot(incAll), O = tot(outAll), NET = I - O, CLOSING = opening + NET;

    // Balance strip
    const balEl = $("balStrip");
    if (balEl) {
      balEl.replaceChildren(
        h("div", { class: "bal-cell" }, h("small", {}, "আগের জের"), h("b", {}, fmt(opening))),
        h("div", { class: "bal-cell in" }, h("small", {}, "মোট আয়"), h("b", {}, fmt(I))),
        h("div", { class: "bal-cell out" }, h("small", {}, "মোট ব্যয়"), h("b", {}, fmt(O))),
        h("div", { class: "bal-cell" }, h("small", {}, "চলতি নিট"), h("b", { style: NET < 0 ? "color:var(--red)" : "color:var(--blue)" }, (NET > 0 ? "+" : "") + fmt(NET))),
        h("div", { class: "bal-cell closing" }, h("small", {}, "সমাপনী জের"), h("b", {}, fmt(CLOSING)))
      );
    }

    // Apply search & type filter
    const q = ledgerSearch.trim().toLowerCase();
    const filtered = periodRows.filter(e => {
      if (ledgerType !== "all" && e.type !== ledgerType) return false;
      if (q && !(e.cat.toLowerCase().includes(q) || e.note.toLowerCase().includes(q) || e.rawCat.toLowerCase().includes(q) || e.date.includes(q))) return false;
      return true;
    }).sort((a, b) => b.date.localeCompare(a.date));

    // Detailed Ledger Table
    const wrap = $("ledgerTable");
    if (wrap) {
      if (!filtered.length) {
        wrap.replaceChildren(h("div", { class: "empty" }, "কোনো মিল পাওয়া যায়নি।"));
      } else {
        const tbody = h("tbody", {}, filtered.map(e =>
          h("tr", {},
            h("td", { style: "white-space:nowrap" }, dmy(P(e.date))),
            h("td", {}, h("span", { class: "badge " + e.type }, TYPE[e.type])),
            h("td", {}, h("strong", {}, e.cat), e.note ? h("span", { class: "nm" }, e.note) : ""),
            h("td", { class: "r", style: e.type === "i" ? "color:var(--green);font-weight:700" : "color:var(--red);font-weight:700" },
              (e.type === "i" ? "+" : "−") + fmt(e.amount))
          )
        ));
        const fInc = tot(filtered.filter(e => e.type === "i"));
        const fOut = tot(filtered.filter(e => e.type !== "i"));
        tbody.appendChild(h("tr", { class: "t-foot" },
          h("td", { colspan: "3" }, `দেখানো হচ্ছে ${bn(filtered.length)} টি এন্ট্রি · আয় ${fmt(fInc)} · ব্যয় ${fmt(fOut)}`),
          h("td", { class: "r" }, "নিট " + fmt(fInc - fOut))
        ));
        wrap.replaceChildren(h("div", { class: "ledger-table-wrap" },
          h("table", { class: "ledger-table" },
            h("thead", {}, h("tr", {}, h("th", {}, "তারিখ"), h("th", {}, "ধরন"), h("th", {}, "বিবরণ ও তথ্য"), h("th", { class: "r" }, "টাকা"))),
            tbody
          )
        ));
      }
    }

    // Category Summary Cards for selected period
    const sumEl = $("ledgerCats");
    if (sumEl) {
      sumEl.replaceChildren(
        buildCategoryCard("আয় (দান ও অনুদান)", incAll, "var(--green)", false),
        buildCategoryCard("স্টাফদের বেতন", periodRows.filter(e => e.type === "s"), "var(--blue)", true),
        buildCategoryCard("অন্যান্য খরচ", periodRows.filter(e => e.type === "e"), "var(--red)", true)
      );
    }

    // Monthly Target banner
    renderTargetBanner();
  }

  function renderTargetBanner() {
    const T = $("tg");
    if (!T) return;
    const need = getMonthlyTarget();
    if (!need) { T.hidden = true; return; }
    T.hidden = false;
    const all = ALL();
    const curM = iso(new Date()).slice(0, 7);
    const k = mode === "month" && selectedPeriod ? selectedPeriod : curM;
    const inc = tot(all.filter(e => e.type === "i" && e.date.slice(0, 7) === k));
    const short = need - inc;
    const pct = Math.min(100, Math.round((inc / need) * 100));
    T.className = "target-box " + (short > 0 ? "bad" : "ok");
    T.replaceChildren(
      h("div", { class: "t-left" },
        h("strong", {}, `${label.month(k)} — মাসিক বেতন/খরচের লক্ষ্য ${fmt(need)}`),
        h("span", { class: "nm" }, `এ পর্যন্ত আয় ${fmt(inc)} (${bn(pct)}%)`)
      ),
      h("span", { class: "t-status" }, short > 0 ? `লক্ষ্য থেকে ${fmt(short)} কম` : "লক্ষ্য পূরণ হয়েছে ✓")
    );
  }

  /* ---------- Excel / CSV Export ---------- */
  function exportLedgerExcel(rows, filenameBase) {
    const sorted = rows.slice().sort((a, b) => a.date.localeCompare(b.date));
    const head = ["ক্রমিক", "তারিখ", "ধরন", "খাত / বিবরণ", "অতিরিক্ত তথ্য", "আয় (৳)", "ব্যয় (৳)"];
    const dataRows = [head];
    let tIn = 0, tOut = 0;
    sorted.forEach((e, i) => {
      const iAmt = e.type === "i" ? e.amount : "";
      const oAmt = e.type !== "i" ? e.amount : "";
      if (e.type === "i") tIn += e.amount; else tOut += e.amount;
      dataRows.push([i + 1, e.date, TYPE[e.type], e.cat, e.note || "", iAmt, oAmt]);
    });
    dataRows.push(["", "", "", "মোট", "", tIn, tOut]);
    dataRows.push(["", "", "", "নিট জমা (ব্যালেন্স)", "", tIn - tOut, ""]);

    if (window.XLSX) {
      const ws = XLSX.utils.aoa_to_sheet(dataRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Hisab");
      XLSX.writeFile(wb, filenameBase + ".xlsx");
      toast("এক্সেল ফাইল ডাউনলোড হয়েছে ✓");
    } else {
      const csv = "\ufeff" + dataRows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\r\n");
      dl(new Blob([csv], { type: "text/csv;charset=utf-8" }), filenameBase + ".csv");
      toast("CSV ফাইল ডাউনলোড হয়েছে ✓");
    }
  }

  function exportMembersExcel() {
    const head = ["ক্রমিক", "নাম"].concat(edit ? ["মোবাইল", "ঠিকানা"] : [], ["মাসিক চাঁদা"], MS, ["মোট জমা"]);
    const rows = [head];
    const colT = new Array(12).fill(0);
    S.members.forEach((m, i) => {
      const row = [i + 1, m.name].concat(edit ? [m.phone || "", m.address || ""] : [], [m.monthly]);
      let t = 0;
      for (let k = 0; k < 12; k++) {
        const p = S.pays.find(z => z.mid === m.id && z.month === msYear + "-" + p2(k + 1));
        row.push(p ? Number(p.amount) : "");
        if (p) { t += Number(p.amount); colT[k] += Number(p.amount); }
      }
      row.push(t);
      rows.push(row);
    });
    const lead = edit ? 5 : 3;
    rows.push(["", "মোট"].concat(new Array(lead - 2).fill(""), colT, [colT.reduce((a, b) => a + b, 0)]));
    if (window.XLSX) {
      const ws = XLSX.utils.aoa_to_sheet(rows), wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Chada_" + msYear);
      XLSX.writeFile(wb, "musolli-chada-" + msYear + ".xlsx");
    } else {
      const csv = "\ufeff" + rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\r\n");
      dl(new Blob([csv], { type: "text/csv;charset=utf-8" }), "musolli-chada-" + msYear + ".csv");
    }
  }

  /* ---------- Official A4 Print / PDF / HTML Report Engine ---------- */
  function periodInfo(scope) {
    const all = ALL().sort((a, b) => a.date.localeCompare(b.date));
    if (!all.length) return null;

    if (scope === "all") {
      const dates = all.map(e => e.date);
      return {
        scope, rows: all, sumRows: all, opening: 0,
        heading: "সম্পূর্ণ আয়-ব্যয়ের হিসাব বিবরণী",
        range: `${dmy(P(dates[0]))} থেকে ${dmy(P(dates[dates.length - 1]))}`,
        sumTitle: "খাতভিত্তিক সারসংক্ষেপ (সম্পূর্ণ)",
        detTitle: "সকল লেনদেনের বিস্তারিত হিসাব"
      };
    }

    if (scope === "m3" || scope === "m6") {
      const n = scope === "m3" ? 3 : 6;
      const months = [...new Set(all.map(e => e.date.slice(0, 7)))].sort().slice(-n);
      const s = months[0], e = months[months.length - 1];
      const rows = all.filter(r => r.date.slice(0, 7) >= s && r.date.slice(0, 7) <= e);
      let opening = 0;
      all.forEach(r => { if (r.date < s + "-01") opening += r.type === "i" ? r.amount : -r.amount; });
      return {
        scope, rows, sumRows: rows, opening,
        heading: `গত ${bn(n)} মাসের হিসাব বিবরণী`,
        range: `${label.month(s)} থেকে ${label.month(e)}`,
        sumTitle: `গত ${bn(n)} মাসের সারসংক্ষেপ`,
        detTitle: "বিস্তারিত লেনদেনের তালিকা"
      };
    }

    const ks = [...new Set(all.map(e => key[scope](e.date)))].sort().reverse();
    const k = mode === scope && ks.includes(selectedPeriod) ? selectedPeriod : ks[0];
    if (!k) return null;
    const yr = k.slice(0, 4);
    const startISO = scope === "month" ? k + "-01" : scope === "year" ? k + "-01-01" : k;
    let opening = 0;
    all.forEach(r => { if (r.date < startISO) opening += r.type === "i" ? r.amount : -r.amount; });

    return {
      scope, k,
      rows: all.filter(r => key[scope](r.date) === k),
      sumRows: all.filter(r => r.date.slice(0, 4) === yr),
      opening,
      heading: `${MN[scope]} হিসাব বিবরণী: ${label[scope](k)}`,
      range: "",
      sumTitle: `${yb(yr)} সালের সারসংক্ষেপ`,
      detTitle: scope === "week" ? `${label.week(k)} সপ্তাহের বিস্তারিত` : scope === "month" ? `${label.month(k)} মাসের বিস্তারিত` : `${yb(k)} সালের বিস্তারিত`
    };
  }

  function rptTable(head, body, foot, rightCols = []) {
    const cls = i => rightCols.includes(i) ? "r" : "";
    const tb = h("tbody", {});
    if (!body.length) {
      tb.appendChild(h("tr", {}, h("td", { colspan: String(head.length), style: "text-align:center;color:#666" }, "কোনো তথ্য নেই")));
    } else {
      body.forEach(r => tb.appendChild(h("tr", {}, r.map((c, i) => h("td", { class: cls(i) }, c)))));
    }
    if (foot) tb.appendChild(h("tr", { class: "tt" }, foot.map((c, i) => h("td", { class: cls(i) }, c))));
    return h("table", {}, h("thead", {}, h("tr", {}, head.map((x, i) => h("th", { class: cls(i) }, x)))), tb);
  }

  function buildReportNode(info) {
    const inc = info.rows.filter(e => e.type === "i");
    const out = info.rows.filter(e => e.type !== "i");
    const I = tot(inc), O = tot(out), NET = I - O, CLOSING = (info.opening || 0) + NET;

    const sInc = info.sumRows.filter(e => e.type === "i");
    const sSal = info.sumRows.filter(e => e.type === "s");
    const sExp = info.sumRows.filter(e => e.type === "e");
    const sI = tot(sInc), sO = tot(sSal) + tot(sExp);

    const incG = groupCats(sInc).map(g => [g.label, fmt(g.amount)]);
    const expG = groupCats(sSal).map(g => ["বেতন — " + g.label, fmt(g.amount)]).concat(groupCats(sExp).map(g => [g.label, fmt(g.amount)]));

    const ms = new Map();
    info.sumRows.forEach(e => {
      const k = e.date.slice(0, 7);
      const v = ms.get(k) || [0, 0];
      v[e.type === "i" ? 0 : 1] += e.amount;
      ms.set(k, v);
    });
    const mrows = [...ms].sort((a, b) => a[0].localeCompare(b[0])).map(([k, [a, b]]) => [label.month(k), fmt(a), fmt(b), fmt(a - b)]);

    const header = h("div", { class: "rpt-header" },
      h("div", {},
        h("h1", {}, S.mosque),
        h("p", {}, "ঠিকানা: " + S.address + "  |  অনলাইন পোর্টাল: jamemosque.netlify.app")
      )
    );

    const kpis = h("div", { class: "rpt-kpis" },
      h("div", { class: "rpt-kpi" }, h("small", {}, "আগের জের"), h("b", {}, fmt(info.opening || 0))),
      h("div", { class: "rpt-kpi" }, h("small", {}, "মোট আয়"), h("b", {}, fmt(I))),
      h("div", { class: "rpt-kpi out" }, h("small", {}, "মোট ব্যয়"), h("b", {}, fmt(O))),
      h("div", { class: "rpt-kpi bal" }, h("small", {}, "সমাপনী জের"), h("b", {}, fmt(CLOSING)))
    );

    const signRow = h("div", { class: "rpt-sign-row" },
      h("div", { class: "rpt-sign-box" },
        h("div", { class: "rpt-sign-gap" }),
        h("div", { class: "rpt-sign-line" }, "সভাপতি / সেক্রেটারি"),
        h("div", {}, S.mosque)
      ),
      h("div", { class: "rpt-sign-box" },
        S.sig ? h("img", { src: S.sig, alt: "ক্যাশিয়ারের স্বাক্ষর" }) : h("div", { class: "rpt-sign-gap" }),
        h("div", { class: "rpt-sign-line" }, S.cashier),
        h("div", {}, "ক্যাশিয়ার · " + S.mosque)
      )
    );

    const footer = h("div", { class: "rpt-footer" },
      h("span", {}, "প্রস্তুতির তারিখ: " + dmy(new Date())),
      h("span", {}, "অনলাইন যাচাইকৃত কপি · বাইতুস সালাম জামে মসজিদ")
    );

    return h("div", { class: "rpt-doc" },
      header,
      h("div", { class: "rpt-title-band" },
        h("h2", {}, info.heading),
        info.range ? h("p", {}, info.range) : ""
      ),
      kpis,
      h("h3", {}, info.sumTitle),
      h("div", { class: "rpt-summary-grid" },
        rptTable(["আয়ের খাত", "টাকা"], incG, ["মোট আয়", fmt(sI)], [1]),
        rptTable(["ব্যয়ের খাত (বেতন ও অন্যান্য)", "টাকা"], expG, ["মোট ব্যয়", fmt(sO)], [1])
      ),
      rptTable(["মাস", "আয়", "ব্যয়", "নিট জমা"], mrows, ["মোট", fmt(sI), fmt(sO), fmt(sI - sO)], [1, 2, 3]),
      h("h3", {}, info.detTitle + " — আয়"),
      rptTable(["তারিখ", "খাত ও বিবরণ", "টাকা"], inc.map(e => [dmy(P(e.date)), e.cat + (e.note ? " (" + e.note + ")" : ""), fmt(e.amount)]), ["", "মোট আয়", fmt(I)], [2]),
      h("h3", {}, info.detTitle + " — ব্যয় (বেতন ও অন্যান্য)"),
      rptTable(["তারিখ", "খাত ও বিবরণ", "টাকা"], out.map(e => [dmy(P(e.date)), e.cat + (e.note ? " (" + e.note + ")" : ""), fmt(e.amount)]), ["", "মোট ব্যয়", fmt(O)], [2]),
      signRow,
      footer
    );
  }

  function standaloneDocHtml(title, innerHtml) {
    const css = `
      body{font-family:'Noto Sans Bengali','Hind Siliguri',sans-serif;margin:0;padding:18px;color:#111815;line-height:1.55;background:#f4f7f5}
      .sheet{max-width:820px;margin:0 auto;background:#fff;padding:28px 30px;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,.08)}
      .bar{text-align:center;margin-bottom:12px}
      .bar button{padding:10px 22px;font:inherit;font-weight:700;border:0;border-radius:999px;background:#0e5a3e;color:#fff;cursor:pointer}
      .rpt-header{display:flex;justify-content:center;border-bottom:2.5px double #0e5a3e;padding-bottom:10px;margin-bottom:12px;text-align:center}
      .rpt-header h1{margin:0;font-size:20pt;color:#0e5a3e}.rpt-header p{margin:2px 0 0;font-size:10pt;color:#364740}
      .rpt-title-band{text-align:center;margin:8px 0 12px}.rpt-title-band h2{margin:0;font-size:13pt}.rpt-title-band p{margin:3px 0 0;font-size:9.5pt;color:#555}
      .rpt-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 14px}
      .rpt-kpi{border:1px solid #b9c9c1;border-radius:6px;padding:8px;text-align:center;background:#f5f8f6}
      .rpt-kpi small{display:block;font-size:8.5pt;color:#555}.rpt-kpi b{display:block;font-size:11.5pt;color:#0e5a3e}.rpt-kpi.out b{color:#a63a2a}.rpt-kpi.bal b{color:#1d5b9b}
      h3{margin:14px 0 6px;font-size:11pt;color:#0e5a3e;border-bottom:1.5px solid #0e5a3e;padding-bottom:2px}
      .rpt-summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      table{width:100%;border-collapse:collapse;margin:6px 0 12px;font-size:9.5pt}thead{display:table-header-group}
      th,td{border:1px solid #8fa299;padding:5px 8px;text-align:left}th{background:#e9f2ed;color:#0e3d2b}.r{text-align:right;white-space:nowrap}.tt td{background:#eef4f0;font-weight:700}
      .rpt-sign-row{display:flex;justify-content:space-between;align-items:flex-end;margin-top:34px;break-inside:avoid}
      .rpt-sign-box{text-align:center;min-width:185px;font-size:9.5pt}.rpt-sign-box img{max-height:62px;max-width:190px;display:block;margin:0 auto 2px}.rpt-sign-gap{height:52px}
      .rpt-sign-line{border-top:1px solid #222;padding-top:3px;font-weight:700}
      .rpt-footer{margin-top:18px;padding-top:8px;border-top:1px dashed #9aa8a2;font-size:8.2pt;color:#555;display:flex;justify-content:space-between}
      @page{size:A4;margin:12mm 13mm}
      @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;padding:0}.bar{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
    `;
    return `<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@600;700&family=Noto+Sans+Bengali:wght@400;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body><div class="bar"><button onclick="window.print()">🖨 প্রিন্ট / PDF হিসেবে সংরক্ষণ করুন</button></div><div class="sheet">${innerHtml}</div></body></html>`;
  }

  function openPrintPreviewModal(title, node, filenameBase, excelRows = null) {
    // Populate hidden vector print target #pa
    $("pa").replaceChildren(node.cloneNode(true));

    const bg = h("div", { class: "pdf-modal", role: "dialog", "aria-modal": "true" });
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };

    const toolbar = h("div", { class: "pdf-toolbar" },
      h("div", { class: "pdf-toolbar-title" }, "📄 " + title),
      h("div", { class: "pdf-toolbar-btns" },
        h("button", { class: "btn primary sm pill", onclick: () => {
          $("pa").replaceChildren(node.cloneNode(true));
          window.print();
        } }, "🖨 প্রিন্ট / PDF সংরক্ষণ"),
        h("button", { class: "btn sm", onclick: () => {
          dl(new Blob([standaloneDocHtml(title, node.outerHTML)], { type: "text/html;charset=utf-8" }), filenameBase + ".html");
          toast("HTML রিপোর্ট ডাউনলোড হয়েছে ✓");
        } }, "⬇ HTML"),
        excelRows ? h("button", { class: "btn sm", onclick: () => exportLedgerExcel(excelRows, filenameBase) }, "⬇ এক্সেল") : "",
        h("button", { class: "btn sm", onclick: close }, "✕ বন্ধ")
      )
    );

    const sheet = h("div", { class: "a4-sheet" }, node);
    bg.append(toolbar, h("div", { class: "pdf-scroll" }, sheet));
    bg.addEventListener("click", e => { if (e.target === bg) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
  }

  function openReportPreview(scope) {
    const info = periodInfo(scope);
    if (!info) return toast("এই সময়ে কোনো তথ্য নেই।");
    const node = buildReportNode(info);
    openPrintPreviewModal(`${S.mosque} — ${RN[scope]} হিসাব`, node, `mosque-hisab-${scope}`, info.rows);
  }

  function downloadReportHtml(scope) {
    const info = periodInfo(scope);
    if (!info) return toast("এই সময়ে কোনো তথ্য নেই।");
    const node = buildReportNode(info);
    dl(new Blob([standaloneDocHtml(`${S.mosque} - ${RN[scope]} হিসাব`, node.outerHTML)], { type: "text/html;charset=utf-8" }), `mosque-hisab-${scope}.html`);
    toast("রিপোর্ট ডাউনলোড হয়েছে ✓");
  }

  function openReceiptPreview(m, mo) {
    const p = S.pays.find(x => x.mid === m.id && x.month === mo);
    if (!p) return;
    const no = "R-" + mo.replace("-", "") + "-" + String(S.members.indexOf(m) + 1).padStart(3, "0");
    const rows = [
      ["রসিদ নং", no],
      ["জমার তারিখ", dmy(P(p.date))],
      ["সদস্যের নাম", m.name]
    ];
    if (edit && m.phone) rows.push(["মোবাইল", m.phone]);
    rows.push(["চাঁদার মাস", label.month(mo)], ["জমার পরিমাণ", fmt(p.amount)]);

    const node = h("div", { class: "rpt-doc" },
      h("div", { class: "rpt-header" },
        h("div", {}, h("h1", {}, S.mosque), h("p", {}, "ঠিকানা: " + S.address))
      ),
      h("div", { class: "rpt-title-band" },
        h("h2", {}, "মাসিক চাঁদা আদায়ের রসিদ"),
        h("p", {}, "অনলাইন যাচাইকৃত কপি")
      ),
      rptTable(["বিবরণ", "তথ্য"], rows, null, []),
      h("div", { class: "rpt-sign-row", style: "justify-content:flex-end" },
        h("div", { class: "rpt-sign-box" },
          S.sig ? h("img", { src: S.sig, alt: "স্বাক্ষর" }) : h("div", { class: "rpt-sign-gap" }),
          h("div", { class: "rpt-sign-line" }, S.cashier),
          h("div", {}, "ক্যাশিয়ার · " + S.mosque)
        )
      )
    );
    openPrintPreviewModal(`${S.mosque} — চাঁদার রসিদ (${no})`, node, `receipt-${mo}-${no.slice(-3)}`);
  }

  /* ---------- Documents (Folders + Lightbox) ---------- */
  function docsView() {
    const el = $("docbox");
    if (!el) return;
    el.textContent = "";
    const f = S.folders[docFolder];
    if (!f) {
      docFolder = -1;
      const grid = h("div", { class: "cards" });
      if (!S.folders.length) {
        grid.replaceChildren(h("div", { class: "empty" }, edit ? "এখনো কোনো ফোল্ডার নেই। নিচ থেকে তৈরি করুন।" : "নথির ফোল্ডার শীঘ্রই যোগ হবে।"));
      } else {
        S.folders.forEach((x, i) => {
          const btn = h("button", { class: "fb", onclick: () => { docFolder = i; docsView(); } });
          btn.innerHTML = FOLDER_ICON;
          btn.append(h("b", {}, x.name), h("small", {}, bn(x.files.length) + " টি নথি"));
          const c = h("div", { class: "pc fld" }, btn);
          if (edit) {
            c.append(h("div", { class: "card-actions" },
              h("button", { class: "ed-btn", "aria-label": "নাম বদলান", onclick: () => {
                const n = prompt("ফোল্ডারের নতুন নাম", x.name);
                if (n && n.trim()) { x.name = n.trim(); save(); }
              } }, "✎"),
              h("button", { class: "x", "aria-label": "ফোল্ডার মুছুন", onclick: () => {
                if (confirm(`“${x.name}” ফোল্ডার ও ভেতরের সব নথি মুছবেন?`)) { S.folders.splice(i, 1); save(); }
              } }, "✕")
            ));
          }
          grid.append(c);
        });
      }
      el.append(grid);
      if (edit) {
        const nm = h("input", { placeholder: "ফোল্ডারের নাম (যেমন: ২০২৭ সালের হিসাব খাতা)" });
        el.append(h("div", { class: "adm mt-16" }, h("b", {}, "নতুন ফোল্ডার তৈরি"), nm,
          h("button", { class: "pri", onclick: () => {
            if (!nm.value.trim()) return msg("ফোল্ডারের নাম দিন।");
            S.folders.push({ name: nm.value.trim(), files: [] });
            save();
          } }, "ফোল্ডার বানান")));
      }
      return;
    }

    const gal = h("div", { class: "gal" });
    if (!f.files.length) {
      gal.append(h("div", { class: "empty" }, "এই ফোল্ডারে এখনো কোনো নথি নেই।"));
    } else {
      f.files.forEach((d, i) => {
        const isImg = Boolean(d.img && !/\.pdf(\?|$)/i.test(d.img));
        const media = isImg
          ? h("button", { class: "thumb-btn", onclick: () => openLightbox(f.files, i), "aria-label": d.title + " বড় করে দেখুন" },
              h("img", { src: d.img, alt: d.title, loading: "lazy" }))
          : (d.img || d.url)
            ? h("a", { class: "ph", href: d.img || d.url, target: "_blank", rel: "noopener" }, "📄 নথি খুলুন ↗")
            : h("div", { class: "ph" }, "ছবি শীঘ্রই যোগ হবে");

        const fig = h("figure", { class: "ph-f" }, media, h("figcaption", {}, d.title));
        if (edit) {
          fig.append(h("button", { class: "x rm-float", "aria-label": "মুছুন", onclick: () => {
            if (confirm(`“${d.title}” নথিটি মুছে ফেলবেন?`)) { f.files.splice(i, 1); save(); }
          } }, "✕"));
        }
        gal.append(fig);
      });
    }

    el.append(
      h("div", { class: "section-head" },
        h("button", { class: "btn sm", onclick: () => { docFolder = -1; docsView(); } }, "← সব ফোল্ডার"),
        h("strong", {}, `${f.name} (${bn(f.files.length)} টি নথি)`)
      ),
      gal
    );

    if (edit) {
      const dt = h("input", { placeholder: "নথির নাম (যেমন: ডিসেম্বর ২০২৬ খাতা)" });
      const df = h("input", { type: "file", accept: "image/*,application/pdf" });
      const du = h("input", { type: "url", placeholder: "অথবা Google Drive / PDF লিংক (ঐচ্ছিক)" });
      el.append(h("div", { class: "adm mt-16" }, h("b", {}, "এই ফোল্ডারে নতুন নথি যোগ"), dt, df, du,
        h("button", { class: "pri", onclick: async () => {
          if (!dt.value.trim()) return msg("নথির নাম দিন।");
          try {
            let img = "", url = du.value.trim();
            if (df.files[0]) {
              msg("নথি আপলোড হচ্ছে…");
              const uploaded = await uploadDoc(df.files[0]);
              if (df.files[0].type === "application/pdf") { url = uploaded; img = ""; }
              else { img = uploaded; url = ""; }
            } else if (!url) {
              return msg("ফাইল বেছে নিন বা লিংক দিন।");
            }
            f.files.push({ title: dt.value.trim(), img, url });
            save();
          } catch (e) { msg("আপলোড হয়নি: " + ((e && e.message) || "ত্রুটি")); }
        } }, "নথি যোগ করুন")));
    }
  }

  /* ---------- Lists: Staff, Committee, Assets, Donations, Govt ---------- */
  function editListItem(title, fields, onSave) {
    const inputs = fields.map(f => ({
      key: f.k,
      req: f.req,
      el: h("input", { type: f.t || "text", value: f.v !== undefined ? String(f.v) : "", placeholder: f.p || "" })
    }));
    modal(title, inputs.map((inp, i) => h("label", { class: "fl" }, fields[i].l, inp.el)), "সংরক্ষণ করুন", () => {
      const vals = {};
      for (const inp of inputs) {
        const val = inp.el.value.trim();
        if (inp.req && !val) return "সব জরুরি ঘর পূরণ করুন।";
        vals[inp.key] = val;
      }
      onSave(vals);
      save();
    });
  }

  function renderLists() {
    // Staff
    const stBox = $("staff");
    const stTot = S.staff.reduce((s, x) => s + (Number(x.salary) || 0), 0);
    const stNote = $("staffTotal");
    if (stNote) stNote.textContent = S.staff.length ? `মোট ${bn(S.staff.length)} জন · মাসিক মোট বেতন ${fmt(stTot)}` : "";

    if (stBox) {
      if (!S.staff.length) stBox.replaceChildren(h("div", { class: "empty" }, "স্টাফের তথ্য শীঘ্রই যোগ হবে।"));
      else stBox.replaceChildren(...S.staff.map((x, i) => {
        const avw = h("div", { class: "avw" });
        avw.innerHTML = av(true);
        const roleClean = normalizeRole(x.role);
        const nameClean = normalizePersonName(x.name);
        const card = h("div", { class: "pc" },
          avw,
          h("b", {}, nameClean),
          h("small", {}, roleClean),
          x.salary ? h("span", { class: "sl" }, "মাসিক বেতন " + fmt(x.salary)) : ""
        );
        if (edit) {
          card.append(h("div", { class: "card-actions" },
            h("button", { class: "ed-btn", "aria-label": "সম্পাদনা", onclick: () => editListItem("স্টাফের তথ্য সম্পাদনা", [
              { k: "role", l: "পদবী", v: x.role, req: 1 },
              { k: "name", l: "নাম", v: x.name, req: 1 },
              { k: "salary", l: "মাসিক বেতন (৳)", v: x.salary || 0, t: "number" }
            ], v => { Object.assign(x, { role: v.role, name: v.name, salary: Number(v.salary) || 0 }); }) }, "✎"),
            h("button", { class: "x", "aria-label": "মুছুন", onclick: () => { if (confirm("স্টাফের তথ্য মুছবেন?")) { S.staff.splice(i, 1); save(); } } }, "✕")
          ));
        }
        return card;
      }));
    }

    // Committee
    const tmBox = $("team");
    if (tmBox) {
      if (!S.committee.length) tmBox.replaceChildren(h("div", { class: "empty" }, "কমিটির তথ্য শীঘ্রই যোগ হবে।"));
      else tmBox.replaceChildren(...S.committee.map((x, i) => {
        const avw = h("div", { class: "avw" });
        avw.innerHTML = av(false);
        const card = h("div", { class: "pc" },
          avw,
          h("b", {}, normalizePersonName(x.name)),
          h("small", {}, normalizeRole(x.role))
        );
        if (edit) {
          card.append(h("div", { class: "card-actions" },
            h("button", { class: "ed-btn", "aria-label": "সম্পাদনা", onclick: () => editListItem("কমিটি সদস্য সম্পাদনা", [
              { k: "role", l: "পদবী", v: x.role, req: 1 },
              { k: "name", l: "নাম", v: x.name, req: 1 }
            ], v => { Object.assign(x, { role: v.role, name: v.name }); }) }, "✎"),
            h("button", { class: "x", "aria-label": "মুছুন", onclick: () => { if (confirm("কমিটি সদস্য মুছবেন?")) { S.committee.splice(i, 1); save(); } } }, "✕")
          ));
        }
        return card;
      }));
    }

    // Assets
    const asBox = $("assets");
    if (asBox) {
      if (!S.assets.length) asBox.replaceChildren(h("div", { class: "empty" }, "সম্পদের তালিকা শীঘ্রই যোগ হবে।"));
      else asBox.replaceChildren(...S.assets.map((a, i) =>
        h("div", { class: "row" },
          h("span", {}, h("strong", {}, a.name), a.note ? h("span", { class: "nm" }, a.note) : ""),
          h("div", { style: "display:flex;align-items:center;gap:6px" },
            h("span", { class: "amt" }, bn(a.qty) + " টি"),
            edit ? h("button", { class: "ed-btn", onclick: () => editListItem("সম্পদ সম্পাদনা", [
              { k: "name", l: "নাম", v: a.name, req: 1 },
              { k: "qty", l: "সংখ্যা", v: a.qty, t: "number", req: 1 },
              { k: "note", l: "মন্তব্য", v: a.note || "" }
            ], v => { Object.assign(a, { name: v.name, qty: Number(v.qty) || 1, note: v.note }); }) }, "✎") : "",
            edit ? h("button", { class: "x", onclick: () => { if (confirm("মুছবেন?")) { S.assets.splice(i, 1); save(); } } }, "✕") : ""
          )
        )
      ));
    }

    // Donations
    const dnBox = $("dons");
    if (dnBox) {
      if (!S.donate.length) {
        dnBox.replaceChildren(h("div", { class: "card", style: "grid-column:1/-1;text-align:center" },
          h("p", { style: "margin:0;color:var(--muted)" }, "অনলাইন ডোনেশনের বিকাশ/নগদ/ব্যাংক নম্বর শীঘ্রই যোগ করা হবে।"),
          h("p", { style: "margin:6px 0 0;font-size:0.86rem;color:var(--ink-secondary)" }, "সরাসরি মসজিদ কমিটির কাছে অথবা শুক্রবারের জুমার কৌটায় দান জমা দিতে পারেন। জাযাকাল্লাহু খাইরান।")
        ));
      } else {
        dnBox.replaceChildren(...S.donate.map((d, i) => {
          const copyBtn = h("button", { class: "btn sm", onclick: async () => {
            try { await navigator.clipboard.writeText(d.number); copyBtn.textContent = "কপি হয়েছে ✓"; setTimeout(() => copyBtn.textContent = "📋 নম্বর কপি", 2000); }
            catch (_) { copyBtn.textContent = "নম্বরটি চেপে কপি করুন"; }
          } }, "📋 নম্বর কপি");
          const card = h("div", { class: "pc dn" },
            h("span", { class: "method-pill" }, d.method),
            h("b", { class: "num" }, d.number),
            d.name ? h("span", { class: "nm" }, d.name) : "",
            copyBtn
          );
          if (edit) {
            card.append(h("div", { class: "card-actions" },
              h("button", { class: "ed-btn", onclick: () => editListItem("ডোনেশন নম্বর সম্পাদনা", [
                { k: "method", l: "মাধ্যম", v: d.method, req: 1 },
                { k: "number", l: "নম্বর", v: d.number, req: 1 },
                { k: "name", l: "হিসাবধারী", v: d.name || "" }
              ], v => { Object.assign(d, v); }) }, "✎"),
              h("button", { class: "x", onclick: () => { if (confirm("মুছবেন?")) { S.donate.splice(i, 1); save(); } } }, "✕")
            ));
          }
          return card;
        }));
      }
    }

    // Govt Grants
    const govBox = $("govbox");
    if (govBox) {
      const rows = ALL().filter(e => e.type === "i" && e.rawCat === GOV).sort((a, b) => b.date.localeCompare(a.date));
      const logo = S.govLogo ? h("img", { class: "glogo", src: S.govLogo, alt: "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার" }) : "";
      const list = h("div", { class: "list" });
      if (!rows.length) list.append(h("div", { class: "empty" }, "সরকারি অনুদানের তথ্য শীঘ্রই যোগ হবে।"));
      else {
        rows.forEach(e => list.append(h("div", { class: "row" },
          h("span", {}, h("strong", {}, e.note || GOV), h("span", { class: "nm" }, dmy(P(e.date)))),
          h("span", { class: "amt" }, fmt(e.amount))
        )));
        list.append(h("div", { class: "row total" }, h("span", {}, "মোট প্রাপ্ত অনুদান"), h("span", { class: "amt" }, fmt(tot(rows)))));
      }
      govBox.replaceChildren(
        h("div", { class: "gv" }, logo),
        list,
        edit ? h("p", { class: "sub-note mt-12" }, "অনুদান যোগ করতে ‘⚙ সম্পাদনা’ → নতুন হিসাব → আয় → সরকারি অনুদান বেছে নিন।") : ""
      );
    }

    docsView();
    renderAboutPrayer();
    renderEducation();
  }

  /* ---------- Members / Subscriptions ---------- */
  const QN = q => MS[q * 3] + " – " + MS[q * 3 + 2];

  function askPay(m, mo) {
    const am = h("input", { type: "number", inputmode: "decimal", value: String(m.monthly) });
    const d = h("input", { type: "text", inputmode: "numeric", maxlength: "10", value: dmyStr(new Date()) });
    modal(m.name + " — " + label.month(mo), [h("label", { class: "fl" }, "টাকা", am), h("label", { class: "fl" }, "জমার তারিখ (dd/mm/yyyy)", d)], "জমা নিন", () => {
      const v = Number(am.value), di = parseDMY(d.value);
      if (!(v > 0)) return "সঠিক টাকা দিন।";
      if (!di) return "সঠিক তারিখ (dd/mm/yyyy) দিন।";
      S.pays.push({ mid: m.id, month: mo, amount: v, date: di });
      save();
    });
  }

  function memberForm(m) {
    const nm = h("input", { value: m ? m.name : "", placeholder: "মুসল্লির নাম" });
    const ph = h("input", { type: "tel", inputmode: "tel", value: m ? m.phone : "", placeholder: "মোবাইল নম্বর (ঐচ্ছিক)" });
    const ad = h("input", { value: m ? m.address : "", placeholder: "ঠিকানা (ঐচ্ছিক)" });
    const mo = h("input", { type: "number", inputmode: "decimal", value: m ? String(m.monthly) : "", placeholder: "মাসিক চাঁদা (টাকা)" });
    modal(m ? "সদস্যের তথ্য সম্পাদনা" : "নতুন সদস্য যোগ", [
      h("label", { class: "fl" }, "নাম", nm),
      h("label", { class: "fl" }, "মোবাইল", ph),
      h("label", { class: "fl" }, "ঠিকানা", ad),
      h("label", { class: "fl" }, "মাসিক চাঁদা (৳)", mo)
    ], m ? "সেভ" : "যোগ করুন", () => {
      const name = nm.value.trim(), mv = Number(mo.value);
      if (!name) return "মুসল্লির নাম দিন।";
      if (!(mv > 0)) return "মাসিক চাঁদার পরিমাণ দিন।";
      if (m) Object.assign(m, { name, phone: ph.value.trim(), address: ad.value.trim(), monthly: mv });
      else S.members.push({ id: "m" + Date.now().toString(36) + S.members.length, name, phone: ph.value.trim(), address: ad.value.trim(), monthly: mv });
      save();
    });
  }

  function memList() {
    const box = $("mlist");
    if (!box) return;
    const q = mSearch.trim().toLowerCase(), qd = digitsEn(mSearch).replace(/\D/g, "");
    const mos = [0, 1, 2].map(j => msYear + "-" + p2(msQ * 3 + j + 1));
    const cards = [];

    S.members.forEach((x, idx) => {
      if (q && !(x.name.toLowerCase().includes(q) || (edit && qd && digitsEn(x.phone || "").includes(qd)))) return;
      const paidInQ = mos.filter(mo => S.pays.some(z => z.mid === x.id && z.month === mo)).length;
      if (mFilter === "paid" && paidInQ < 3) return;
      if (mFilter === "due" && paidInQ === 3) return;

      const act = h("div", { class: "mact", hidden: "" },
        h("button", { class: "btn sm", onclick: () => memberForm(x) }, "✎ সম্পাদনা"),
        h("button", { class: "btn sm danger", onclick: () => {
          if (confirm(`“${x.name}” ও তার সব জমা মুছে যাবে। নিশ্চিত?`)) {
            S.members.splice(idx, 1);
            S.pays = S.pays.filter(p => p.mid !== x.id);
            save();
          }
        } }, "✕ মুছুন")
      );
      const sub = "মাসিক " + fmt(x.monthly) + (edit && x.address ? " · " + x.address : "") + (edit && x.phone ? " · " + x.phone : "");
      const head = h("div", { class: "mh" },
        h("span", { class: "mn" }, bn(idx + 1)),
        h("div", { class: "mi" }, h("b", {}, x.name), h("span", { class: "nm" }, sub)),
        edit ? h("button", { class: "x", style: "color:var(--muted)", "aria-label": "আরও", onclick: () => { act.hidden = !act.hidden; } }, "⋮") : ""
      );
      const cells = mos.map((mo, j) => {
        const p = S.pays.find(z => z.mid === x.id && z.month === mo);
        const sm = h("small", {}, MS[msQ * 3 + j]);
        if (p) {
          if (!edit) return h("div", { class: "cell paid" }, sm, "✓ " + fmt(p.amount));
          return h("button", { class: "cell paid", "aria-label": "জমা বাতিল", onclick: () => {
            if (confirm(`${label.month(mo)} মাসের জমা (${fmt(p.amount)}) বাতিল করবেন?`)) {
              S.pays.splice(S.pays.indexOf(p), 1);
              save();
            }
          } }, sm, "✓ " + fmt(p.amount));
        }
        if (edit) return h("button", { class: "cell", onclick: () => askPay(x, mo) }, sm, "+ জমা নিন");
        return h("div", { class: "cell due" }, sm, "বাকি");
      });
      const paid = S.pays.filter(z => z.mid === x.id).sort((a, b) => b.month.localeCompare(a.month));
      const sel = h("select", { class: "input", "aria-label": "রসিদের মাস" },
        h("option", { value: "" }, "রসিদের মাস বেছে নিন"),
        ...paid.map(z => h("option", { value: z.month }, label.month(z.month) + " — " + fmt(z.amount)))
      );
      if (!paid.length) sel.setAttribute("disabled", "");
      const rc = h("div", { class: "mr" }, sel, h("button", { class: "btn sm", onclick: () => {
        if (!sel.value) return msg("আগে জমার মাস বেছে নিন।");
        openReceiptPreview(x, sel.value);
      } }, "🖨 রসিদ / PDF"));
      cards.push(h("div", { class: "mc" }, head, act, h("div", { class: "mm" }, ...cells), rc));
    });

    if (!cards.length) {
      box.replaceChildren(h("div", { class: "card empty" }, S.members.length ? "কোনো সদস্য পাওয়া যায়নি।" : (edit ? "এখনো কোনো সদস্য নেই। ‘+ নতুন সদস্য’ চেপে যোগ করুন।" : "মুসল্লি মাসিক চাঁদার সদস্য তালিকা শীঘ্রই যোগ হবে।")));
    } else {
      box.replaceChildren(h("div", { class: "mc-grid" }, ...cards));
    }

    const inQ = S.pays.filter(p => mos.includes(p.month)).reduce((a, p) => a + Number(p.amount), 0);
    const inY = S.pays.filter(p => p.month.slice(0, 4) === String(msYear)).reduce((a, p) => a + Number(p.amount), 0);
    $("mtotal").replaceChildren(h("div", { class: "insight-grid mt-16" },
      h("div", { class: "insight-item" }, h("small", {}, QN(msQ) + " জমা"), h("strong", { style: "color:var(--green)" }, fmt(inQ))),
      h("div", { class: "insight-item" }, h("small", {}, yb(msYear) + " সালে মোট জমা"), h("strong", { style: "color:var(--blue)" }, fmt(inY))),
      h("div", { class: "insight-item" }, h("small", {}, "মোট নিবন্ধিত সদস্য"), h("strong", {}, bn(S.members.length) + " জন"))
    ));
  }

  function subsInit() {
    const cy = new Date().getFullYear();
    const ys = [...new Set(S.pays.map(p => Number(p.month.slice(0, 4))).concat([cy + 1, cy, cy - 1, msYear]))].sort((a, b) => b - a);
    $("myr").replaceChildren(...ys.map(y => h("option", { value: String(y) }, yb(y))));
    $("myr").value = String(msYear);
    $("mqt").textContent = QN(msQ);
    $("mleg").textContent = "✓ চাঁদা জমা হয়েছে" + (edit ? " · + জমা নিন · রসিদ/PDF" : "") + (edit && !S.subsPublic ? " (এখন শুধু এডমিন দেখছেন)" : "");
    $("msearch").value = mSearch;
    $("msearch").placeholder = edit ? "নাম বা মোবাইল নম্বর দিয়ে খুঁজুন" : "নাম দিয়ে খুঁজুন";
    $("msearch").oninput = () => { mSearch = $("msearch").value; memList(); };
    $("mbtns").replaceChildren(
      edit ? h("button", { class: "btn primary pill", onclick: () => memberForm(null) }, "+ নতুন সদস্য") : "",
      h("button", { class: "btn", onclick: exportMembersExcel }, "⬇ এক্সেল ডাউনলোড")
    );
    $("myr").onchange = () => { msYear = Number($("myr").value); subsInit(); };
    $("mprev").onclick = () => { if (msQ === 0) { msQ = 3; msYear--; } else msQ--; subsInit(); };
    $("mnext").onclick = () => { if (msQ === 3) { msQ = 0; msYear++; } else msQ++; subsInit(); };
    document.querySelectorAll("#mchips button").forEach(b => {
      b.setAttribute("aria-pressed", String(b.dataset.f === mFilter));
      b.onclick = () => { mFilter = b.dataset.f; subsInit(); };
    });
    memList();
  }

  /* ---------- Prayer Times & About ---------- */
  function renderAboutPrayer() {
    const ab = $("aboutText");
    if (ab) ab.textContent = S.about || "বাইতুস সালাম জামে মসজিদ — রামজীবন, মন্ডলপাড়া, সদর, লালমনিরহাট। মসজিদের আয়-ব্যয়ের হিসাব জনসাধারণের সামনে স্বচ্ছভাবে তুলে ধরার জন্য এই অনলাইন পোর্টালটি পরিচালিত হয়।";

    const pBox = $("prayerBox");
    if (pBox) {
      const pt = calcPrayerTimes(new Date());
      pBox.replaceChildren(
        h("div", { class: "section-head", style: "margin-bottom:8px" },
          h("div", {},
            h("strong", { style: "font-size:1.05rem" }, "নামাজের সময়সূচি (লালমনিরহাট সদর)"),
            h("span", { class: "nm" }, `${dmy(new Date())} · `, hijriDualNode(new Date()))
          ),
          h("button", {
            class: "icon-btn prayer-edit-icon",
            onclick: openPrayerEditModal,
            title: edit ? "নামাজের সময় সম্পাদনা করুন" : "জামাতের সময় ঠিক করুন",
            "aria-label": edit ? "নামাজের সময় সম্পাদনা করুন" : "জামাতের সময় ঠিক করুন"
          }, "✎")
        ),
        h("div", { class: "waqt-live-inline" },
          h("span", { class: "waqt-pulse" }),
          h("div", {},
            h("strong", {}, pt.statusTitle),
            h("div", { class: "nm", style: "color:inherit;opacity:0.88" }, pt.statusSub)
          )
        ),
        h("div", { class: "prayer-grid" }, pt.list.map(s =>
          h("div", { class: "p-slot" + (s.isCurrent ? " current" : s.isNext ? " next" : "") },
            h("small", {}, (s.icon ? s.icon + " " : "") + s.name),
            h("b", {}, s.label),
            s.endLabel ? h("span", { class: "p-end" }, `শেষ: ${s.endLabel}`) : h("span", { class: "p-end" }, "ফজর শেষ"),
            s.jamaatLabel ? h("span", { class: "p-jamaat" }, `জামাত: ${s.jamaatLabel}`) : "",
            s.isCurrent ? h("span", { class: "p-badge" }, "চলছে") : s.isNext ? h("span", { class: "p-badge" }, "পরবর্তী") : ""
          )
        )),
        h("p", { class: "sub-note mt-12", style: "margin-bottom:0" }, "এই মসজিদের জামাতের সময় ঠিক করুন।")
      );
    }
  }

  /* ---------- Hero Banner Image Editor (Admin Only) ---------- */
  function openHeroEditModal() {
    if (!edit) return;
    const fIn = h("input", { type: "file", accept: "image/*", class: "input" });
    const prevImg = h("img", {
      src: S.heroImg || "assets/hero-mosque.jpg",
      alt: "বর্তমান ব্যানার ছবি",
      style: "width:100%;max-height:220px;object-fit:cover;border-radius:12px;border:1px solid var(--line)"
    });
    const status = h("p", { class: "sub-note", style: "margin:0" }, "");
    fIn.addEventListener("change", () => {
      const f = fIn.files[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      prevImg.src = url;
      status.textContent = `নির্বাচিত: ${f.name}`;
    });

    const resetBtn = S.heroImg ? h("button", { type: "button", class: "btn sm", onclick: () => {
      delete S.heroImg;
      save();
      document.querySelectorAll(".mdl").forEach(m => m.remove());
      toast("ডিফল্ট মসজিদের ছবি ফিরিয়ে আনা হয়েছে ✓");
    } }, "↺ ডিফল্ট ছবিতে ফিরুন") : "";

    modal("শুরুর ছবি (কভার ব্যানার) পরিবর্তন", [
      prevImg,
      h("label", { class: "fl" }, "নতুন ছবি বেছে নিন (JPG / PNG / WebP)", fIn),
      status,
      resetBtn ? h("div", { style: "display:flex;justify-content:flex-start" }, resetBtn) : ""
    ], "ছবি সেভ করুন", () => {
      const file = fIn.files[0];
      if (!file) return "একটি ছবি নির্বাচন করুন।";
      (async () => {
        try {
          let finalUrl = "";
          try {
            finalUrl = await uploadDoc(file);
          } catch (_) {
            finalUrl = await imgData(file, 1400, "image/jpeg");
          }
          S.heroImg = finalUrl;
          await save();
          toast("শুরুর ছবি পরিবর্তন হয়েছে ✓");
        } catch (e) {
          toast("ছবি আপলোড হয়নি: " + ((e && e.message) || "ত্রুটি"));
        }
      })();
    });
  }

  /* ---------- Photo Gallery (Public Upload + Admin Approval) ---------- */
  const GALLERY_SQL = `create table if not exists public.gallery (
  id bigint generated always as identity primary key,
  url text not null,
  caption text default '',
  by_name text default '',
  approved boolean default false not null,
  created_at timestamptz default now() not null
);
alter table public.gallery enable row level security;
drop policy if exists "gallery_public_read" on public.gallery;
create policy "gallery_public_read" on public.gallery
  for select using (approved = true or auth.role() = 'authenticated');
drop policy if exists "gallery_public_submit" on public.gallery;
create policy "gallery_public_submit" on public.gallery
  for insert with check (approved = false or auth.role() = 'authenticated');
drop policy if exists "gallery_admin_update" on public.gallery;
create policy "gallery_admin_update" on public.gallery
  for update using (auth.role() = 'authenticated');
drop policy if exists "gallery_admin_delete" on public.gallery;
create policy "gallery_admin_delete" on public.gallery
  for delete using (auth.role() = 'authenticated');`;

  function loadLocalGalleryPending() {
    try {
      const raw = localStorage.getItem(GALLERY_PENDING_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  function saveLocalGalleryPending(list) {
    try { localStorage.setItem(GALLERY_PENDING_KEY, JSON.stringify(list)); } catch (_) {}
  }

  async function loadGalleryRemote(shouldRender = false) {
    if (!sb) return;
    galleryLoading = true;
    try {
      const r = await sb.from("gallery").select("id,url,caption,by_name,approved,created_at").order("created_at", { ascending: false });
      if (r.error) {
        galleryRemoteReady = false;
      } else {
        galleryRemoteReady = true;
        galleryRemote = Array.isArray(r.data) ? r.data : [];
      }
    } catch (_) {
      galleryRemoteReady = false;
    } finally {
      galleryLoading = false;
      if (shouldRender && view === "gallery") renderGallery();
    }
  }

  function openGalleryUploadModal() {
    const fIn = h("input", { type: "file", accept: "image/*", class: "input" });
    const capIn = h("input", { type: "text", class: "input", placeholder: "ছবির বিবরণ / ক্যাপশন (যেমন: জুমার নামাজের দৃশ্য)" });
    const byIn = h("input", { type: "text", class: "input", placeholder: "আপনার নাম (ঐচ্ছিক)" });
    const prevWrap = h("div", { hidden: true, style: "text-align:center" });
    const prevImg = h("img", { alt: "প্রিভিউ", style: "max-height:190px;max-width:100%;border-radius:10px;border:1px solid var(--line)" });
    prevWrap.append(prevImg);

    fIn.addEventListener("change", () => {
      const f = fIn.files[0];
      if (!f) { prevWrap.hidden = true; return; }
      prevImg.src = URL.createObjectURL(f);
      prevWrap.hidden = false;
    });

    modal(edit ? "গ্যালারিতে ছবি যোগ করুন (সরাসরি প্রকাশিত হবে)" : "গ্যালারিতে ছবি পাঠান", [
      h("p", { class: "sub-note", style: "margin:0" },
        edit
          ? "এডমিন হিসেবে আপলোড করা ছবি সরাসরি গ্যালারিতে প্রকাশিত হবে।"
          : "যেকোনো সুন্দর মসজিদের ছবি আপলোড করতে পারবেন। এডমিন যাচাই করে অনুমোদন করলে সবার জন্য গ্যালারিতে দেখা যাবে।"
      ),
      h("label", { class: "fl" }, "ছবি নির্বাচন করুন *", fIn),
      prevWrap,
      h("label", { class: "fl" }, "ক্যাপশন / বিবরণ", capIn),
      h("label", { class: "fl" }, "আপনার নাম (ঐচ্ছিক)", byIn)
    ], edit ? "প্রকাশ করুন" : "অনুমোদনের জন্য পাঠান", () => {
      const file = fIn.files[0];
      if (!file) return "একটি ছবি নির্বাচন করুন।";
      const caption = capIn.value.trim();
      const byName = byIn.value.trim() || (edit ? "এডমিন" : "");

      (async () => {
        try {
          if (edit) {
            let finalUrl = "";
            try { finalUrl = await uploadDoc(file); }
            catch (_) { finalUrl = await imgData(file, 1280, "image/jpeg"); }
            S.gallery.unshift({
              id: "g" + Date.now().toString(36),
              url: finalUrl,
              caption,
              by: byName,
              date: iso(new Date())
            });
            await save();
            renderGallery();
            toast("ছবি গ্যালারিতে প্রকাশ হয়েছে ✓");
            return;
          }

          if (galleryRemoteReady && sb) {
            let finalUrl = "";
            try { finalUrl = await uploadDoc(file); }
            catch (_) { finalUrl = await imgData(file, 960, "image/jpeg"); }
            const ins = await sb.from("gallery").insert({
              url: finalUrl,
              caption,
              by_name: byName,
              approved: false
            });
            if (ins.error) throw ins.error;
            await loadGalleryRemote(true);
            toast("ছবি পাঠানো হয়েছে! এডমিন অনুমোদন করলে গ্যালারিতে দেখা যাবে ✓");
          } else {
            const dataUrl = await imgData(file, 800, "image/jpeg");
            const localList = loadLocalGalleryPending();
            localList.unshift({
              id: "lp" + Date.now().toString(36),
              url: dataUrl,
              caption,
              by: byName,
              date: iso(new Date())
            });
            saveLocalGalleryPending(localList);
            renderGallery();
            toast("ছবি এই ডিভাইসে জমা হয়েছে। সবার জন্য চালু করতে এডমিন সেটআপ প্রয়োজন।");
          }
        } catch (e) {
          toast("ছবি পাঠানো যায়নি: " + ((e && e.message) || "ত্রুটি"));
        }
      })();
    });
  }

  async function approveRemoteGalleryPhoto(item) {
    if (!edit || !sb) return;
    try {
      const r = await sb.from("gallery").update({ approved: true }).eq("id", item.id);
      if (r.error) throw r.error;
      await loadGalleryRemote(true);
      toast("ছবিটি অনুমোদন করে গ্যালারিতে প্রকাশ করা হয়েছে ✓");
    } catch (e) {
      toast("অনুমোদন হয়নি: " + ((e && e.message) || "ত্রুটি"));
    }
  }

  async function deleteRemoteGalleryPhoto(item) {
    if (!edit || !sb) return;
    if (!confirm("এই ছবিটি মুছে ফেলবেন?")) return;
    try {
      const r = await sb.from("gallery").delete().eq("id", item.id);
      if (r.error) throw r.error;
      await loadGalleryRemote(true);
      toast("ছবিটি মুছে ফেলা হয়েছে ✓");
    } catch (e) {
      toast("মোছা যায়নি: " + ((e && e.message) || "ত্রুটি"));
    }
  }

  function renderGallery() {
    const box = $("galleryBox");
    if (!box) return;

    const approvedRemote = galleryRemote.filter(x => x.approved).map(x => ({
      source: "remote",
      id: x.id,
      url: x.url,
      title: x.caption || "মসজিদের ছবি",
      by: x.by_name || "",
      date: x.created_at ? x.created_at.slice(0, 10) : ""
    }));
    const approvedLocal = (S.gallery || []).map((x, idx) => ({
      source: "site",
      idx,
      id: x.id,
      url: x.url,
      title: x.caption || "মসজিদের ছবি",
      by: x.by || "",
      date: x.date || ""
    }));
    const allApproved = [...approvedRemote, ...approvedLocal];
    const pendingRemote = edit ? galleryRemote.filter(x => !x.approved) : [];
    const localPending = loadLocalGalleryPending();

    const parts = [];

    // Header actions
    parts.push(
      h("div", { class: "gallery-bar" },
        h("p", { class: "sub-note", style: "margin:0" },
          "মসজিদের সুন্দর মুহূর্ত ও কার্যক্রমের ছবি। যে কেউ ছবি পাঠাতে পারবেন — এডমিন অনুমোদনের পর তা এখানে সবার জন্য প্রকাশিত হবে।"
        ),
        h("button", { class: "btn primary pill", onclick: openGalleryUploadModal }, "＋ ছবি আপলোড করুন")
      )
    );

    // Admin approval queue
    if (edit) {
      const queueWrap = h("div", { class: "card gallery-admin-card" },
        h("div", { class: "section-head", style: "margin-bottom:8px" },
          h("strong", {}, `🛡️ এডমিন অনুমোদন তালিকা (${bn(pendingRemote.length)} টি পেন্ডিং)`),
          galleryRemoteReady ? h("button", { class: "btn sm", onclick: () => loadGalleryRemote(true) }, "↻ রিফ্রেশ") : ""
        )
      );

      if (!galleryRemoteReady) {
        queueWrap.append(
          h("p", { class: "sub-note", style: "margin:0 0 8px" },
            "পাবলিক ভিজিটররা যেকোনো ডিভাইস থেকে ছবি আপলোড করে আপনার অনুমোদনের জন্য পাঠাতে চাইলে Supabase SQL Editor-এ নিচের কোডটি একবার রান করুন। (এডমিন হিসেবে আপনি এখনই ছবি যোগ ও প্রকাশ করতে পারবেন।)"
          ),
          h("details", { class: "sql-helper" },
            h("summary", {}, "Supabase সেটআপ SQL দেখুন ও কপি করুন"),
            h("pre", { class: "sql-code" }, GALLERY_SQL),
            h("button", { class: "btn sm primary mt-12", onclick: async () => {
              try {
                await navigator.clipboard.writeText(GALLERY_SQL);
                toast("SQL কোড কপি হয়েছে ✓");
              } catch (_) { toast("কোড সিলেক্ট করে কপি করুন।"); }
            } }, "📋 SQL কপি করুন")
          )
        );
      } else if (!pendingRemote.length) {
        queueWrap.append(h("p", { class: "sub-note", style: "margin:0" }, "এই মুহূর্তে অনুমোদনের অপেক্ষায় কোনো ছবি নেই।"));
      } else {
        queueWrap.append(
          h("div", { class: "gallery-grid pending-grid" }, pendingRemote.map(item =>
            h("article", { class: "gallery-card pending" },
              h("div", { class: "gallery-thumb", onclick: () => openLightbox([{ url: item.url, title: item.caption || "পেন্ডিং ছবি" }], 0) },
                h("img", { src: item.url, alt: item.caption || "পেন্ডিং ছবি", loading: "lazy" }),
                h("span", { class: "gallery-badge pending" }, "অনুমোদনের অপেক্ষায়")
              ),
              h("div", { class: "gallery-meta" },
                h("strong", {}, item.caption || "শিরোনাম নেই"),
                h("span", { class: "nm" }, [item.by_name ? `প্রেরক: ${item.by_name}` : "", item.created_at ? dmy(P(item.created_at.slice(0, 10))) : ""].filter(Boolean).join(" · ")),
                h("div", { class: "gallery-actions" },
                  h("button", { class: "btn sm primary", onclick: () => approveRemoteGalleryPhoto(item) }, "✓ অনুমোদন"),
                  h("button", { class: "btn sm danger", onclick: () => deleteRemoteGalleryPhoto(item) }, "✕ বাতিল")
                )
              )
            )
          ))
        );
      }
      parts.push(queueWrap);
    }

    // Approved gallery grid
    if (galleryLoading && !allApproved.length) {
      parts.push(h("div", { class: "empty" }, "ছবি লোড হচ্ছে…"));
    } else if (!allApproved.length) {
      parts.push(h("div", { class: "empty" }, "এখনও কোনো অনুমোদিত ছবি যোগ করা হয়নি। উপরের ‘＋ ছবি আপলোড করুন’ বাটনে ক্লিক করে প্রথম ছবিটি পাঠান।"));
    } else {
      parts.push(
        h("div", { class: "gallery-grid" }, allApproved.map((item, idx) =>
          h("article", { class: "gallery-card" },
            h("div", { class: "gallery-thumb", onclick: () => openLightbox(allApproved, idx) },
              h("img", { src: item.url, alt: item.title, loading: "lazy" })
            ),
            h("div", { class: "gallery-meta" },
              h("strong", {}, item.title),
              (item.by || item.date) ? h("span", { class: "nm" }, [item.by ? `ছবি: ${item.by}` : "", item.date ? dmy(P(item.date)) : ""].filter(Boolean).join(" · ")) : "",
              edit ? h("div", { class: "gallery-actions" },
                h("button", { class: "btn sm danger", onclick: () => {
                  if (item.source === "remote") {
                    deleteRemoteGalleryPhoto(item);
                  } else {
                    if (confirm("এই ছবিটি গ্যালারি থেকে মুছে ফেলবেন?")) {
                      S.gallery.splice(item.idx, 1);
                      save();
                    }
                  }
                } }, "✕ মুছুন")
              ) : ""
            )
          )
        ))
      );
    }

    // Device-local pending previews (only shown when remote table is not yet configured)
    if (!edit && !galleryRemoteReady && localPending.length) {
      parts.push(
        h("div", { class: "card mt-16" },
          h("strong", { style: "display:block;margin-bottom:6px" }, "আপনার এই ডিভাইস থেকে পাঠানো ছবি (অনুমোদনের অপেক্ষায়)"),
          h("div", { class: "gallery-grid pending-grid" }, localPending.map(item =>
            h("article", { class: "gallery-card pending" },
              h("div", { class: "gallery-thumb" },
                h("img", { src: item.url, alt: item.caption || "পেন্ডিং ছবি" }),
                h("span", { class: "gallery-badge pending" }, "পেন্ডিং")
              ),
              h("div", { class: "gallery-meta" },
                h("strong", {}, item.caption || "শিরোনাম নেই"),
                h("span", { class: "nm" }, "এডমিন সেটআপ সম্পন্ন হলে সবার জন্য পাঠানো যাবে")
              )
            )
          ))
        )
      );
    }

    box.replaceChildren(...parts);
  }

  /* ---------- Islamic Education Section (শিক্ষা) ---------- */
  function renderEducation() {
    const box = $("eduBox");
    if (!box) return;
    const E = IC.EDUCATION || {};

    const tabs = [
      ["namaz", "🤲 নামাজের দোয়া"],
      ["wudu", "💧 অজু ভাঙ্গার কারণ"],
      ["roza", "🌙 রোজা ভাঙ্গার কারণ"],
      ["zakat", "💎 যাকাতের তাৎপর্য"]
    ];

    const switcher = h("div", { class: "edu-tabs", role: "tablist", "aria-label": "ইসলামিক শিক্ষার বিষয়" },
      tabs.map(([id, lbl]) =>
        h("button", {
          role: "tab",
          class: "edu-tab-btn",
          "aria-selected": String(eduTab === id),
          onclick: () => { eduTab = id; renderEducation(); }
        }, lbl)
      )
    );

    const content = h("div", { class: "edu-content" });

    if (eduTab === "namaz") {
      const list = E.namazDua || [];
      content.append(
        h("p", { class: "sub-note" }, "নামাজের মধ্যে ও সালাম ফেরানোর পর পাঠ করার প্রয়োজনীয় মাসনুন দোয়াসমূহ আরবি, বাংলা উচ্চারণ ও অর্থসহ নিচে দেওয়া হলো।"),
        h("div", { class: "edu-grid" }, list.map(d =>
          h("article", { class: "edu-card dua-card" },
            h("h3", { class: "edu-card-title" }, d.title),
            d.ar ? h("div", { class: "arabic-box", dir: "rtl", lang: "ar" }, d.ar) : "",
            d.pron ? h("p", { class: "edu-pron" }, h("strong", {}, "উচ্চারণ: "), d.pron) : "",
            d.meaning ? h("p", { class: "edu-meaning" }, h("strong", {}, "অর্থ: "), d.meaning) : ""
          )
        ))
      );
    } else if (eduTab === "wudu") {
      const W = E.wuduBreak || {};
      content.append(
        h("div", { class: "edu-intro-banner" }, W.intro || ""),
        h("div", { class: "edu-num-list" }, (W.reasons || []).map((r, idx) =>
          h("div", { class: "edu-num-card" },
            h("span", { class: "edu-num" }, toBnDigits(idx + 1)),
            h("div", {},
              h("strong", {}, r.title),
              h("p", {}, r.desc)
            )
          )
        )),
        (W.notes && W.notes.length) ? h("div", { class: "edu-tip-box mt-16" },
          h("strong", {}, "জরুরি জ্ঞাতব্য নোট:"),
          h("ul", {}, W.notes.map(n => h("li", {}, n)))
        ) : ""
      );
    } else if (eduTab === "roza") {
      const R = E.rozaBreak || {};
      content.append(
        h("div", { class: "edu-intro-banner" }, R.intro || ""),
        R.bothKazaKaffara ? h("div", { class: "edu-card edu-danger mt-12" },
          h("h3", { class: "edu-card-title" }, R.bothKazaKaffara.title),
          h("ul", { class: "edu-bullets" }, R.bothKazaKaffara.items.map(it => h("li", {}, it))),
          h("p", { class: "edu-footnote" }, R.bothKazaKaffara.note)
        ) : "",
        R.onlyKaza ? h("div", { class: "edu-card edu-warn mt-12" },
          h("h3", { class: "edu-card-title" }, R.onlyKaza.title),
          h("ul", { class: "edu-bullets" }, R.onlyKaza.items.map(it => h("li", {}, it)))
        ) : "",
        R.doesNotBreak ? h("div", { class: "edu-card edu-ok mt-12" },
          h("h3", { class: "edu-card-title" }, R.doesNotBreak.title),
          h("ul", { class: "edu-bullets" }, R.doesNotBreak.items.map(it => h("li", {}, it)))
        ) : ""
      );
    } else if (eduTab === "zakat") {
      const Z = E.zakatSignificance || {};
      content.append(
        h("div", { class: "edu-intro-banner" }, Z.intro || ""),
        h("div", { class: "edu-grid mt-12" }, (Z.quranHadith || []).map(q =>
          h("div", { class: "edu-card" },
            h("div", { class: "arabic-box", dir: "rtl", lang: "ar" }, q.ar),
            h("p", { class: "edu-meaning", style: "margin-bottom:0" }, q.bn)
          )
        )),
        h("h3", { class: "sub-title mt-20" }, "যাকাতের আত্মিক ও সামাজিক গুরুত্ব"),
        h("div", { class: "edu-grid" }, (Z.benefits || []).map((b, i) =>
          h("div", { class: "edu-num-card" },
            h("span", { class: "edu-num" }, toBnDigits(i + 1)),
            h("div", {}, h("strong", {}, b.title), h("p", {}, b.desc))
          )
        )),
        Z.eightCategories ? h("div", { class: "edu-card mt-16" },
          h("h3", { class: "edu-card-title" }, Z.eightCategories.title),
          h("ul", { class: "edu-bullets two-col-ul" }, Z.eightCategories.items.map(it => h("li", {}, it)))
        ) : "",
        Z.etiquette ? h("div", { class: "edu-tip-box mt-16" },
          h("strong", {}, "মসজিদ ও যাকাত বিষয়ক সতর্কতা:"),
          h("p", { style: "margin:4px 0 0" }, Z.etiquette)
        ) : ""
      );
    }

    box.replaceChildren(switcher, content);
  }

  /* ---------- Daily Rotating Islamic Note + Special Occasion Greeting Popup ---------- */
  function openIslamicWelcomePopup(forceOccasionOnly = false) {
    // Avoid stacking duplicate Islamic popups
    document.querySelectorAll(".islamic-mdl").forEach(m => m.remove());

    const occ = detectOccasion(new Date());
    const hp = getHijriParts(new Date());
    const noteObj = getDailyNote(activeNoteOffset);
    const bg = h("div", { class: "mdl islamic-mdl", role: "dialog", "aria-modal": "true", "aria-label": "আজকের ইসলামিক শুভেচ্ছা ও নোট" });
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };

    const noteArea = h("div", { class: "inote-body" });
    const fillNote = () => {
      const cur = getDailyNote(activeNoteOffset);
      if (!cur) return;
      const n = cur.note;
      noteArea.replaceChildren(
        h("div", { class: "inote-meta-row" },
          h("span", { class: "inote-cat" }, n.cat),
          h("span", { class: "inote-idx" }, `নোট ${toBnDigits(cur.index + 1)} / ${toBnDigits(cur.total)}`)
        ),
        n.ar ? h("div", { class: "inote-arabic", dir: "rtl", lang: "ar" }, n.ar) : "",
        h("p", { class: "inote-bn" }, `“${n.bn}”`),
        h("div", { class: "inote-ref" }, `— ${n.ref}`),
        n.tip ? h("div", { class: "inote-tip" }, h("span", {}, "✨ আমল: "), n.tip) : ""
      );
    };
    fillNote();

    const occasionBlock = occ ? h("div", { class: "occ-greet-block" },
      h("div", { class: "occ-badge-row" }, h("span", { class: "occ-badge" }, `✦ ${occ.badge} ✦`)),
      h("div", { class: "occ-ar", dir: "rtl", lang: "ar" }, occ.arabic),
      h("h2", { class: "occ-title" }, occ.title),
      h("p", { class: "occ-msg" }, occ.message)
    ) : h("div", { class: "inote-salam-block" },
      h("div", { class: "occ-ar", dir: "rtl", lang: "ar" }, "السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللهِ وَبَرَكَاتُهُ"),
      h("div", { class: "inote-salam-sub" }, "আসসালামু আলাইকুম · আজকের ইসলামিক নোট")
    );

    const copyBtn = h("button", { class: "btn sm", type: "button", onclick: async () => {
      const cur = getDailyNote(activeNoteOffset);
      if (!cur) return;
      const n = cur.note;
      const txt = `${occ ? occ.title + "\n\n" : ""}${n.ar}\n"${n.bn}" — ${n.ref}\n${n.tip ? "আমল: " + n.tip + "\n" : ""}\n(${hijriDualStr(new Date())}) — বাইতুস সালাম জামে মসজিদ`;
      try {
        await navigator.clipboard.writeText(txt);
        copyBtn.textContent = "কপি হয়েছে ✓";
        setTimeout(() => copyBtn.textContent = "📋 কপি", 2000);
      } catch (_) {
        toast("নোটটি কপি করা যায়নি।");
      }
    } }, "📋 কপি");

    const archSvg = '<svg viewBox="0 0 120 26" class="inote-divider" aria-hidden="true"><path d="M2 13h44m28 0h44" stroke="currentColor" stroke-width="1.2" opacity="0.45"/><path d="M60 3l3.2 6.8 6.8 3.2-6.8 3.2L60 23l-3.2-6.8L50 13l6.8-3.2z" fill="currentColor" opacity="0.8"/></svg>';
    const dividerWrap = h("div", { class: "inote-divider-wrap" });
    dividerWrap.innerHTML = archSvg;

    const card = h("div", { class: "inote-card" },
      h("div", { class: "inote-geo-bg", "aria-hidden": "true" }),
      h("button", { class: "inote-close", "aria-label": "বন্ধ করুন", onclick: close }, "✕"),
      h("div", { class: "inote-inner" },
        h("div", { class: "inote-top-date" },
          h("span", {}, hijriDateStr(new Date())),
          h("span", { class: "inote-top-sep" }, "•"),
          h("span", { dir: "rtl", lang: "ar", class: "ar-font" }, hijriArabicStr(new Date()))
        ),
        occasionBlock,
        forceOccasionOnly ? "" : dividerWrap,
        forceOccasionOnly ? "" : noteArea,
        h("div", { class: "inote-foot" },
          !forceOccasionOnly ? h("div", { class: "inote-nav" },
            h("button", { class: "btn sm", type: "button", onclick: () => { activeNoteOffset--; fillNote(); } }, "← আগেরটি"),
            copyBtn,
            h("button", { class: "btn sm", type: "button", onclick: () => { activeNoteOffset++; fillNote(); } }, "পরেরটি →")
          ) : "",
          h("button", { class: "btn primary pill inote-ok", type: "button", onclick: close }, occ ? "মাশাআল্লাহ · প্রবেশ করুন" : "জাযাকাল্লাহু খাইরান · বন্ধ করুন")
        )
      )
    );

    bg.append(card);
    bg.addEventListener("click", e => { if (e.target === bg) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(bg);
  }

  function setOccasionPreview(key) {
    previewOccasion = key;
    applyOccasionTheme();
    render();
    if (key !== "none") {
      openIslamicWelcomePopup(false);
    } else {
      toast("স্বাভাবিক দিনের থিমে ফিরে এসেছেন");
    }
  }

  /* ---------- Admin Editor ---------- */
  function openEditEntryModal(idx) {
    const raw = S.entries[idx];
    if (!raw) return;
    const d = h("input", { type: "text", value: dmyStr(P(raw[0])), maxlength: "10" });
    const t = h("select", {},
      h("option", { value: "i" }, "আয়"),
      h("option", { value: "e" }, "খরচ"),
      h("option", { value: "s" }, "বেতন")
    );
    t.value = raw[1];
    const cat = h("input", { type: "text", value: raw[2] || "" });
    const am = h("input", { type: "number", inputmode: "decimal", value: String(raw[3] || 0) });
    const note = h("input", { type: "text", value: raw[4] || "", placeholder: "অতিরিক্ত বিবরণ / নাম (ঐচ্ছিক)" });

    modal("হিসাব সম্পাদনা করুন", [
      h("label", { class: "fl" }, "তারিখ (dd/mm/yyyy)", d),
      h("label", { class: "fl" }, "ধরন", t),
      h("label", { class: "fl" }, "খাত / বিবরণ", cat),
      h("label", { class: "fl" }, "টাকা (৳)", am),
      h("label", { class: "fl" }, "অতিরিক্ত তথ্য / নাম", note)
    ], "সেভ করুন", () => {
      const dateISO = parseDMY(d.value);
      const val = Number(am.value);
      if (!dateISO) return "সঠিক তারিখ (dd/mm/yyyy) দিন।";
      if (!cat.value.trim()) return "খাত বা বিবরণ দিন।";
      if (!(val > 0)) return "সঠিক টাকার পরিমাণ দিন।";
      S.entries[idx] = note.value.trim()
        ? [dateISO, t.value, cat.value.trim(), val, note.value.trim()]
        : [dateISO, t.value, cat.value.trim(), val];
      save();
    });
  }

  function entryBox() {
    const d = h("input", { type: "text", placeholder: "dd/mm/yyyy", inputmode: "numeric", maxlength: "10", value: dmyStr(new Date()) });
    const t = h("select", {}, h("option", { value: "i" }, "আয়"), h("option", { value: "e" }, "খরচ"), h("option", { value: "s" }, "বেতন"));
    const am = h("input", { type: "number", inputmode: "decimal", placeholder: "টাকা" });
    const dyn = h("div", { class: "dyn" });
    const st = { pick: null, inc: null, ex: null, lb: null };

    const paint = () => {
      dyn.textContent = "";
      st.pick = st.inc = st.ex = st.lb = null;
      if (t.value === "s") {
        if (!S.staff.length) { dyn.append(h("div", { class: "msg" }, "আগে স্টাফ যোগ করুন।")); return; }
        const sel = h("select", {}, h("option", { value: "" }, "স্টাফ বেছে নিন"),
          ...S.staff.map((s, i) => h("option", { value: String(i) }, normalizeRole(s.role) + " — " + normalizePersonName(s.name))));
        sel.addEventListener("change", () => { st.pick = S.staff[sel.value] || null; am.value = st.pick ? (st.pick.salary || "") : ""; });
        dyn.append(sel);
      } else if (t.value === "i") {
        const sel = h("select", {}, h("option", { value: "" }, "আয়ের ধরন বেছে নিন"), ...INC.map(x => h("option", { value: x.v }, x.l)));
        st.ex = h("input", { placeholder: "", hidden: true });
        sel.addEventListener("change", () => {
          st.inc = INC.find(x => x.v === sel.value) || null;
          st.ex.hidden = !(st.inc && st.inc.ask);
          st.ex.placeholder = (st.inc && st.inc.ask) || "";
          st.ex.value = "";
        });
        dyn.append(sel, st.ex);
      } else {
        st.lb = h("input", { placeholder: "খরচের বিবরণ (যেমন: বিদ্যুৎ বিল)" });
        dyn.append(st.lb);
      }
    };
    t.addEventListener("change", paint);
    paint();

    const add = () => {
      const v = Number(am.value), dateISO = parseDMY(d.value);
      if (!dateISO || !(v > 0)) return msg("সঠিক তারিখ (dd/mm/yyyy) ও টাকা দিন।");
      if (t.value === "s") {
        if (!st.pick) return msg("স্টাফ বেছে নিন।");
        S.entries.push([dateISO, "s", st.pick.role, v, st.pick.name]);
      } else if (t.value === "i") {
        if (!st.inc) return msg("আয়ের ধরন বেছে নিন।");
        const x = st.ex && !st.ex.hidden ? st.ex.value.trim() : "";
        if (st.inc.ask && !st.inc.opt && !x) return msg("বিবরণের ঘরটি পূরণ করুন।");
        const det = !x ? "" : st.inc.v === "chal" ? (isNaN(x) ? x : bn(x) + " কেজি") : (st.inc.pre || "") + x;
        S.entries.push(det ? [dateISO, "i", st.inc.l, v, det] : [dateISO, "i", st.inc.l, v]);
      } else {
        const b = st.lb.value.trim();
        if (!b) return msg("বিবরণ লিখুন।");
        S.entries.push([dateISO, "e", b, v]);
      }
      save();
    };

    return h("div", { class: "adm" }, h("b", {}, "➕ নতুন হিসাব যোগ"), d, t, dyn, am, h("button", { class: "pri", onclick: add }, "হিসাব যোগ করুন"));
  }

  function formBlock(title, specs, fn, btn = "যোগ করুন") {
    const ins = specs.map(s => h("input", { type: s.t || "text", placeholder: s.p, value: s.v !== undefined ? String(s.v) : "" }));
    return h("div", { class: "adm" }, h("b", {}, title), ...ins, h("button", { class: "pri", onclick: () => {
      const v = ins.map(i => i.value.trim());
      if (specs.some((s, i) => s.req && !v[i])) return msg("সব জরুরি ঘর পূরণ করুন।");
      fn(v);
      save();
    } }, btn));
  }

  function settingsBlock() {
    const cn = h("input", { value: S.cashier, placeholder: "ক্যাশিয়ারের নাম" });
    const sf = h("input", { type: "file", accept: "image/*" });
    const lf = h("input", { type: "file", accept: "image/*" });
    const chk = h("input", { type: "checkbox" });
    chk.checked = S.subsPublic;

    return h("div", { class: "adm" },
      h("b", {}, "রিপোর্ট, স্বাক্ষর ও সেটিংস"),
      h("label", { class: "chk" }, chk, h("span", {}, "মুসল্লি চাঁদা অংশ সবাই দেখতে পাবেন")),
      h("label", { class: "fl" }, "ক্যাশিয়ারের নাম", cn),
      h("label", { class: "fl" }, "ক্যাশিয়ারের স্বাক্ষরের ছবি", sf),
      S.sig ? h("div", { class: "pv" }, h("img", { src: S.sig, alt: "স্বাক্ষর" }), h("button", { class: "x", onclick: () => { S.sig = ""; save(); } }, "✕ সরান")) : "",
      h("label", { class: "fl" }, "সরকারি লোগো", lf),
      S.govLogo ? h("div", { class: "pv" }, h("img", { src: S.govLogo, alt: "লোগো" }), h("button", { class: "x", onclick: () => { S.govLogo = ""; save(); } }, "✕ সরান")) : "",
      h("button", { type: "button", class: "btn sm", onclick: openHeroEditModal }, "✎ শুরুর ছবি (ব্যানার) পরিবর্তন"),
      h("button", { class: "pri", onclick: async () => {
        try {
          S.cashier = cn.value.trim() || CFG.DEFAULT_CASHIER;
          S.subsPublic = chk.checked;
          if (sf.files[0]) S.sig = await imgData(sf.files[0], 500, "image/jpeg");
          if (lf.files[0]) S.govLogo = await imgData(lf.files[0], 240, "image/png");
          save();
        } catch (e) { msg("ছবি যোগ হয়নি: " + ((e && e.message) || "ত্রুটি")); }
      } }, "সেভ করুন")
    );
  }

  function renderAdmin() {
    const A = $("admin");
    if (!A) return;
    A.textContent = "";
    if (!edit) return;

    const ab = h("textarea", { rows: "4", placeholder: "আমাদের সম্পর্কে লিখুন" });
    ab.value = S.about;

    const sInput = h("input", { class: "input", type: "search", placeholder: "এন্ট্রি খুঁজুন...", value: adminSearch });
    const recentWrap = h("div", { class: "list" });

    const drawRecent = () => {
      const q = adminSearch.trim().toLowerCase();
      const rows = S.entries.map((e, i) => ({ raw: e, cl: cleanEntry(e, i), i }))
        .filter(x => !q || x.raw.join(" ").toLowerCase().includes(q) || x.cl.cat.toLowerCase().includes(q))
        .sort((a, b) => b.raw[0].localeCompare(a.raw[0]));

      if (!rows.length) { recentWrap.replaceChildren(h("div", { class: "empty" }, "কোনো এন্ট্রি পাওয়া যায়নি।")); return; }
      recentWrap.replaceChildren(...rows.map(({ raw, cl, i }) =>
        h("div", { class: "row" },
          h("span", {}, h("span", { class: "badge " + cl.type, style: "margin-right:6px" }, TYPE[cl.type]),
            h("strong", {}, cl.cat),
            h("span", { class: "nm" }, `${dmy(P(raw[0]))} · ${fmt(raw[3])}${cl.note ? " · " + cl.note : ""}`)),
          h("div", { style: "display:flex;gap:2px" },
            h("button", { class: "ed-btn", "aria-label": "সম্পাদনা", onclick: () => openEditEntryModal(i) }, "✎"),
            h("button", { class: "x", "aria-label": "মুছুন", onclick: () => { if (confirm("এই হিসাবটি মুছে ফেলবেন?")) { S.entries.splice(i, 1); save(); } } }, "✕")
          )
        )
      ));
    };
    sInput.addEventListener("input", () => { adminSearch = sInput.value; drawRecent(); });
    drawRecent();

    const pendCount = galleryRemote.filter(x => !x.approved).length;
    A.append(
      h("div", { class: "section-head" },
        h("h2", { class: "sec-title" }, "এডমিন সম্পাদনা প্যানেল"),
        h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
          h("button", { class: "btn sm", onclick: () => go("gallery") },
            pendCount ? `🖼️ গ্যালারি অনুমোদন (${bn(pendCount)})` : "🖼️ ফটো গ্যালারি"
          ),
          h("button", { class: "btn sm", onclick: () => {
            const { img, ...backup } = S;
            dl(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }), `mosque-backup-${iso(new Date())}.json`);
            toast("JSON ব্যাকআপ ডাউনলোড হয়েছে ✓");
          } }, "⬇ ব্যাকআপ (JSON)")
        )
      ),
      h("div", { class: "msg", id: "msg", role: "status" }),
      h("div", { class: "adm-grid" },
        entryBox(),
        settingsBlock(),
        formBlock("স্টাফ যোগ", [{ p: "পদ (পেশ ইমাম, মুয়াজ্জিন…)", req: 1 }, { p: "নাম", req: 1 }, { p: "মাসিক বেতন (৳)", t: "number" }],
          v => S.staff.push({ role: v[0], name: v[1], salary: Number(v[2]) || 0 })),
        formBlock("কমিটির সদস্য যোগ", [{ p: "পদবী (যেমন: সভাপতি)", req: 1 }, { p: "নাম", req: 1 }],
          v => S.committee.push({ role: v[0], name: v[1] })),
        formBlock("মসজিদের সম্পদ যোগ", [{ p: "জিনিসের নাম", req: 1 }, { p: "সংখ্যা", t: "number", req: 1 }, { p: "মন্তব্য" }],
          v => S.assets.push({ name: v[0], qty: Number(v[1]) || 1, note: v[2] })),
        formBlock("ডোনেশন নম্বর যোগ", [{ p: "মাধ্যম (বিকাশ/নগদ/রকেট/ব্যাংক)", req: 1 }, { p: "নম্বর", req: 1 }, { p: "হিসাবধারীর নাম" }],
          v => S.donate.push({ method: v[0], number: v[1], name: v[2] })),
        formBlock("মাসিক লক্ষ্য খরচ (০ = স্টাফ বেতনের যোগফল)", [{ p: "টাকা", t: "number", v: S.target || "" }],
          v => { S.target = Number(v[0]) || 0; }, "লক্ষ্য সেভ"),
        h("div", { class: "adm" }, h("b", {}, "আমাদের সম্পর্কে"), ab, h("button", { class: "pri", onclick: () => { S.about = ab.value.trim(); save(); } }, "সেভ"))
      ),
      h("div", { class: "section-head mt-24" },
        h("h3", { class: "sub-title", style: "margin:0" }, `সকল হিসাব (${bn(S.entries.length)} টি) — সম্পাদনা বা মুছুন`),
        h("div", { style: "min-width:220px" }, sInput)
      ),
      recentWrap
    );
  }

  /* ---------- Login Box ---------- */
  function renderLoginBox() {
    const lg = $("login");
    if (!lg || !sb) return;
    lg.textContent = "";
    if (edit) {
      lg.append(h("button", { class: "btn sm", onclick: async () => { await sb.auth.signOut(); edit = false; previewOccasion = ""; document.documentElement.removeAttribute("data-theme"); view = "dash"; render(); loadGalleryRemote(true); toast("লগআউট হয়েছে"); } }, "এডিটর লগআউট"));
      return;
    }
    const em = h("input", { type: "email", placeholder: "ইমেইল", autocomplete: "username" });
    const pw = h("input", { type: "password", placeholder: "পাসওয়ার্ড", autocomplete: "current-password" });
    const er = h("div", { class: "msg" });
    const box = h("div", { class: "adm", hidden: "" }, em, pw, h("button", { class: "pri", onclick: async () => {
      er.textContent = "যাচাই হচ্ছে…";
      const r = await sb.auth.signInWithPassword({ email: em.value.trim(), password: pw.value });
      if (r.error) { er.textContent = "লগইন হয়নি: " + r.error.message; return; }
      edit = true; view = "edit"; render(); loadGalleryRemote(true); toast("স্বাগতম! সম্পাদনা মোড চালু হয়েছে।");
    } }, "লগইন"), er);
    lg.append(h("button", { class: "btn sm", style: "color:var(--muted)", onclick: () => { box.hidden = !box.hidden; } }, "🔒 এডিটর লগইন"), box);
  }

  /* ---------- Live Bangladesh Clock (Asia/Dhaka) ---------- */
  const _bdClockFmt = (typeof Intl !== "undefined" && Intl.DateTimeFormat)
    ? new Intl.DateTimeFormat("bn-BD", {
        timeZone: "Asia/Dhaka",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
      })
    : null;

  function formatLiveDhakaTime(date = new Date()) {
    if (_bdClockFmt) {
      try { return _bdClockFmt.format(date); } catch (_) {}
    }
    const dp = getDhakaParts(date);
    const pad = n => String(n).padStart(2, "0");
    return toBnDigits(`${pad(dp.hour)}:${pad(dp.minute)}`);
  }

  function updateLiveClock() {
    const el = $("topLiveClockText");
    if (el) el.textContent = formatLiveDhakaTime(new Date());
  }

  /* ---------- App Skeleton & Main Render ---------- */
  function updateLivePrayerNodes() {
    const pt = calcPrayerTimes(new Date());
    const chip = $("topPrayerChip");
    if (chip) {
      chip.replaceChildren("🕌 ", h("span", { class: "pc-label" }, pt.chipText));
    }
    const hijriTop = $("topHijri");
    if (hijriTop) hijriTop.replaceChildren(hijriDualNode(new Date()));
  }

  function buildSkeleton() {
    const pt = calcPrayerTimes(new Date());
    const occ = applyOccasionTheme();
    const waUrl = "https://wa.me/" + (CFG.WA_PHONE || "8801746446050");

    const previewItems = [
      ["none", "স্বাভাবিক দিন"],
      ["ramadan", "রমজান"],
      ["eid-fitr", "ঈদুল ফিতর"],
      ["eid-adha", "ঈদুল আযহা"],
      ["milad", "ঈদে মিলাদুন্নবী"],
      ["shab-e-barat", "শবে বরাত"],
      ["shab-e-qadr", "শবে কদর"],
      ["ashura", "আশুরা"],
      ["jumuah", "জুমার দিন"]
    ];

    return h("div", {},
      // Top utility bar (always visible on every tab)
      h("header", { class: "topbar" },
        h("div", { class: "brand-mini" },
          h("div", { class: "brand-icon-col" },
            h("img", { src: "assets/icon.svg", alt: "" }),
            h("span", { class: "brand-live-clock", id: "topLiveClock", title: "বাংলাদেশ লাইভ সময়", "aria-label": "বাংলাদেশ লাইভ সময়" },
              h("span", { id: "topLiveClockText" }, formatLiveDhakaTime(new Date()))
            )
          ),
          h("div", { class: "brand-mini-text" },
            h("strong", {}, S.mosque),
            h("span", { id: "topHijri", class: "hijri-subline" }, hijriDualNode(new Date()))
          )
        ),
        h("div", { class: "topbar-actions" },
          h("button", { class: "prayer-chip", id: "topPrayerChip", onclick: () => go("about"), title: "নামাজের সময়সূচি দেখুন" },
            "🕌 ", h("span", { class: "pc-label" }, pt.chipText)
          ),
          h("button", { class: "icon-btn", onclick: () => openIslamicWelcomePopup(false), title: "আজকের ইসলামিক নোট ও শুভেচ্ছা", "aria-label": "আজকের ইসলামিক নোট" }, "📖"),
          edit ? (() => { const b = h("button", { class: "icon-btn", id: "themeBtn", onclick: cycleTheme, title: "থিম বদলান (এডমিন)", "aria-label": "থিম বদলান" }); b.innerHTML = themeIconSvg(); return b; })() : ""
        )
      ),

      // Dashboard-only header block (hidden on all other tabs)
      h("div", { id: "dashHeaderWrap", hidden: view !== "dash" },
        // Special Occasion Greeting Strip (only shown automatically on special days; no button)
        occ ? h("div", { class: "occasion-banner", role: "banner" },
          h("div", { class: "occ-banner-inner" },
            h("div", { class: "occ-banner-text" },
              h("span", { class: "occ-banner-icon" }, occ.icon || "🌙"),
              h("div", {},
                h("strong", {}, occ.shortGreet),
                h("span", { class: "occ-banner-ar ar-font", dir: "rtl", lang: "ar" }, occ.arabic)
              )
            )
          )
        ) : "",

        // Clean Hero Banner (minimal text; admin edit button on top-right)
        h("div", { class: "hero-card" },
          h("img", { class: "hero-img", src: S.heroImg || "assets/hero-mosque.jpg", alt: S.mosque }),
          h("div", { class: "hero-scrim" }),
          edit ? h("button", {
            type: "button",
            class: "hero-edit-btn",
            onclick: openHeroEditModal,
            title: "শুরুর ছবি পরিবর্তন করুন",
            "aria-label": "শুরুর ছবি পরিবর্তন করুন"
          }, "✎ ছবি পরিবর্তন") : "",
          h("div", { class: "hero-content centered" },
            h("div", { class: "hero-text centered" },
              occ ? h("div", { class: "hero-occ-pill" }, `${occ.icon || "🌙"} ${occ.badge}`) : "",
              h("h1", {}, S.mosque)
            )
          )
        )
      ),

      // Sticky Navigation
      h("div", { class: "nav-wrap" }, h("nav", { id: "nav", "aria-label": "প্রধান মেনু" })),

      // Sync Status Notice (only shown if offline)
      h("div", { class: "sync-banner", id: "syncBanner", hidden: true }),

      // Main Content Sections
      h("main", {},
        // Dashboard
        h("section", { "data-v": "dash" },
          h("div", { class: "section-head" },
            h("h2", { class: "sec-title" }, "আর্থিক ড্যাশবোর্ড"),
            h("div", { class: "seg", id: "dtabs" })
          ),
          h("div", { id: "dashbox" })
        ),

        // Ledger & Reports
        h("section", { "data-v": "home", hidden: true },
          h("div", { class: "section-head" },
            h("h2", { class: "sec-title" }, "বিস্তারিত হিসাব ও রিপোর্ট"),
            h("div", { class: "seg", id: "tabs" },
              h("button", { "data-m": "week", "aria-pressed": String(mode === "week"), onclick: () => setMode("week") }, "সাপ্তাহিক"),
              h("button", { "data-m": "month", "aria-pressed": String(mode === "month"), onclick: () => setMode("month") }, "মাসিক"),
              h("button", { "data-m": "year", "aria-pressed": String(mode === "year"), onclick: () => setMode("year") }, "বাৎসরিক"),
              h("button", { "data-m": "all", "aria-pressed": String(mode === "all"), onclick: () => setMode("all") }, "সব হিসাব")
            )
          ),
          h("div", { class: "ledger-controls" },
            h("div", { class: "filter-row" },
              h("select", { class: "input", id: "per", "aria-label": "সময় বেছে নিন", onchange: showLedger }),
              h("input", { class: "input", type: "search", id: "lSearch", placeholder: "বিবরণ বা নাম দিয়ে খুঁজুন (যেমন: কৌটা, এরশাদুল, খতিব)…", value: ledgerSearch, oninput: e => { ledgerSearch = e.target.value; showLedger(); } }),
              h("div", { class: "chips", id: "lChips" },
                [["all", "সব"], ["i", "আয়"], ["s", "বেতন"], ["e", "খরচ"]].map(([t, l]) =>
                  h("button", { class: "chip", "data-t": t, "aria-pressed": String(ledgerType === t), onclick: () => {
                    ledgerType = t;
                    document.querySelectorAll("#lChips button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.t === t)));
                    showLedger();
                  } }, l)
                )
              )
            )
          ),
          h("div", { id: "tg", class: "target-box", hidden: true }),
          h("div", { class: "balance-strip", id: "balStrip" }),
          h("h3", { class: "sub-title" }, "লেনদেনের তালিকা"),
          h("div", { class: "list", id: "ledgerTable" }),
          h("div", { class: "three-col mt-16", id: "ledgerCats" }),

          // Dedicated Print & PDF Center
          h("div", { class: "export-center" },
            h("h3", { class: "sub-title", style: "margin-bottom:4px" }, "🖨 প্রিন্ট / PDF ও ডাউনলোড সেন্টার (A4)"),
            h("p", { class: "sub-note" }, "যেকোনো সময়ের রিপোর্ট এক ক্লিকে প্রিভিউ দেখে সরাসরি প্রিন্ট বা PDF হিসেবে সংরক্ষণ করতে পারবেন।"),
            h("div", { class: "export-scope-grid" },
              [["all", "সর্বমোট সম্পূর্ণ হিসাব", "শুরু থেকে আজ পর্যন্ত"],
               ["month", "মাসিক হিসাব", "নির্বাচিত মাসের বিবরণী"],
               ["week", "সাপ্তাহিক হিসাব", "নির্বাচিত সপ্তাহের বিবরণী"],
               ["year", "বাৎসরিক হিসাব", "নির্বাচিত বছরের বিবরণী"],
               ["m3", "গত ৩ মাসের হিসাব", "সর্বশেষ ৩ মাসের সারসংক্ষেপ"],
               ["m6", "গত ৬ মাসের হিসাব", "সর্বশেষ ৬ মাসের সারসংক্ষেপ"]].map(([sc, t, sub]) =>
                h("div", { class: "export-tile" },
                  h("div", {}, h("strong", {}, t), h("div", { class: "nm" }, sub)),
                  h("div", { class: "export-tile-btns" },
                    h("button", { class: "btn sm primary pill", onclick: () => openReportPreview(sc) }, "🖨 প্রিন্ট / PDF"),
                    h("button", { class: "btn sm", onclick: () => downloadReportHtml(sc) }, "⬇ HTML")
                  )
                )
              )
            ),
            h("div", { class: "export-grid mt-12" },
              h("button", { class: "btn sm", onclick: () => exportLedgerExcel(ALL(), "baitus-salam-hisab-all") }, "⬇ সম্পূর্ণ হিসাব এক্সেল (.xlsx)"),
              h("button", { class: "btn sm", onclick: () => {
                const info = periodInfo(mode === "all" ? "all" : mode);
                if (info) exportLedgerExcel(info.rows, `baitus-salam-hisab-${mode}`);
              } }, "⬇ নির্বাচিত সময়ের এক্সেল (.xlsx)")
            )
          )
        ),

        // Documents
        h("section", { "data-v": "doc", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "নথি ও খাতা সংরক্ষণ")),
          h("p", { class: "sub-note" }, "যেকোনো ছবিতে ক্লিক করলে বড় করে দেখতে ও আগের/পরের পৃষ্ঠায় যেতে পারবেন।"),
          h("div", { id: "docbox" })
        ),

        // Photo Gallery (Public upload + Admin approval)
        h("section", { "data-v": "gallery", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "ফটো গ্যালারি")),
          h("div", { id: "galleryBox" })
        ),

        // Assets
        h("section", { "data-v": "asset", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "মসজিদের সম্পদ")),
          h("div", { class: "list", id: "assets" })
        ),

        // Staff & Committee
        h("section", { "data-v": "team", hidden: true },
          h("div", { class: "section-head" },
            h("h2", { class: "sec-title" }, "ইমাম ও স্টাফ"),
            h("span", { class: "sub-note", id: "staffTotal", style: "margin:0;font-weight:600" })
          ),
          h("div", { class: "cards", id: "staff" }),
          h("div", { class: "section-head mt-24" }, h("h2", { class: "sec-title" }, "মসজিদ পরিচালনা কমিটি")),
          h("div", { class: "cards", id: "team" })
        ),

        // Donation
        h("section", { "data-v": "don", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "ডোনেশন ও দান")),
          h("div", { class: "cards", id: "dons" })
        ),

        // Government Grants
        h("section", { "data-v": "govt", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, GOV)),
          h("div", { id: "govbox" })
        ),

        // Member Subscriptions
        h("section", { "data-v": "subs", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "মুসল্লি মাসিক চাঁদা")),
          h("input", { type: "search", id: "msearch", class: "ms", "aria-label": "সদস্য খুঁজুন" }),
          h("div", { class: "chips mt-12", id: "mchips" },
            [["all", "সব সদস্য"], ["paid", "সম্পূর্ণ পরিশোধিত"], ["due", "বাকি আছে"]].map(([f, l]) =>
              h("button", { class: "chip", "data-f": f, "aria-pressed": String(mFilter === f) }, l)
            )
          ),
          h("div", { class: "mrow", id: "mbtns" }),
          h("div", { class: "mnav" },
            h("select", { class: "input", id: "myr", "aria-label": "বছর" }),
            h("div", { class: "mq" },
              h("button", { id: "mprev", "aria-label": "আগের তিন মাস" }, "‹"),
              h("b", { id: "mqt" }),
              h("button", { id: "mnext", "aria-label": "পরের তিন মাস" }, "›")
            )
          ),
          h("p", { class: "sub-note", id: "mleg" }),
          h("div", { id: "mlist" }),
          h("div", { id: "mtotal" })
        ),

        // Prayer Times & About (Zakat Calculator removed!)
        h("section", { "data-v": "about", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "নামাজের সময়সূচি ও আমাদের সম্পর্কে")),
          h("div", { class: "card", id: "prayerBox" }),
          h("div", { class: "card mt-16" },
            h("h3", { class: "sub-title" }, "আমাদের সম্পর্কে"),
            h("p", { class: "pre", id: "aboutText", style: "margin:0" }),
            h("div", { class: "quick-actions" },
              h("a", { class: "btn sm", href: S.mapUrl, target: "_blank", rel: "noopener" }, "📍 Google Maps"),
              h("a", { class: "btn sm", href: waUrl, target: "_blank", rel: "noopener" }, "💬 হোয়াটসঅ্যাপ"),
              h("button", { class: "btn sm", onclick: () => openIslamicWelcomePopup(false) }, "📖 আজকের ইসলামিক নোট")
            )
          )
        ),

        // New Islamic Education Section (শিক্ষা)
        h("section", { "data-v": "edu", hidden: true },
          h("div", { class: "section-head" }, h("h2", { class: "sec-title" }, "ইসলামিক শিক্ষা")),
          h("div", { id: "eduBox" })
        ),

        // Admin Edit
        h("section", { "data-v": "edit", hidden: true }, h("div", { id: "admin" }))
      ),

      // Footer
      h("footer", { class: "site-footer" },
        h("p", { class: "sorry" }, "এই ফর্মে কোন তথ্য ভুল থাকিলে ক্ষমা করবেন, ও সঠিক তথ্য দিয়ে সহায়তা করবেন। আমার সাথে যোগাযোগ করতে নিচের বাটনে ক্লিক করুন।"),
        h("div", { class: "footer-actions" },
          h("a", { class: "wa-btn", href: waUrl, target: "_blank", rel: "noopener", "aria-label": "হোয়াটসঅ্যাপে যোগাযোগ" }, "💬 হোয়াটসঅ্যাপে যোগাযোগ করুন"),
          h("a", { class: "btn", href: S.mapUrl, target: "_blank", rel: "noopener" }, "📍 মসজিদের অবস্থান (ম্যাপ)")
        ),
        h("div", { class: "footer-links" },
          h("a", { href: "#dash", onclick: e => { e.preventDefault(); go("dash"); } }, "ড্যাশবোর্ড"),
          h("a", { href: "#home", onclick: e => { e.preventDefault(); go("home"); } }, "হিসাব ও রিপোর্ট"),
          h("a", { href: "#doc", onclick: e => { e.preventDefault(); go("doc"); } }, "নথি"),
          h("a", { href: "#gallery", onclick: e => { e.preventDefault(); go("gallery"); } }, "গ্যালারি"),
          h("a", { href: "#about", onclick: e => { e.preventDefault(); go("about"); } }, "নামাজের সময়"),
          h("a", { href: "#edu", onclick: e => { e.preventDefault(); go("edu"); } }, "শিক্ষা")
        ),
        // Special-day preview switcher is strictly admin-only (public sees automatic real occasion only)
        edit ? h("details", { class: "demo-preview-box" },
          h("summary", {}, "🎨 বিশেষ দিনের ডিজাইন প্রিভিউ (এডমিন)"),
          h("div", { class: "demo-preview-chips" },
            previewItems.map(([k, lbl]) =>
              h("button", {
                class: "chip",
                type: "button",
                "aria-pressed": String((previewOccasion || "none") === k),
                onclick: () => setOccasionPreview(k)
              }, lbl)
            )
          )
        ) : "",
        h("p", { style: "margin:8px 0 6px;font-size:0.84rem" },
          `সর্বশেষ হালনাগাদ: ${S.updated || ""}  ·  ${dataSource === "live" ? "লাইভ ডেটাবেস সংযুক্ত ✓" : isSyncing ? "ডেটাবেস যাচাই হচ্ছে…" : "ক্যাশড কপি"}`
        ),
        h("div", { id: "login" })
      )
    );
  }

  function render() {
    $("root").replaceChildren(buildSkeleton());
    const nav = $("nav");
    viewList().forEach(([v, l]) => nav.appendChild(h("button", { "data-v": v, onclick: () => go(v) }, l)));

    renderDashboard();
    populatePeriods();
    renderLists();
    renderGallery();
    subsInit();
    renderAdmin();
    renderLoginBox();
    go(view, false);
  }

  /* ---------- Bootstrap & Live Supabase Sync ---------- */
  render();

  // Auto-refresh live clock every 1 second & waqt status/Hijri date every 30 seconds
  setInterval(updateLiveClock, 1000);
  setInterval(updateLivePrayerNodes, 30000);

  // Immediately greet visitor on arrival with Occasion Greeting & Daily Rotating Islamic Note
  if (!welcomePopupShown) {
    welcomePopupShown = true;
    setTimeout(() => {
      if (!document.querySelector(".mdl")) openIslamicWelcomePopup(false);
    }, 350);
  }

  (async () => {
    if (!sb) { isSyncing = false; dataSource = "offline"; render(); return; }
    try {
      const [r, sess] = await Promise.all([
        sb.from("site").select("data").eq("id", 1).maybeSingle(),
        sb.auth.getSession()
      ]);
      isSyncing = false;
      if (r.data && r.data.data && Array.isArray(r.data.data.entries)) {
        Object.assign(S, r.data.data);
        norm();
        dataSource = "live";
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(r.data.data)); } catch (_) {}
      } else {
        dataSource = "offline";
      }
      if (sess.data && sess.data.session) edit = true;
      render();
      loadGalleryRemote(true);
    } catch (_) {
      isSyncing = false;
      dataSource = "offline";
      const ban = $("syncBanner");
      if (ban) {
        ban.hidden = false;
        ban.textContent = "ইন্টারনেট বা সার্ভার সংযোগে সমস্যা হয়েছে — সংরক্ষিত সর্বশেষ হিসাব দেখানো হচ্ছে।";
      }
    }
  })();
})();

/* مسار / فرص ألمانيا — منطق التطبيق
   طبقة التخزين: Supabase (حساب + مزامنة بين الأجهزة) أو تخزين محلي عند غياب الإعداد. */

const CFG = window.GT_CONFIG || {};
const SUPABASE_URL = (CFG.supabaseUrl || "").replace(/\/+$/, "");
const SUPABASE_KEY = CFG.supabaseAnonKey || "";
const CLOUD = Boolean(SUPABASE_URL && SUPABASE_KEY);

/* ============================ ثوابت ونصوص ============================ */

const TRACKS = { work: "العمل", training: "التدريب المهني" };
const STATUS = {
  researching: "قيد البحث",
  preparing: "تجهيز الأوراق",
  applied: "تم التقديم",
  following_up: "متابعة",
  interview: "مقابلة",
  accepted: "قبول",
  rejected: "رفض",
  withdrawn: "انسحاب",
};
const STATUS_ORDER = ["researching", "preparing", "applied", "following_up", "interview", "accepted", "rejected", "withdrawn"];
const FINAL_STATUS = ["accepted", "rejected", "withdrawn"];
const APPLIED_STATUS = ["applied", "following_up", "interview", "accepted", "rejected", "withdrawn"];

const SUITABILITY = { suitable: "مناسبة", needs_review: "تحتاج مراجعة", not_suitable: "غير مناسبة" };
const GERMAN = {
  A1: "A1", A2: "A2", B1: "B1", B2: "B2", C1: "C1", C2: "C2",
  not_required: "غير مطلوبة", unspecified: "غير محددة",
};
const ABROAD = { available: "متاح", unavailable: "غير متاح", unclear: "غير موضح" };

const NOT_MENTIONED = "غير مذكور";

const el = (sel, root = document) => root.querySelector(sel);
const els = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ============================ أدوات مساعدة ============================ */

const AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
function arNum(n) {
  return String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}

/** تاريخ اليوم بتوقيت برلين بصيغة YYYY-MM-DD */
function todayBerlin() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return parts; // en-CA يعطي YYYY-MM-DD
}

function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDays(a, b) {
  const da = Date.parse(a + "T00:00:00Z");
  const db = Date.parse(b + "T00:00:00Z");
  return Math.round((da - db) / 86400000);
}

/** تطبيع نص للبحث: حالة الأحرف + تشكيل عربي + أشكال الألف والياء والتاء المربوطة */
function norm(s) {
  if (!s) return "";
  let t = String(s).trim().toLowerCase();
  t = t.replace(/[\u064B-\u0652\u0670\u0640]/g, "");
  t = t.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ة/g, "ه");
  t = t.replace(/\s+/g, " ");
  return t;
}

function fmtDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m) return null;
  const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  if (!d) return `${months[m - 1]} ${arNum(y)}`;
  return `${arNum(d)} ${months[m - 1]} ${arNum(y)}`;
}

function fmtTrainingStart(v) {
  if (!v) return null;
  return v.length === 7 ? fmtDate(v + "-01").replace(/^[^ ]+ /, "") + "" : fmtDate(v);
}

function fmtTrainingStartFull(v) {
  if (!v) return null;
  if (v.length === 7) {
    const [y, m] = v.split("-").map(Number);
    const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    return `${months[m - 1]} ${arNum(y)}`;
  }
  return fmtDate(v);
}

function fmtDateTime(isoTs) {
  if (!isoTs) return "";
  const d = new Date(isoTs);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${fmtDate(date)} · ${time}`;
}

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function isApplied(o) {
  return Boolean(o.applied_on) || APPLIED_STATUS.includes(o.status);
}

/* ============================ طبقة التخزين ============================ */

const SESSION_KEY = "gt.session.v1";
const LOCAL_DB_KEY = "gt.local.v1";

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function saveSession(s) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

const auth = {
  session: loadSession(),

  get user() {
    return this.session ? { email: this.session.email, id: this.session.user_id } : null;
  },

  async signIn(email, password) {
    if (!CLOUD) {
      const db = localDb();
      const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (!user) throw new Error("لا يوجد حساب بهذا البريد على هذا الجهاز. أنشئ حسابًا جديدًا.");
      const hash = await sha256(password + "|" + user.salt);
      if (hash !== user.hash) throw new Error("كلمة المرور غير صحيحة.");
      this.session = { email: user.email, user_id: user.id, local: true };
      saveSession(this.session);
      return this.user;
    }
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(translateAuthError(data));
    this.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
      email: data.user?.email || email,
      user_id: data.user?.id,
    };
    saveSession(this.session);
    return this.user;
  },

  async signUp(email, password) {
    if (!CLOUD) {
      const db = localDb();
      if (db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
        throw new Error("يوجد حساب بهذا البريد بالفعل.");
      }
      const salt = Math.random().toString(36).slice(2);
      const hash = await sha256(password + "|" + salt);
      const user = { id: "local-" + Date.now(), email, salt, hash };
      db.users.push(user);
      writeLocalDb(db);
      this.session = { email: user.email, user_id: user.id, local: true };
      saveSession(this.session);
      return this.user;
    }
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(translateAuthError(data));
    if (data.access_token) {
      this.session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Date.now() + (data.expires_in || 3600) * 1000,
        email: data.user?.email || email,
        user_id: data.user?.id,
      };
      saveSession(this.session);
      return this.user;
    }
    throw new Error("تم إنشاء الحساب. تحقق من بريدك لتأكيد الحساب ثم سجّل الدخول.");
  },

  async signOut() {
    if (CLOUD && this.session?.access_token) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
          method: "POST",
          headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${this.session.access_token}` },
        });
      } catch { /* الشبكة غير متاحة: نكمل الخروج محليًا */ }
    }
    this.session = null;
    saveSession(null);
  },

  async ensureFresh() {
    if (!CLOUD || !this.session) return;
    if (!this.session.expires_at || this.session.expires_at - Date.now() > 60000) return;
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: this.session.refresh_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error("انتهت الجلسة. سجّل الدخول من جديد.");
    this.session = {
      ...this.session,
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
    };
    saveSession(this.session);
  },
};

function translateAuthError(data) {
  const msg = (data && (data.msg || data.message || data.error_description || data.error)) || "تعذّر إتمام الطلب.";
  const m = String(msg).toLowerCase();
  if (m.includes("invalid login") || m.includes("invalid_grant")) return "البريد أو كلمة المرور غير صحيحة.";
  if (m.includes("already registered") || m.includes("already been registered")) return "يوجد حساب بهذا البريد بالفعل. سجّل الدخول.";
  if (m.includes("password") && m.includes("least")) return "كلمة المرور قصيرة جدًا (6 أحرف على الأقل).";
  if (m.includes("rate limit") || m.includes("too many")) return "محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.";
  return msg;
}

/* ---------- قاعدة البيانات ---------- */

async function api(path, options = {}) {
  await auth.ensureFresh();
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${auth.session.access_token}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...options, headers });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint || data.details)) || `فشل الطلب (${res.status}).`;
    throw new Error(msg);
  }
  return data;
}

const store = {
  async list() {
    if (!CLOUD) return localList();
    const rows = await api("opportunities?select=*&order=created_at.desc");
    return rows || [];
  },
  async create(rec) {
    if (!CLOUD) return localCreate(rec);
    const rows = await api("opportunities", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...rec, user_id: auth.session.user_id }),
    });
    return rows[0];
  },
  async update(id, patch) {
    if (!CLOUD) return localUpdate(id, patch);
    const rows = await api(`opportunities?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
    });
    return rows[0];
  },
  async remove(id) {
    if (!CLOUD) return localRemove(id);
    await api(`opportunities?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  async logStatus(opportunityId, fromStatus, toStatus) {
    if (!CLOUD) return localLogStatus(opportunityId, fromStatus, toStatus);
    await api("status_changes", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        opportunity_id: opportunityId,
        from_status: fromStatus,
        to_status: toStatus,
        user_id: auth.session.user_id,
      }),
    });
  },
  async history(opportunityId) {
    if (!CLOUD) return localHistory(opportunityId);
    return (await api(`status_changes?opportunity_id=eq.${encodeURIComponent(opportunityId)}&select=*&order=changed_at.asc`)) || [];
  },
  async importAll(records) {
    const out = [];
    for (const r of records) out.push(await this.create(r));
    return out;
  },
};

/* ---------- التخزين المحلي (وضع بلا شبكة) ---------- */

function localDb() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_DB_KEY) || '{"users":[],"opportunities":[],"status_changes":[]}');
  } catch {
    return { users: [], opportunities: [], status_changes: [] };
  }
}
function writeLocalDb(db) { localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db)); }

function localList() {
  const db = localDb();
  return db.opportunities.filter((o) => o.user_id === auth.session?.user_id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
function localCreate(rec) {
  const db = localDb();
  const row = {
    id: "o-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    user_id: auth.session?.user_id,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    archived: false,
    ...rec,
  };
  db.opportunities.push(row);
  writeLocalDb(db);
  return row;
}
function localUpdate(id, patch) {
  const db = localDb();
  const i = db.opportunities.findIndex((o) => o.id === id);
  if (i < 0) throw new Error("لم يتم العثور على السجل.");
  db.opportunities[i] = { ...db.opportunities[i], ...patch, updated_at: new Date().toISOString() };
  writeLocalDb(db);
  return db.opportunities[i];
}
function localRemove(id) {
  const db = localDb();
  db.opportunities = db.opportunities.filter((o) => o.id !== id);
  db.status_changes = db.status_changes.filter((s) => s.opportunity_id !== id);
  writeLocalDb(db);
}
function localLogStatus(opportunityId, fromStatus, toStatus) {
  const db = localDb();
  db.status_changes.push({
    id: "s-" + Date.now(),
    opportunity_id: opportunityId,
    from_status: fromStatus,
    to_status: toStatus,
    changed_at: new Date().toISOString(),
    user_id: auth.session?.user_id,
  });
  writeLocalDb(db);
}
function localHistory(opportunityId) {
  return localDb().status_changes.filter((s) => s.opportunity_id === opportunityId);
}

async function sha256(str) {
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return String(h);
}

/* ============================ حالة الواجهة ============================ */

const state = {
  records: [],
  track: "all",
  filters: {
    q: "", city: "", status: "", suitability: "", german: "", abroad: "",
    closing: "", followUp: "", trainingFrom: "", trainingTo: "", includeUnspecified: false,
  },
  sort: { key: "created_at", dir: "desc" },
  selected: new Set(),
  cardFilter: null,
  editingId: null,
  detailId: null,
};

const CARD_DEFS = {
  active: { label: "فرص نشطة", test: (o, t) => true },
  closing: { label: "تغلق خلال أسبوع", test: (o, t) => !isApplied(o) && o.deadline && o.deadline >= t && o.deadline <= addDays(t, 6) },
  applied: { label: "تم التقديم لها", test: (o) => isApplied(o) },
  followups: { label: "متابعات مستحقة", test: (o, t) => Boolean(o.next_follow_up) && o.next_follow_up <= t },
};

/* ============================ حسابات اللوحة ============================ */

function inTrack(o, track = state.track) {
  return track === "all" ? true : o.track === track;
}

function isActive(o, today) {
  if (o.archived) return false;
  if (FINAL_STATUS.includes(o.status)) return false;
  if (o.deadline && o.deadline < today && !isApplied(o)) return false;
  return true;
}

function dashboardBase(today) {
  return state.records.filter((o) => inTrack(o) && o.suitability === "suitable" && isActive(o, today));
}

function dashboardCounts(today) {
  const base = dashboardBase(today);
  return {
    active: base.length,
    closing: base.filter((o) => CARD_DEFS.closing.test(o, today)).length,
    applied: base.filter((o) => CARD_DEFS.applied.test(o, today)).length,
    followups: base.filter((o) => CARD_DEFS.followups.test(o, today)).length,
  };
}

function todayList(today) {
  const base = dashboardBase(today);
  const rows = [];
  for (const o of base) {
    const due = o.next_follow_up && o.next_follow_up <= today;
    const closing = CARD_DEFS.closing.test(o, today);
    if (!due && !closing) continue;
    let step;
    if (due) step = o.next_step ? o.next_step : "متابعة الطلب اليوم";
    else step = `التقديم قبل ${fmtDate(o.deadline)}`;
    rows.push({ o, due, step, urgency: due ? 0 : 1, when: due ? o.next_follow_up : o.deadline });
  }
  rows.sort((a, b) => a.urgency - b.urgency || String(a.when).localeCompare(String(b.when)));
  return rows;
}

/* ============================ التصفية والترتيب ============================ */

function allCities() {
  const set = new Set();
  for (const o of state.records) if (o.city) set.add(o.city.trim());
  return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
}

function dateOfTrainingStart(o) {
  if (!o.training_start) return null;
  return o.training_start.length === 7 ? o.training_start + "-01" : o.training_start;
}

function matchFilters(o, today) {
  const f = state.filters;
  const q = norm(f.q);
  if (q) {
    const hay = norm([o.title, o.company, o.city].filter(Boolean).join(" "));
    if (!hay.includes(q)) return false;
  }
  if (!inTrack(o)) return false;
  if (f.city) {
    if (!o.city) { if (!f.includeUnspecified) return false; }
    else if (norm(o.city) !== norm(f.city)) return false;
  }
  if (f.status) {
    if (o.status !== f.status) return false;
  }
  if (f.suitability) {
    if (o.suitability !== f.suitability) return false;
  }
  if (f.german) {
    if (f.german === "unspecified") { if (o.german_level !== "unspecified") return false; }
    else if (o.german_level !== f.german) return false;
  }
  if (f.abroad) {
    if (f.abroad === "unclear") { if (o.abroad !== "unclear") return false; }
    else if (o.abroad !== f.abroad) return false;
  }
  if (f.closing) {
    if (!o.deadline) { if (!f.includeUnspecified) return false; }
    else if (f.closing === "passed") { if (o.deadline >= today) return false; }
    else {
      const limit = addDays(today, Number(f.closing));
      if (!(o.deadline >= today && o.deadline <= limit)) return false;
    }
  }
  if (f.followUp) {
    if (f.followUp === "none") { if (o.next_follow_up) return false; }
    else if (!o.next_follow_up) { if (!f.includeUnspecified) return false; }
    else if (f.followUp === "overdue") { if (o.next_follow_up >= today) return false; }
    else if (f.followUp === "today") { if (o.next_follow_up !== today) return false; }
    else {
      const limit = addDays(today, Number(f.followUp));
      if (!(o.next_follow_up >= today && o.next_follow_up <= limit)) return false;
    }
  }
  const from = f.trainingFrom ? f.trainingFrom : null;
  const to = f.trainingTo ? f.trainingTo : null;
  if (from || to) {
    const ts = dateOfTrainingStart(o);
    if (!ts) { if (!f.includeUnspecified) return false; }
    else {
      if (from && ts < from) return false;
      if (to && ts > to) return false;
    }
  }
  if (state.cardFilter && !CARD_DEFS[state.cardFilter].test(o, today)) return false;
  return true;
}

const SORT_LABELS = {
  created_at: "الأحدث إضافة",
  company: "الشركة",
  city: "المدينة",
  deadline: "آخر موعد",
  next_follow_up: "المتابعة التالية",
  training_start: "بداية التدريب",
};

function sortRecords(list) {
  const { key, dir } = state.sort;
  const sign = dir === "asc" ? 1 : -1;
  const dateKey = key === "deadline" || key === "next_follow_up" || key === "training_start";
  const valueOf = (o) => {
    if (key === "created_at") return o.created_at || "";
    if (key === "training_start") return dateOfTrainingStart(o);
    return o[key] || "";
  };
  return list.slice().sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (dateKey) {
      if (!va && !vb) return 0;
      if (!va) return 1;          // التواريخ المجهولة في النهاية دائمًا
      if (!vb) return -1;
      return va < vb ? -sign : va > vb ? sign : 0;
    }
    if (!va && !vb) return 0;
    if (!va) return 1;
    if (!vb) return -1;
    return String(va).localeCompare(String(vb), "ar") * sign;
  });
}

function visibleRecords(today) {
  return sortRecords(state.records.filter((o) => matchFilters(o, today)));
}

/* ============================ رسم اللوحة ============================ */

function renderStats(today) {
  const counts = dashboardCounts(today);
  const box = el("#stats");
  const cards = [
    { key: "active", label: "فرص نشطة" },
    { key: "closing", label: "تغلق خلال أسبوع" },
    { key: "applied", label: "تم التقديم لها" },
    { key: "followups", label: "متابعات مستحقة" },
  ];
  box.innerHTML = cards.map((c) => `
    <button type="button" class="stat-card ${state.cardFilter === c.key ? "is-selected" : ""}"
            data-card="${c.key}" data-testid="stat-${c.key}" aria-pressed="${state.cardFilter === c.key}">
      <span class="stat-value">${arNum(counts[c.key])}</span>
      <span class="stat-label">${c.label}</span>
    </button>`).join("");
}

function renderToday(today) {
  const rows = todayList(today);
  const box = el("#today-body");
  if (!rows.length) {
    box.innerHTML = `<p class="today-empty" data-testid="today-empty">لا يوجد ما يحتاج متابعة اليوم.</p>`;
    return;
  }
  box.innerHTML = `
    <table class="today-table" data-testid="today-table">
      <thead><tr><th>الشركة</th><th>المسمى</th><th>الخطوة التالية</th></tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr data-id="${r.o.id}">
            <td dir="auto">${escapeHtml(r.o.company)}</td>
            <td dir="auto">${escapeHtml(r.o.title)}</td>
            <td>${escapeHtml(r.step)}</td>
          </tr>`).join("")}
      </tbody>
    </table>`;
}

/* ============================ الفلاتر ============================ */

function renderFilters() {
  const f = state.filters;
  const cities = allCities();
  const showTraining = state.track === "training" || state.track === "all";
  el("#filters").innerHTML = `
    <div class="field filter-search">
      <label for="ft-q">البحث</label>
      <input id="ft-q" type="search" placeholder="اسم الشركة أو المسمى أو المدينة" value="${escapeHtml(f.q)}" data-filter="q" data-testid="search" />
    </div>
    <div class="field">
      <label for="ft-track">المسار</label>
      <select id="ft-track" data-filter="track" data-testid="filter-track">
        <option value="all" ${state.track === "all" ? "selected" : ""}>الكل</option>
        <option value="work" ${state.track === "work" ? "selected" : ""}>العمل</option>
        <option value="training" ${state.track === "training" ? "selected" : ""}>التدريب المهني</option>
      </select>
    </div>
    <div class="field">
      <label for="ft-city">المدينة</label>
      <select id="ft-city" data-filter="city" data-testid="filter-city">
        <option value="">كل المدن</option>
        ${cities.map((c) => `<option value="${escapeHtml(c)}" ${norm(f.city) === norm(c) ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label for="ft-status">الحالة</label>
      <select id="ft-status" data-filter="status" data-testid="filter-status">
        <option value="">كل الحالات</option>
        ${STATUS_ORDER.map((s) => `<option value="${s}" ${f.status === s ? "selected" : ""}>${STATUS[s]}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label for="ft-suit">الملاءمة</label>
      <select id="ft-suit" data-filter="suitability" data-testid="filter-suitability">
        <option value="">كل الدرجات</option>
        ${Object.entries(SUITABILITY).map(([k, v]) => `<option value="${k}" ${f.suitability === k ? "selected" : ""}>${v}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label for="ft-german">الألمانية</label>
      <select id="ft-german" data-filter="german" data-testid="filter-german">
        <option value="">أي مستوى</option>
        ${Object.entries(GERMAN).map(([k, v]) => `<option value="${k}" ${f.german === k ? "selected" : ""}>${v}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label for="ft-abroad">التقديم من الخارج</label>
      <select id="ft-abroad" data-filter="abroad" data-testid="filter-abroad">
        <option value="">الكل</option>
        ${Object.entries(ABROAD).map(([k, v]) => `<option value="${k}" ${f.abroad === k ? "selected" : ""}>${v}</option>`).join("")}
      </select>
    </div>
    <div class="field">
      <label for="ft-closing">فترة الإغلاق</label>
      <select id="ft-closing" data-filter="closing" data-testid="filter-closing">
        <option value="">أي فترة</option>
        <option value="0" ${f.closing === "0" ? "selected" : ""}>ينتهي اليوم</option>
        <option value="3" ${f.closing === "3" ? "selected" : ""}>خلال ٣ أيام</option>
        <option value="7" ${f.closing === "7" ? "selected" : ""}>خلال أسبوع</option>
        <option value="14" ${f.closing === "14" ? "selected" : ""}>خلال أسبوعين</option>
        <option value="30" ${f.closing === "30" ? "selected" : ""}>خلال شهر</option>
        <option value="passed" ${f.closing === "passed" ? "selected" : ""}>انتهى موعده</option>
      </select>
    </div>
    <div class="field">
      <label for="ft-followup">موعد المتابعة</label>
      <select id="ft-followup" data-filter="followUp" data-testid="filter-followup">
        <option value="">أي موعد</option>
        <option value="overdue" ${f.followUp === "overdue" ? "selected" : ""}>متأخرة</option>
        <option value="today" ${f.followUp === "today" ? "selected" : ""}>اليوم</option>
        <option value="7" ${f.followUp === "7" ? "selected" : ""}>خلال أسبوع</option>
        <option value="none" ${f.followUp === "none" ? "selected" : ""}>بلا موعد متابعة</option>
      </select>
    </div>
    ${showTraining ? `
    <div class="field">
      <label for="ft-tfrom">بداية التدريب من</label>
      <input id="ft-tfrom" type="month" data-filter="trainingFrom" value="${escapeHtml(f.trainingFrom)}" data-testid="filter-training-from" />
    </div>
    <div class="field">
      <label for="ft-tto">إلى</label>
      <input id="ft-tto" type="month" data-filter="trainingTo" value="${escapeHtml(f.trainingTo)}" data-testid="filter-training-to" />
    </div>` : ""}
    <label class="filter-toggle">
      <input type="checkbox" data-filter="includeUnspecified" ${f.includeUnspecified ? "checked" : ""} data-testid="filter-unspecified" />
      تضمين السجلات ذات القيم غير المحددة عند تفعيل فلتر
    </label>
  `;
}

/* ============================ الجدول والبطاقات ============================ */

function statusBadge(s) {
  return `<span class="badge ${s}">${STATUS[s] || s}</span>`;
}
function suitBadge(s) {
  return `<span class="badge suit-${s}">${SUITABILITY[s] || s}</span>`;
}

function sortMark(key) {
  if (state.sort.key !== key) return "";
  return state.sort.dir === "asc" ? "▲" : "▼";
}

function renderTable(list, today) {
  el("#records-head").innerHTML = `
    <tr>
      <th class="col-check"><input type="checkbox" data-select-all aria-label="تحديد الكل" data-testid="select-all" /></th>
      <th class="sortable" data-sort="company">المسمى والشركة<span class="sort-mark">${sortMark("company")}</span></th>
      <th class="sortable" data-sort="city">المدينة<span class="sort-mark">${sortMark("city")}</span></th>
      <th>المسار</th>
      <th class="sortable" data-sort="deadline">آخر موعد<span class="sort-mark">${sortMark("deadline")}</span></th>
      <th>الحالة</th>
      <th class="sortable" data-sort="next_follow_up">المتابعة التالية<span class="sort-mark">${sortMark("next_follow_up")}</span></th>
      <th>الإجراءات</th>
    </tr>`;
  el("#records-body").innerHTML = list.map((o) => {
    const due = o.next_follow_up && o.next_follow_up <= today;
    return `
    <tr data-id="${o.id}" class="${o.archived ? "is-archived" : ""}" data-testid="row-${o.id}">
      <td class="col-check"><input type="checkbox" data-select="${o.id}" ${state.selected.has(o.id) ? "checked" : ""} aria-label="تحديد للمقارنة" /></td>
      <td class="cell-title">
        <button type="button" class="t-title" data-open="${o.id}" dir="auto" data-testid="open-${o.id}">${escapeHtml(o.title)}</button>
        <span class="t-company" dir="auto">${escapeHtml(o.company)}</span>
      </td>
      <td dir="auto">${o.city ? escapeHtml(o.city) : '<span class="muted">—</span>'}</td>
      <td class="nowrap">${TRACKS[o.track] || o.track}</td>
      <td class="nowrap">${o.deadline ? escapeHtml(fmtDate(o.deadline)) : '<span class="muted">غير مذكور</span>'}</td>
      <td>${statusBadge(o.status)}${o.archived ? ' <span class="badge withdrawn">مؤرشف</span>' : ""}</td>
      <td class="nowrap">${o.next_follow_up ? `<span class="${due ? "badge due" : ""}">${escapeHtml(fmtDate(o.next_follow_up))}</span>` : '<span class="muted">—</span>'}</td>
      <td>
        <div class="actions">
          <button type="button" class="icon-btn" data-edit="${o.id}">تعديل</button>
          <button type="button" class="icon-btn" data-status="${o.id}">الحالة</button>
          ${o.url ? `<a class="icon-btn" href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer">الإعلان ↗</a>` : ""}
          ${o.archived
            ? `<button type="button" class="icon-btn" data-unarchive="${o.id}">استرجاع</button>`
            : `<button type="button" class="icon-btn danger" data-archive="${o.id}">أرشفة</button>`}
        </div>
      </td>
    </tr>`;
  }).join("");
}

function renderCards(list, today) {
  el("#cards-wrap").innerHTML = list.map((o) => {
    const due = o.next_follow_up && o.next_follow_up <= today;
    return `
    <article class="record-card ${o.archived ? "is-archived" : ""}" data-id="${o.id}" data-testid="card-${o.id}">
      <div class="rc-head">
        <input type="checkbox" data-select="${o.id}" ${state.selected.has(o.id) ? "checked" : ""} aria-label="تحديد للمقارنة" />
        <div style="min-width:0">
          <button type="button" class="t-title rc-title" data-open="${o.id}" dir="auto">${escapeHtml(o.title)}</button>
          <div class="rc-company" dir="auto">${escapeHtml(o.company)}</div>
        </div>
      </div>
      <div class="rc-grid">
        <div><span class="k">المدينة:</span> <span dir="auto">${o.city ? escapeHtml(o.city) : "—"}</span></div>
        <div><span class="k">المسار:</span> ${TRACKS[o.track] || o.track}</div>
        <div><span class="k">آخر موعد:</span> ${o.deadline ? escapeHtml(fmtDate(o.deadline)) : "غير مذكور"}</div>
        <div><span class="k">المتابعة:</span> ${o.next_follow_up ? escapeHtml(fmtDate(o.next_follow_up)) : "—"}</div>
      </div>
      <div>${statusBadge(o.status)} ${o.archived ? '<span class="badge withdrawn">مؤرشف</span>' : ""}</div>
      <div class="rc-actions">
        <button type="button" class="icon-btn" data-edit="${o.id}">تعديل</button>
        <button type="button" class="icon-btn" data-status="${o.id}">الحالة</button>
        ${o.url ? `<a class="icon-btn" href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer">الإعلان ↗</a>` : ""}
        ${o.archived
          ? `<button type="button" class="icon-btn" data-unarchive="${o.id}">استرجاع</button>`
          : `<button type="button" class="icon-btn danger" data-archive="${o.id}">أرشفة</button>`}
      </div>
    </article>`;
  }).join("");
}

function renderCompareBar() {
  const bar = el("#compare-bar");
  const ids = Array.from(state.selected);
  if (!ids.length) { bar.hidden = true; bar.innerHTML = ""; return; }
  bar.hidden = false;
  const chips = ids.map((id) => {
    const o = state.records.find((r) => r.id === id);
    return `<span class="chip"><span dir="auto">${escapeHtml(o ? o.company : "—")}</span><button type="button" data-unselect="${id}" aria-label="إزالة">✕</button></span>`;
  }).join("");
  bar.innerHTML = `
    <span class="cb-count" data-testid="compare-count">المحدد: ${arNum(ids.length)}</span>
    <span class="cb-chips">${chips}</span>
    <button type="button" class="btn btn-primary btn-sm" data-compare ${ids.length < 2 || ids.length > 4 ? "disabled" : ""} data-testid="compare-open">مقارنة</button>
    <button type="button" class="btn btn-ghost btn-sm" data-clear-selection>مسح التحديد</button>`;
}

function renderResults() {
  const today = todayBerlin();
  const list = visibleRecords(today);
  const total = state.records.length;
  el("#results-count").textContent =
    list.length === total
      ? `كل السجلات: ${arNum(total)}`
      : `النتائج: ${arNum(list.length)} من ${arNum(total)}`;
  el("#results-count").setAttribute("data-count", String(list.length));
  renderTable(list, today);
  renderCards(list, today);

  const empty = el("#empty-state");
  if (!list.length) {
    empty.hidden = false;
    empty.textContent = total === 0
      ? "السجل فارغ. اضغط «إضافة فرصة» لتسجيل أول إعلان."
      : "لا توجد نتائج مطابقة للبحث والفلاتر الحالية.";
  } else {
    empty.hidden = true;
  }
}

function renderAll() {
  const today = todayBerlin();
  renderStats(today);
  renderToday(today);
  renderFilters();
  renderResults();
  renderCompareBar();
  syncTrackToggle();
}

function syncTrackToggle() {
  els("#track-toggle button").forEach((b) => {
    const active = b.dataset.track === state.track;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
}

/* ============================ نموذج الإضافة والتعديل ============================ */

function monthValue(v) {
  if (!v) return "";
  return v.length >= 7 ? v.slice(0, 7) : v;
}
function dayValue(v) {
  if (!v || v.length !== 10) return "";
  return String(Number(v.slice(8, 10)));
}

function renderForm(record) {
  const o = record || {};
  const track = o.track || (state.track === "all" ? "" : state.track);
  el("#form-title").textContent = record ? "تعديل الفرصة" : "إضافة فرصة";
  el("#form-fields").innerHTML = `
    <div class="form-grid">
      <div class="field span-2">
        <span class="field-label">نوع الفرصة <span class="req">*</span></span>
        <div class="radio-row">
          <label><input type="radio" name="track" value="work" ${track === "work" ? "checked" : ""} data-testid="form-track-work" /> العمل</label>
          <label><input type="radio" name="track" value="training" ${track === "training" ? "checked" : ""} data-testid="form-track-training" /> التدريب المهني</label>
        </div>
      </div>

      <div class="field">
        <label for="f-title">المسمى <span class="req">*</span></label>
        <input id="f-title" name="title" type="text" dir="auto" value="${escapeHtml(o.title || "")}" data-testid="form-title-input" />
      </div>
      <div class="field">
        <label for="f-company">الشركة <span class="req">*</span></label>
        <input id="f-company" name="company" type="text" dir="auto" value="${escapeHtml(o.company || "")}" data-testid="form-company" />
      </div>

      <div class="field span-2">
        <label for="f-url">رابط الإعلان <span class="req">*</span></label>
        <input id="f-url" name="url" type="url" dir="ltr" placeholder="https://..." value="${escapeHtml(o.url || "")}" data-testid="form-url" />
        <span class="field-hint">رابط كامل يبدأ بـ https:// أو http://</span>
      </div>
      <div class="dup-notice" id="dup-notice" hidden></div>

      <div class="field">
        <label for="f-city">المدينة</label>
        <input id="f-city" name="city" type="text" dir="auto" placeholder="München" value="${escapeHtml(o.city || "")}" data-testid="form-city" />
        <span class="field-hint">اتركه فارغًا إذا لم يُذكر.</span>
      </div>

      <div class="field" id="tstart-field">
        <label for="f-tstart">بداية التدريب</label>
        <div style="display:flex; gap:8px">
          <input id="f-tstart" name="training_start" type="month" value="${monthValue(o.training_start)}" data-testid="form-training-start" />
          <select id="f-tstart-day" aria-label="اليوم" style="max-width:110px" data-testid="form-training-start-day">
            <option value="">بدون يوم</option>
            ${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${dayValue(o.training_start) === String(d) ? "selected" : ""}>${arNum(d)}</option>`).join("")}
          </select>
        </div>
        <span class="field-hint">للتدريب فقط. إن ذكر الإعلان الشهر فقط، يُحفظ الشهر والسنة دون اختراع يوم.</span>
      </div>

      <div class="field">
        <label for="f-deadline">آخر موعد للتقديم</label>
        <input id="f-deadline" name="deadline" type="date" value="${escapeHtml(o.deadline || "")}" data-testid="form-deadline" />
        <span class="field-hint" id="deadline-hint">اختياري. يُعرض «غير مذكور» عند غيابه.</span>
      </div>

      <div class="field">
        <label for="f-german">الألمانية</label>
        <select id="f-german" name="german_level" data-testid="form-german">
          ${Object.entries(GERMAN).map(([k, v]) => `<option value="${k}" ${(o.german_level || "unspecified") === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="f-german-text">نص الشرط الأصلي</label>
        <input id="f-german-text" name="german_text" type="text" dir="auto" placeholder="gute Deutschkenntnisse" value="${escapeHtml(o.german_text || "")}" data-testid="form-german-text" />
      </div>

      <div class="field">
        <label for="f-abroad">التقديم من الخارج</label>
        <select id="f-abroad" name="abroad" data-testid="form-abroad">
          ${Object.entries(ABROAD).map(([k, v]) => `<option value="${k}" ${(o.abroad || "unclear") === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="f-abroad-text">مقتطف الإعلان الداعم</label>
        <input id="f-abroad-text" name="abroad_excerpt" type="text" dir="auto" placeholder="نص من الإعلان يؤكد الاختيار" value="${escapeHtml(o.abroad_excerpt || "")}" data-testid="form-abroad-excerpt" />
      </div>

      <div class="form-section-title">الملاءمة والحالة</div>
      <div class="field">
        <label for="f-suit">الملاءمة</label>
        <select id="f-suit" name="suitability" data-testid="form-suitability">
          ${Object.entries(SUITABILITY).map(([k, v]) => `<option value="${k}" ${(o.suitability || "needs_review") === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label for="f-status">الحالة</label>
        <select id="f-status" name="status" data-testid="form-status">
          ${STATUS_ORDER.map((s) => `<option value="${s}" ${(o.status || "researching") === s ? "selected" : ""}>${STATUS[s]}</option>`).join("")}
        </select>
      </div>

      <div class="form-section-title">بيانات المتابعة</div>
      <div class="field">
        <label for="f-applied">تاريخ التقديم الفعلي</label>
        <input id="f-applied" name="applied_on" type="date" value="${escapeHtml(o.applied_on || "")}" data-testid="form-applied" />
      </div>
      <div class="field">
        <label for="f-next">موعد المتابعة التالية</label>
        <input id="f-next" name="next_follow_up" type="date" value="${escapeHtml(o.next_follow_up || "")}" data-testid="form-followup-date" />
      </div>
      <div class="field span-2">
        <label for="f-step">الخطوة المقبلة</label>
        <input id="f-step" name="next_step" type="text" value="${escapeHtml(o.next_step || "")}" data-testid="form-next-step" />
      </div>
      <div class="field span-2">
        <label for="f-notes">ملاحظات خاصة</label>
        <textarea id="f-notes" name="notes" data-testid="form-notes">${escapeHtml(o.notes || "")}</textarea>
      </div>
    </div>`;
  updateTrainingVisibility();
  el("#form-error").hidden = true;
  formDirty = false;
}

let formDirty = false;

function updateTrainingVisibility() {
  const track = el('input[name="track"]:checked')?.value;
  const field = el("#tstart-field");
  if (field) field.style.display = track === "training" ? "" : "none";
}

function formValues() {
  const track = el('input[name="track"]:checked')?.value || "";
  const month = el("#f-tstart")?.value || "";
  const day = el("#f-tstart-day")?.value || "";
  let training_start = null;
  if (track === "training" && month) training_start = day ? `${month}-${String(day).padStart(2, "0")}` : month;
  return {
    track,
    title: (el("#f-title").value || "").trim(),
    company: (el("#f-company").value || "").trim(),
    url: (el("#f-url").value || "").trim(),
    city: (el("#f-city").value || "").trim() || null,
    training_start,
    deadline: el("#f-deadline").value || null,
    german_level: el("#f-german").value,
    german_text: (el("#f-german-text").value || "").trim() || null,
    abroad: el("#f-abroad").value,
    abroad_excerpt: (el("#f-abroad-text").value || "").trim() || null,
    suitability: el("#f-suit").value,
    status: el("#f-status").value,
    applied_on: el("#f-applied").value || null,
    next_follow_up: el("#f-next").value || null,
    next_step: (el("#f-step").value || "").trim() || null,
    notes: (el("#f-notes").value || "").trim() || null,
  };
}

function validateForm(v) {
  if (!v.track) return "اختر نوع الفرصة: العمل أو التدريب المهني.";
  if (!v.title) return "المسمى مطلوب.";
  if (!v.company) return "الشركة مطلوبة.";
  if (!v.url) return "رابط الإعلان مطلوب.";
  if (!/^https?:\/\/.+/i.test(v.url)) return "الرابط يجب أن يبدأ بـ https:// أو http://";
  if (v.deadline && v.training_start && v.training_start.length === 10 && v.deadline > v.training_start) {
    return ""; // تحذير للمراجعة فقط، لا يمنع الحفظ
  }
  return "";
}

function deadlineWarning(v) {
  if (v.deadline && v.training_start && v.training_start.length === 10 && v.deadline > v.training_start) {
    return `تنبيه للمراجعة: آخر موعد للتقديم (${fmtDate(v.deadline)}) يأتي بعد بداية التدريب (${fmtDate(v.training_start)}).`;
  }
  return "";
}

async function submitForm(ev) {
  ev.preventDefault();
  const v = formValues();
  const err = validateForm(v);
  const errBox = el("#form-error");
  if (err) { errBox.textContent = err; errBox.hidden = false; return; }
  errBox.hidden = true;

  const warn = deadlineWarning(v);
  try {
    if (state.editingId) {
      const before = state.records.find((r) => r.id === state.editingId);
      const updated = await store.update(state.editingId, v);
      if (before && before.status !== v.status) {
        await store.logStatus(state.editingId, before.status, v.status);
      }
      if (updated) Object.assign(before, updated);
    } else {
      const created = await store.create(v);
      state.records.unshift(created);
      await store.logStatus(created.id, null, created.status);
    }
    el("#form-dialog").close();
    await loadRecords();
    renderAll();
    toast(warn || "تم حفظ الفرصة.");
  } catch (e) {
    errBox.textContent = "تعذّر الحفظ: " + (e.message || "خطأ غير معروف") + " — المدخلات محفوظة، حاول مرة أخرى.";
    errBox.hidden = false;
  }
}

function openForm(record) {
  state.editingId = record ? record.id : null;
  renderForm(record || null);
  const dlg = el("#form-dialog");
  if (!dlg.open) dlg.showModal();
  el("#f-title")?.focus();
}

async function checkDuplicateUrl() {
  const notice = el("#dup-notice");
  if (!notice) return;
  const url = (el("#f-url").value || "").trim().toLowerCase();
  if (!url) { notice.hidden = true; return; }
  const dup = state.records.find((r) => (r.url || "").toLowerCase() === url && r.id !== state.editingId);
  if (!dup) { notice.hidden = true; return; }
  notice.hidden = false;
  notice.innerHTML = `<span>هذا الرابط مسجّل بالفعل: <strong dir="auto">${escapeHtml(dup.title)} — ${escapeHtml(dup.company)}</strong></span>
    <button type="button" class="btn btn-ghost btn-sm" data-open-existing="${dup.id}">فتح السجل الموجود وتعديله</button>`;
}

/* ============================ التفاصيل ============================ */

function detailItem(k, v, opts = {}) {
  return `<div class="detail-item ${opts.span ? "span-2" : ""}"><span class="k">${k}</span><span class="v" ${opts.dir ? 'dir="auto"' : ""}>${v}</span></div>`;
}

async function openDetail(id) {
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  state.detailId = id;
  el("#detail-title").textContent = o.title;
  let history = [];
  try { history = await store.history(id); } catch { history = []; }

  const rows = [
    detailItem("المسار", TRACKS[o.track] || o.track),
    detailItem("الشركة", escapeHtml(o.company), { dir: true }),
    detailItem("المدينة", o.city ? escapeHtml(o.city) : "—", { dir: true }),
    detailItem("الألمانية", `${GERMAN[o.german_level] || o.german_level}${o.german_text ? ` — <span dir="auto">${escapeHtml(o.german_text)}</span>` : ""}`),
    detailItem("التقديم من الخارج", ABROAD[o.abroad] || o.abroad),
    detailItem("آخر موعد للتقديم", o.deadline ? fmtDate(o.deadline) : "غير مذكور"),
    detailItem("بداية التدريب", o.track === "training" ? (o.training_start ? fmtTrainingStartFull(o.training_start) : "غير محددة") : "لا ينطبق"),
    detailItem("الملاءمة", suitBadge(o.suitability)),
    detailItem("الحالة", statusBadge(o.status)),
    detailItem("تاريخ التقديم", o.applied_on ? fmtDate(o.applied_on) : "—"),
    detailItem("المتابعة التالية", o.next_follow_up ? fmtDate(o.next_follow_up) : "—"),
    detailItem("آخر متابعة أُنجزت", o.follow_up_done_on ? fmtDate(o.follow_up_done_on) : "—"),
    detailItem("الخطوة المقبلة", o.next_step ? escapeHtml(o.next_step) : "—", { span: true }),
    detailItem("رابط الإعلان", o.url ? `<a href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${escapeHtml(o.url)}</a>` : "—", { span: true }),
    o.abroad_excerpt ? detailItem("مقتطف الإعلان", escapeHtml(o.abroad_excerpt), { span: true, dir: true }) : "",
    o.notes ? detailItem("ملاحظات خاصة", `<span class="detail-notes">${escapeHtml(o.notes)}</span>`, { span: true }) : "",
    detailItem("أُضيف في", fmtDateTime(o.created_at)),
  ].join("");

  const histHtml = history.length
    ? `<ul class="history">${history.map((h) => `
        <li><span class="h-time">${fmtDateTime(h.changed_at)}</span>
        <span>${h.from_status ? `${STATUS[h.from_status]} ← ${STATUS[h.to_status]}` : STATUS[h.to_status]}</span></li>`).join("")}</ul>`
    : `<p class="muted" style="font-size:13px">لا يوجد سجل تغييرات بعد.</p>`;

  el("#detail-body").innerHTML = `
    <div class="detail-grid">${rows}</div>
    <h3 style="margin-top:18px; font-size:14px; color:var(--navy)">سجل الحالة</h3>
    ${histHtml}`;

  el("#detail-foot").innerHTML = `
    <button type="button" class="btn btn-primary" data-edit="${o.id}">تعديل</button>
    <button type="button" class="btn btn-ghost" data-status="${o.id}">تغيير الحالة</button>
    ${o.next_follow_up ? `<button type="button" class="btn btn-ghost" data-followup="${o.id}">إنجاز المتابعة</button>` : ""}
    ${o.url ? `<a class="btn btn-ghost" href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer">فتح الإعلان ↗</a>` : ""}
    ${o.archived
      ? `<button type="button" class="btn btn-ghost" data-unarchive="${o.id}">استرجاع من الأرشيف</button>`
      : `<button type="button" class="btn btn-danger" data-archive="${o.id}">أرشفة</button>`}
    <button type="button" class="btn btn-ghost" data-close-dialog>إغلاق</button>`;

  const dlg = el("#detail-dialog");
  if (!dlg.open) dlg.showModal();
}

/* ============================ تغيير الحالة ============================ */

function openStatusDialog(id) {
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  state.statusTargetId = id;
  const today = todayBerlin();
  el("#status-fields").innerHTML = `
    <div class="form-grid">
      <div class="field span-2">
        <label for="s-status">الحالة الجديدة</label>
        <select id="s-status" data-testid="status-select">
          ${STATUS_ORDER.map((s) => `<option value="${s}" ${o.status === s ? "selected" : ""}>${STATUS[s]}</option>`).join("")}
        </select>
        <span class="field-hint">يمكن تخطي مرحلة أو تصحيحها. يُسجَّل كل تغيير بتوقيته والحالتين.</span>
      </div>
      <div class="field span-2" id="s-applied-field">
        <label for="s-applied">تاريخ التقديم</label>
        <input id="s-applied" type="date" value="${escapeHtml(o.applied_on || "")}" data-testid="status-applied-date" />
        <span class="field-hint">عند اختيار «تم التقديم» يُقترح تاريخ اليوم، ويمكن تصحيحه.</span>
      </div>
    </div>`;
  el("#status-error").hidden = true;
  const dlg = el("#status-dialog");
  if (!dlg.open) dlg.showModal();
  el("#s-status").addEventListener("change", () => {
    const val = el("#s-status").value;
    if (APPLIED_STATUS.includes(val) && !el("#s-applied").value) el("#s-applied").value = today;
  }, { once: true });
}

async function submitStatus(ev) {
  ev.preventDefault();
  const id = state.statusTargetId;
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  const next = el("#s-status").value;
  const applied = el("#s-applied").value || null;
  try {
    const patch = { status: next };
    if (APPLIED_STATUS.includes(next)) patch.applied_on = applied || o.applied_on || todayBerlin();
    await store.update(id, patch);
    if (o.status !== next) await store.logStatus(id, o.status, next);
    el("#status-dialog").close();
    await loadRecords();
    renderAll();
    if (el("#detail-dialog").open) openDetail(id);
    toast("تم تحديث الحالة.");
  } catch (e) {
    const box = el("#status-error");
    box.textContent = "تعذّر الحفظ: " + (e.message || "");
    box.hidden = false;
  }
}

/* ============================ إنجاز المتابعة ============================ */

function openFollowupDialog(id) {
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  state.followupTargetId = id;
  el("#followup-fields").innerHTML = `
    <div class="form-grid">
      <div class="field span-2">
        <span class="field-label">الموعد المستحق</span>
        <p>${o.next_follow_up ? fmtDate(o.next_follow_up) : "—"}</p>
      </div>
      <div class="field span-2">
        <label for="fu-new">موعد المتابعة الجديد (اختياري)</label>
        <input id="fu-new" type="date" data-testid="followup-new-date" />
        <span class="field-hint">يُحفظ تاريخ إنجاز المتابعة تلقائيًا اليوم، ويمكن تحديد موعد جديد للمتابعة القادمة.</span>
      </div>
      <div class="field span-2">
        <label for="fu-step">الخطوة المقبلة</label>
        <input id="fu-step" type="text" value="${escapeHtml(o.next_step || "")}" data-testid="followup-step" />
      </div>
    </div>`;
  const dlg = el("#followup-dialog");
  if (!dlg.open) dlg.showModal();
}

async function submitFollowup(ev) {
  ev.preventDefault();
  const id = state.followupTargetId;
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  try {
    await store.update(id, {
      follow_up_done_on: todayBerlin(),
      next_follow_up: el("#fu-new").value || null,
      next_step: (el("#fu-step").value || "").trim() || null,
    });
    el("#followup-dialog").close();
    await loadRecords();
    renderAll();
    if (el("#detail-dialog").open) openDetail(id);
    toast("تم إنجاز المتابعة.");
  } catch (e) {
    toast("تعذّر الحفظ: " + (e.message || ""));
  }
}

/* ============================ المقارنة ============================ */

const COMPARE_ROWS = [
  ["المسار", (o) => TRACKS[o.track] || o.track],
  ["الشركة", (o) => esc(o.company), true],
  ["المسمى", (o) => esc(o.title), true],
  ["المدينة", (o) => (o.city ? esc(o.city) : "—"), true],
  ["الألمانية", (o) => (GERMAN[o.german_level] || o.german_level) + (o.german_text ? ` — ${esc(o.german_text)}` : "")],
  ["التقديم من الخارج", (o) => ABROAD[o.abroad] || o.abroad],
  ["آخر موعد للتقديم", (o) => (o.deadline ? fmtDate(o.deadline) : "غير مذكور")],
  ["بداية التدريب", (o) => (o.track === "training" ? (o.training_start ? fmtTrainingStartFull(o.training_start) : "غير محددة") : "لا ينطبق")],
  ["الملاءمة", (o) => SUITABILITY[o.suitability] || o.suitability],
  ["الحالة", (o) => STATUS[o.status] || o.status],
  ["تاريخ التقديم", (o) => (o.applied_on ? fmtDate(o.applied_on) : "—")],
  ["المتابعة التالية", (o) => (o.next_follow_up ? fmtDate(o.next_follow_up) : "—")],
  ["الخطوة المقبلة", (o) => (o.next_step ? esc(o.next_step) : "—")],
  ["ملاحظات", (o) => (o.notes ? esc(o.notes) : "—")],
  ["رابط الإعلان", (o) => (o.url ? `<a href="${esc(o.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">فتح الإعلان ↗</a>` : "—")],
];

function esc(s) { return escapeHtml(s); }

function openCompare() {
  const ids = Array.from(state.selected).slice(0, 4);
  const items = ids.map((id) => state.records.find((r) => r.id === id)).filter(Boolean);
  if (items.length < 2) { toast("اختر فرصتين على الأقل للمقارنة."); return; }
  el("#compare-body").innerHTML = `
    <div class="compare-scroll">
      <table class="compare-table" data-testid="compare-table">
        <thead>
          <tr><th>البند</th>${items.map((o) => `<th dir="auto">${esc(o.company)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${COMPARE_ROWS.map(([label, fn, dir]) => `
            <tr><th>${label}</th>${items.map((o) => `<td ${dir ? 'dir="auto"' : ""}>${fn(o)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  const dlg = el("#compare-dialog");
  if (!dlg.open) dlg.showModal();
}

/* ============================ تنبيهات وأرشفة ============================ */

let toastTimer = null;
function toast(message, action) {
  const box = el("#toast");
  box.innerHTML = `<span>${escapeHtml(message)}</span>${action ? `<button type="button" data-toast-action>${escapeHtml(action.label)}</button>` : ""}`;
  box.hidden = false;
  if (action) {
    box.querySelector("[data-toast-action]").addEventListener("click", () => {
      box.hidden = true;
      action.run();
    });
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, action ? 9000 : 4200);
}

async function archiveRecord(id) {
  const o = state.records.find((r) => r.id === id);
  if (!o) return;
  try {
    await store.update(id, { archived: true, archived_at: new Date().toISOString() });
    await loadRecords();
    renderAll();
    if (el("#detail-dialog").open) el("#detail-dialog").close();
    toast("تمت الأرشفة.", { label: "تراجع", run: async () => {
      await store.update(id, { archived: false, archived_at: null });
      await loadRecords();
      renderAll();
      toast("تم إلغاء الأرشفة.");
    } });
  } catch (e) {
    toast("تعذّرت الأرشفة: " + (e.message || ""));
  }
}

async function unarchiveRecord(id) {
  try {
    await store.update(id, { archived: false, archived_at: null });
    await loadRecords();
    renderAll();
    if (el("#detail-dialog").open) el("#detail-dialog").close();
    toast("تم استرجاع السجل.");
  } catch (e) {
    toast("تعذّر الاسترجاع: " + (e.message || ""));
  }
}

/* ============================ النسخ الاحتياطي والاستعادة ============================ */

async function exportBackup() {
  try {
    const records = await store.list();
    const payload = { app: "germany-tracker", version: 1, exported_at: new Date().toISOString(), opportunities: records };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `germany-tracker-backup-${todayBerlin()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast("تم تنزيل نسخة احتياطية.");
  } catch (e) {
    toast("تعذّر التصدير: " + (e.message || ""));
  }
}

/* تصدير ما تراه في الجدول إلى CSV يفتح في Excel أو Sheets مباشرة */
const CSV_COLUMNS = [
  ["المسمى", (o) => o.title],
  ["الشركة", (o) => o.company],
  ["المدينة", (o) => o.city],
  ["المسار", (o) => TRACKS[o.track] || o.track],
  ["آخر موعد", (o) => o.deadline],
  ["بداية التدريب", (o) => o.training_start],
  ["الألمانية", (o) => GERMAN[o.german_level] || o.german_level],
  ["نص شرط الألمانية", (o) => o.german_text],
  ["التقديم من الخارج", (o) => ABROAD[o.abroad] || o.abroad],
  ["الملاءمة", (o) => SUITABILITY[o.suitability] || o.suitability],
  ["الحالة", (o) => STATUS[o.status] || o.status],
  ["تاريخ التقديم", (o) => o.applied_on],
  ["المتابعة التالية", (o) => o.next_follow_up],
  ["الخطوة المقبلة", (o) => o.next_step],
  ["ملاحظات", (o) => o.notes],
  ["الرابط", (o) => o.url],
];

/* خلية CSV: اقتباس مزدوج دائمًا، وعلامة بادئة تحيّد صيغ الجداول (= + - @). */
function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

async function exportCsv() {
  try {
    const rows = visibleRecords(todayBerlin());
    if (!rows.length) {
      toast("لا توجد سجلات ظاهرة لتصديرها. عدّل الفلاتر أو أضف فرصة.");
      return;
    }
    const lines = [CSV_COLUMNS.map(([header]) => csvCell(header)).join(",")];
    for (const record of rows) {
      lines.push(CSV_COLUMNS.map(([, read]) => csvCell(read(record))).join(","));
    }
    /* BOM حتى يقرأ Excel العربية بترميز صحيح */
    const blob = new Blob(["\uFEFF" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `germany-tracker-${todayBerlin()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`تم تنزيل ${rows.length} صفًا بصيغة CSV.`);
  } catch (e) {
    toast("تعذّر تصدير CSV: " + (e.message || ""));
  }
}

async function importBackup(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const rows = Array.isArray(data) ? data : data.opportunities;
    if (!Array.isArray(rows)) throw new Error("صيغة الملف غير معروفة.");
    let n = 0;
    for (const r of rows) {
      const rec = {
        track: r.track, title: r.title, company: r.company, url: r.url,
        city: r.city || null, training_start: r.training_start || null,
        deadline: r.deadline || null, german_level: r.german_level || "unspecified",
        german_text: r.german_text || null, abroad: r.abroad || "unclear",
        abroad_excerpt: r.abroad_excerpt || null, suitability: r.suitability || "needs_review",
        status: r.status || "researching", applied_on: r.applied_on || null,
        next_follow_up: r.next_follow_up || null, next_step: r.next_step || null,
        notes: r.notes || null, archived: Boolean(r.archived),
      };
      if (!rec.track || !rec.title || !rec.company || !rec.url) continue;
      await store.create(rec);
      n += 1;
    }
    await loadRecords();
    renderAll();
    toast(`تم استعادة ${arNum(n)} سجلًا.`);
  } catch (e) {
    toast("تعذّرت الاستعادة: " + (e.message || ""));
  }
}

/* ============================ الجلسة والواجهة ============================ */

async function loadRecords() {
  state.records = await store.list();
}

function showAuth() {
  el("#auth-screen").hidden = false;
  el("#app").hidden = true;
}

async function showApp() {
  el("#auth-screen").hidden = true;
  el("#app").hidden = false;
  if (CLOUD) {
    el("#user-email").textContent = auth.user?.email || "";
  } else {
    el("#user-email").textContent = "تخزين محلي على هذا الجهاز";
    const so = el("#btn-signout");
    if (so) so.hidden = true;
  }
  try {
    await loadRecords();
  } catch (e) {
    toast("تعذّر تحميل السجلات: " + (e.message || ""));
    state.records = [];
  }
  renderAll();
}

let authMode = "signin";
function setAuthMode(mode) {
  authMode = mode;
  const isUp = mode === "signup";
  el("#auth-submit").textContent = isUp ? "إنشاء حساب" : "دخول";
  el("#auth-toggle").textContent = isUp ? "لديك حساب؟ سجّل الدخول" : "ليس لديك حساب؟ أنشئ حسابًا جديدًا";
  el("#auth-password").setAttribute("autocomplete", isUp ? "new-password" : "current-password");
}

async function submitAuth(ev) {
  ev.preventDefault();
  const email = (el("#auth-email").value || "").trim();
  const password = el("#auth-password").value || "";
  const errBox = el("#auth-error");
  errBox.hidden = true;
  if (!email || !password) { errBox.textContent = "أدخل البريد وكلمة المرور."; errBox.hidden = false; return; }
  if (password.length < 6) { errBox.textContent = "كلمة المرور 6 أحرف على الأقل."; errBox.hidden = false; return; }
  el("#auth-submit").disabled = true;
  try {
    if (authMode === "signup") await auth.signUp(email, password);
    else await auth.signIn(email, password);
    await showApp();
  } catch (e) {
    errBox.textContent = e.message || "تعذّر تسجيل الدخول.";
    errBox.hidden = false;
  } finally {
    el("#auth-submit").disabled = false;
  }
}

/* ============================ الأحداث ============================ */

function setFilter(name, value) {
  if (name === "track") {
    state.track = value;
    state.filters.track = value;
    renderAll();
    return;
  }
  if (name === "includeUnspecified") state.filters.includeUnspecified = Boolean(value);
  else state.filters[name] = value;
  renderResults();
  if (name === "includeUnspecified") renderResults();
}

function wireEvents() {
  el("#auth-form").addEventListener("submit", submitAuth);
  el("#auth-toggle").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));

  el("#btn-add").addEventListener("click", () => openForm(null));
  el("#btn-signout").addEventListener("click", async () => {
    await auth.signOut();
    state.records = [];
    state.selected.clear();
    showAuth();
  });
  el("#btn-export").addEventListener("click", exportBackup);
  el("#btn-csv").addEventListener("click", exportCsv);
  el("#btn-import").addEventListener("click", () => el("#import-input").click());
  el("#import-input").addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) importBackup(f);
    e.target.value = "";
  });

  el("#track-toggle").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-track]");
    if (!btn) return;
    setFilter("track", btn.dataset.track);
  });

  el("#filters").addEventListener("input", (e) => {
    const t = e.target;
    if (!t.dataset.filter) return;
    if (t.dataset.filter === "includeUnspecified") setFilter("includeUnspecified", t.checked);
    else setFilter(t.dataset.filter, t.value);
  });
  el("#filters").addEventListener("change", (e) => {
    const t = e.target;
    if (!t.dataset.filter) return;
    if (t.dataset.filter === "track") setFilter("track", t.value);
    else if (t.dataset.filter === "includeUnspecified") setFilter("includeUnspecified", t.checked);
    else setFilter(t.dataset.filter, t.value);
  });

  el("#btn-clear-filters").addEventListener("click", () => {
    state.filters = { q: "", city: "", status: "", suitability: "", german: "", abroad: "", closing: "", followUp: "", trainingFrom: "", trainingTo: "", includeUnspecified: false };
    state.track = "all";
    state.cardFilter = null;
    renderAll();
  });

  el("#opportunity-form").addEventListener("submit", submitForm);
  el("#status-form").addEventListener("submit", submitStatus);
  el("#followup-form").addEventListener("submit", submitFollowup);

  el("#form-fields").addEventListener("input", () => { formDirty = true; });
  el("#form-fields").addEventListener("change", (e) => {
    formDirty = true;
    if (e.target.name === "track") updateTrainingVisibility();
    if (e.target.id === "f-url") checkDuplicateUrl();
    if (e.target.id === "f-deadline" || e.target.id === "f-tstart" || e.target.id === "f-tstart-day") {
      const warn = deadlineWarning(formValues());
      const hint = el("#deadline-hint");
      if (hint) { hint.textContent = warn || "اختياري. يُعرض «غير مذكور» عند غيابه."; hint.classList.toggle("warn", Boolean(warn)); }
    }
  });
  el("#form-fields").addEventListener("blur", (e) => {
    if (e.target.id === "f-url") checkDuplicateUrl();
  }, true);

  // إغلاق النوافذ
  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close-dialog]");
    if (closeBtn) {
      const dlg = closeBtn.closest("dialog");
      if (dlg && dlg.id === "form-dialog" && formDirty) {
        const ok = window.confirm("لديك تغييرات غير محفوظة. هل تريد إغلاق النموذج بدون حفظ؟");
        if (!ok) return;
      }
      if (dlg) dlg.close();
      return;
    }
  });

  // إجراءات الجدول والبطاقات
  document.addEventListener("click", async (e) => {
    const openBtn = e.target.closest("[data-open]");
    if (openBtn) { openDetail(openBtn.dataset.open); return; }
    const editBtn = e.target.closest("[data-edit]");
    if (editBtn) {
      if (el("#detail-dialog").open) el("#detail-dialog").close();
      const rec = state.records.find((r) => r.id === editBtn.dataset.edit);
      openForm(rec || null);
      return;
    }
    const statusBtn = e.target.closest("[data-status]");
    if (statusBtn) { openStatusDialog(statusBtn.dataset.status); return; }
    const fuBtn = e.target.closest("[data-followup]");
    if (fuBtn) { openFollowupDialog(fuBtn.dataset.followup); return; }
    const archBtn = e.target.closest("[data-archive]");
    if (archBtn) { archiveRecord(archBtn.dataset.archive); return; }
    const unarchBtn = e.target.closest("[data-unarchive]");
    if (unarchBtn) { unarchiveRecord(unarchBtn.dataset.unarchive); return; }
    const openExisting = e.target.closest("[data-open-existing]");
    if (openExisting) {
      const rec = state.records.find((r) => r.id === openExisting.dataset.openExisting);
      if (rec) { el("#form-dialog").close(); openForm(rec); }
      return;
    }
    const card = e.target.closest("[data-card]");
    if (card) {
      state.cardFilter = state.cardFilter === card.dataset.card ? null : card.dataset.card;
      renderAll();
      return;
    }
    const sortTh = e.target.closest("[data-sort]");
    if (sortTh) {
      const key = sortTh.dataset.sort;
      if (state.sort.key === key) state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
      else { state.sort.key = key; state.sort.dir = "asc"; }
      renderResults();
      return;
    }
    const compareBtn = e.target.closest("[data-compare]");
    if (compareBtn) { openCompare(); return; }
    const unsel = e.target.closest("[data-unselect]");
    if (unsel) { state.selected.delete(unsel.dataset.unselect); renderResults(); renderCompareBar(); return; }
    const clearSel = e.target.closest("[data-clear-selection]");
    if (clearSel) { state.selected.clear(); renderResults(); renderCompareBar(); return; }
  });

  document.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-select]");
    if (sel) {
      if (sel.checked) {
        if (state.selected.size >= 4 && !state.selected.has(sel.dataset.select)) {
          sel.checked = false;
          toast("المقارنة من فرصتين إلى أربع فقط.");
          return;
        }
        state.selected.add(sel.dataset.select);
      } else {
        state.selected.delete(sel.dataset.select);
      }
      renderCompareBar();
      return;
    }
    const all = e.target.closest("[data-select-all]");
    if (all) {
      const list = visibleRecords(todayBerlin()).slice(0, 4);
      state.selected.clear();
      if (all.checked) list.forEach((o) => state.selected.add(o.id));
      renderResults();
      renderCompareBar();
    }
  });


}

/* ============================ بدء التشغيل ============================ */

async function boot() {
  wireEvents();
  setAuthMode("signin");
  if (!CLOUD && !auth.session) {
    auth.session = { email: "تخزين محلي على هذا الجهاز", user_id: "local-device", local: true };
    saveSession(auth.session);
  }
  if (auth.session) {
    await showApp();
  } else {
    showAuth();
  }
}

boot();

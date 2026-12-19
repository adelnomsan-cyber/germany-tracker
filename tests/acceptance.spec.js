const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

/* ---------- إعدادات المشروع (نفس ما يستخدمه التطبيق) ---------- */
function readConfig() {
  const txt = fs.readFileSync(path.join(__dirname, "..", "assets", "config.js"), "utf8");
  const url = /supabaseUrl:\s*"([^"]*)"/.exec(txt)?.[1] || "";
  const key = /supabaseAnonKey:\s*"([^"]*)"/.exec(txt)?.[1] || "";
  return { url: url.replace(/\/+$/, ""), key };
}
const CFG = readConfig();

const RUN = Date.now().toString(36);
const EMAIL = `gt-test-${RUN}@example.com`;
const PASSWORD = "GtTest!2026";
const EMAIL_B = `gt-test-${RUN}-b@example.com`;

let TOKEN = null;
let USER_ID = null;
let TOKEN_B = null;

/* ---------- تواريخ بتوقيت برلين ---------- */
function berlinToday(offsetDays = 0) {
  const now = new Date();
  const base = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
}

/* ---------- مساعدات الـ API ---------- */
async function signUp(email) {
  const res = await fetch(`${CFG.url}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: CFG.key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return res.json();
}
async function signInApi(email) {
  const res = await fetch(`${CFG.url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: CFG.key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return res.json();
}
async function wipeRows(token) {
  await fetch(`${CFG.url}/rest/v1/opportunities?id=not.is.null`, {
    method: "DELETE",
    headers: { apikey: CFG.key, Authorization: `Bearer ${token}` },
  });
}
async function selectRows(token) {
  const res = await fetch(`${CFG.url}/rest/v1/opportunities?select=id,title,user_id`, {
    headers: { apikey: CFG.key, Authorization: `Bearer ${token}` },
  });
  return { status: res.status, rows: await res.json().catch(() => null) };
}

/* ---------- مساعدات الواجهة ---------- */
async function signInUI(page, email = EMAIL) {
  await page.goto("./");
  await expect(page.getByTestId("auth-screen")).toBeVisible();
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(PASSWORD);
  await page.getByTestId("auth-submit").click();
  await expect(page.getByTestId("app")).toBeVisible({ timeout: 25000 });
  await expect(page.getByTestId("stats")).toBeVisible();
}

async function addOpportunity(page, opts) {
  const {
    track = "work", title, company, url, city, deadline, trainingStart, trainingDay,
    suitability = "needs_review", status = "researching", appliedOn, nextFollowUp,
    german, abroad, nextStep,
  } = opts;
  await page.getByTestId("add-opportunity").click();
  await expect(page.getByTestId("form-dialog")).toBeVisible();
  await page.getByTestId(track === "work" ? "form-track-work" : "form-track-training").check();
  await page.getByTestId("form-title-input").fill(title);
  await page.getByTestId("form-company").fill(company);
  await page.getByTestId("form-url").fill(url);
  if (city) await page.getByTestId("form-city").fill(city);
  if (deadline) await page.getByTestId("form-deadline").fill(deadline);
  if (trainingStart) await page.getByTestId("form-training-start").fill(trainingStart);
  if (trainingDay) await page.getByTestId("form-training-start-day").selectOption(String(trainingDay));
  if (german) await page.getByTestId("form-german").selectOption(german);
  if (abroad) await page.getByTestId("form-abroad").selectOption(abroad);
  await page.getByTestId("form-suitability").selectOption(suitability);
  await page.getByTestId("form-status").selectOption(status);
  if (appliedOn) await page.getByTestId("form-applied").fill(appliedOn);
  if (nextFollowUp) await page.getByTestId("form-followup-date").fill(nextFollowUp);
  if (nextStep) await page.getByTestId("form-next-step").fill(nextStep);
  await page.getByTestId("form-save").click();
  await expect(page.getByTestId("form-dialog")).toBeHidden({ timeout: 20000 });
  // انتظر حتى يُعاد رسم الجدول بعد إعادة تحميل السجلات
  await expect(page.locator("#records-body")).toContainText(title, { timeout: 20000 });
}

async function statNumber(page, key) {
  const txt = await page.getByTestId(`stat-${key}`).locator(".stat-value").innerText();
  const latin = txt.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  return Number(latin.trim());
}

async function rowCount(page) {
  return page.locator("#records-body tr").count();
}

/* ---------- التهيئة ---------- */
test.beforeAll(async () => {
  const a = await signUp(EMAIL);
  if (a.access_token) { TOKEN = a.access_token; USER_ID = a.user.id; }
  else {
    const s = await signInApi(EMAIL);
    TOKEN = s.access_token; USER_ID = s.user.id;
  }
  const b = await signUp(EMAIL_B);
  TOKEN_B = b.access_token || (await signInApi(EMAIL_B)).access_token;
});

test.beforeEach(async ({ page }) => {
  await wipeRows(TOKEN);
  await signInUI(page);
  await expect(page.getByTestId("results-count")).toHaveAttribute("data-count", "0");
});

/* ============================================================
   1) الحفظ والخصوصية
   ============================================================ */
test("١) الحفظ والخصوصية: الإضافة والتعديل يظهران من جهاز آخر، والوصول دون تسجيل دخول ممنوع", async ({ page, browser }) => {
  await addOpportunity(page, {
    title: "Senior Front-End Developer", company: "Nord Beispiel",
    url: "https://example.com/jobs/nord-frontend", city: "Berlin",
    suitability: "suitable", status: "researching",
  });
  await expect(page.locator("#records-body tr")).toHaveCount(1);

  // التعديل من الجهاز الأول
  await page.locator("#records-body tr").first().getByText("تعديل").click();
  await expect(page.getByTestId("form-dialog")).toBeVisible();
  await page.getByTestId("form-title-input").fill("Senior Front-End Developer (Remote)");
  await page.getByTestId("form-save").click();
  await expect(page.getByTestId("form-dialog")).toBeHidden();
  await expect(page.locator("#records-body")).toContainText("Senior Front-End Developer (Remote)");

  // إعادة تحميل الجهاز الأول: النسخة المعدلة محفوظة
  await page.reload();
  await expect(page.getByTestId("app")).toBeVisible();
  await expect(page.locator("#records-body")).toContainText("Senior Front-End Developer (Remote)");

  // جهاز آخر: نفس الحساب يرى النسخة المعدلة
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await signInUI(page2);
  await expect(page2.locator("#records-body")).toContainText("Senior Front-End Developer (Remote)");
  await ctx2.close();

  // زائر بلا تسجيل دخول: لا سجلات ولا وصول للبيانات
  const ctx3 = await browser.newContext();
  const page3 = await ctx3.newPage();
  await page3.goto("./");
  await expect(page3.getByTestId("auth-screen")).toBeVisible();
  await expect(page3.getByTestId("app")).toBeHidden();
  await expect(page3.getByText("Nord Beispiel")).toHaveCount(0);
  const anon = await page3.evaluate(async (cfg) => {
    const r = await fetch(`${cfg.url}/rest/v1/opportunities?select=id,title`, { headers: { apikey: cfg.key } });
    return { status: r.status, body: await r.text() };
  }, CFG);
  expect(anon.status).toBeGreaterThanOrEqual(400);
  expect(anon.body).not.toContain("Nord Beispiel");
  await ctx3.close();
});

/* ============================================================
   2) الملاءمة
   ============================================================ */
test("٢) الملاءمة: ثلاث فرص نشطة بدرجات مختلفة — واحدة في اللوحة والثلاث في الجدول", async ({ page }) => {
  const future = berlinToday(30);
  await addOpportunity(page, { title: "Frontend Engineer", company: "Alpha GmbH", url: "https://example.com/a", city: "Berlin", deadline: future, suitability: "suitable" });
  await addOpportunity(page, { title: "Ausbildung Informatik", company: "Beta AG", url: "https://example.com/b", city: "Köln", deadline: future, suitability: "needs_review", track: "training" });
  await addOpportunity(page, { title: "Backend Engineer", company: "Gamma UG", url: "https://example.com/c", city: "Hamburg", deadline: future, suitability: "not_suitable" });

  expect(await statNumber(page, "active")).toBe(1);
  expect(await rowCount(page)).toBe(3);

  // مسح الفلاتر يعيد الثلاثة
  await page.getByTestId("clear-filters").click();
  expect(await rowCount(page)).toBe(3);
  await expect(page.getByTestId("results-count")).toHaveAttribute("data-count", "3");
});

/* ============================================================
   3) المواعيد
   ============================================================ */
test("٣) المواعيد: أمس قبل/بعد التقديم، واليوم، والقيمة الفارغة", async ({ page }) => {
  const yesterday = berlinToday(-1);
  const today = berlinToday(0);

  // أمس + لم يُقدَّم: خارج النشط وخارج الإغلاق القريب
  await addOpportunity(page, { title: "Expired Role", company: "Alt GmbH", url: "https://example.com/old", deadline: yesterday, suitability: "suitable" });
  expect(await statNumber(page, "active")).toBe(0);
  expect(await statNumber(page, "closing")).toBe(0);

  // نفسه بعد التقديم: يستمر نشطًا بعد الإغلاق
  await page.locator("#records-body tr").first().getByText("الحالة").click();
  await expect(page.getByTestId("status-dialog")).toBeVisible();
  await page.getByTestId("status-select").selectOption("applied");
  await expect(page.getByTestId("status-applied-date")).toHaveValue(today);
  await page.getByTestId("status-save").click();
  await expect(page.getByTestId("status-dialog")).toBeHidden();
  expect(await statNumber(page, "active")).toBe(1);
  expect(await statNumber(page, "applied")).toBe(1);

  // موعد اليوم: داخل الإغلاق القريب
  await addOpportunity(page, { title: "Due Today Role", company: "Heute GmbH", url: "https://example.com/today", deadline: today, suitability: "suitable" });
  expect(await statNumber(page, "closing")).toBe(1);

  // بلا موعد: لا يُحسب في الإغلاق القريب
  await addOpportunity(page, { title: "No Deadline Role", company: "Unbekannt GmbH", url: "https://example.com/nodeadline", suitability: "suitable" });
  expect(await statNumber(page, "closing")).toBe(1);
  expect(await statNumber(page, "active")).toBe(3);
  await expect(page.getByTestId("today-table")).toContainText("Due Today Role");
});

/* ============================================================
   4) البحث والمقارنة
   ============================================================ */
test("٤) البحث والمقارنة: بحث بالشركة وفلتر المدينة ومقارنة مسارين مع تمييز «غير موضح» و«غير متاح»", async ({ page }) => {
  await addOpportunity(page, {
    title: "Senior Front-End Developer", company: "Nord Beispiel", url: "https://example.com/jobs/nord",
    city: "Berlin", suitability: "suitable", german: "B2", abroad: "available", status: "applied", appliedOn: berlinToday(-3),
  });
  await addOpportunity(page, {
    title: "Ausbildung – Informatik", company: "Code Muster", url: "https://example.com/jobs/code",
    city: "Köln", suitability: "suitable", german: "unspecified", abroad: "unavailable", track: "training", trainingStart: "2027-09",
  });

  // البحث: جزء من اسم الشركة، دون حساسية لحالة الأحرف، مع تجاهل المسافات الطرفية
  await page.getByTestId("search").fill("  NORD  ");
  await expect(page.locator("#records-body tr")).toHaveCount(1);
  await expect(page.locator("#records-body")).toContainText("Nord Beispiel");

  // فلتر المدينة
  await page.getByTestId("search").fill("");
  await page.getByTestId("filter-city").selectOption({ label: "Köln" });
  await expect(page.locator("#records-body tr")).toHaveCount(1);
  await expect(page.locator("#records-body")).toContainText("Code Muster");

  // مسح الفلاتر ثم مقارنة الاثنين (مساران مختلفان)
  await page.getByTestId("clear-filters").click();
  await expect(page.locator("#records-body tr")).toHaveCount(2);
  await page.locator("#records-body input[data-select]").nth(0).check();
  await page.locator("#records-body input[data-select]").nth(1).check();
  await expect(page.locator("#compare-bar .chip")).toHaveCount(2);
  await expect(page.getByTestId("compare-count")).toContainText("٢");
  await page.getByTestId("compare-open").click();
  await expect(page.getByTestId("compare-table")).toBeVisible();

  const cmp = page.getByTestId("compare-table");
  await expect(cmp).toContainText("Nord Beispiel");
  await expect(cmp).toContainText("Code Muster");
  await expect(cmp).toContainText("متاح");
  await expect(cmp).toContainText("غير متاح");
  await expect(cmp).toContainText("غير محددة"); // مستوى الألمانية غير المحدد مميز عن غيره

  // الرابطان يعملان (href صحيح ويفتحان في تبويب جديد)
  const links = cmp.locator('a[href^="http"]');
  await expect(links).toHaveCount(2);
  const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(hrefs).toContain("https://example.com/jobs/nord");
  expect(hrefs).toContain("https://example.com/jobs/code");
  const targets = await links.evaluateAll((as) => as.map((a) => a.getAttribute("target")));
  expect(targets.every((t) => t === "_blank")).toBeTruthy();
});

/* ============================================================
   5) الهاتف — 360 بكسل
   ============================================================ */
test.describe("٥) الهاتف", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("٥) الهاتف: على عرض ٣٦٠ بكسل يتحول الجدول إلى بطاقات، والعربية من اليمين والأسماء باتجاهها", async ({ page }) => {
    await addOpportunity(page, {
      title: "Senior Front-End Developer", company: "Nord Beispiel",
      url: "https://example.com/jobs/nord", city: "Berlin", suitability: "suitable",
      german: "B2", deadline: berlinToday(5),
    });

    await expect(page.getByTestId("table-wrap")).toBeHidden();
    await expect(page.getByTestId("cards-wrap")).toBeVisible();
    await expect(page.getByTestId("cards-wrap")).toContainText("Nord Beispiel");

    // اتجاه الصفحة عربي من اليمين
    expect(await page.evaluate(() => document.documentElement.getAttribute("dir"))).toBe("rtl");

    // الأسماء والروابط باتجاهها الأصلي
    const titleDir = await page.locator('[data-testid^="card-"] .rc-title').first().getAttribute("dir");
    expect(titleDir).toBe("auto");

    // لا تمرير أفقي (الأزرار غير مقطوعة)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // كل أزرار البطاقة داخل الشاشة
    const buttons = page.locator('[data-testid^="card-"] .rc-actions button, [data-testid^="card-"] .rc-actions a');
    const n = await buttons.count();
    for (let i = 0; i < n; i++) {
      const box = await buttons.nth(i).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(-0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(361);
    }

    // أزرار الشريط العلوي داخل الشاشة أيضًا
    const addBox = await page.getByTestId("add-opportunity").boundingBox();
    expect(addBox.x + addBox.width).toBeLessThanOrEqual(361);
  });
});

/* ============================================================
   6) عزل الحسابات (RLS)
   ============================================================ */
test("٦) عزل الحسابات: مستخدم آخر لا يقرأ ولا يعدّل سجلات غيره", async ({ browser }) => {
  const a = await signUp(`gt-test-${RUN}-c@example.com`);
  const tokenA = a.access_token || (await signInApi(`gt-test-${RUN}-c@example.com`)).access_token;
  const inserted = await fetch(`${CFG.url}/rest/v1/opportunities`, {
    method: "POST",
    headers: { apikey: CFG.key, Authorization: `Bearer ${tokenA}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ track: "work", title: "Private Row A", company: "Secret GmbH", url: "https://example.com/secret" }),
  });
  const row = (await inserted.json())[0];

  const readB = await selectRows(TOKEN_B);
  expect(readB.rows).toEqual([]);
  const readByIdB = await fetch(`${CFG.url}/rest/v1/opportunities?select=id&id=eq.${row.id}`, {
    headers: { apikey: CFG.key, Authorization: `Bearer ${TOKEN_B}` },
  });
  expect(await readByIdB.json()).toEqual([]);
  const patchB = await fetch(`${CFG.url}/rest/v1/opportunities?id=eq.${row.id}`, {
    method: "PATCH",
    headers: { apikey: CFG.key, Authorization: `Bearer ${TOKEN_B}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ title: "HACKED" }),
  });
  expect(await patchB.json()).toEqual([]);

  const anon = await fetch(`${CFG.url}/rest/v1/opportunities?select=id`, { headers: { apikey: CFG.key } });
  expect(anon.status).toBeGreaterThanOrEqual(400);

  // على مستوى الواجهة: حساب آخر لا يرى السجل
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signInUI(page, EMAIL_B);
  await expect(page.getByTestId("results-count")).toHaveAttribute("data-count", "0");
  await expect(page.locator("#records-body")).not.toContainText("Private Row A");
  await ctx.close();
});


test("تصدير CSV ينزّل الصفوف الظاهرة بأعمدة عربية وبترميز يقرأه Excel", async ({ page }) => {
  await signInUI(page);
  await addOpportunity(page, {
    track: "training",
    title: "Fachinformatiker/in für Anwendungsentwicklung",
    company: "Siemens AG",
    url: `https://example.com/csv-${Date.now()}`,
    city: "München",
    status: "applied",
    appliedOn: "2026-12-10",
    suitability: "suitable",
    nextStep: "=SUM(A1)",
  });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-csv").click(),
  ]);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const buffer = Buffer.concat(chunks);

  expect(buffer.subarray(0, 3).toString("hex")).toBe("efbbbf"); // BOM لقراءة العربية في Excel
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const [header, ...rows] = text.trim().split("\r\n");
  expect(header).toContain('"المسمى"');
  expect(header).toContain('"الحالة"');
  expect(rows.join("\n")).toContain("Siemens AG");
  expect(rows.join("\n")).toContain("تم التقديم");
  expect(rows.join("\n")).toContain("'=SUM(A1)"); // صيغة محيَّدة قبل أن ينفّذها Excel
  expect(download.suggestedFilename()).toMatch(/^germany-tracker-\d{4}-\d{2}-\d{2}\.csv$/);
});

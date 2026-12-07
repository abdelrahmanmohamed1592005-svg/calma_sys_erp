// اليومية والشيفتات: حجز الشيفت، نقل العهدة، التعديل، الأرصدة، القفل، إعادة الفتح،
// وظهور ده كله في لوحة الغرف والتقارير - فوق قاعدة بيانات حقيقية.
import { test, expect } from "../fixtures";
import { login, logout, goTab, claimShift, toast, boardTile, digits, shiftDay, myShiftKey, cairoDate, SHIFT_LABEL, refresh, showAllRooms } from "../ui";

async function users(env) {
  await env.seedUser("boss", "gm", "المدير");
  await env.seedUser("ahmed", "staff", "أحمد");
  await env.seedUser("sara", "staff", "سارة");
  await env.seedUser("rawan", "reservations", "روان");
  await env.seedUser("mona", "accounts", "منى");
}
const ORDER = ["morning", "evening", "night"];
const prevOf = (day, key) => { const i = ORDER.indexOf(key); if (i > 0) return { day, key: ORDER[i - 1] }; const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return { day: d.toISOString().slice(0, 10), key: "night" }; };
const roomRow = (page, num) => page.locator("table.cx-table tbody tr", { hasText: String(num) }).first();
// مبيعات/مصاريف الكافيتيريا المباشرة بقت في قسم الكافيتيريا (مش صف في جدول الغرف)
const ledger = async (env) => (await env.q("select * from shift_records where staff_username = 'ahmed'"))[0];
const waitSaved = async (page) => { await page.waitForFunction(() => !window.__calmaPendingWrites && !window.__calmaBusyCount, null, { timeout: 15000 }); await page.waitForTimeout(150); };   // استنى الكتابة المعلّقة تتبعت (مش وقت ثابت)
// بلوك العملة/الوسيلة في ملخص اليومية (أعمق div فيه العنوان بالظبط)
const block = (page, title) => page.locator(`xpath=//div[./div[normalize-space(.)='${title}']]`).last();

test.describe("حجز الشيفت", () => {
  test("الموظف يحجز شيفته، والشيفتات التانية مقفولة، وموظف تاني مايقدرش ياخد نفس الشيفت", async ({ page, env }) => {
    await users(env);
    await page.goto("/");
    await login(page, "ahmed");
    await goTab(page, "اليومية"); await showAllRooms(page);
    const mine = myShiftKey();
    for (const k of ORDER.filter((x) => x !== mine)) await expect(page.getByRole("button", { name: new RegExp(SHIFT_LABEL[k]) })).toBeDisabled();
    await page.getByRole("button", { name: new RegExp(SHIFT_LABEL[mine]) }).click();
    await expect(page.getByText("شيفتك الوحيد المتاح ليك النهارده")).toBeVisible();
    const [claim] = await env.q("select * from shift_claims");
    expect(claim).toMatchObject({ date: shiftDay(), shift_key: mine, username: "ahmed", name: "أحمد" });
    const rec = await ledger(env);
    expect(rec).toMatchObject({ date: shiftDay(), shift_key: mine, staff_name: "أحمد", closed: false });
    expect(rec.rows).toHaveLength(16);
    await logout(page);

    await login(page, "sara");
    await goTab(page, "اليومية"); await showAllRooms(page);
    await expect(page.getByRole("button", { name: new RegExp(SHIFT_LABEL[mine]) })).toBeDisabled();
    await expect(page.getByText("اتاخد بواسطة أحمد")).toBeVisible();
  });

  test("العهدة بتتنقل من إقفال الشيفت اللي قبله (كاش بكل عملاته ووسائل الدفع التانية)", async ({ page, env }) => {
    await users(env);
    const p = prevOf(shiftDay(), myShiftKey());
    await env.seedShift("sara", { day: p.day, key: p.key, closed: true, closingCash: { EGP: 777, USD: 5 }, methodClosing: { "فيزا": { EGP: 90 } } });
    await page.goto("/");
    await login(page, "ahmed");
    await claimShift(page); await showAllRooms(page);
    const rec = await ledger(env);
    if (myShiftKey() === "morning") {
      // يوم جديد: الصبح بيبدأ من صفر - إيراد الليلي بيتسلّم للإدارة والفيزا من صفر
      expect(rec.handover).toEqual({ EGP: 0 });
      expect(rec.method_handover).toEqual({});
      return;
    }
    expect(rec.handover).toEqual({ EGP: 777, USD: 5 });
    expect(rec.method_handover).toEqual({ "فيزا": { EGP: 90 } });
    expect(digits(await page.locator("body").innerText())).toContain("777");
  });

  test("عهدة المصاريف: الباقي منها بيتنقل للشيفت اللي بعده (لوحده، مش مع الخزينة)", async ({ page, env }) => {
    await users(env);
    const p = prevOf(shiftDay(), myShiftKey());
    await env.seedShift("sara", { day: p.day, key: p.key, handover: { EGP: 300 } });
    await env.q("update shift_records set expense_float = true, expense_received = '{\"EGP\": 100}'::jsonb, hotel_rows = '[{\"room\": \"فندق\", \"expenseAmt\": 60, \"expenseCurrency\": \"EGP\"}]'::jsonb where staff_username = 'sara'");
    await env.q("update shift_records set closed = true, closed_by = 'sara', closing_cash = '{\"EGP\": 300}'::jsonb, expense_closing = '{\"EGP\": 40}'::jsonb where staff_username = 'sara'");
    await page.goto("/");
    await login(page, "ahmed");
    await claimShift(page); await showAllRooms(page);
    const rec = await ledger(env);
    expect(rec.expense_float).toBe(true);
    if (myShiftKey() === "morning") {
      // يوم جديد: باقي عهدة امبارح بيرجع، والصبح بيبدأ من صفر ومايقدرش يصرف قبل ما يسجّل العهدة اللي استلمها
      expect(rec.handover).toEqual({ EGP: 0 });
      expect(rec.expense_handover).toEqual({});
      await page.getByTestId("hotel-row-0").getByPlaceholder("مبلغ المصروف").fill("30");
      await expect(toast(page)).toContainText("مش مكفّية");
      return;
    }
    expect(rec.handover).toEqual({ EGP: 300 });
    expect(rec.expense_handover).toEqual({ EGP: 40 });
    await expect(page.getByTestId("expense-closing-EGP")).toContainText("40");
    // يصرف 30 من الباقي (40) عادي، وبعدين 50 مرفوض
    const h0 = page.getByTestId("hotel-row-0");
    await h0.getByPlaceholder("مبلغ المصروف").fill("30");
    await waitSaved(page);
    expect(Number((await ledger(env)).hotel_rows[0].expenseAmt)).toBe(30);
    await h0.getByPlaceholder("مبلغ المصروف").fill("50");
    await expect(toast(page)).toContainText("مش مكفّية");
    await waitSaved(page);
    expect(Number((await ledger(env)).hotel_rows[0].expenseAmt)).toBe(30);
    await expect(page.getByTestId("expense-closing-EGP")).toContainText("10");
  });

  test("الموظف الجديد بيبدأ → الشيفت اللي قبله (لو لسه مفتوح) بيتقفل تلقائي وعهدته بتتنقل", async ({ page, env }) => {
    await users(env);
    const p = prevOf(shiftDay(), myShiftKey());
    await env.seedShift("sara", { day: p.day, key: p.key, collections: [{ room: 601, amount: 100, method: "كاش", currency: "USD" }] });
    await env.q("update shift_records set handover = $1::jsonb where staff_username = 'sara'", [JSON.stringify({ EGP: 50 })]);
    await page.goto("/");
    await login(page, "ahmed");
    await claimShift(page); await showAllRooms(page);
    const prev = (await env.q("select * from shift_records where staff_username = 'sara'"))[0];
    expect(prev.closed).toBe(true);
    expect(prev.closed_by).toContain("إقفال تلقائي");
    expect(prev.closing_cash).toEqual({ EGP: 50, USD: 100 });
    expect((await ledger(env)).handover).toEqual(myShiftKey() === "morning" ? { EGP: 0 } : { EGP: 50, USD: 100 });
  });
});

test.describe("تعبئة اليومية وأرصدتها وقفلها", () => {
  test("مصاريف وتحصيل بعملات مختلفة: الأرصدة، الحفظ، القفل، وإعادة الفتح من مدير الحجوزات", async ({ page, env }) => {
    await users(env);
    await page.goto("/");
    await login(page, "ahmed");
    await claimShift(page); await showAllRooms(page);

    // تحصيل كاش 300 دولار على غرفة 601 (الغرف مابتصرفش - مفيش خانة مصروف) + مصروف فندق 50 جنيه (نظافة)
    const r601 = roomRow(page, 601);
    await expect(r601.getByPlaceholder("البيان", { exact: true })).toHaveCount(0);
    await expect(r601.getByPlaceholder("المبلغ")).toHaveCount(1);
    await r601.getByPlaceholder("بيان التحصيل").fill("حجز مباشر");
    await r601.getByPlaceholder("المبلغ").fill("300");
    await r601.locator("select.cx-select").nth(1).selectOption("USD");
    // عهدة المصاريف: من غيرها المصروف مايتسجّلش (درج لوحده - مابيتخصمش من الإيراد)
    const h0 = page.getByTestId("hotel-row-0");
    await h0.getByPlaceholder("مبلغ المصروف").fill("50");
    await expect(toast(page)).toContainText("عهدة المصاريف بالـ EGP مش مكفّية");
    await waitSaved(page);
    expect(Number((await ledger(env)).hotel_rows[0]?.expenseAmt) || 0).toBe(0);
    await h0.getByPlaceholder("مبلغ المصروف").fill("");
    await page.getByTestId("expense-received-EGP").fill("100");
    await waitSaved(page);
    expect((await ledger(env)).expense_received).toEqual({ EGP: 100 });
    await h0.locator("select.cx-select").nth(0).selectOption("نظافة");
    await h0.getByPlaceholder("بيان المصروف").fill("مناديل");
    await h0.getByPlaceholder("مبلغ المصروف").fill("50");
    await expect(page.getByTestId("cafeteria-direct")).toHaveCount(0);       // خانة الكافيتيريا المباشرة اتشالت
    await waitSaved(page);

    let rec = await ledger(env);
    const row = rec.rows.find((r) => r.room === 601);
    expect(row).toMatchObject({ collectionDesc: "حجز مباشر", collectionCurrency: "USD", collectionMethod: "كاش" });
    expect(Number(row.expenseAmt) || 0).toBe(0);
    expect(Number(row.collectionAmt)).toBe(300);
    expect(rec.hotel_rows[0]).toMatchObject({ expenseCategory: "نظافة", expenseDesc: "مناديل" });
    expect(Number(rec.hotel_rows[0].expenseAmt)).toBe(50);

    // العهدة: 1000 جنيه
    const egpCard = block(page, "جنيه (EGP)");
    await egpCard.locator('input[type="number"]').first().fill("1000");
    await waitSaved(page);
    rec = await ledger(env);
    expect(rec.handover.EGP).toBe(1000);

    // الأرصدة المعروضة: الخزينة EGP = 1000 (المصاريف من عهدة المصاريف: 100 - 50 = 50) ، USD = 300
    expect(digits(await egpCard.innerText())).toMatch(/رصيدالخزينة(\(اتسلّمللإدارة\))?1000/);
    await expect(page.getByTestId("expense-closing-EGP")).toContainText("50");
    const usdCard = block(page, "دولار (USD)");
    expect(digits(await usdCard.innerText())).toMatch(/رصيدالخزينة(\(اتسلّمللإدارة\))?300/);

    // ملاحظة + علامة متابعة
    await page.getByRole("checkbox").first().check();
    await page.getByPlaceholder("ملاحظات الشيفت").fill("العد ناقص 10 جنيه");
    await waitSaved(page);
    expect(await ledger(env)).toMatchObject({ flagged: true, shift_notes: "العد ناقص 10 جنيه" });

    // قفل الشيفت: بيحفظ الإجماليات وكل الحقول بتتقفل
    await page.getByRole("button", { name: /إقفال الشيفت/ }).click();
    await expect(page.getByText(/أُقفل بواسطة/)).toBeVisible();
    rec = await ledger(env);
    expect(rec).toMatchObject({ closed: true, closed_by: "أحمد" });
    expect(rec.closing_cash).toEqual({ EGP: 1000, USD: 300 });
    expect(rec.expense_closing).toEqual({ EGP: 50 });
    expect(rec.total_expenses).toEqual({ EGP: 50 });
    expect(rec.total_collections).toEqual({ USD: 300 });
    expect(rec.cash_collections).toEqual({ USD: 300 });
    expect(rec.by_category).toEqual({ "نظافة": { EGP: 50 } });
    await expect(roomRow(page, 601).locator("input").first()).toBeDisabled();
    await expect(page.getByRole("button", { name: /إقفال الشيفت/ })).toHaveCount(0);

    // لوحة الغرف: التحصيل والمتابعة
    await goTab(page, "لوحة الغرف");
    await refresh(page);
    await expect(page.locator(".cx-kpi", { hasText: "تحصيل اليوم" })).not.toContainText("…");   // استنى تحميل المؤشرات
    const kpi = digits(await page.locator(".cx-kpi", { hasText: "تحصيل اليوم" }).innerText());
    expect(kpi).toContain("300USD");
    expect(digits(await page.locator(".cx-kpi", { hasText: "شيفتات تحتاج متابعة" }).innerText())).toContain("1");
    expect(digits(await page.locator(".cx-kpi", { hasText: "مصاريف اليوم" }).innerText())).toContain("50EGP");
    await logout(page);

    // مدير الحجوزات: التقرير بيعرض نفس الأرقام + ملاحظة المتابعة، وبعدين يفتح الشيفت
    await login(page, "rawan");
    await goTab(page, "التقارير");
    const grid = digits(await page.locator(".cx-report-grid").first().innerText());
    expect(grid).toContain("300$");
    expect(grid).toContain("50ج");
    await expect(page.getByText(/العد ناقص 10 جنيه/)).toBeVisible();
    expect(digits(await page.locator("table.cx-table tr", { hasText: "نظافة" }).first().innerText())).toContain("50");
    await goTab(page, "اليومية"); await showAllRooms(page);
    await page.locator('input[type="date"]').fill(shiftDay());
    await page.getByRole("button", { name: SHIFT_LABEL[myShiftKey()] }).click();
    await expect(page.getByText(/مقفول بواسطة/)).toBeVisible();
    await page.getByRole("button", { name: /إعادة فتح الشيفت/ }).click();
    await expect(toast(page)).toContainText("تم إعادة فتح الشيفت");
    expect(await ledger(env)).toMatchObject({ closed: false });
    await logout(page);

    // الموظف يكمّل تاني بعد إعادة الفتح، وبيقفل من جديد بالأرقام الجديدة
    await login(page, "ahmed");
    await goTab(page, "اليومية"); await showAllRooms(page);
    await page.getByTestId("hotel-row-add").click();
    await page.getByTestId("hotel-row-1").getByPlaceholder("مبلغ المصروف").fill("10");
    await waitSaved(page);
    await page.getByRole("button", { name: /إقفال الشيفت/ }).click();
    await expect(page.getByText(/أُقفل بواسطة/)).toBeVisible();
    rec = await ledger(env);
    expect(rec.closing_cash).toEqual({ EGP: 1000, USD: 300 });
    expect(rec.expense_closing).toEqual({ EGP: 40 });
    expect(rec.total_expenses).toEqual({ EGP: 60 });
  });

  test("عهدة وسيلة دفع تانية (فيزا): بتتتبّع مع التحصيل بنفس الوسيلة والعملة", async ({ page, env }) => {
    await users(env);
    await page.goto("/");
    await login(page, "ahmed");
    await claimShift(page); await showAllRooms(page);
    await page.getByRole("button", { name: /متابعة عهدة/ }).click();            // فيزا / EGP (الافتراضي)
    await block(page, "فيزا (EGP)").locator('input[type="number"]').first().fill("500");
    const r603 = roomRow(page, 603);
    await r603.locator("select.cx-select").nth(0).selectOption("فيزا");
    await r603.getByPlaceholder("المبلغ").fill("120");
    await waitSaved(page);
    const rec = await ledger(env);
    expect(rec.method_handover).toEqual({ "فيزا": { EGP: 500 } });
    expect(digits(await block(page, "فيزا (EGP)").innerText())).toContain("الإجماليدلوقتي620");
    // تحصيل الفيزا لازم يكون معاه آخر 4 أرقام قبل الإقفال (كل عملية تتتبّع)
    await page.getByRole("button", { name: /إقفال الشيفت/ }).click();
    await expect(toast(page)).toContainText("آخر 4 أرقام");
    await r603.locator('input[placeholder="آخر 4 أرقام الكارت"]').fill("4321");
    await page.getByRole("button", { name: /إقفال الشيفت/ }).click();
    await expect(page.getByText(/أُقفل بواسطة/)).toBeVisible();
    expect((await ledger(env)).method_closing).toEqual({ "فيزا": { EGP: 620 } });
    expect((await ledger(env)).by_method_currency).toEqual({ "فيزا": { EGP: 120 } });
  });
});

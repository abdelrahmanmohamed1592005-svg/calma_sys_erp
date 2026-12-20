// تبديل العملة في اليومية + المدير بيمسح/يعدّل كافيتيريا نزيل لسه ماتحصّلتش (نسخة المخطط ٧٨)
import { test, expect } from "../fixtures";
import { login, toast, claimShift } from "../ui";

async function users(env) {
  await env.seedUser("ahmed", "staff", "أحمد");
  await env.seedUser("mona", "shift_manager", "منى");
}
const fxRows = async (env) => ((await env.q("select hotel_rows from shift_records"))[0]?.hotel_rows || []).filter((r) => r.kind === "fx");

test("تبديل عملة / باقي: سطر واحد (استلمت/إديت) - بيزوّد/يخصم درج الإيرادات وبيظهر في الإجماليات ومش مصاريف", async ({ page, env }) => {
  await users(env);
  await page.goto("/");
  await login(page, "ahmed");
  await claimShift(page);
  await expect(page.getByTestId("fx-rows")).toBeVisible();
  // باقي جنيه بس
  await page.getByTestId("fx-row-add").click();
  await page.getByTestId("fx-out-amt-0").fill("200");
  await page.getByTestId("fx-desc-0").fill("باقي غرفة 601");
  // نزيل غيّر ١٠ دولار وخد ٤٥٠ جنيه - سطر واحد
  await page.getByTestId("fx-row-add").click();
  await page.getByTestId("fx-in-cur-1").selectOption("USD");
  await page.getByTestId("fx-in-amt-1").fill("10");
  await page.getByTestId("fx-out-amt-1").fill("450");
  await expect(page.getByTestId("fx-effect-1")).toContainText("+10 USD");
  await expect(page.getByTestId("fx-effect-1")).toContainText("−450 EGP");
  await expect(page.getByTestId("sum-fx-EGP")).toContainText("650");
  await expect.poll(async () => (await fxRows(env)).filter((r) => Number(r.collectionAmt)).map((r) => [Number(r.collectionAmt), r.collectionCurrency, r.collectionMethod])).toEqual([[-200, "EGP", "كاش"], [10, "USD", "كاش"], [-450, "EGP", "كاش"]]);
  const rows = await fxRows(env);
  expect(rows).toHaveLength(4);
  expect(rows[0].fxId).toBe(rows[1].fxId);
  expect(rows[2].fxId).toBe(rows[3].fxId);
  expect(rows[1].collectionDesc).toBe("باقي غرفة 601");
  // مصاريف الفندق لسه قسم لوحده ومافيهوش بنود تبديل العملة، ومفيش أي مصروف اتسجّل
  await expect(page.getByTestId("hotel-rows").locator("tbody tr")).toHaveCount(1);
  expect((await env.q("select hotel_rows from shift_records"))[0].hotel_rows.filter((r) => Number(r.expenseAmt))).toHaveLength(0);
  // شيل العملية التانية
  await page.getByRole("button", { name: "شيل تبديل عملة 2" }).click();
  await expect.poll(async () => (await fxRows(env)).length).toBe(2);
});

test("المدير بيمسح كافيتيريا نزيل قديمة لسه ماتحصّلتش (بند تدريب) وبيعدّل التانية", async ({ page, env }) => {
  await users(env);
  const old = await env.seedBooking({ room: 603, guest: "Samara Tareq", start: -40, nights: 2, price: 100, currency: "EGP" });
  await env.q(`update bookings set other_charges = '{"USD":{"cafeteria":35}}'::jsonb where id = $1`, [old]);
  const cur = await env.seedBooking({ room: 604, guest: "Edit Me", start: 0, nights: 2, price: 100, currency: "EGP", extras: { laundry: 0, cafeteria: 120, tours: 0, pickup: 0 } });
  await page.goto("/");
  await login(page, "mona");
  await claimShift(page);
  const due = page.getByTestId("cafeteria-guest-due");
  await expect(due).toContainText("Samara Tareq");
  await expect(due).toContainText("35 USD");
  // مسح (خطوتين)
  await page.getByTestId("guest-due-" + old).getByRole("button", { name: "مسح" }).click();
  await page.getByTestId("guest-due-" + old).getByRole("button", { name: "تأكيد المسح" }).click();
  await expect(toast(page)).toContainText("اتمسحت كافيتيريا النزيل");
  await expect(due).not.toContainText("Samara Tareq");
  expect(Number((await env.q("select other_charges from bookings where id = $1", [old]))[0].other_charges.USD.cafeteria)).toBe(0);
  // تعديل المتبقي 120 ← 80
  await page.getByTestId("guest-due-edit-" + cur).click();
  await page.getByTestId(`guest-due-amt-${cur}-EGP`).fill("80");
  await page.getByTestId("guest-due-save-" + cur).click();
  await expect(toast(page)).toContainText("اتعدّلت كافيتيريا النزيل");
  expect(Number((await env.q("select extras from bookings where id = $1", [cur]))[0].extras.cafeteria)).toBe(80);
  await expect(due).toContainText("80 EGP");
});

test("الموظف مابيشوفش أزرار تعديل/مسح كافيتيريا النزلاء", async ({ page, env }) => {
  await users(env);
  const b = await env.seedBooking({ room: 604, guest: "No Edit", start: 0, nights: 2, price: 100, currency: "EGP", extras: { laundry: 0, cafeteria: 50, tours: 0, pickup: 0 } });
  await page.goto("/");
  await login(page, "ahmed");
  await claimShift(page);
  await expect(page.getByTestId("cafeteria-guest-due")).toContainText("No Edit");
  await expect(page.getByTestId("guest-due-edit-" + b)).toHaveCount(0);
  const r = await env.api("ahmed", "POST", "/rest/v1/rpc/manager_set_guest_services", { p_booking: b, p_extras: { cafeteria: 0 }, p_other: {}, p_expected: null });
  expect(r.status).toBeGreaterThanOrEqual(400);
  expect(Number((await env.q("select extras from bookings where id = $1", [b]))[0].extras.cafeteria)).toBe(50);
});

// القفل التلقائي بعد ساعتين من نهاية معاد الشيفت (نسخة المخطط ٨٠) - بساعة السيرفر الحقيقية
import { test, expect } from "../fixtures";
import { login, cairoDate } from "../ui";

test("شيفت معاده خلص من أكتر من ساعتين بيتقفل لوحده أول ما حد يفتح السيستم، والشيفت اللي معاده لسه ماخلصش بيفضل مفتوح", async ({ page, env }) => {
  await env.seedUser("boss", "gm", "المدير");
  await env.seedUser("sara", "staff", "سارة");
  await env.seedUser("ahmed", "staff", "أحمد");
  // صباحي امبارح خلص الساعة ٤ العصر امبارح = أكتر من ٨ ساعات فاتت مهما كانت الساعة دلوقتي
  await env.seedShift("sara", { day: cairoDate(-1), key: "morning", handover: { EGP: 50 }, collections: [{ room: 601, amount: 200, currency: "EGP" }] });
  // صباحي بكرة معاده لسه ماجاش
  await env.seedShift("ahmed", { day: cairoDate(1), key: "morning" });
  await page.goto("/");
  await login(page, "boss");
  await expect.poll(async () => (await env.q("select closed from shift_records where date = $1 and shift_key = 'morning'", [cairoDate(-1)]))[0].closed).toBe(true);
  const r = (await env.q("select closed_by, closing_cash from shift_records where date = $1 and shift_key = 'morning'", [cairoDate(-1)]))[0];
  expect(r.closed_by).toBe("إقفال تلقائي");
  expect(Number(r.closing_cash.EGP)).toBe(250);
  expect((await env.q("select closed from shift_records where date = $1", [cairoDate(1)]))[0].closed).toBe(false);
  const log = await env.q("select action from activity_log where action like 'إقفال تلقائي%'");
  expect(log[0].action).toContain("أكتر من ساعتين");
});

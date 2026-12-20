import { describe, it, expect } from "vitest";
import { accrualRevenue, hotelKpis, receivablesAging, advanceDeposits, cancellationsAndRefunds, expenseLedger, collectionsJournal, cashBook, expenseFloatBook, incomeStatement, fxTotals, toCSV } from "../domain/accounting";

const bk = (o) => ({ id: o.id || Math.random().toString(36), currency: "EGP", status: "مؤكد", source: "مباشر", totalRoom: 0, amountPaid: 0, extras: {}, paymentDetails: {}, ...o });

describe("accrual revenue spreads room revenue over nights", () => {
  const b = bk({ checkin: "2026-01-30", checkout: "2026-02-02", totalRoom: 3000, extras: { laundry: 100 } });
  it("counts only the nights inside the period", () => {
    const jan = accrualRevenue([b], "2026-01-01", "2026-01-31");
    expect(jan.roomNights).toBe(2);
    expect(jan.byCurrency.EGP.room).toBe(2000);
    expect(jan.byCurrency.EGP.laundry || 0).toBe(0);
    const feb = accrualRevenue([b], "2026-02-01", "2026-02-28");
    expect(feb.roomNights).toBe(1);
    expect(feb.byCurrency.EGP.room).toBe(1000);
    expect(feb.byCurrency.EGP.laundry).toBe(100); // الخدمات يوم آخر ليلة (١ فبراير)
    expect(feb.byCurrency.EGP.total).toBe(1100);
  });
  it("ignores cancelled bookings and keeps currencies separate", () => {
    const usd = bk({ checkin: "2026-01-10", checkout: "2026-01-12", totalRoom: 200, currency: "USD", otherCharges: { EGP: { cafeteria: 300 } } });
    const c = bk({ checkin: "2026-01-10", checkout: "2026-01-12", totalRoom: 999, status: "ملغي" });
    const r = accrualRevenue([usd, c], "2026-01-01", "2026-01-31");
    expect(r.byCurrency.USD.room).toBe(200);
    expect(r.byCurrency.EGP.cafeteria).toBe(300);
    expect(r.byCurrency.EGP.room).toBe(0);
    expect(r.daily.map((d) => d.date)).toEqual(["2026-01-10", "2026-01-11"]);
    expect(r.bySource[0].roomNights).toBe(2);
  });
  it("adds the early check-in fee on the arrival day", () => {
    const e = bk({ checkin: "2026-01-05", checkout: "2026-01-06", totalRoom: 500, earlyCheckin: { applied: true, fee: 150 } });
    expect(accrualRevenue([e], "2026-01-05", "2026-01-05").byCurrency.EGP.early).toBe(150);
  });
});

describe("hotel KPIs", () => {
  it("computes occupancy, ADR, RevPAR and ALOS", () => {
    const k = hotelKpis([
      bk({ checkin: "2026-03-01", checkout: "2026-03-03", totalRoom: 2000 }),
      bk({ checkin: "2026-03-02", checkout: "2026-03-03", totalRoom: 800 }),
    ], "2026-03-01", "2026-03-02", 2);
    expect(k.available).toBe(4);
    expect(k.sold).toBe(3);
    expect(k.occupancy).toBe(75);
    expect(k.adr.EGP).toBe(933.33);
    expect(k.revpar.EGP).toBe(700);
    expect(k.alos).toBe(1.5);
  });
});

describe("receivables aging and deposits", () => {
  const asOf = "2026-05-31";
  const list = [
    bk({ id: "a", checkin: "2026-05-28", checkout: "2026-06-02", status: "تم تسجيل الدخول", totalRoom: 1000, amountPaid: 200 }),
    bk({ id: "b", checkin: "2026-05-01", checkout: "2026-05-20", status: "تم تسجيل الخروج", totalRoom: 1000, amountPaid: 600 }),
    bk({ id: "c", checkin: "2026-02-01", checkout: "2026-03-01", status: "تم تسجيل الخروج", totalRoom: 500 }),
    bk({ id: "d", checkin: "2026-07-01", checkout: "2026-07-03", totalRoom: 1000, amountPaid: 300 }),
    bk({ id: "e", checkin: "2026-05-01", checkout: "2026-05-02", totalRoom: 1000, amountPaid: 1000 }),
  ];
  it("buckets dues by days since checkout", () => {
    const a = receivablesAging(list, asOf);
    expect(a.totals.inhouse.EGP).toBe(800);
    expect(a.totals.d8_30.EGP).toBe(400);
    expect(a.totals.d60p.EGP).toBe(500);
    expect(a.grand.EGP).toBe(1700);
    expect(a.items.map((i) => i.id)).toEqual(["c", "b", "a"]);
  });
  it("lists money taken on future stays as deposits", () => {
    const d = advanceDeposits(list, asOf);
    expect(d.total.EGP).toBe(300);
    expect(d.items.map((i) => i.id)).toEqual(["d"]);
  });
});

describe("cancellations and refunds", () => {
  const at = new Date("2026-04-10T12:00:00").getTime();
  const list = [
    bk({ id: "k", status: "ملغي", checkin: "2026-04-05", checkout: "2026-04-07", totalRoom: 1000, amountPaid: 300 }),
    bk({ id: "p", status: "ملغي", checkin: "2026-04-05", checkout: "2026-04-07", totalRoom: 1000, amountPaid: 400, refundPending: true }),
    bk({ id: "r", status: "ملغي", checkin: "2026-03-05", checkout: "2026-03-07", totalRoom: 500, refundedAmount: 250, refundedAt: at }),
    bk({ id: "pp", checkin: "2026-04-08", checkout: "2026-04-09", totalRoom: 500, amountPaid: 500, paymentDetails: { priorPaid: 500, priorPaidNote: "إيصال 12" } }),
  ];
  it("separates kept money, pending refunds and refunds done in the period", () => {
    const c = cancellationsAndRefunds(list, "2026-04-01", "2026-04-30");
    expect(c.cancelled.map((x) => x.id)).toEqual(["k", "p"]);
    expect(c.sums.kept.EGP).toBe(300);
    expect(c.sums.pending.EGP).toBe(400);
    expect(c.sums.refunded.EGP).toBe(250);
    expect(c.sums.lostRevenue.EGP).toBe(2000);
  });
});

const rec = (o) => ({ hotelId: 1, staffName: "st", handover: { EGP: 0 }, rows: [], cafeteria: {}, cafeteriaRows: [], hotelRows: [], expenseFloat: false, ...o });

describe("shift ledgers", () => {
  const records = [
    rec({ date: "2026-06-01", shiftKey: "evening", staffName: "B", handover: { EGP: 1050 } }),
    rec({ date: "2026-06-01", shiftKey: "morning", staffName: "A", handover: { EGP: 1000 }, rows: [
      { room: 101, collectionAmt: 200, collectionMethod: "كاش", collectionCurrency: "EGP", expenseAmt: 50, expenseCategory: "صيانة", expenseCurrency: "EGP", expenseDesc: "لمبة" },
      { room: 102, collectionAmt: 300, collectionMethod: "فيزا", collectionCurrency: "EGP" },
      { room: 103, collectionAmt: -100, collectionMethod: "كاش", collectionCurrency: "EGP", collectionDesc: "رد" },
    ] }),
  ];
  it("builds the expense ledger and collection journal in shift order", () => {
    const e = expenseLedger(records);
    expect(e.items).toHaveLength(1);
    expect(e.byCategory["صيانة"].EGP).toBe(50);
    const c = collectionsJournal(records);
    expect(c.total.EGP).toBe(400);
    expect(c.byMethod["فيزا"].EGP).toBe(300);
    expect(c.items.filter((x) => x.refund)).toHaveLength(1);
  });
  it("flags a handover shortage against the book balance", () => {
    const cb = cashBook(records);
    expect(cb.rows[0].shiftKey).toBe("morning");
    expect(cb.rows[0].closing.EGP).toBe(1050); // 1000 + 200 - 100 - 50
    expect(cb.rows[0].diff).toEqual({});
    const short = cashBook([records[1], { ...records[0], handover: { EGP: 900 } }]);
    expect(short.rows[0].diff.EGP).toBe(-150);
    expect(short.variance.shortage.EGP).toBe(150);
  });
  it("builds the expense float book and flags handover gaps", () => {
    const exp = (amt) => ({ room: 101, expenseAmt: amt, expenseCategory: "مشتريات", expenseCurrency: "EGP" });
    const fl = [
      rec({ date: "2026-06-01", shiftKey: "morning", staffName: "A", expenseFloat: true, expenseHandover: { EGP: 100 }, expenseReceived: { EGP: 500 }, rows: [exp(150)] }),
      rec({ date: "2026-06-01", shiftKey: "evening", staffName: "B", expenseFloat: true, expenseHandover: { EGP: 400 }, rows: [exp(100)], closed: true }),
      rec({ date: "2026-06-01", shiftKey: "night", staffName: "C", expenseFloat: false }), // شيفت قديم: برّه الدفتر
      rec({ date: "2026-06-02", shiftKey: "morning", staffName: "D", expenseFloat: true, expenseHandover: {}, expenseReceived: { EGP: 200 }, closed: false }), // يوم جديد من صفر
    ];
    const b = expenseFloatBook(fl);
    expect(b.rows).toHaveLength(3);
    expect(b.rows[0].closing.EGP).toBe(450); // 100 + 500 - 150
    expect(b.rows[0].diff.EGP).toBe(-50);    // B استلم 400 بس
    expect(b.rows[0].nextStaff).toBe("B");
    expect(b.rows[1].closing.EGP).toBe(300);
    expect(b.rows[1].diff).toEqual({});      // آخر شيفت في اليوم: الباقي رجع للإدارة، مش عجز
    expect(b.rows[1].returnedToMgmt).toBe(true);
    expect(b.totals.returned.EGP).toBe(300);
    expect(b.rows[2].opening).toEqual({});
    expect(b.totals).toMatchObject({ received: { EGP: 700 }, spent: { EGP: 250 }, inHand: { EGP: 200 }, shortage: { EGP: 50 } });
  });
  it("builds a simple income statement", () => {
    const rev = accrualRevenue([bk({ checkin: "2026-06-01", checkout: "2026-06-02", totalRoom: 1000 })], "2026-06-01", "2026-06-01");
    const is = incomeStatement(rev, expenseLedger(records));
    expect(is.EGP).toEqual({ revenue: 1000, fx: 0, expenses: 50, net: 950, margin: 95 });
  });
  it("deducts currency exchange (change given to guests) from revenue", () => {
    const rev = accrualRevenue([bk({ checkin: "2026-06-01", checkout: "2026-06-02", totalRoom: 1000 })], "2026-06-01", "2026-06-01");
    const is = incomeStatement(rev, expenseLedger(records), { EGP: -200, USD: 10 });
    expect(is.EGP).toEqual({ revenue: 800, fx: -200, expenses: 50, net: 750, margin: 93.8 });
    expect(is.USD.revenue).toBe(10);
  });
});

describe("CSV export", () => {
  it("adds a BOM, quotes and neutralises formulas", () => {
    const s = toCSV(["a", "b"], [["=HYPERLINK(1)", -5], ['x,"y"', null]]);
    expect(s.startsWith("\uFEFF")).toBe(true);
    expect(s).toContain("'=HYPERLINK(1),-5");
    expect(s).toContain('"x,""y""",');
  });
});

import { describeAuditEvent } from "../domain/accounting";
describe("audit trail in accountant language", () => {
  it("flags deletions, paid reductions, price cuts and handover edits as sensitive", () => {
    expect(describeAuditEvent({ tbl: "bookings", action: "delete", old_val: { guest_name: "X", room: 101, total_room: 500, amount_paid: 0 } })).toMatchObject({ kind: "مسح حجز", level: "high" });
    expect(describeAuditEvent({ tbl: "bookings", action: "update", old_val: { amount_paid: 500, total_room: 500 }, new_val: { amount_paid: 100, total_room: 500 } })).toMatchObject({ kind: "تقليل المدفوع", level: "high" });
    expect(describeAuditEvent({ tbl: "bookings", action: "update", old_val: { amount_paid: 0, total_room: 900 }, new_val: { amount_paid: 0, total_room: 500 } })).toMatchObject({ kind: "تخفيض سعر", level: "high" });
    expect(describeAuditEvent({ tbl: "bookings", action: "update", old_val: { status: "مؤكد" }, new_val: { status: "ملغي" } })).toMatchObject({ kind: "إلغاء حجز", level: "high" });
    const h = describeAuditEvent({ tbl: "shift_records", action: "update", old_val: { handover: { EGP: 1000 }, hotel_id: 2 }, new_val: { handover: { EGP: 500 }, hotel_id: 2 } });
    expect(h).toMatchObject({ kind: "تعديل عهدة", level: "high", hotelId: 2 });
    expect(h.text).toContain("EGP: 1000 ← 500");
    expect(describeAuditEvent({ tbl: "bookings", action: "update", old_val: { amount_paid: 0, total_room: 500 }, new_val: { amount_paid: 200, total_room: 500 } }).level).toBe("info");
  });
});

import { electronicPayments } from "../domain/accounting";
describe("electronic and online payments with their details", () => {
  it("lists every non-cash ledger line with sender details and flags missing ones", () => {
    const records = [rec({ date: "2026-06-01", shiftKey: "morning", rows: [
      { room: 101, collectionAmt: 500, collectionMethod: "فيزا", collectionCurrency: "EGP", paymentDetails: { senderNumber: "4111111111111234" } },
      { room: 102, collectionAmt: 300, collectionMethod: "فودافون كاش", collectionCurrency: "EGP", paymentDetails: { senderName: "منى", senderNumber: "01012345678" } },
      { room: 103, collectionAmt: 200, collectionMethod: "تحويل بنكي / انستاباي", collectionCurrency: "EGP", paymentDetails: {} },
      { room: 104, collectionAmt: 900, collectionMethod: "كاش", collectionCurrency: "EGP" },
    ] })];
    const e = electronicPayments(records, [], "2026-06-01", "2026-06-01");
    expect(e.lines).toHaveLength(3);
    expect(e.lines[0].number).toBe("****1234");
    expect(e.lines[1]).toMatchObject({ name: "منى", number: "01012345678", missing: false });
    expect(e.lines[2].missing).toBe(true);
    expect(e.missing).toBe(1);
    expect(e.byMethod.find((m) => m.method === "فيزا").total.EGP).toBe(500);
  });
  it("groups online-paid bookings by platform with the room amount the platform owes", () => {
    const list = [
      bk({ checkin: "2026-06-02", checkout: "2026-06-04", totalRoom: 2000, source: "Booking.com", paymentDetails: { onlinePaid: true, ref: "BK-77" } }),
      bk({ checkin: "2026-06-03", checkout: "2026-06-04", totalRoom: 100, currency: "USD", source: "Expedia", paymentDetails: { onlinePaid: true, onlineRoomAmount: 80 } }),
      bk({ checkin: "2026-06-03", checkout: "2026-06-04", totalRoom: 999, source: "Booking.com", status: "ملغي", paymentDetails: { onlinePaid: true } }),
      bk({ checkin: "2026-06-03", checkout: "2026-06-04", totalRoom: 999 }),
    ];
    const e = electronicPayments([], list, "2026-06-01", "2026-06-30");
    expect(e.online).toHaveLength(2);
    expect(e.online[0]).toMatchObject({ platform: "Booking.com", amount: 2000, ref: "BK-77", nights: 2 });
    expect(e.byPlatform.find((p) => p.platform === "Expedia").total.USD).toBe(80);
  });
});

describe("تبديل عملة في اليومية", () => {
  const fxRec = {
    date: "2026-06-01", shiftKey: "morning", staffName: "st", handover: { EGP: 1000, USD: 0 }, rows: [], cafeteria: {}, cafeteriaRows: [],
    hotelRows: [
      { room: "فندق", expenseAmt: 30, expenseCurrency: "EGP", expenseCategory: "صيانة", collectionAmt: "" },
      { room: "تبديل عملة", kind: "fx", fxDir: "out", fxAmt: 500, collectionAmt: -500, collectionMethod: "كاش", collectionCurrency: "EGP", collectionDesc: "باقي غرفة 601" },
      { room: "تبديل عملة", kind: "fx", fxDir: "in", fxAmt: 10, collectionAmt: 10, collectionMethod: "كاش", collectionCurrency: "USD", collectionDesc: "بدّل ١٠ دولار" },
    ],
  };
  it("shows up in the collections journal under its own place", () => {
    const j = collectionsJournal([fxRec]);
    expect(j.items.filter((x) => x.where === "تبديل عملة والبواقي").map((x) => x.amount)).toEqual([-500, 10]);
  });
  it("sums per currency and per side", () => {
    expect(fxTotals([fxRec])).toEqual({ net: { EGP: -500, USD: 10 }, out: { EGP: 500 }, in: { USD: 10 } });
  });
  it("moves the cash drawer", () => {
    const c = cashBook([fxRec]);
    expect(c.rows[0].closing).toEqual({ EGP: 470, USD: 10 });
  });
});

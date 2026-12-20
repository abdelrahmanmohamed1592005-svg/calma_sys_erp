/* تقارير محاسبية (زي اللي بتطلع من سيستم حسابات) - حسابات بحتة من غير واجهة.
   قواعد عامة:
   - كل عملة لوحدها، من غير أي تحويل (نفس باقي السيستم).
   - الإيراد على أساس الاستحقاق: إيراد الغرفة بيتوزّع على الليالي، وكل ليلة بتتحسب في يومها
     (حجز من ٣٠ لـ ٢ في الشهر = ليلتين في الشهر الأول وليلة في التاني).
   - الخدمات (غسيل/كافيتيريا/جولات/بيك أب/رسوم فيزا) بتتحسب يوم آخر ليلة في الإقامة، والدخول المبكر يوم الدخول.
   - الفلوس اللي اتحصّلت فعلاً (الخزينة) من اليوميات - ده "الأساس النقدي"، والاتنين بيتعرضوا جنب بعض. */
import { bookingGrandTotal, onlineRoomCovered, isVisaMethod, normalizeLast4, bookingDueLines, computeShiftTotals, refundDueAmount, EXTRA_KEYS, currencyKeysOf } from "./money";
import { addDays, nightsBetween } from "./dates";
import { SHIFTS } from "./constants";

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const add = (obj, cur, v) => { if (!v) return; obj[cur] = r2((obj[cur] || 0) + v); };
const SHIFT_ORDER = Object.fromEntries(SHIFTS.map((s, i) => [s.key, i]));
const shiftLabel = (k) => SHIFTS.find((s) => s.key === k)?.label || k;
export const SERVICE_LABELS = { laundry: "غسيل", cafeteria: "كافيتيريا", tours: "جولات", pickup: "بيك أب", visaFee: "رسوم فيزا", early: "دخول مبكر" };

const isCancelled = (b) => b.status === "ملغي";
const curOf = (b) => b.currency || "EGP";
/* آخر ليلة في الإقامة (يوم الخروج - ١)، وحجز يوم واحد (دخول = خروج) بيتحسب يوم الدخول */
const lastNight = (b) => (b.checkout > b.checkin ? addDays(b.checkout, -1) : b.checkin);

/* كل ليلة في الإقامة جوه الفترة [from, to] (الاتنين داخلين) */
function nightsInRange(b, from, to) {
  const out = [];
  const n = nightsBetween(b.checkin, b.checkout);
  if (n <= 0) return out;
  const start = b.checkin > from ? b.checkin : from;
  const endExcl = b.checkout <= addDays(to, 1) ? b.checkout : addDays(to, 1);
  for (let d = start; d < endExcl; d = addDays(d, 1)) out.push(d);
  return out;
}

/* ١) الإيراد المستحق للفترة: { byCurrency, daily, bySource, roomNights, bookings }
   byCurrency[cur] = { room, laundry, cafeteria, tours, pickup, visaFee, early, total }
   - الحجز الأونلاين: سعر الغرفة إيراد برضه (بإجماليه، والمنصة بتحاسب على عمولتها) ومتعلّم onlineRoom لوحده.
   - الخدمات بعملة تانية (otherCharges) بتتحسب في عملتها. */
export function accrualRevenue(bookings, from, to) {
  const byCurrency = {}, daily = {}, bySource = {};
  let roomNights = 0;
  const ids = new Set();
  const line = (cur) => (byCurrency[cur] = byCurrency[cur] || { room: 0, onlineRoom: 0, laundry: 0, cafeteria: 0, tours: 0, pickup: 0, visaFee: 0, early: 0, total: 0 });
  const day = (d) => (daily[d] = daily[d] || { date: d, roomNights: 0, revenue: {} });
  const src = (b) => { const k = b.source || "غير محدد"; return (bySource[k] = bySource[k] || { source: k, bookings: 0, roomNights: 0, revenue: {} }); };
  (bookings || []).forEach((b) => {
    if (isCancelled(b) || !b.checkin || !b.checkout) return;
    const cur = curOf(b);
    const n = nightsBetween(b.checkin, b.checkout);
    const nights = nightsInRange(b, from, to);
    const perNight = n > 0 ? (Number(b.totalRoom) || 0) / n : 0;
    const online = onlineRoomCovered(b);
    let touched = false;
    nights.forEach((d) => {
      touched = true;
      const L = line(cur); L.room = r2(L.room + perNight); L.total = r2(L.total + perNight);
      if (online) L.onlineRoom = r2(L.onlineRoom + online / n);
      const D = day(d); D.roomNights += 1; add(D.revenue, cur, perNight);
      const S = src(b); S.roomNights += 1; add(S.revenue, cur, perNight);
      roomNights += 1;
    });
    // دخول مبكر: يوم الدخول
    const early = b.earlyCheckin?.applied ? Number(b.earlyCheckin.fee) || 0 : 0;
    if (early && b.checkin >= from && b.checkin <= to) {
      touched = true;
      const L = line(cur); L.early = r2(L.early + early); L.total = r2(L.total + early);
      add(day(b.checkin).revenue, cur, early); add(src(b).revenue, cur, early);
    }
    // الخدمات: يوم آخر ليلة
    const ln = lastNight(b);
    if (ln >= from && ln <= to) {
      const ex = b.extras || {};
      [...EXTRA_KEYS, "visaFee"].forEach((k) => {
        const v = Number(ex[k]) || 0; if (!v) return;
        touched = true;
        const L = line(cur); L[k] = r2(L[k] + v); L.total = r2(L.total + v);
        add(day(ln).revenue, cur, v); add(src(b).revenue, cur, v);
      });
      Object.entries(b.otherCharges || {}).forEach(([c, ch]) => {
        EXTRA_KEYS.forEach((k) => {
          const v = Number(ch?.[k]) || 0; if (!v) return;
          touched = true;
          const L = line(c); L[k] = r2(L[k] + v); L.total = r2(L.total + v);
          add(day(ln).revenue, c, v); add(src(b).revenue, c, v);
        });
      });
    }
    if (touched) { ids.add(b.id); if (b.checkin >= from && b.checkin <= to) src(b).bookings += 1; }
  });
  return {
    byCurrency, roomNights, bookings: ids.size,
    daily: Object.values(daily).sort((a, b) => (a.date < b.date ? -1 : 1)),
    bySource: Object.values(bySource).sort((a, b) => b.roomNights - a.roomNights),
  };
}

/* ٢) مؤشرات الأداء الفندقية: نسبة الإشغال، متوسط سعر الليلة (ADR)، الإيراد لكل غرفة متاحة (RevPAR)، متوسط مدة الإقامة.
   ADR وRevPAR لكل عملة لوحدها (إيراد الغرف بالعملة دي ÷ الليالي المباعة بيها / ÷ الغرف المتاحة). */
export function hotelKpis(bookings, from, to, roomsCount) {
  const days = nightsBetween(from, to) + 1;
  const available = Math.max(0, (Number(roomsCount) || 0) * days);
  const nightsByCur = {}, roomRevByCur = {};
  let sold = 0;
  const stays = [];
  (bookings || []).forEach((b) => {
    if (isCancelled(b) || !b.checkin || !b.checkout) return;
    const n = nightsBetween(b.checkin, b.checkout);
    const k = nightsInRange(b, from, to).length;
    if (k) {
      const cur = curOf(b);
      sold += k; nightsByCur[cur] = (nightsByCur[cur] || 0) + k;
      add(roomRevByCur, cur, ((Number(b.totalRoom) || 0) / n) * k);
    }
    if (b.checkin >= from && b.checkin <= to && n > 0) stays.push(n);
  });
  const adr = {}, revpar = {};
  Object.keys(roomRevByCur).forEach((c) => {
    adr[c] = nightsByCur[c] ? r2(roomRevByCur[c] / nightsByCur[c]) : 0;
    revpar[c] = available ? r2(roomRevByCur[c] / available) : 0;
  });
  return {
    days, available, sold,
    occupancy: available ? Math.round((sold / available) * 1000) / 10 : 0,
    adr, revpar, roomRevenue: roomRevByCur,
    alos: stays.length ? Math.round((stays.reduce((s, n) => s + n, 0) / stays.length) * 10) / 10 : 0,
    arrivals: stays.length,
  };
}

/* ٣) أعمار ديون النزلاء (حسابات مدينة) في تاريخ معيّن:
   - "مقيم حاليًا": لسه ماخرجش. بعد الخروج: ٠-٧ / ٨-٣٠ / ٣١-٦٠ / أكتر من ٦٠ يوم من يوم الخروج.
   - حجوزات مستقبلية مش داخلة هنا (دي في العرابين). */
export const AGING_BUCKETS = [
  { key: "inhouse", label: "مقيم حاليًا" },
  { key: "d0_7", label: "٠ - ٧ أيام" },
  { key: "d8_30", label: "٨ - ٣٠ يوم" },
  { key: "d31_60", label: "٣١ - ٦٠ يوم" },
  { key: "d60p", label: "أكتر من ٦٠ يوم" },
];
export function receivablesAging(bookings, asOf) {
  const totals = Object.fromEntries(AGING_BUCKETS.map((b) => [b.key, {}]));
  const grand = {};
  const items = [];
  (bookings || []).forEach((b) => {
    if (isCancelled(b) || !b.checkin || b.checkin > asOf) return;
    const lines = bookingDueLines(b);
    if (!lines.length) return;
    const inHouse = b.checkout > asOf && b.status !== "تم تسجيل الخروج";
    const age = inHouse ? 0 : Math.max(0, nightsBetween(b.checkout, asOf));
    const bucket = inHouse ? "inhouse" : age <= 7 ? "d0_7" : age <= 30 ? "d8_30" : age <= 60 ? "d31_60" : "d60p";
    lines.forEach((l) => { add(totals[bucket], l.currency, l.due); add(grand, l.currency, l.due); });
    items.push({ id: b.id, code: b.code, room: b.room, guestName: b.guestName, phone: b.phone, source: b.source, checkin: b.checkin, checkout: b.checkout, age, bucket, lines, hotelId: b.hotelId });
  });
  items.sort((a, b) => b.age - a.age);
  return { totals, grand, items };
}

/* ٤) عرابين / دفعات مقدمة (التزام على الفندق): فلوس اتحصّلت على حجوزات لسه مادخلتش بعد تاريخ معيّن. */
export function advanceDeposits(bookings, asOf) {
  const total = {};
  const items = [];
  (bookings || []).forEach((b) => {
    if (isCancelled(b) || !b.checkin || b.checkin <= asOf) return;
    const paid = Number(b.amountPaid) || 0;
    const other = Object.entries(b.otherPaid || {}).filter(([, v]) => Number(v) > 0);
    if (paid <= 0 && !other.length) return;
    if (paid > 0) add(total, curOf(b), paid);
    other.forEach(([c, v]) => add(total, c, Number(v)));
    items.push({ id: b.id, code: b.code, room: b.room, guestName: b.guestName, checkin: b.checkin, checkout: b.checkout, currency: curOf(b), paid, grandTotal: bookingGrandTotal(b), method: b.paymentMethod, online: !!b.paymentDetails?.onlinePaid, hotelId: b.hotelId });
  });
  items.sort((a, b) => (a.checkin < b.checkin ? -1 : 1));
  return { total, items };
}

/* ٥) الإلغاءات والمرتجعات: كل حجز ملغي تاريخ دخوله في الفترة + أي رد فلوس اتعمل في الفترة (بتاريخ الرد). */
export function cancellationsAndRefunds(bookings, from, to) {
  const toMs = new Date(addDays(to, 1) + "T00:00:00").getTime(), fromMs = new Date(from + "T00:00:00").getTime();
  const cancelled = [], refunds = [];
  const sums = { lostRevenue: {}, kept: {}, refunded: {}, pending: {} };
  (bookings || []).forEach((b) => {
    const cur = curOf(b);
    if (isCancelled(b) && b.checkin >= from && b.checkin <= to) {
      const paid = Number(b.amountPaid) || 0;
      const pending = refundDueAmount(b);
      const refunded = Number(b.refundedAmount) || 0;
      const kept = b.refundPending ? 0 : paid;
      add(sums.lostRevenue, cur, bookingGrandTotal(b)); add(sums.kept, cur, kept); add(sums.pending, cur, pending);
      cancelled.push({ id: b.id, code: b.code, room: b.room, guestName: b.guestName, source: b.source, checkin: b.checkin, checkout: b.checkout, currency: cur, value: bookingGrandTotal(b), paid, kept, pending, refunded, hotelId: b.hotelId });
    }
    const ra = Number(b.refundedAmount) || 0;
    if (ra > 0 && b.refundedAt && b.refundedAt >= fromMs && b.refundedAt < toMs) {
      add(sums.refunded, cur, ra);
      refunds.push({ id: b.id, code: b.code, room: b.room, guestName: b.guestName, currency: cur, amount: ra, by: b.refundedBy, at: b.refundedAt, status: b.status, hotelId: b.hotelId });
    }
  });
  return { cancelled, refunds, sums };
}

const sortRecords = (records) => (records || []).slice().sort((a, b) =>
  (a.hotelId ?? 1) - (b.hotelId ?? 1) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (SHIFT_ORDER[a.shiftKey] ?? 9) - (SHIFT_ORDER[b.shiftKey] ?? 9));

/* كل صفوف اليومية (غرف + كافيتيريا + بنود الفندق) بمكانها */
function recordLines(r) {
  const out = [];
  (r.rows || []).forEach((x) => out.push({ where: `غرفة ${x.room}`, x }));
  if (r.cafeteria) out.push({ where: "كافيتيريا (مبيعات)", x: r.cafeteria });
  (r.cafeteriaRows || []).forEach((x) => out.push({ where: x.kind === "staff" ? "كافيتيريا (استاف)" : "كافيتيريا (نزلاء)", x }));
  (r.hotelRows || []).forEach((x) => out.push({ where: x.kind === "fx" ? "تبديل عملة والبواقي" : "فندق", x }));
  return out;
}

/* ٧) دفتر المصروفات التفصيلي: كل بند مصروف في الفترة بتاريخه وشيفته والموظف وبنده */
export function expenseLedger(records) {
  const items = [];
  const byCategory = {}, total = {};
  sortRecords(records).forEach((r) => recordLines(r).forEach(({ where, x }) => {
    const amt = Number(x.expenseAmt) || 0;
    if (amt <= 0) return;
    const cur = x.expenseCurrency || "EGP", cat = x.expenseCategory || "أخرى";
    byCategory[cat] = byCategory[cat] || {}; add(byCategory[cat], cur, amt); add(total, cur, amt);
    items.push({ date: r.date, shiftKey: r.shiftKey, shift: shiftLabel(r.shiftKey), staffName: r.staffName, where, desc: x.expenseDesc || "", category: cat, amount: amt, currency: cur, hotelId: r.hotelId ?? 1 });
  }));
  return { items, byCategory, total };
}

/* ٨) يومية التحصيلات التفصيلية: كل تحصيل (والمبالغ بالسالب = رد فلوس) بوسيلته */
export function collectionsJournal(records) {
  const items = [];
  const byMethod = {}, total = {};
  sortRecords(records).forEach((r) => recordLines(r).forEach(({ where, x }) => {
    const amt = Number(x.collectionAmt) || 0;
    if (!amt) return;
    const cur = x.collectionCurrency || "EGP", m = x.collectionMethod || "كاش";
    byMethod[m] = byMethod[m] || {}; add(byMethod[m], cur, amt); add(total, cur, amt);
    items.push({ date: r.date, shiftKey: r.shiftKey, shift: shiftLabel(r.shiftKey), staffName: r.staffName, where, desc: x.collectionDesc || "", method: m, amount: amt, currency: cur, refund: amt < 0, hotelId: r.hotelId ?? 1 });
  }));
  return { items, byMethod, total };
}

/* ٩) دفتر الخزينة (الكاش) شيفت بشيفت مع فروقات العهدة:
   رصيد أول المدة (العهدة المستلمة) + تحصيل كاش - مصاريف (لو من الخزينة) = الرصيد الدفتري.
   العهدة اللي سلّمها الشيفت اللي بعده مكتوبة بالإيد: لو أقل من الرصيد الدفتري = عجز، أكتر = زيادة. */
/* صافي تبديل العملة في الفترة لكل عملة (من اليوميات) */
export function fxTotals(records) {
  const net = {}, out = {}, inn = {};
  (records || []).forEach((r) => {
    const t = computeShiftTotals(r);
    Object.entries(t.fxNet || {}).forEach(([c, v]) => add(net, c, v));
    Object.entries(t.fxOut || {}).forEach(([c, v]) => add(out, c, v));
    Object.entries(t.fxIn || {}).forEach(([c, v]) => add(inn, c, v));
  });
  return { net, out, in: inn };
}

export function cashBook(records) {
  const rows = [];
  const variance = { shortage: {}, surplus: {} };
  const sorted = sortRecords(records);
  sorted.forEach((r, i) => {
    const t = computeShiftTotals(r);
    const opening = r.handover && typeof r.handover === "object" ? r.handover : { EGP: Number(r.handover) || 0 };
    const expensesFromDrawer = r.expenseFloat ? {} : t.totalExpenses;
    const next = sorted[i + 1] && (sorted[i + 1].hotelId ?? 1) === (r.hotelId ?? 1) ? sorted[i + 1] : null;
    const nextOpening = next ? (next.handover && typeof next.handover === "object" ? next.handover : { EGP: Number(next.handover) || 0 }) : null;
    const diff = {};
    if (nextOpening) {
      currencyKeysOf(t.closingCash, nextOpening).forEach((c) => {
        const d = r2((Number(nextOpening[c]) || 0) - (Number(t.closingCash[c]) || 0));
        if (Math.abs(d) > 0.004) { diff[c] = d; add(d < 0 ? variance.shortage : variance.surplus, c, Math.abs(d)); }
      });
    }
    rows.push({ date: r.date, shiftKey: r.shiftKey, shift: shiftLabel(r.shiftKey), staffName: r.staffName, hotelId: r.hotelId ?? 1, closed: !!r.closed,
      opening, cashIn: t.cashCollections, expenses: expensesFromDrawer, closing: t.closingCash, nextOpening, nextStaff: next?.staffName || null, diff });
  });
  return { rows, variance };
}

/* ٨أ) دفتر عهدة المصاريف (درج لوحده عن الإيراد): لكل شيفت شغال بنظام عهدة المصاريف -
   استلم من الشيفت اللي قبله + استلم من الإدارة − صرف = الباقي معاه، وبعدين اللي الشيفت اللي بعده استلمه فعلاً.
   التسليم جوه نفس اليوم بس (الليلي على يوم المسائي): آخر شيفت في اليوم بيرجّع الباقي للإدارة، والصبح بيبدأ من صفر.
   الفرق (بالسالب = عجز) بيتعلّم باسم الموظفين الاتنين. الشيفتات القديمة (المصاريف من الخزينة) مش هنا.
   totals: اللي الإدارة سلّمته للعهدة، والمصروف، واللي رجع للإدارة آخر اليوم، واللي لسه في إيد شيفت مفتوح. */
export function expenseFloatBook(records) {
  const rows = [];
  const totals = { received: {}, spent: {}, returned: {}, inHand: {}, shortage: {}, surplus: {} };
  const sorted = sortRecords(records).filter((r) => r.expenseFloat);
  sorted.forEach((r, i) => {
    const t = computeShiftTotals(r);
    const opening = r.expenseHandover || {}, received = r.expenseReceived || {}, spent = t.totalExpenses || {};
    const closing = t.expenseClosing || {};
    const nx = sorted[i + 1];
    const next = nx && (nx.hotelId ?? 1) === (r.hotelId ?? 1) && nx.date === r.date ? nx : null;
    const nextOpening = next ? (next.expenseHandover || {}) : null;
    const diff = {};
    if (!next) currencyKeysOf(closing).forEach((c) => add(r.closed ? totals.returned : totals.inHand, c, Number(closing[c]) || 0));
    if (nextOpening) {
      currencyKeysOf(closing, nextOpening).forEach((c) => {
        const d = r2((Number(nextOpening[c]) || 0) - (Number(closing[c]) || 0));
        if (Math.abs(d) > 0.004) { diff[c] = d; add(d < 0 ? totals.shortage : totals.surplus, c, Math.abs(d)); }
      });
    }
    currencyKeysOf(received).forEach((c) => add(totals.received, c, Number(received[c]) || 0));
    currencyKeysOf(spent).forEach((c) => add(totals.spent, c, Number(spent[c]) || 0));
    rows.push({ date: r.date, shiftKey: r.shiftKey, shift: shiftLabel(r.shiftKey), staffName: r.staffName, hotelId: r.hotelId ?? 1, closed: !!r.closed,
      opening, received, spent, closing, nextOpening, nextStaff: next?.staffName || null, diff, returnedToMgmt: !next && r.closed,
      overdrawn: currencyKeysOf(closing).some((c) => closing[c] < -0.004) });
  });
  return { rows, totals };
}

/* ٨ب) المدفوعات الإلكترونية بتفاصيلها:
   - lines: كل تحصيل غير كاش في اليوميات (فيزا / فودافون كاش / انستاباي / تحويل بنكي ...) بالتفاصيل اللي اتكتبت:
     فيزا = آخر ٤ أرقام الكارت، والتحويلات والمحافظ = اسم المرسل ورقمه. بند من غير تفاصيل متعلّم missing.
   - online: الحجوزات المدفوعة أونلاين للمنصة (تاريخ الدخول في الفترة) - المبلغ اللي المنصة المفروض تحوّله، حسب المنصة.
   كل المجاميع لكل وسيلة/منصة ولكل عملة لوحدها. */
export function electronicPayments(records, bookings, from, to) {
  const lines = [], byMethod = {}, online = [], byPlatform = {};
  let missing = 0;
  sortRecords(records).forEach((r) => recordLines(r).forEach(({ where, x }) => {
    const amt = Number(x.collectionAmt) || 0;
    const m = x.collectionMethod || "كاش";
    if (!amt || m === "كاش") return;
    const cur = x.collectionCurrency || "EGP", d = x.paymentDetails || {};
    const visa = isVisaMethod(m);
    const name = visa ? "" : String(d.senderName || "").trim();
    const number = visa ? (normalizeLast4(d.senderNumber) ? "****" + normalizeLast4(d.senderNumber) : "") : String(d.senderNumber || "").trim();
    const noDetails = amt > 0 && !number && !name;
    if (noDetails) missing += 1;
    byMethod[m] = byMethod[m] || { method: m, count: 0, total: {} };
    byMethod[m].count += 1; add(byMethod[m].total, cur, amt);
    lines.push({ date: r.date, shiftKey: r.shiftKey, shift: shiftLabel(r.shiftKey), staffName: r.staffName, where, desc: x.collectionDesc || "", method: m, name, number, ref: String(d.ref || "").trim(), amount: amt, currency: cur, refund: amt < 0, missing: noDetails, hotelId: r.hotelId ?? 1 });
  }));
  (bookings || []).forEach((b) => {
    if (isCancelled(b) || !b.paymentDetails?.onlinePaid || !b.checkin || b.checkin < from || b.checkin > to) return;
    const cur = curOf(b), amt = onlineRoomCovered(b), platform = b.source || "غير محدد";
    byPlatform[platform] = byPlatform[platform] || { platform, count: 0, nights: 0, total: {} };
    byPlatform[platform].count += 1; byPlatform[platform].nights += nightsBetween(b.checkin, b.checkout); add(byPlatform[platform].total, cur, amt);
    online.push({ id: b.id, code: b.code, guestName: b.guestName, room: b.room, platform, checkin: b.checkin, checkout: b.checkout, nights: nightsBetween(b.checkin, b.checkout), amount: amt, currency: cur, ref: String(b.paymentDetails?.ref || "").trim(), status: b.status, hotelId: b.hotelId });
  });
  online.sort((a, b) => (a.checkin < b.checkin ? -1 : a.checkin > b.checkin ? 1 : 0));
  return { lines, byMethod: Object.values(byMethod), online, byPlatform: Object.values(byPlatform), missing };
}

/* ١٠) قائمة الدخل المبسّطة لكل عملة: الإيراد المستحق - المصروفات = صافي الربح التشغيلي */
/* fx: صافي "تبديل العملة" لكل عملة من اليوميات (سالب = باقي/عملة اتصرفت للنزلاء) - بيتخصم من الإيراد */
export function incomeStatement(revenue, expenses, fx = {}) {
  const out = {};
  const curs = new Set([...Object.keys(revenue.byCurrency), ...Object.keys(expenses.total), ...Object.keys(fx || {}).filter((c) => Number(fx[c]))]);
  curs.forEach((c) => {
    const f = r2(Number(fx?.[c]) || 0);
    const rev = (revenue.byCurrency[c]?.total || 0) + f, exp = expenses.total[c] || 0;
    out[c] = { revenue: r2(rev), fx: f, expenses: r2(exp), net: r2(rev - exp), margin: rev ? Math.round(((rev - exp) / rev) * 1000) / 10 : 0 };
  });
  return out;
}

/* ملف CSV يفتح في Excel صح بالعربي (UTF-8 BOM). وحماية من "حقن المعادلات":
   خانة نصية بتبدأ بـ = + - @ بتتفتح في Excel كمعادلة - بنحط قبلها ' (الأرقام نفسها بتفضل أرقام). */
export function toCSV(headers, rows) {
  const cell = (v) => {
    if (v == null) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}


/* سجل التدقيق المالي (money_audit) بلغة المحاسب: كل حركة بنوعها ومستوى خطورتها.
   level: "high" = لازم تتراجع (مسح حجز، تقليل مدفوع، تخفيض سعر، تعديل عهدة)، "info" = عادي. */
const num = (v) => Number(v) || 0;
export function describeAuditEvent(e) {
  const o = e.old_val || {}, n = e.new_val || {};
  const base = { id: e.id, ts: e.ts, actor: e.actor || "النظام / محرر SQL", tbl: e.tbl, rowId: e.row_id, hotelId: n.hotel_id ?? o.hotel_id ?? null };
  if (e.tbl === "bookings") {
    const who = `${n.guest_name || o.guest_name || ""}${(n.room || o.room) ? " - غرفة " + (n.room || o.room) : ""}`;
    if (e.action === "insert") return { ...base, kind: "حجز جديد", level: "info", text: `${who} · ${n.checkin || ""} → ${n.checkout || ""} · ${num(n.total_room)} ${n.currency || ""}` };
    if (e.action === "delete") return { ...base, kind: "مسح حجز", level: "high", text: `${who} · ${o.checkin || ""} → ${o.checkout || ""} · ${num(o.total_room)} ${o.currency || ""} · مدفوع ${num(o.amount_paid)}` };
    const parts = [];
    let level = "info", kind = "تعديل حجز";
    if (n.status !== o.status && n.status === "ملغي") { kind = "إلغاء حجز"; level = "high"; }
    if (num(n.amount_paid) < num(o.amount_paid)) { kind = "تقليل المدفوع"; level = "high"; }
    else if (num(n.amount_paid) > num(o.amount_paid)) parts.push(`تحصيل ${num(n.amount_paid) - num(o.amount_paid)} ${n.currency || ""}`);
    if (num(n.total_room) < num(o.total_room)) { if (level !== "high") kind = "تخفيض سعر"; level = "high"; }
    if (n.status !== o.status) parts.push(`الحالة: ${o.status || "—"} ← ${n.status || "—"}`);
    if (num(n.total_room) !== num(o.total_room)) parts.push(`سعر الغرفة: ${num(o.total_room)} ← ${num(n.total_room)}`);
    if (num(n.amount_paid) !== num(o.amount_paid)) parts.push(`المدفوع: ${num(o.amount_paid)} ← ${num(n.amount_paid)}`);
    if (n.checkin !== o.checkin || n.checkout !== o.checkout) parts.push(`التواريخ: ${o.checkin}→${o.checkout} ← ${n.checkin}→${n.checkout}`);
    if (n.room !== o.room) parts.push(`الغرفة: ${o.room} ← ${n.room}`);
    return { ...base, kind, level, text: `${who}${parts.length ? " · " + parts.join(" · ") : ""}` };
  }
  if (e.tbl === "shift_records") {
    const label = `${n.date || o.date || ""} ${shiftLabel(n.shift_key || o.shift_key || "")} (${n.staff_username || o.staff_username || ""})`;
    if (e.action === "update" && JSON.stringify(o.handover || {}) !== JSON.stringify(n.handover || {})) {
      const curs = currencyKeysOf(o.handover || {}, n.handover || {});
      return { ...base, kind: "تعديل عهدة", level: "high", text: `${label} · ${curs.map((c) => `${c}: ${num(o.handover?.[c])} ← ${num(n.handover?.[c])}`).join(" · ")}` };
    }
    if (e.action === "update" && !o.closed && n.closed) return { ...base, kind: "قفل شيفت", level: "info", text: label };
    if (e.action === "update" && o.closed && !n.closed) return { ...base, kind: "فتح شيفت مقفول", level: "high", text: label };
    if (e.action === "delete") return { ...base, kind: "مسح يومية", level: "high", text: label };
    return { ...base, kind: e.action === "insert" ? "يومية جديدة" : "تعديل يومية", level: "info", text: label };
  }
  if (e.tbl === "staff_cafeteria") return { ...base, kind: "كافيتيريا استاف", level: e.action === "delete" ? "high" : "info", text: `${n.consumer_name || o.consumer_name || ""} · ${num(n.amount ?? o.amount)} ${n.currency || o.currency || ""} · مدفوع ${num(n.paid_amount ?? o.paid_amount)}` };
  if (e.tbl === "settlement") return { ...base, hotelId: n.hotel_id ?? null, kind: "تسوية أرصدة قديمة", level: "high", text: `${num(n.count)} حجز خرج لحد ${n.before || ""} · ${currencyKeysOf(n.totals || {}).map((c) => `${num(n.totals[c])} ${c}`).join(" + ")} · ${n.note || ""}` };
  if (e.tbl === "profiles") return { ...base, kind: "حسابات المستخدمين", level: "high", text: `${n.username || o.username || ""} · ${o.role || ""}${o.role !== n.role ? " ← " + (n.role || "") : ""}${o.active !== n.active ? (n.active ? " · اتفعّل" : " · اتوقف") : ""}` };
  return { ...base, kind: e.action, level: "info", text: "" };
}

import React, { useState, useEffect, useMemo } from "react";
import { AlertTriangle, Copy, Printer, Wallet, Receipt, Landmark, BedDouble } from "lucide-react";
import { DateRange, Logo, RoomName, stackLabels } from "./shared";
import { getBookingsOverlapping, bookingsWindowStart } from "../data/bookings";
import { emptyMoney, computeShiftTotals, trackBalances, methodTransactions, bookingDueLines, formatMoneyLines, onlineRoomCovered, directBookingPaymentsByMethod, fmt, money, currencyKeysOf, PAYMENT_METHODS, EXPENSE_CATEGORIES } from "../domain/money";
import { SHIFTS, GROUP_NAME } from "../domain/constants";
import { useHotel } from "../lib/hotelContext";
import { todayStr, shiftDayNow, addDays, arabicWeekday, arabicDateLong, nightsBetween } from "../domain/dates";
import { getJournaledBookingIds, getShiftRecordsInRange } from "../data/shifts";

/* مبلغ بأكتر من عملة: كل عملة في سطر لوحدها (اتجاهها من الشمال لليمين) عشان الأرقام والعملات ماتتلخبطش جوه النص العربي */
const curSuffix = (c) => (c === "EGP" ? "ج" : c === "USD" ? "$" : " " + c);
function MoneyLines({ obj }) {
  const cs = currencyKeysOf(obj);
  if (!cs.length) return <bdi dir="ltr">0</bdi>;
  return cs.map((c, i) => <bdi key={c} dir="ltr" style={{ display: "block", textAlign: "right", whiteSpace: "nowrap" }}>{i ? "+ " : ""}{money(obj, c)}{curSuffix(c)}</bdi>);
}
import { listStaffCafeteria, staffOwed } from "../data/staffCafeteria";
import { AccountingReports } from "./AccountingReports";

// أقصى مدة لتقرير الفترة - بيحمي الشاشة من فترة ضخمة (أو تاريخ غلط) تعلّقها.
const MAX_RANGE_DAYS = 366;
const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(new Date(s).getTime());

function addMoneyInto(target, source) {
  currencyKeysOf(source).forEach((c) => { target[c] = (target[c] || 0) + (source[c] || 0); });
}

function aggregateShifts(records) {
  const totalExpenses = emptyMoney(), totalCollections = emptyMoney(), cashCollections = emptyMoney();
  const byMethodCurrency = {}, byCategory = {};
  const flaggedShifts = [];
  const cafeteria = emptyMoney();      // الكافيتيريا (نزلاء + استاف) مفصولة عن فلوس الغرف في الإجماليات
  records.forEach((r) => {
    addMoneyInto(cafeteria, computeShiftTotals(r).cafeteriaCollections || {});
    const t = r.closed && r.totalCollections && r.byMethodCurrency ? { totalExpenses: r.totalExpenses, totalCollections: r.totalCollections, cashCollections: r.cashCollections, byMethodCurrency: r.byMethodCurrency, byCategory: r.byCategory } : computeShiftTotals(r);
    addMoneyInto(totalExpenses, t.totalExpenses || {});
    addMoneyInto(totalCollections, t.totalCollections || {});
    addMoneyInto(cashCollections, t.cashCollections || {});
    Object.entries(t.byMethodCurrency || {}).forEach(([m, obj]) => { byMethodCurrency[m] = byMethodCurrency[m] || emptyMoney(); addMoneyInto(byMethodCurrency[m], obj); });
    Object.entries(t.byCategory || {}).forEach(([cat, obj]) => { byCategory[cat] = byCategory[cat] || emptyMoney(); addMoneyInto(byCategory[cat], obj); });
    if (r.flagged) flaggedShifts.push(r);
  });
  const netCash = emptyMoney();
  currencyKeysOf(totalCollections, totalExpenses).forEach((c) => { netCash[c] = (totalCollections[c] || 0) - (totalExpenses[c] || 0); });
  // متابعة العهدة لكل وسيلة وعملة: عهدة أول شيفت + تحصيل الفترة - المصاريف + فرق أي عهدة اتكتبت بالإيد في شيفت لاحق
  // = رصيد آخر شيفت فعلاً (قبل كده عهدة الفيزا اللي موظف كتبها في شيفت بعده ماكانتش بتدخل في الإجمالي).
  const balances = trackBalances(records);
  return { totalExpenses, totalCollections, cashCollections, byMethodCurrency, byCategory, flaggedShifts, netCash, balances, cafeteria };
}

function aggregateBookings(bookings, fromDate, toDate, journaledIds) {
  const toDate2 = addDays(toDate, 1);
  // "المبالغ المتبقية على نزلاء" لازم تفضل مبنية على أي حجز شغال أو قريب من
  // الفترة المختارة (overlap) - ده رصيد مستحق لحظي، صح يتكرر ظهوره في كل
  // يوم لحد ما يُسدد.
  const inRange = bookings.filter((b) => b.status !== "ملغي" && b.checkin < toDate2 && (b.checkout > fromDate || (b.checkout === b.checkin && b.checkin >= fromDate)));
  // لكن "الإيراد" (الحجوزات الأونلاين + التحصيل المباشر حسب طريقة الدفع)
  // لازم يُحسب مرة واحدة بس لكل حجز، مش في كل يوم من أيام إقامته - وإلا
  // حجز ٣ ليالي هيتحسب ٣ مرات (يوم الدخول + يومين إقامة) لو جمعتي تقارير
  // أيام متتالية، وده كان بيضخّم الإيراد المُجمّع بشكل غير صحيح. الحل: نربط
  // الإيراد بتاريخ تسجيل الدخول نفسه بس (يوم واحد ثابت لكل حجز) بدل التداخل
  // مع كل أيام الإقامة.
  const revenueBookings = bookings.filter((b) => b.status !== "ملغي" && b.checkin >= fromDate && b.checkin < toDate2);
  const onlineBookings = revenueBookings.filter((b) => b.paymentDetails?.onlinePaid);
  const directBookings = revenueBookings.filter((b) => !b.paymentDetails?.onlinePaid);
  const grossRevenue = emptyMoney();
  const items = [];
  onlineBookings.forEach((b) => {
    // سعر الغرفة بس: الخدمات/الدخول المبكر على الحجز الأونلاين بيتحصّلوا في الفندق ويدخلوا من اليومية (متحسبوش مرتين)
    const gross = onlineRoomCovered(b);
    grossRevenue[b.currency] = (grossRevenue[b.currency] || 0) + gross;
    items.push({ id: b.id, room: b.room, guestName: b.guestName, checkin: b.checkin, checkout: b.checkout, currency: b.currency, gross, paymentDetails: b.paymentDetails });
  });
  // تحصيل الحجوزات اللي اتدفعت مباشر (مش أونلاين) حسب طريقة الدفع - دي
  // المبالغ اللي بتتسجل وقت "تسجيل تحصيل" على الحجز نفسه (فيزا/انستاباي/
  // فودافون كاش/تحويل بنكي...) ومش بتمر على يومية الشيفت، فلازم تتجمع هنا
  // عشان تظهر في التقرير.
  // حجز ملغي وعليه فلوس: مفيش رد فلوس، فالفلوس بتفضل متحصّلة فعلاً - بتتحسب هنا برضه (مش إيراد غرفة، لكن تحصيل حقيقي).
  const keptCancelled = bookings.filter((b) => b.status === "ملغي" && (Number(b.amountPaid) || 0) > 0 && b.checkin >= fromDate && b.checkin < toDate2);
  const byMethodCurrency = directBookingPaymentsByMethod([...directBookings, ...keptCancelled], journaledIds);
  // المبالغ المتبقية على النزلاء: للحجز المدفوع أونلاين، سعر الغرفة نفسه
  // متسوّى بالفعل عن طريق منصة الحجز (ده اللي قسم "الحجوزات الأونلاين" فوق
  // بيتابعه بالعمولة) - فمينفعش يفضل ظاهر كـ"متبقي" تاني هنا. اللي ممكن
  // يفضل متبقي بس هو أي خدمة إضافية (غسيل/كافيتيريا/جولات/بيك أب/دخول مبكر)
  // اتاخدت في الفندق ومتحصّلتش لسه - دي لوحدها المحسوبة هنا للحجز الأونلاين.
  // المتبقي لكل عملة لوحدها (عملة الحجز + خدمات بعملات تانية من غير تحويل)
  const outstanding = [];
  inRange.forEach((b) => {
    const lines = bookingDueLines(b);
    if (lines.length) outstanding.push({ ...b, dueLines: lines, onlineExtrasOnly: !!b.paymentDetails?.onlinePaid });
  });
  return { count: onlineBookings.length, totalCount: revenueBookings.length, grossRevenue, items, outstanding, byMethodCurrency };
}

export function ReportsPanel({ rooms: hotelRoomsProp, bookings: hotelBookingsProp, allRooms, allBookings, dataVersion, profile }) {
  const { hotels, hotel } = useHotel();
  // المدير العام بس يقدر يشوف تقرير مجمّع لكل فنادق الجروب؛ الباقي بيشوفوا الفندق المفتوح بس
  const canGroup = (profile?.role === "gm" || profile?.role === "dev") && hotels.filter((h) => h.active).length > 1;
  const [scope, setScope] = useState("hotel");
  const group = canGroup && scope === "all";
  const hotelScope = group ? "all" : hotel.id;
  const rooms = group ? (allRooms || hotelRoomsProp) : hotelRoomsProp;
  const loadedBookings = group ? (allBookings || hotelBookingsProp) : hotelBookingsProp;
  const reportTitleName = group ? `مجموعة ${GROUP_NAME} - كل الفنادق` : hotel.name;
  const [rangeMode, setRangeMode] = useState("day");
  // "ops" = التقرير التشغيلي (اليومية والخزينة)، "accounting" = التقارير المحاسبية (قائمة دخل، دفاتر، مديونيات، تدقيق)
  const [view, setView] = useState("ops");
  const [date, setDate] = useState(shiftDayNow());
  const [fromDate, setFromDate] = useState(addDays(shiftDayNow(), -6));
  const [toDate, setToDate] = useState(shiftDayNow());
  const [records, setRecords] = useState([]);
  const [globalJournaled, setGlobalJournaled] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copyText, setCopyText] = useState("");
  const [staffEntries, setStaffEntries] = useState([]);

  const effFrom = rangeMode === "day" ? date : fromDate;
  const effTo = rangeMode === "day" ? date : toDate;
  const rangeError = !isValidDate(effFrom) || !isValidDate(effTo)
    ? "اختار تاريخ صحيح"
    : effFrom > effTo ? "تاريخ البداية لازم يكون قبل تاريخ النهاية"
    : nightsBetween(effFrom, effTo) + 1 > MAX_RANGE_DAYS ? `أقصى فترة للتقرير ${MAX_RANGE_DAYS} يوم` : "";

  // الشاشة محمّلة آخر ٣ شهور بس: تقرير فترة أقدم بيجيب حجوزاتها من السيرفر
  const [olderBookings, setOlderBookings] = useState([]);
  useEffect(() => {
    let alive = true;
    const ws = bookingsWindowStart();
    if (rangeError || effFrom >= ws) { setOlderBookings([]); return undefined; }
    getBookingsOverlapping(effFrom, effTo).then((r) => { if (alive) setOlderBookings((r || []).filter((b) => hotelScope === "all" || (b.hotelId ?? 1) === hotelScope)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effFrom, effTo, hotelScope, dataVersion]);
  const bookings = useMemo(() => {
    if (!olderBookings.length) return loadedBookings;
    const have = new Set(loadedBookings.map((b) => b.id));
    return [...loadedBookings, ...olderBookings.filter((b) => !have.has(b.id))];
  }, [loadedBookings, olderBookings]);

  const loadedKeyRef = React.useRef(null);
  const [loadFailed, setLoadFailed] = useState(false);   // أي قراءة فشلت: الأرقام ممكن تكون ناقصة (مثلًا تحصيلات مش محسوبة) - لازم نقول ده بدل ما نعرض تقرير يبان كامل
  useEffect(() => {
    if (rangeError) { setLoading(false); return undefined; }
    let cancelled = false;
    // الشاشة بتتحدّث لوحدها (realtime كل ٦٠ ثانية): نفس التقرير مايتبدّلش بسبينر ويضيع مكان القراءة/الطباعة - السبينر لأول تحميل أو لتغيير اليوم/الفترة بس
    const loadKey = `${rangeMode}|${date}|${effFrom}|${effTo}|${hotelScope}`;
    const first = loadedKeyRef.current !== loadKey;
    (async () => {
      if (first) setLoading(true);
      const recs = await getShiftRecordsInRange(effFrom, effTo, hotelScope);
      const gj = await getJournaledBookingIds();
      const se = await listStaffCafeteria(hotelScope);
      if (se && !cancelled) setStaffEntries(se);
      if (cancelled) return;
      // فشل القراءة (null) مايتحولش لتقرير فاضي مضلّل - بنسيب آخر بيانات سليمة
      if (recs) setRecords(recs);
      if (gj) setGlobalJournaled(gj);
      setLoadFailed(!recs || !gj || !se);
      if (recs) loadedKeyRef.current = loadKey;
      setLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeMode, date, fromDate, toDate, dataVersion, hotelScope]);

  const agg = useMemo(() => aggregateShifts(records), [records]);
  // يومية كل شيفت في اليوم المختار (لكل فندق في التقرير المجمّع)
  const dayRecs = useMemo(() => (rangeMode === "day" ? records.filter((r) => r.date === date) : []), [records, rangeMode, date]);
  const dayRecord = (hid, key) => dayRecs.find((r) => (r.hotelId ?? 1) === hid && r.shiftKey === key) || null;
  // التقرير المجمّع بيعرض كمان أي فندق موقوف عنده يوميات في الفترة (من غير كده الأرقام الكلية ماتطابقش صفوف الملخص)
  const hotelsWithData = new Set(records.map((r) => r.hotelId ?? 1));
  const reportHotels = hotels.filter((h) => h.active || hotelsWithData.has(h.id));
  const dayHotels = group ? reportHotels : [hotel];
  // ملخص كل فندق لوحده (للمدير العام في التقرير المجمّع)
  const perHotel = useMemo(() => (group ? reportHotels.map((h) => ({ hotel: h, agg: aggregateShifts(records.filter((r) => (r.hotelId ?? 1) === h.id)) })) : []), [group, reportHotels, records]);
  // كل عمليات الفيزا/التحويلات في الفترة بتفاصيلها (آخر ٤ أرقام / اسم ورقم) من اليومية
  const nonCashTx = useMemo(() => {
    const out = [];
    records.forEach((r) => {
      const methods = new Set();
      [...(r.rows || []), r.cafeteria || {}, ...(r.cafeteriaRows || []), ...(r.hotelRows || [])].forEach((x) => { if (x.collectionMethod && x.collectionMethod !== "كاش" && (Number(x.collectionAmt) || 0) !== 0) methods.add(x.collectionMethod); });
      methods.forEach((m) => methodTransactions(r, m).forEach((t) => out.push({ ...t, method: m, date: r.date, shiftKey: r.shiftKey, staffName: r.staffName })));
    });
    return out;
  }, [records]);
  // تحصيل الكافيتيريا حسب المصدر (نزلاء / استاف / مبيعات مباشرة) من اليومية
  const cafeBySource = useMemo(() => {
    const out = { guest: emptyMoney(), staff: emptyMoney(), direct: emptyMoney() };
    records.forEach((r) => {
      (r.cafeteriaRows || []).forEach((x) => { const a = Number(x.collectionAmt) || 0; if (a) { const t = out[x.kind === "staff" ? "staff" : "guest"]; const c = x.collectionCurrency || "EGP"; t[c] = (t[c] || 0) + a; } });
      const d = r.cafeteria || {}; const a = Number(d.collectionAmt) || 0; if (a) { const c = d.collectionCurrency || "EGP"; out.direct[c] = (out.direct[c] || 0) + a; }
    });
    return out;
  }, [records]);
  const staffOpen = useMemo(() => {
    const g = {};
    staffEntries.filter((e) => staffOwed(e) > 0).forEach((e) => { const k = e.consumerName + "|" + e.currency; (g[k] = g[k] || { name: e.consumerName, currency: e.currency, owed: 0, count: 0 }); g[k].owed += staffOwed(e); g[k].count += 1; });
    return Object.values(g);
  }, [staffEntries]);
  const staffPeriod = useMemo(() => staffEntries.filter((e) => e.day >= effFrom && e.day <= effTo), [staffEntries, effFrom, effTo]);
  // أي حجز تحصيله اتسجل فعليًا في يومية شيفت ضمن السجلات دي (تلقائيًا من
  // بلوك الغرف/شاشة الحجوزات - انظر appendBookingCollection في data/shifts.js)
  // بنستبعده من "تحصيل الحجوزات المباشر" تحت عشان ميتحسبش مرتين (مرة من
  // اليومية ومرة من قيمة amountPaid على الحجز نفسها).
  const journaledBookingIds = useMemo(() => {
    const set = new Set();
    records.forEach((r) => (r.bookingCollections || []).forEach((e) => { if (e.bookingId) set.add(e.bookingId); }));
    // + أي حجز اتسجّل تحصيله في أي يومية (حتى لو تاريخها برّه الفترة دي)
    if (globalJournaled) globalJournaled.forEach((id) => set.add(id));
    return set;
  }, [records, globalJournaled]);
  const bAgg = useMemo(() => aggregateBookings(bookings, effFrom, effTo, journaledBookingIds), [bookings, effFrom, effTo, journaledBookingIds]);
  // دمج تحصيل اليومية (كاش غالبًا) مع تحصيل الحجوزات المباشر بطرق الدفع
  // التانية (فيزا/انستاباي/فودافون كاش/تحويل بنكي...) عشان "التحصيل حسب
  // طريقة الدفع" و"إجمالي التحصيل" يعكسوا الصورة الحقيقية كاملة.
  const combinedByMethodCurrency = useMemo(() => {
    const out = {};
    Object.entries(agg.byMethodCurrency).forEach(([m, obj]) => { out[m] = { ...obj }; });
    Object.entries(bAgg.byMethodCurrency).forEach(([m, obj]) => {
      out[m] = out[m] || {};
      Object.entries(obj).forEach(([c, v]) => { out[m][c] = (out[m][c] || 0) + v; });
    });
    return out;
  }, [agg, bAgg]);
  const combinedTotalCollections = useMemo(() => {
    const out = { ...agg.totalCollections };
    Object.values(bAgg.byMethodCurrency).forEach((obj) => {
      currencyKeysOf(obj).forEach((c) => { out[c] = (out[c] || 0) + (obj[c] || 0); });
    });
    return out;
  }, [agg, bAgg]);
  const reportCurrencies = useMemo(() => currencyKeysOf(agg.totalCollections, agg.totalExpenses, agg.netCash, combinedTotalCollections), [agg, combinedTotalCollections]);
  // قائمة وسائل الدفع المعروضة في التقرير: القائمة الحالية (PAYMENT_METHODS)
  // + أي اسم وسيلة دفع قديم فعليًا موجود في البيانات نفسها (مثلاً "انستاباي"
  // أو "تحويل بنكي" من قبل الدمج) - عشان حجوزات/شيفتات قديمة بالاسم القديم
  // تفضل تظهر في التقرير بدل ما تختفي لمجرد إننا دمجنا الاسمين في قائمة
  // الاختيار الجديدة.
  const allMethods = useMemo(() => {
    const set = new Set(PAYMENT_METHODS);
    Object.keys(combinedByMethodCurrency || {}).forEach((m) => set.add(m));
    Object.keys(agg.balances || {}).forEach((m) => set.add(m));
    Object.keys(agg.byMethodCurrency || {}).forEach((m) => set.add(m));
    return Array.from(set);
  }, [combinedByMethodCurrency, agg]);
  const daySpan = rangeError ? 1 : Math.max(1, nightsBetween(effFrom, effTo) + 1);
  const avgOccupancy = useMemo(() => {
    if (rangeError || !rooms.length) return 0;
    let sum = 0, d = effFrom, n = 0;
    while (n < daySpan) { const active = bookings.filter((b) => b.status !== "ملغي" && b.checkin <= d && d < b.checkout).length; sum += active / rooms.length; d = addDays(d, 1); n++; }
    return Math.round((sum / daySpan) * 100);
  }, [bookings, effFrom, daySpan, rooms.length, rangeError]);

  function moneyLine(obj, currencies) { const cs = currencies || currencyKeysOf(obj); return cs.length ? cs.map((c) => `\u2066${money(obj, c)}${curSuffix(c)}\u2069`).join(" + ") : "0"; }   // نص التقرير المبعوت: كل مبلغ معزول الاتجاه

  function buildSummaryText() {
    let txt = `تقرير ${reportTitleName}\n${rangeMode === "day" ? `${arabicWeekday(date)} ${arabicDateLong(date)}` : `من ${fromDate} إلى ${toDate}`}\n\n`;
    if (rangeMode === "day") { dayHotels.forEach((h) => SHIFTS.forEach((s) => { const r = dayRecord(h.id, s.key); const lbl = group ? `${h.name} - ${s.label}` : s.label; if (!r) { txt += `${lbl}: لا يوجد سجل\n`; return; } const t = r.closed ? r : computeShiftTotals(r); txt += `${lbl} (${r.staffName}) — ${r.closed ? "مقفول" : "مفتوح"}\nتحصيل: ${moneyLine(t.totalCollections)} | مصاريف: ${moneyLine(t.totalExpenses)} | رصيد الخزينة: ${moneyLine(t.closingCash)}\n`; if (r.flagged) txt += `تنبيه متابعة: ${r.shiftNotes || "—"}\n`; txt += `\n`; })); }
    txt += `إجمالي التحصيل: ${moneyLine(combinedTotalCollections)}\nإجمالي المصاريف: ${moneyLine(agg.totalExpenses)}\nصافي التحصيل بعد المصاريف: ${moneyLine(agg.netCash)}\n`;
    allMethods.forEach((m) => { const obj = combinedByMethodCurrency[m]; if (obj && currencyKeysOf(obj).length) txt += `  - ${m}: ${moneyLine(obj)}\n`; });
    txt += `إيراد الحجوزات الأونلاين: ${moneyLine(bAgg.grossRevenue)}\nنسبة الإشغال: ${avgOccupancy}%`;
    if (staffOpen.length) txt += `\nاستاف عليهم فلوس للكافيتيريا: ${staffOpen.map((g) => `${g.name} ${fmt(g.owed)} ${g.currency}`).join("، ")}`;
    return txt;
  }
  async function copySummary() { const t = buildSummaryText(); setCopyText(t); try { await navigator.clipboard.writeText(t); } catch { /* مفيش clipboard */ } }

  return (
    <div className="cx-page">
      <div className="cx-no-print" style={{ marginBottom: 14, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {canGroup && (
          <div style={{ display: "flex", gap: 6 }} role="group" aria-label="نطاق التقرير">
            <button className={"cx-btn " + (!group ? "cx-btn-gold" : "cx-btn-outline")} onClick={() => setScope("hotel")}>{hotel.name}</button>
            <button className={"cx-btn " + (group ? "cx-btn-gold" : "cx-btn-outline")} data-testid="report-scope-all" onClick={() => setScope("all")}>كل فنادق {GROUP_NAME}</button>
          </div>
        )}
        <div style={{ display: "flex", gap: 6 }} role="group" aria-label="نوع التقرير">
          <button className={"cx-btn " + (view === "ops" ? "cx-btn-gold" : "cx-btn-outline")} data-testid="report-view-ops" onClick={() => setView("ops")}>التقرير التشغيلي</button>
          <button className={"cx-btn " + (view === "accounting" ? "cx-btn-gold" : "cx-btn-outline")} data-testid="report-view-accounting" onClick={() => setView("accounting")}>التقارير المحاسبية</button>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button className={"cx-btn " + (rangeMode === "day" ? "cx-btn-gold" : "cx-btn-outline")} onClick={() => setRangeMode("day")}>يوم واحد</button>
          <button className={"cx-btn " + (rangeMode === "range" ? "cx-btn-gold" : "cx-btn-outline")} onClick={() => setRangeMode("range")}>فترة</button>
        </div>
        {rangeMode === "day" ? (
          <div><label style={{ fontSize: 12.5, color: "var(--muted)", display: "block" }}>التاريخ</label><input className="cx-input" type="date" style={{ width: 170 }} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        ) : (<>
          <div><label style={{ fontSize: 12.5, color: "var(--muted)", display: "block" }}>من</label><input className="cx-input" type="date" style={{ width: 160 }} value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></div>
          <div><label style={{ fontSize: 12.5, color: "var(--muted)", display: "block" }}>إلى</label><input className="cx-input" type="date" style={{ width: 160 }} value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
        </>)}
        <button className="cx-btn cx-btn-gold" onClick={() => window.print()}><Printer size={13} /> طباعة التقرير</button>
      </div>

      {loadFailed && !rangeError && !loading && <div className="cx-no-print" data-testid="report-load-warning" style={{ background: "#FBE2E4", color: "var(--rust)", fontWeight: 700, fontSize: 13.5, padding: "8px 12px", borderRadius: 8, margin: "8px 0" }}>⚠ تعذر تحميل جزء من البيانات (مشكلة اتصال) - الأرقام دي ممكن تكون ناقصة. حدّث الصفحة قبل ما تعتمد عليها أو تطبعها.</div>}
      {rangeError ? <div style={{ padding: "2rem 1rem", textAlign: "center", color: "var(--rust)", fontSize: 14 }}>{rangeError}</div> : loading ? <div style={{ padding: "3rem 1rem", textAlign: "center", color: "var(--muted)" }}>جارِ التحميل...</div> : (
        <>
          {/* ترويسة التقرير المطبوع - بتظهر بس وقت الطباعة/التصدير كـ PDF،
              مش في الشاشة، عشان الورقة تطلع شكل رسمي باسم الفندق والفترة
              وتاريخ الإصدار ومين أصدره. */}
          <div className="cx-print-only cx-print-header">
            <div className="cx-print-head-row">
              <div className="cx-print-brand">
                <Logo size={30} />
                <div className="cx-print-hotel-name">{reportTitleName}</div>
              </div>
              <div className="cx-print-meta">
                <div className="cx-print-title">{view === "accounting" ? "تقرير محاسبي" : "تقرير مالي وتشغيلي"}</div>
                <div>{rangeMode === "day" ? `${arabicWeekday(date)} ${arabicDateLong(date)}` : `من ${fromDate} إلى ${toDate}`}</div>
                <div>تاريخ الإصدار: {arabicDateLong(todayStr())}{profile?.name ? ` · أُعِد بواسطة: ${profile.name}` : ""}</div>
              </div>
            </div>
            <div className="cx-print-rule" />
          </div>

          {view === "accounting" ? (
            <AccountingReports records={records} bookings={bookings} roomsCount={rooms.length} from={effFrom} to={effTo} hotels={hotels} group={group} hotelId={hotel.id}
              canAudit={["gm", "dev", "accounts"].includes(profile?.role)} />
          ) : (<>

          {rangeMode === "day" && (
            <div style={{ overflowX: "auto", marginBottom: 14 }}>
              <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13, minWidth: 700 }}>
                <thead><tr><th className="cx-th">الشيفت</th><th className="cx-th">الموظف</th><th className="cx-th">الحالة</th><th className="cx-th">التحصيل</th><th className="cx-th">المصاريف</th><th className="cx-th">رصيد الخزينة</th><th className="cx-th">متابعة</th></tr></thead>
                <tbody>
                  {dayHotels.flatMap((h) => SHIFTS.map((s) => { const r = dayRecord(h.id, s.key); const lbl = group ? `${h.name} - ${s.label}` : s.label; if (!r) return (<tr key={h.id + s.key}><td>{lbl}</td><td colSpan={6} style={{ color: "var(--muted)" }}>لا يوجد سجل</td></tr>); const t = r.closed ? r : computeShiftTotals(r);
                    return (<tr key={h.id + s.key}><td>{lbl}</td><td>{r.staffName}</td><td>{r.closed ? "مقفول" : "مفتوح"}</td><td><MoneyLines obj={t.totalCollections} /></td><td><MoneyLines obj={t.totalExpenses} />{r.expenseFloat && <div data-testid="report-expense-closing" style={{ fontSize: 11.5, color: "var(--muted)" }}>باقي عهدة المصاريف: <MoneyLines obj={t.expenseClosing || computeShiftTotals(r).expenseClosing} /></div>}</td><td style={{ fontWeight: 700 }}><MoneyLines obj={t.closingCash} /></td><td>{r.flagged ? <AlertTriangle size={14} color="#A8503B" /> : "—"}</td></tr>);
                  }))}
                </tbody>
              </table>
            </div>
          )}

          {group && (
            <div className="cx-card" style={{ padding: 12, marginBottom: 14 }} data-testid="report-per-hotel">
              <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 6, color: "var(--ink)" }}>ملخص كل فندق</div>
              <div style={{ overflowX: "auto" }}><table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13 }}><thead><tr><th className="cx-th">الفندق</th><th className="cx-th">التحصيل</th><th className="cx-th">المصاريف</th><th className="cx-th">الصافي</th></tr></thead>
                <tbody>{perHotel.map(({ hotel: h, agg: a }) => <tr key={h.id}><td style={{ fontWeight: 700 }}>{h.name}</td><td><MoneyLines obj={a.totalCollections} /></td><td><MoneyLines obj={a.totalExpenses} /></td><td><MoneyLines obj={a.netCash} /></td></tr>)}</tbody></table></div>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 6 }}>التحصيل هنا من اليوميات؛ الأرقام التفصيلية تحت مجمّعة لكل الفنادق. اختار فندق من الزرار فوق لتقريره لوحده.</div>
            </div>
          )}

          <div className="cx-report-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginBottom: 14 }}>
            <div className="cx-card" style={{ padding: "14px 16px", display: "flex", gap: 12, alignItems: "center" }}><span className="cx-ico ic-green" aria-hidden="true"><Wallet size={19} /></span><div style={{ minWidth: 0 }}><div style={{ fontSize: 13, color: "var(--muted)" }}>إجمالي التحصيل</div><div style={{ fontWeight: 800, fontSize: 16 }}><MoneyLines obj={combinedTotalCollections} /></div></div></div>
            <div className="cx-card" style={{ padding: "14px 16px", display: "flex", gap: 12, alignItems: "center" }}><span className="cx-ico ic-red" aria-hidden="true"><Receipt size={19} /></span><div style={{ minWidth: 0 }}><div style={{ fontSize: 13, color: "var(--muted)" }}>إجمالي المصاريف</div><div style={{ fontWeight: 800, fontSize: 16 }}><MoneyLines obj={agg.totalExpenses} /></div></div></div>
            <div className="cx-card" style={{ padding: "14px 16px", display: "flex", gap: 12, alignItems: "center" }}><span className="cx-ico ic-teal" aria-hidden="true"><Landmark size={19} /></span><div style={{ minWidth: 0 }}><div style={{ fontSize: 13, color: "var(--muted)" }}>صافي التحصيل بعد المصاريف</div><div style={{ fontWeight: 800, fontSize: 16, color: "var(--teal)" }}><MoneyLines obj={agg.netCash} /></div></div></div>
            <div className="cx-card" style={{ padding: "14px 16px", display: "flex", gap: 12, alignItems: "center" }}><span className="cx-ico ic-indigo" aria-hidden="true"><BedDouble size={19} /></span><div style={{ minWidth: 0 }}><div style={{ fontSize: 13, color: "var(--muted)" }}>متوسط نسبة الإشغال</div><div style={{ fontWeight: 800, fontSize: 20 }}>{avgOccupancy}%</div></div></div>
          </div>

          <div className="cx-card" style={{ padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 2, color: "var(--ink)" }}>التحصيل حسب طريقة الدفع والعملة</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 6 }}>كل تحصيل أو رد فلوس بيتسجّل من اليومية تلقائيًا.</div>
            <div style={{ overflowX: "auto" }}><table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13 }}><thead><tr><th className="cx-th">طريقة الدفع</th>{reportCurrencies.map((c) => <th className="cx-th" key={c}>{c}</th>)}</tr></thead><tbody>{allMethods.filter((m) => reportCurrencies.some((c) => Math.abs(Number(combinedByMethodCurrency[m]?.[c]) || 0) > 0.004)).map((m) => <tr key={m}><td>{m}</td>{reportCurrencies.map((c) => <td key={c}>{money(combinedByMethodCurrency[m], c)}</td>)}</tr>)}</tbody></table></div>
          </div>

          {allMethods.some((m) => currencyKeysOf(agg.balances?.[m]?.opening, agg.balances?.[m]?.closing, m === "كاش" ? agg.cashCollections : agg.byMethodCurrency?.[m]).length > 0) && (
            <div className="cx-card" data-testid="balances-table" style={{ padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 2, color: "var(--ink)" }}>متابعة العهدة والتحصيل حسب وسيلة الدفع والعملة</div>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 6 }}>"الإجمالي دلوقتي" = رصيد آخر شيفت في الفترة (بالعهدة اللي فاتح الشيفت كتبها).</div>
              <div style={{ overflowX: "auto" }}>
                <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13 }}>
                  <thead><tr><th className="cx-th">الوسيلة</th><th className="cx-th">العملة</th><th className="cx-th">كانت قبل</th><th className="cx-th">حصلت في الفترة</th><th className="cx-th">مصاريف الفترة</th><th className="cx-th">الإجمالي دلوقتي</th></tr></thead>
                  <tbody>
                    {allMethods.flatMap((m) => {
                      const isCash = m === "كاش";
                      const bal = agg.balances?.[m] || { opening: {}, closing: {}, adjust: {} };
                      const collected = isCash ? agg.cashCollections : agg.byMethodCurrency?.[m];
                      const curs = currencyKeysOf(bal.opening, bal.closing, collected);
                      return curs.map((cur) => (
                        <tr key={m + cur}>
                          <td>{m}</td>
                          <td>{cur}</td>
                          <td>{money(bal.opening, cur)}</td>
                          <td>{money(collected, cur)}</td>
                          <td>{isCash ? money(agg.totalExpenses, cur) : "—"}</td>
                          <td style={{ fontWeight: 800, color: "var(--teal)" }}>{money(bal.closing, cur)}</td>
                        </tr>
                      ));
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {nonCashTx.length > 0 && (
            <div className="cx-card" data-testid="report-noncash-tx" style={{ padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 2, color: "var(--ink)" }}>تفاصيل عمليات الفيزا والتحويلات</div>
              <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 6 }}>كل عملية بتفاصيلها: الفيزا بآخر 4 أرقام من الكارت، والتحويل (فودافون كاش / انستاباي / بنكي) باسم المرسل ورقمه.</div>
              <div style={{ overflowX: "auto" }}>
                <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13, minWidth: 640 }}>
                  <thead><tr><th className="cx-th">التاريخ</th><th className="cx-th">الشيفت</th><th className="cx-th">الوسيلة</th><th className="cx-th">التفاصيل</th><th className="cx-th">الجهة</th><th className="cx-th">المبلغ</th></tr></thead>
                  <tbody>{nonCashTx.map((t, i) => (
                    <tr key={i}><td style={{ whiteSpace: "nowrap" }}><bdi dir="ltr" className="cx-rn">{t.date}</bdi></td><td>{SHIFTS.find((x) => x.key === t.shiftKey)?.label}</td><td>{t.method}</td><td dir="ltr" style={{ textAlign: "right" }}>{t.details || "—"}</td><td>{t.where}</td><td style={{ fontWeight: 700 }}>{fmt(t.amount)} {t.currency}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}

          {(currencyKeysOf(cafeBySource.guest, cafeBySource.staff, cafeBySource.direct).length > 0 || staffPeriod.length > 0 || staffOpen.length > 0) && (
            <div className="cx-card" data-testid="report-cafeteria" style={{ padding: 12, marginBottom: 14 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6 }}>الكافيتيريا</div>
              <div className="cx-report-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginBottom: 8 }}>
                <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>تحصيل من النزلاء</div><div style={{ fontWeight: 800 }}><MoneyLines obj={cafeBySource.guest} /></div></div>
                <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>سداد الاستاف</div><div style={{ fontWeight: 800 }}><MoneyLines obj={cafeBySource.staff} /></div></div>
                <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>مبيعات مباشرة</div><div style={{ fontWeight: 800 }}><MoneyLines obj={cafeBySource.direct} /></div></div>
              </div>
              {staffPeriod.length > 0 && (
                <div style={{ overflowX: "auto", marginBottom: 8 }}>
                  <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13, minWidth: 520 }}>
                    <thead><tr><th className="cx-th">التاريخ</th><th className="cx-th">الموظف</th><th className="cx-th">البيان</th><th className="cx-th">المبلغ</th><th className="cx-th">اتدفع</th><th className="cx-th">الباقي</th></tr></thead>
                    <tbody>{staffPeriod.map((e) => <tr key={e.id}><td>{e.day}</td><td>{e.consumerName}</td><td>{e.description || "—"}</td><td>{fmt(e.amount)} {e.currency}</td><td>{fmt(e.paidAmount)}</td><td style={{ fontWeight: 700, color: staffOwed(e) > 0 ? "var(--rust)" : "var(--sage)" }}>{staffOwed(e) > 0 ? fmt(staffOwed(e)) : "مسدّد"}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {staffOpen.length > 0 && (
                <div data-testid="report-staff-owed" style={{ border: "1px solid var(--rust)", borderRadius: 8, padding: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--rust)", marginBottom: 4 }}>استاف عليهم فلوس للكافيتيريا (رصيد حالي)</div>
                  {staffOpen.map((g) => <div key={g.name + g.currency} style={{ fontSize: 13, display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--hair)", padding: "3px 0" }}><span>{g.name} <span style={{ color: "var(--muted)", fontSize: 12 }}>({g.count} استهلاك)</span></span><b style={{ color: "var(--rust)" }}>{fmt(g.owed)} {g.currency}</b></div>)}
                </div>
              )}
            </div>
          )}

          {Object.keys(agg.byCategory).length > 0 && <div className="cx-card" style={{ padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6 }}>المصاريف حسب البند</div>
            <div style={{ overflowX: "auto" }}><table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13 }}><thead><tr><th className="cx-th">البند</th>{reportCurrencies.map((c) => <th className="cx-th" key={c}>{c}</th>)}</tr></thead><tbody>{Object.keys(agg.byCategory).filter((c) => reportCurrencies.some((cur) => Math.abs(Number(agg.byCategory[c]?.[cur]) || 0) > 0.004)).sort((a, b) => EXPENSE_CATEGORIES.indexOf(a) - EXPENSE_CATEGORIES.indexOf(b)).map((c) => <tr key={c}><td>{c}</td>{reportCurrencies.map((cur) => <td key={cur}>{money(agg.byCategory[c], cur)}</td>)}</tr>)}</tbody></table></div>
          </div>}

          {bAgg.count > 0 && (
          <div className="cx-card" style={{ padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 15.5, fontWeight: 700, marginBottom: 2, color: "var(--ink)" }}>الحجوزات الأونلاين ({bAgg.count} حجز مدفوع أونلاين من إجمالي {bAgg.totalCount} حجز في الفترة)</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>الحجوزات المدفوعة أونلاين (سعر الغرفة بس - الخدمات بتتحصّل في الفندق وبتدخل في التحصيل فوق).</div>
            <div className="cx-report-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, marginBottom: 12 }}>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>إجمالي الحجوزات الأونلاين</div><div style={{ fontWeight: 800 }}><MoneyLines obj={bAgg.grossRevenue} /></div></div>
            </div>
            {bAgg.items.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 13, minWidth: 620 }}>
                  <thead><tr><th className="cx-th">الغرفة / النزيل</th><th className="cx-th">التواريخ</th><th className="cx-th">الإجمالي</th><th className="cx-th">ملاحظة / تأكيد الحجز</th></tr></thead>
                  <tbody>
                    {bAgg.items.map((it) => (
                      <tr key={it.id}>
                        <td><RoomName rooms={rooms} number={it.room} /> · <span className="cx-iso">{it.guestName}</span></td>
                        <td style={{ whiteSpace: "nowrap" }}><DateRange from={it.checkin} to={it.checkout} /></td>
                        <td>{fmt(it.gross)} {it.currency}</td>
                        <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{it.paymentDetails?.ref || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: "var(--muted)" }}>مفيش حجوزات متحددة كـ"مدفوعة أونلاين" في الفترة دي.</div>
            )}
          </div>
          )}

          {/* قسم مستقل تمامًا وبعيد عن الحجوزات الأونلاين - سعر الغرفة
              للحجز المدفوع أونلاين متسوّى بالفعل عن طريق المنصة فمبيظهرش هنا
              كمتبقي؛ اللي بيظهر بس هو خدمات إضافية (غسيل/كافيتيريا/جولات/
              بيك أب/دخول مبكر) متحصّلتش لسه، لأي حجز سواء أونلاين أو مباشر. */}
          {bAgg.outstanding.length > 0 && (
            <div className="cx-card" style={{ padding: 12, marginBottom: 14, borderColor: "var(--rust)" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 8, color: "var(--rust)" }}>مبالغ متبقية على نزلاء ({bAgg.outstanding.length})</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {bAgg.outstanding.map((b) => (
                  <div key={b.id} style={{ fontSize: 13, display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--hair)", padding: "4px 0" }}>
                    <span><RoomName rooms={rooms} number={b.room} /> · <span className="cx-iso">{b.guestName}</span> {b.onlineExtrasOnly && <span style={{ color: "var(--muted)", fontSize: 12 }}>(خدمات إضافية - الحجز مدفوع أونلاين)</span>}</span>
                    <span style={{ color: "var(--rust)", fontWeight: 700 }}><bdi dir="ltr">{formatMoneyLines(b.dueLines)}</bdi></span>
                  </div>
                ))}
              </div>
            </div>
          )}


          {agg.flaggedShifts.length > 0 && (
            <div className="cx-card" style={{ padding: 12, marginBottom: 14, borderColor: "var(--rust)" }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6, color: "var(--rust)" }}>شيفتات فيها ملاحظات متابعة</div>
              {agg.flaggedShifts.map((r) => <div key={r.date + r.shiftKey} style={{ fontSize: 13, padding: "4px 0", borderBottom: "1px solid var(--hair)" }}><bdi dir="ltr" className="cx-rn">{r.date}</bdi> — {SHIFTS.find((s) => s.key === r.shiftKey)?.label} ({r.staffName}): {r.shiftNotes || "بدون تفاصيل"}</div>)}
            </div>
          )}

          <button className="cx-btn cx-btn-outline cx-no-print" onClick={copySummary}><Copy size={14} /> نسخ الملخص</button>
          {copyText && <textarea className="cx-textarea" readOnly value={copyText} rows={8} style={{ marginTop: 10 }} onFocus={(e) => e.target.select()} />}

          </>)}

          {/* تذييل الطباعة: خانة توقيع/ختم المسؤول، وسطر صغير بيوضح إن
              التقرير متولد أوتوماتيك من نظام مجموعة H&S - شكل ورقة رسمية. */}
          <div className="cx-print-only cx-print-footer">
            <div className="cx-print-sign">
              <span>توقيع المسؤول: ______________________</span>
              <span>الختم:</span>
            </div>
            <div className="cx-print-generated">تم إصدار هذا التقرير أوتوماتيكيًا من نظام مجموعة H&S للفنادق</div>
          </div>
        </>
      )}
    </div>
  );
}

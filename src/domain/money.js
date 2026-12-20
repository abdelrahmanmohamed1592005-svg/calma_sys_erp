// العملات دي بس اللي النظام بيتعامل بيها - مثبّتة في قوائم اختيار في كل
// مكان فيه عملة (مش نص حر تاني)، ونفس الخمسة مقيّدة في قاعدة البيانات
// (bookings_currency_chk في schema.sql).
export const COMMON_CURRENCIES = ["EGP", "USD", "EUR", "SAR", "GBP"];
export const CURRENCY_LABEL = { EGP: "جنيه", USD: "دولار", EUR: "يورو", SAR: "ريال سعودي", GBP: "جنيه إسترليني" };
// "انستاباي" و"تحويل بنكي" وسيلة واحدة فعليًا (انستاباي هو تحويل بنكي) -
// دمجناهم في خيار واحد بدل ما يظهروا كاختيارين مختلفين. لو فيه حجوزات/شيفتات
// قديمة مسجلة بأي من الاسمين القديمين لوحده، تفضل تتعرض بنص القيمة المحفوظة
// زي ما هي (مش نص حر مقيّد في قاعدة البيانات)، بس أي اختيار جديد من دلوقتي
// هيكون بالاسم المدمج ده بس.
export const PAYMENT_METHODS = ["كاش", "فيزا", "تحويل بنكي / انستاباي", "فودافون كاش"];
// لازم نفضل نتعرف على الاسمين القديمين (قبل الدمج) في حجوزات/شيفتات قديمة
// فعلاً مسجلة بيهم، عشان قسم "تفاصيل التحويل المباشر" ميختفيش منها.
export const ONLINE_METHODS = ["فيزا", "تحويل بنكي / انستاباي", "فودافون كاش", "انستاباي", "تحويل بنكي"];

/* قائمة اختيار وسيلة الدفع اللي تعرض القيمة المحفوظة فعليًا حتى لو كانت
   باسم قديم (قبل دمج انستاباي/تحويل بنكي) مش موجود في PAYMENT_METHODS
   الجديدة - من غيرها الـ <select> هيعرض فاضي لحجز/صف قديم من غير ما يغيّر
   القيمة المحفوظة فعليًا. */
export function methodOptionsFor(currentValue) {
  return currentValue && !PAYMENT_METHODS.includes(currentValue) ? [...PAYMENT_METHODS, currentValue] : PAYMENT_METHODS;
}
export const EXPENSE_CATEGORIES = ["كهرباء ومياه", "مشتريات ومطبخ", "صيانة", "مرتبات وحوافز", "نظافة", "أخرى"];

export const HOTEL_ROW_LABEL = "فندق";
/* "تبديل عملة" في اليومية: باقي اتردّ لنزيل أو عملة اتبدّلت لنزيل - كله من درج الإيرادات (الخزينة)، مش من عهدة المصاريف ومش مصروف.
   العملية الواحدة سطر واحد في الشاشة: "استلمت" (مبلغ + عملة) و"إديت" (مبلغ + عملة)، والموظف بيكتب الرقمين على مزاجه (مفيش سعر صرف).
   بتتخزّن جوه hotel_rows بـ kind "fx" كبندين بنفس fxId (بند لكل عملة - نفس حساب القاعدة من غير أي تغيير):
   الاستلام = مبلغ موجب بيزوّد الدرج، والإدّى = مبلغ سالب بيتخصم من الدرج. بنود قديمة من غير fxId بتتعرض كعملية بطرف واحد. */
export const FX_ROW_LABEL = "تبديل عملة والبواقي";
export const isFxRow = (r) => !!r && r.kind === "fx";
/* المبلغ اللي بيدخل الحساب من اتجاه العملية والمبلغ المكتوب (دايمًا كاش) */
export function fxCollectionAmt(dir, amt) {
  const a = Math.abs(Number(amt) || 0);
  if (!a) return "";
  return dir === "in" ? a : -a;
}
const newFxId = () => "fx" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fxSideRow = (id, dir) => ({ ...emptyLedgerRow(FX_ROW_LABEL), kind: "fx", fxId: id, fxDir: dir, fxAmt: "", collectionMethod: "كاش", collectionCurrency: "EGP" });
/* عملية جديدة فاضية: استلمت + إديت */
export function emptyFxOp() { const id = newFxId(); return { id, legacy: false, in: fxSideRow(id, "in"), out: fxSideRow(id, "out") }; }
/* بنود تبديل العملة (بالترتيب) => عمليات { id, in, out } */
export function fxOpsOf(fxRows) {
  const ops = [], byId = new Map();
  (fxRows || []).forEach((r, i) => {
    const side = r.fxDir === "in" ? "in" : "out";
    let op = r.fxId ? byId.get(r.fxId) : null;
    if (!op || op[side]) {
      op = { id: r.fxId || "legacy-" + i, legacy: !r.fxId, in: null, out: null };
      if (r.fxId && !byId.has(r.fxId)) byId.set(r.fxId, op);
      ops.push(op);
    }
    op[side] = r;
  });
  return ops;
}
export const fxOpsToRows = (ops) => ops.flatMap((o) => [o.in, o.out].filter(Boolean));
/* تعديل عملية: patch = { inAmt, inCur, outAmt, outCur, desc, notes } - أي خانة مش موجودة بتفضل زي ما هي */
export function patchFxOp(op, patch) {
  const id = op.legacy ? newFxId() : op.id;
  const side = (dir, row, amtKey, curKey) => {
    const n = { ...(row || fxSideRow(id, dir)), kind: "fx", fxId: id, fxDir: dir, collectionMethod: "كاش" };
    if (patch[amtKey] !== undefined) n.fxAmt = patch[amtKey];
    if (patch[curKey] !== undefined) n.collectionCurrency = patch[curKey];
    if (patch.desc !== undefined) n.collectionDesc = patch.desc;
    if (patch.notes !== undefined) n.notes = patch.notes;
    if (!n.collectionCurrency) n.collectionCurrency = "EGP";
    n.collectionAmt = fxCollectionAmt(dir, n.fxAmt);
    return n;
  };
  return { id, legacy: false, in: side("in", op.in, "inAmt", "inCur"), out: side("out", op.out, "outAmt", "outCur") };
}
export const emptyMoney = () => ({});
/* كل عملة اتسجل ليها أي مبلغ (عهدة/تحصيل/مصاريف) في أي مكان في السجل - مش
   بس جنيه ودولار. بيتستخدم عشان نعرض كارت لكل عملة استُخدمت فعليًا بدل
   عمودين ثابتين. */
export function currencyKeysOf(...moneyObjects) {
  const set = new Set();
  moneyObjects.forEach((m) => { if (m && typeof m === "object") Object.keys(m).forEach((k) => { if (k) set.add(k); }); });
  return Array.from(set).sort((a, b) => (a === "EGP" ? -1 : b === "EGP" ? 1 : a === "USD" ? -1 : b === "USD" ? 1 : a.localeCompare(b)));
}
export const emptyPaymentDetails = () => ({ senderName: "", senderNumber: "", ref: "", onlinePaid: false });

/* تفاصيل الدفع المطلوبة لكل وسيلة (مفيش "رقم عملية" ولا "اسم صاحب الكارت" تاني):
   - فيزا: آخر ٤ أرقام الكارت بس (بتتخزّن في senderNumber).
   - فودافون كاش / انستاباي / تحويل بنكي: اسم المرسل + رقم التليفون.
   - الكاش: مفيش تفاصيل.
   نفس الشكل (senderName/senderNumber) اللي كان متخزن قبل كده، فمفيش تغيير في
   قاعدة البيانات، والبيانات القديمة بتتعرض زي ما هي. */
export const isVisaMethod = (m) => m === "فيزا";
export const isTransferMethod = (m) => ONLINE_METHODS.includes(m) && m !== "فيزا";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
/* كل الأرقام في السيستم (فلوس، تواريخ، عدد) بالأرقام اللاتيني 0-9 - نفس اللي الموظف بيكتبه في الخانات */
export const NUM_LOCALE = "en-US";
export function toLatinDigits(v) { return String(v ?? "").replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))); }
export function normalizeLast4(v) { return toLatinDigits(v).replace(/\D/g, "").slice(-4); }
export function normalizePhone(v) { return toLatinDigits(v).replace(/[^\d+]/g, "").slice(0, 20); }
const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, n);

/* بتنضّف تفاصيل الدفع حسب الوسيلة وبترجّع الشكل الثابت (من غير أي خانة زيادة) */
export function cleanPaymentDetailsFor(method, d) {
  const base = emptyPaymentDetails();
  if (isVisaMethod(method)) return { ...base, senderNumber: normalizeLast4(d?.senderNumber) };
  if (isTransferMethod(method)) return { ...base, senderName: clip(d?.senderName, 120), senderNumber: normalizePhone(d?.senderNumber) };
  return base;
}
/* رسالة خطأ (نص) لو التفاصيل ناقصة/غلط لوسيلة الدفع دي، أو "" لو سليمة */
export function validatePaymentDetailsFor(method, d) {
  if (isVisaMethod(method)) return normalizeLast4(d?.senderNumber).length === 4 ? "" : "اكتب آخر 4 أرقام من الكارت (4 أرقام بالظبط)";
  if (isTransferMethod(method)) return normalizePhone(d?.senderNumber).replace(/\D/g, "").length >= 6 ? "" : "اكتب رقم التليفون اللي اتحوّل منه";
  return "";
}
/* نص مختصر لتفاصيل الدفع بيتعرض في اليومية والتقارير: ****1234 أو "الاسم · الرقم" */
export function describePaymentDetails(method, d) {
  if (!d) return "";
  if (isVisaMethod(method)) { const n = normalizeLast4(d.senderNumber); return n ? `****${n}` : ""; }
  if (ONLINE_METHODS.includes(method)) return [d.senderName, d.senderNumber].map((x) => String(x || "").trim()).filter(Boolean).join(" · ");
  return "";
}
/* تفاصيل متطابقة؟ (بتفرّق بين كارتين أو محفظتين مختلفتين عشان ماتتدمجش في صف واحد) */
export function sameDetails(method, a, b) {
  if (!ONLINE_METHODS.includes(method)) return true;
  return describePaymentDetails(method, a) === describePaymentDetails(method, b);
}
export const emptyLedgerRow = (room) => ({
  room, expenseDesc: "", expenseAmt: "", expenseCategory: "أخرى", expenseCurrency: "EGP",
  collectionDesc: "", collectionAmt: "", collectionMethod: "كاش", collectionCurrency: "EGP",
  paymentDetails: emptyPaymentDetails(), notes: "",
});

export function fmt(n) {
  return (Number(n) || 0).toLocaleString(NUM_LOCALE);
}

export function money(obj, cur) {
  return fmt(obj?.[cur] || 0);
}

export function freshShiftRecord(date, shiftKey, staffName, staffUsername, rooms, handover, methodHandover, expenseHandover) {
  return {
    date, shiftKey, staffName, staffUsername, handover: (handover && Object.keys(handover).length > 0) ? handover : { EGP: 0 },
    // عهدة المصاريف (قرار المالك): درج لوحده - المصاريف بتتصرف منه مش من الإيراد. اللي اتنقل من الشيفت اللي قبله + اللي الموظف استلمه
    expenseFloat: true, expenseHandover: expenseHandover && typeof expenseHandover === "object" ? expenseHandover : {}, expenseReceived: {},
    // عهدة وسائل الدفع التانية غير الكاش (فيزا/انستاباي/فودافون كاش/تحويل
    // بنكي...) - زي عهدة الكاش بالظبط، بس دي بتمثل قراءة جهاز الدفع (مثلاً)
    // في بداية الشيفت، بتتنقل تلقائيًا من رصيد إقفال الشيفت اللي فات.
    // الشكل: { "فيزا": { "EGP": 12000 }, ... }
    methodHandover: (methodHandover && Object.keys(methodHandover).length > 0) ? methodHandover : {},
    rows: rooms.map((r) => emptyLedgerRow(r.number)),
    cafeteria: emptyLedgerRow("كافيتيريا"),
    // تحصيل الكافيتيريا التلقائي: خدمات الكافيتيريا اللي اتحصّلت من نزلاء (من
    // بلوك الغرف/الحجوزات) وسداد الاستاف لمشروباتهم/أكلهم - كل بند صف بنفس
    // شكل صف اليومية، بيدخل في إجمالي التحصيل وطرق الدفع وعهدة الفيزا.
    cafeteriaRows: [],
    // بنود "مصاريف وإيرادات الفندق": مش مرتبطة بغرفة (كهرباء، إيجار قاعة، مشتريات...) - الموظف
    // بيضيف منها بنود حسب الحاجة، وبتدخل في إجماليات اليومية والتقارير زي باقي الصفوف.
    hotelRows: [emptyLedgerRow(HOTEL_ROW_LABEL)],
    // سجل داخلي بس (مش بيظهر في أي شاشة) بيحفظ أرقام الحجوزات اللي تحصيلها
    // اتضاف فعليًا لصف غرفتها في rows فوق (عن طريق appendBookingCollection في
    // data/shifts.js) - كل عنصر {id, bookingId}. الهدف الوحيد منه إن تقرير
    // "تحصيل الحجوزات بطرق الدفع الأخرى" في ReportsPanel.jsx مايحسبش نفس
    // المبلغ مرتين (مرة من rows هنا، ومرة تاني من amountPaid على الحجز نفسه).
    // التحصيل الفعلي نفسه موجود في خانة "التحصيل" العادية لصف الغرفة بالظبط
    // زي ما لو الموظف كتبها بإيده - مفيش جدول تاني مستقل.
    bookingCollections: [],
    shiftNotes: "", flagged: false, closed: false, closedBy: null, closedAt: null,
  };
}

/* بتضيف تحصيل (أو رد فلوس - amount سالب) حجز على صفوف اليومية العادية من
   غير ما تخلط وسائل دفع أو عملات مختلفة في نفس الخانة (صف الغرفة الواحد ليه
   وسيلة دفع وعملة واحدة بس):
   1) صف لنفس الغرفة بنفس وسيلة الدفع ونفس العملة => المبلغ بيتجمع عليه.
   2) لو مفيش، صف لنفس الغرفة فاضي تمامًا (من غير مبلغ ولا بيان) => بيتستخدم.
   3) لو مفيش، بنضيف صف جديد لنفس الغرفة في نفس الجدول (مش جدول تاني).
   بتتجاهل المبالغ الصفرية. بترجّع الصفوف الجديدة بس (من غير تعديل الأصل). */
export function applyCollectionToRows(rows, entry) {
  const amount = Number(entry.amount) || 0;
  if (amount === 0) return { rows, added: false };
  const label = `${entry.note || "تحصيل"}${entry.guestName ? " - " + entry.guestName : ""} (${amount > 0 ? "+" : ""}${amount} ${entry.currency})`;
  const isEmptyRow = (r) => (Number(r.collectionAmt) || 0) === 0 && !r.collectionDesc;
  const bid = entry.bookingId || null;
  // تفاصيل الدفع (آخر ٤ أرقام الفيزا / اسم ورقم المحوِّل) بتتنقل مع التحصيل لصف
  // اليومية نفسه - وكارتين أو محفظتين مختلفتين مابيتدمجوش في صف واحد.
  const details = entry.details ? { ...emptyPaymentDetails(), ...entry.details } : null;
  const sameMethod = (r) => r.collectionMethod === entry.method && r.collectionCurrency === entry.currency && (!details || sameDetails(entry.method, r.paymentDetails, details));
  // تحصيل كل حجز بيتسجّل في صف مستقل بتاعه (bookingId) - فتحصيل التسكين المكرر مابيتدمجش
  // مع تحصيل الحجز اللي كان قبله على نفس الغرفة، وبيبان لوحده في اليومية.
  let idx = -1;
  if (bid) idx = rows.findIndex((r) => r.room === entry.room && r.bookingId === bid && !isEmptyRow(r) && sameMethod(r));
  // من غير bookingId (تحصيل قديم/يدوي): السلوك القديم - بيتجمّع مع صف الغرفة بنفس الوسيلة والعملة
  else idx = rows.findIndex((r) => r.room === entry.room && !isEmptyRow(r) && sameMethod(r));
  if (idx === -1) idx = rows.findIndex((r) => r.room === entry.room && isEmptyRow(r) && !r.bookingId);
  const out = rows.slice();
  if (idx === -1) {
    out.push({ ...emptyLedgerRow(entry.room), ...(bid ? { bookingId: bid } : {}), collectionAmt: Math.round(amount * 100) / 100, collectionMethod: entry.method, collectionCurrency: entry.currency, collectionDesc: label, ...(details ? { paymentDetails: details } : {}) });
    return { rows: out, added: true };
  }
  const r = rows[idx];
  const wasEmpty = isEmptyRow(r);
  out[idx] = {
    ...r,
    ...(bid && !r.bookingId ? { bookingId: bid } : {}),
    collectionAmt: Math.round(((Number(r.collectionAmt) || 0) + amount) * 100) / 100,      // تقريب لخانتين (من غير 175.04000000000002)
    collectionMethod: entry.method,
    collectionCurrency: entry.currency,
    collectionDesc: r.collectionDesc ? `${r.collectionDesc} / ${label}` : label,
    ...(details && wasEmpty ? { paymentDetails: details } : {}),
  };
  return { rows: out, added: false };
}

/* تحصيل الكافيتيريا التلقائي (cafeteriaRows): كل صف بنفس شكل صف اليومية، وبيتعلّم
   بنوعه: kind = "guest" (خدمة كافيتيريا اتحصّلت من نزيل - مربوطة بالحجز) أو
   "staff" (استاف سدّد مشروباته/أكله). نفس الجهة + الوسيلة + العملة + التفاصيل
   بيتجمّعوا في صف واحد، وغير كده بيتضاف صف جديد (من غير ما نخلط وسايل دفع). */
export const CAFETERIA_ROW_LABEL = "كافيتيريا";
export function applyCafeteriaCollection(cafeteriaRows, entry) {
  const amount = Number(entry.amount) || 0;
  const list = cafeteriaRows || [];
  if (amount === 0) return { rows: list, added: false };
  const kind = entry.kind === "staff" ? "staff" : "guest";
  const key = kind === "staff" ? (entry.consumerKey || "") : (entry.bookingId || "");
  const details = entry.details ? { ...emptyPaymentDetails(), ...entry.details } : emptyPaymentDetails();
  const label = `${entry.note || "كافيتيريا"}${entry.who ? " - " + entry.who : ""} (${amount > 0 ? "+" : ""}${amount} ${entry.currency})`;
  const rowKey = (r) => (r.kind === "staff" ? (r.consumerKey || "") : (r.bookingId || ""));
  const idx = list.findIndex((r) => (r.kind || "guest") === kind && rowKey(r) === key && r.collectionMethod === entry.method && r.collectionCurrency === entry.currency && sameDetails(entry.method, r.paymentDetails, details));
  const out = list.slice();
  if (idx === -1) {
    out.push({
      ...emptyLedgerRow(CAFETERIA_ROW_LABEL), kind, ...(kind === "staff" ? { consumerKey: key } : { bookingId: key || undefined, guestRoom: entry.room }),
      who: entry.who || "", collectionAmt: amount, collectionMethod: entry.method, collectionCurrency: entry.currency, collectionDesc: label, paymentDetails: details,
    });
    return { rows: out, added: true };
  }
  const r = list[idx];
  out[idx] = { ...r, collectionAmt: Math.round(((Number(r.collectionAmt) || 0) + amount) * 100) / 100, collectionDesc: r.collectionDesc ? `${r.collectionDesc} / ${label}` : label };
  return { rows: out, added: false };
}

/* توزيع دفعة على حجز: الأول بتسدّد خدمات الكافيتيريا اللي لسه عليه (extras.cafeteria
   ناقص اللي اتسدّد منها extras.cafeteriaPaid)، والباقي لسعر الغرفة/باقي الرسوم.
   الجزء الأول بيروح لصف الكافيتيريا في اليومية تلقائيًا والتاني لصف الغرفة. */
export function splitPaymentForCafeteria(booking, amount) {
  const amt = Number(amount) || 0;
  if (amt <= 0) return { cafeteria: 0, rest: amt };
  const ex = booking?.extras || {};
  const outstanding = Math.max(0, (Number(ex.cafeteria) || 0) - (Number(ex.cafeteriaPaid) || 0));
  const cafeteria = Math.round(Math.min(amt, outstanding) * 100) / 100;
  return { cafeteria, rest: Math.round((amt - cafeteria) * 100) / 100 };       // تقريب لخانتين: مفيش كسور عشرية عائمة (6.199999...) في المبالغ
}
export function cafeteriaOutstanding(booking) {
  const ex = booking?.extras || {};
  return Math.max(0, (Number(ex.cafeteria) || 0) - (Number(ex.cafeteriaPaid) || 0));
}
/* كافيتيريا النزيل اللي لسه ماتحصّلتش لكل عملة: [{ currency, due }] - عملة الحجز (extras) + أي عملة تانية
   (otherCharges) عشان الخدمة بعملة غير عملة الحجز تظهر في الكافيتيريا زيها زي العادية. */
export function cafeteriaOutstandingLines(booking) {
  const lines = [];
  const main = Math.round(cafeteriaOutstanding(booking) * 100) / 100;
  if (main > 0) lines.push({ currency: booking.currency, due: main });
  for (const [cur, c] of Object.entries(booking?.otherCharges || {})) {
    const d = Math.round(Math.max(0, (Number(c?.cafeteria) || 0) - (Number(c?.cafeteriaPaid) || 0)) * 100) / 100;
    if (d > 0) lines.push({ currency: cur, due: d });
  }
  return lines;
}

/* المدير بيعدّل/يمسح كافيتيريا نزيل لسه ماتحصّلتش: المتبقي الجديد (due) بعملة معيّنة، واللي اتحصّل قبل كده بيفضل زي ما هو.
   بيرجّع extras و otherCharges الجديدين (المسح = due صفر = الكافيتيريا بقت قد اللي اتدفع بس). */
export function setGuestCafeteriaDue(booking, currency, due) {
  const d = Math.max(0, Math.round((Number(due) || 0) * 100) / 100);
  const extras = { ...(booking?.extras || {}) };
  const otherCharges = { ...(booking?.otherCharges || {}) };
  if (!currency || currency === booking?.currency) {
    extras.cafeteria = Math.round(((Number(extras.cafeteriaPaid) || 0) + d) * 100) / 100;
  } else {
    const c = { ...(otherCharges[currency] || {}) };
    c.cafeteria = Math.round(((Number(c.cafeteriaPaid) || 0) + d) * 100) / 100;
    otherCharges[currency] = c;
  }
  return { extras, otherCharges };
}

/* صفوف تحصيل (موجبة) بفيزا من غير آخر ٤ أرقام، أو بتحويل/فودافون من غير رقم - لازم
   تتكمّل قبل إقفال الشيفت عشان كل عملية تتتبّع. رد الفلوس (سالب) مستثنى. */
export function missingPaymentDetails(record) {
  const out = [];
  const check = (r, where) => {
    if ((Number(r.collectionAmt) || 0) <= 0) return;
    if (validatePaymentDetailsFor(r.collectionMethod, r.paymentDetails)) out.push({ where, method: r.collectionMethod });
  };
  (record.rows || []).forEach((r) => check(r, `غرفة ${r.room}`));
  check(record.cafeteria || {}, "كافيتيريا");
  (record.cafeteriaRows || []).forEach((r) => check(r, "كافيتيريا"));
  (record.hotelRows || []).forEach((r) => { if (!isFxRow(r)) check(r, "فندق"); });
  return out;
}

/* كل عمليات وسيلة دفع (غير الكاش) في سجل شيفت - بتتعرض في متابعة العهدة
   (فيزا: ****1234، تحويل: اسم · رقم) عشان كل تحصيل يبان بتفاصيله كاملة. */
export function methodTransactions(record, method) {
  const out = [];
  const take = (r, where) => {
    const amt = Number(r.collectionAmt) || 0;
    if (amt === 0 || r.collectionMethod !== method) return;
    out.push({ where, label: r.collectionDesc || "", amount: amt, currency: r.collectionCurrency || "EGP", details: describePaymentDetails(method, r.paymentDetails) });
  };
  (record.rows || []).forEach((r) => take(r, `غرفة ${r.room}`));
  take({ ...(record.cafeteria || {}) }, "كافيتيريا");
  (record.cafeteriaRows || []).forEach((r) => take(r, "كافيتيريا"));
  (record.hotelRows || []).forEach((r) => take(r, isFxRow(r) ? FX_ROW_LABEL : "فندق"));
  return out;
}

export function computeShiftTotals(record) {
  const allRows = [...record.rows, { ...record.cafeteria, room: "كافيتيريا" }, ...(record.cafeteriaRows || []), ...(record.hotelRows || [])];
  const totalExpenses = emptyMoney(), totalCollections = emptyMoney(), cashCollections = emptyMoney();
  const byMethodCurrency = {}, byCategory = {};
  // فلوس الكافيتيريا مفصولة عن فلوس الغرف في الإجماليات (نفس الخزينة، بس كل واحدة برقمها)
  const cafeteriaCollections = emptyMoney(), roomCollections = emptyMoney(), cashRoomCollections = emptyMoney(), cafeteriaCash = emptyMoney();
  // والكافيتيريا نفسها حاجتين: خدمات كافيتيريا النزلاء (على الغرف) وكافيتيريا الاستاف (سداد الموظفين)
  const cafeteriaGuest = emptyMoney(), cafeteriaStaff = emptyMoney();
  // تبديل العملة (باقي/صرف للنزلاء): بيدخل في إجمالي التحصيل ودرج الخزينة، بس مش في تحصيل الغرف
  const fxNet = emptyMoney(), fxOut = emptyMoney(), fxIn = emptyMoney();
  const cafeSet = new Set([record.cafeteria, ...(record.cafeteriaRows || [])]);
  allRows.forEach((r, i) => {
    const isCafe = i === record.rows.length || cafeSet.has(r);
    const exp = Number(r.expenseAmt) || 0;
    if (exp > 0) {
      const cur = r.expenseCurrency || "EGP";
      totalExpenses[cur] = (totalExpenses[cur] || 0) + exp;
      const cat = r.expenseCategory || "أخرى";
      byCategory[cat] = byCategory[cat] || emptyMoney();
      byCategory[cat][cur] = (byCategory[cat][cur] || 0) + exp;
    }
    // col ممكن يكون سالب دلوقتي (رد فلوس حجز ملغي بيتسجل في نفس الخانة دي -
    // انظر appendBookingCollection في data/shifts.js) - عشان كده الشرط بقى
    // "!= 0" مش "> 0"، ونفس الخانة بتدخل في إجمالي التحصيل ورصيد الخزينة
    // (لو كاش) سواء كانت تحصيل أو رد فلوس.
    const col = Number(r.collectionAmt) || 0;
    if (col !== 0) {
      const cur = r.collectionCurrency || "EGP";
      totalCollections[cur] = (totalCollections[cur] || 0) + col;
      const fx = !isCafe && isFxRow(r);
      const bucket = isCafe ? cafeteriaCollections : fx ? fxNet : roomCollections;
      bucket[cur] = (bucket[cur] || 0) + col;
      if (fx) { const side = col < 0 ? fxOut : fxIn; side[cur] = (side[cur] || 0) + Math.abs(col); }
      if (isCafe) {
        const kind = r.kind === "staff" ? cafeteriaStaff : cafeteriaGuest;
        kind[cur] = (kind[cur] || 0) + col;
      }
      byMethodCurrency[r.collectionMethod] = byMethodCurrency[r.collectionMethod] || emptyMoney();
      byMethodCurrency[r.collectionMethod][cur] = (byMethodCurrency[r.collectionMethod][cur] || 0) + col;
      // الكافيتيريا ليها درج لوحدها (قرار المالك): كاشها مابيدخلش درج الخزينة ولا رصيدها ولا العهدة اللي بتتسلّم
      if (r.collectionMethod === "كاش") {
        if (isCafe) cafeteriaCash[cur] = (cafeteriaCash[cur] || 0) + col;
        else { cashCollections[cur] = (cashCollections[cur] || 0) + col; if (!fx) cashRoomCollections[cur] = (cashRoomCollections[cur] || 0) + col; }
      }
    }
  });
  const handover = record.handover && typeof record.handover === "object" ? record.handover : { EGP: Number(record.handover) || 0 };
  const closingCash = {};
  // نظام عهدة المصاريف: الخزينة (الإيراد) = العهدة + التحصيل الكاش بس، والمصاريف من درج عهدة المصاريف لوحده
  // (نفس calma_record_totals في القاعدة). الشيفتات القديمة بحسابها القديم (المصاريف من الخزينة).
  const float = !!record.expenseFloat;
  currencyKeysOf(handover, cashCollections, ...(float ? [] : [totalExpenses])).forEach((cur) => {
    closingCash[cur] = (Number(handover[cur]) || 0) + (cashCollections[cur] || 0) - (float ? 0 : totalExpenses[cur] || 0);
  });
  let expenseClosing = null;
  if (float) {
    expenseClosing = {};
    const eh = record.expenseHandover || {}, er = record.expenseReceived || {};
    currencyKeysOf(eh, er, totalExpenses).forEach((cur) => { expenseClosing[cur] = (Number(eh[cur]) || 0) + (Number(er[cur]) || 0) - (totalExpenses[cur] || 0); });
  }
  // رصيد كل وسيلة دفع تانية (غير الكاش) دلوقتي = العهدة في بداية الشيفت +
  // اللي اتحصّل بنفس الوسيلة والعملة خلال الشيفت ده. مفيش مصاريف بتتخصم هنا
  // لأن المصاريف بتتدفع كاش عادةً، مش من جهاز الدفع.
  const methodHandover = record.methodHandover && typeof record.methodHandover === "object" ? record.methodHandover : {};
  const methodClosing = {};
  const methods = new Set([...Object.keys(methodHandover), ...Object.keys(byMethodCurrency)]);
  methods.forEach((m) => {
    if (m === "كاش") return;
    methodClosing[m] = emptyMoney();
    currencyKeysOf(methodHandover[m], byMethodCurrency[m]).forEach((cur) => {
      methodClosing[m][cur] = (methodHandover[m]?.[cur] || 0) + (byMethodCurrency[m]?.[cur] || 0);
    });
  });
  // تقريب كل المبالغ لقرشين: مجموع أعداد عشرية بيطلّع بقايا زي 75.02999999999999 كانت بتتخزّن وتتنقل كعهدة للشيفت اللي بعده
  const rnd = (o) => { Object.keys(o).forEach((k) => { if (typeof o[k] === "number") o[k] = Math.round(o[k] * 100) / 100; else if (o[k] && typeof o[k] === "object") rnd(o[k]); }); return o; };
  [totalExpenses, totalCollections, cashCollections, byMethodCurrency, byCategory, closingCash, methodClosing, cafeteriaCollections, roomCollections, cafeteriaGuest, cafeteriaStaff, cashRoomCollections, cafeteriaCash, fxNet, fxOut, fxIn, ...(expenseClosing ? [expenseClosing] : [])].forEach(rnd);
  return { totalExpenses, totalCollections, cashCollections, cashRoomCollections, cafeteriaCash, byMethodCurrency, byCategory, closingCash, methodHandover, methodClosing, roomCollections, cafeteriaCollections, cafeteriaGuest, cafeteriaStaff, expenseClosing, fxNet, fxOut, fxIn };
}

/* متابعة رصيد كل وسيلة دفع وعملة عبر شيفتات فترة (مرتّبة زمنيًا)، لكل فندق لوحده وبعدين المجموع:
   - opening: العهدة في أول شيفت في الفترة.
   - closing: رصيد آخر شيفت = العهدة اللي مكتوبة فيه + تحصيله - مصاريفه (الكاش بس بيتخصم منه مصاريف).
   - adjust: فرق العهدة - أي شيفت كتب عهدة مختلفة عن رصيد الشيفت اللي قبله (مثلاً عهدة فيزا اتكتبت بالإيد) الفرق بيتحسب هنا،
     فالرصيد النهائي بيطلع باللي الموظف كتبه فعلاً مش بالتحصيل المسجّل بس.
   النتيجة: { "كاش": { opening, closing, adjust }, "فيزا": {...} } وكل واحدة { EGP: n, ... } */
export function trackBalances(records) {
  const byHotel = new Map();
  (records || []).forEach((r) => { const k = r.hotelId ?? 1; if (!byHotel.has(k)) byHotel.set(k, []); byHotel.get(k).push(r); });
  const out = {};
  const r2 = (n) => Math.round(n * 100) / 100;
  byHotel.forEach((recs) => {
    const st = new Map();
    const touch = (m, hand, col, exp) => currencyKeysOf(hand, col, exp).forEach((cur) => {
      const k = m + "|" + cur;
      const s = st.get(k) || { m, cur, bal: 0, opening: null, adjust: 0 };
      if (hand && hand[cur] != null) {
        const h = Number(hand[cur]) || 0;
        if (s.opening === null) s.opening = h; else s.adjust += h - s.bal;
        s.bal = h;
      } else if (s.opening === null) s.opening = 0;
      s.bal += (Number(col?.[cur]) || 0) - (Number(exp?.[cur]) || 0);
      st.set(k, s);
    });
    recs.forEach((r) => {
      const t = computeShiftTotals(r);
      const handover = r.handover && typeof r.handover === "object" ? r.handover : { EGP: Number(r.handover) || 0 };
      touch("كاش", handover, t.cashCollections, r.expenseFloat ? null : t.totalExpenses);
      if (r.expenseFloat) {
        const exIn = {}; currencyKeysOf(r.expenseReceived).forEach((c) => { exIn[c] = Number(r.expenseReceived[c]) || 0; });
        touch("عهدة المصاريف", r.expenseHandover || {}, exIn, t.totalExpenses);
      }
      new Set([...Object.keys(r.methodHandover || {}), ...Object.keys(t.byMethodCurrency || {})]).forEach((m) => { if (m !== "كاش") touch(m, r.methodHandover?.[m], t.byMethodCurrency?.[m], null); });
    });
    st.forEach((s) => {
      const o = (out[s.m] = out[s.m] || { opening: {}, closing: {}, adjust: {} });
      o.opening[s.cur] = r2((o.opening[s.cur] || 0) + (s.opening || 0));
      o.closing[s.cur] = r2((o.closing[s.cur] || 0) + s.bal);
      o.adjust[s.cur] = r2((o.adjust[s.cur] || 0) + s.adjust);
    });
  });
  return out;
}

/* نسخة من اليومية من غير أي أثر لحجز معيّن (تحصيله في الغرف والكافيتيريا) - للمسح النهائي لحجز اتضاف بالغلط.
   صف الغرفة الأساسي بيرجع فاضي (مايتشالش) عشان الغرفة تفضل موجودة في الجدول. */
export function stripBookingFromRecord(rec, bookingId) {
  const seen = new Set();
  const rows = (rec.rows || []).map((r) => (r.bookingId === bookingId ? emptyLedgerRow(r.room) : r)).filter((r) => {
    const blank = !r.bookingId && (Number(r.collectionAmt) || 0) === 0 && (Number(r.expenseAmt) || 0) === 0 && !r.collectionDesc && !r.expenseDesc && !r.notes;
    if (blank && seen.has(r.room)) return false;
    seen.add(r.room);
    return true;
  });
  return { ...rec, rows, cafeteriaRows: (rec.cafeteriaRows || []).filter((r) => r.bookingId !== bookingId), bookingCollections: (rec.bookingCollections || []).filter((e) => e.bookingId !== bookingId) };
}
export const recordMentionsBooking = (rec, bookingId) => [...(rec.rows || []), ...(rec.cafeteriaRows || []), ...(rec.bookingCollections || [])].some((r) => r.bookingId === bookingId);
/* يومية فاضية تمامًا (قبل مسحها نهائيًا): كل تحصيل ومصروف بيتشال فالمدفوع على الحجوزات والعهدة بيتظبطوا */
export function blankShiftRecord(rec) {
  const rooms = [...new Set((rec.rows || []).map((r) => r.room))];
  return { ...rec, rows: rooms.map((n) => emptyLedgerRow(n)), cafeteria: emptyLedgerRow("كافيتيريا"), cafeteriaRows: [], hotelRows: [emptyLedgerRow(HOTEL_ROW_LABEL)], bookingCollections: [] };
}

/* لما يومية قديمة تتصحّح ورصيد إقفالها يتغيّر: الشيفتات اللي بعدها اللي عهدتها كانت منقولة تلقائي من الرصيد القديم
   (يعني = رصيد إقفال اللي قبلها بالظبط) بتتنقل لها العهدة الجديدة، وهكذا لحد أول شيفت الموظف كتب عهدته بإيده (بيقف عنده).
   following: الشيفتات اللي بعد المصحّح مرتّبة زمنيًا. بترجّع السجلات اللي اتغيّرت بس (بعهدتها الجديدة). */
export function cascadeHandover(following, oldTotals, newTotals, startDate) {
  const same = (a, b) => currencyKeysOf(a, b).every((c) => Math.abs((Number(a?.[c]) || 0) - (Number(b?.[c]) || 0)) < 0.005);
  const methodsOf = (...os) => new Set(os.flatMap((o) => Object.keys(o || {})));
  const sameMethods = (a, b) => [...methodsOf(a, b)].every((m) => same(a?.[m], b?.[m]));
  const changed = [];
  let prevOld = oldTotals, prevNew = newTotals, prevDate = startDate;
  for (const rec of following || []) {
    // يوم جديد (قرار المالك): الصبح بيبدأ من صفر - الخزينة والفيزا وعهدة المصاريف مابيتنقلوش من يوم ليوم في الشيفتات الجديدة
    if (rec.expenseFloat && prevDate && rec.date !== prevDate) break;
    prevDate = rec.date;
    const cashDiff = !same(prevOld.closingCash, prevNew.closingCash), methDiff = !sameMethods(prevOld.methodClosing, prevNew.methodClosing);
    const expDiff = !!(prevOld.expenseClosing || prevNew.expenseClosing) && !same(prevOld.expenseClosing, prevNew.expenseClosing);
    if (!cashDiff && !methDiff && !expDiff) break;
    const takeCash = cashDiff && same(rec.handover, prevOld.closingCash);
    const takeMeth = methDiff && sameMethods(rec.methodHandover, prevOld.methodClosing);
    const takeExp = expDiff && rec.expenseFloat && same(rec.expenseHandover, prevOld.expenseClosing);
    if (!takeCash && !takeMeth && !takeExp) break;
    const next = { ...rec, ...(takeCash ? { handover: { ...prevNew.closingCash } } : {}), ...(takeMeth ? { methodHandover: JSON.parse(JSON.stringify(prevNew.methodClosing || {})) } : {}), ...(takeExp ? { expenseHandover: { ...prevNew.expenseClosing } } : {}) };
    changed.push(next);
    prevOld = computeShiftTotals(rec); prevNew = computeShiftTotals(next);
  }
  return changed;
}

/* تحصيل الحجوزات اللي اتدفعت مباشر (مش أونلاين) حسب طريقة الدفع والعملة.
   دي المبالغ اللي بتتسجل وقت "تسجيل تحصيل" على الحجز نفسه (فيزا/انستاباي/
   فودافون كاش/تحويل بنكي...) ومش بتمر على يومية الشيفت أبدًا - فمن غير
   الدالة دي كانت بتختفي من التقرير بالكامل. الكاش مستبعد عمدًا لأنه بيتسجل
   من اليومية نفسها (تسوية درج الكاش الفعلي)، فمحسبوش هنا منعًا للتكرار. */
// journaledIds: مجموعة (Set) بأرقام الحجوزات اللي تحصيلها اتسجل فعليًا في
// يومية شيفت (bookingCollections - انظر computeShiftTotals فوق) ضمن
// السجلات اللي التقرير شايفها دلوقتي. من غيرها كنا هنحسب نفس المبلغ مرتين:
// مرة من اليومية (byMethodCurrency في aggregateShifts) ومرة تاني هنا من قيمة
// amountPaid على الحجز نفسها. أي حجز معاه في المجموعة دي بنتجاهله هنا تمامًا.
export function directBookingPaymentsByMethod(bookings, journaledIds) {
  const byMethodCurrency = {};
  (bookings || []).forEach((b) => {
    if (b.paymentDetails?.onlinePaid) return;
    if (journaledIds && journaledIds.has(b.id)) return;
    const paid = Number(b.amountPaid) || 0;
    if (paid <= 0) return;
    const method = b.paymentMethod || "كاش";
    if (method === "كاش") return;
    const cur = b.currency || "EGP";
    byMethodCurrency[method] = byMethodCurrency[method] || emptyMoney();
    byMethodCurrency[method][cur] = (byMethodCurrency[method][cur] || 0) + paid;
  });
  return byMethodCurrency;
}

export function bookingGrandTotal(b) {
  const extras = b.extras || {};
  const earlyFee = b.earlyCheckin?.applied ? Number(b.earlyCheckin.fee) || 0 : 0;
  // رسوم الفيزا (extras.visaFee): رسم بيحدده الموظف وبيتدفع على الفيزا مع المبلغ - جزء من إجمالي النزيل (نفس booking_grand_total في القاعدة)
  return (Number(b.totalRoom) || 0) + (Number(extras.laundry) || 0) + (Number(extras.cafeteria) || 0) + (Number(extras.tours) || 0) + (Number(extras.pickup) || 0) + (Number(extras.visaFee) || 0) + earlyFee;
}

/* اللي الفندق نفسه مطلوب يحصّله من النزيل (وده اللي بيدخل اليومية والتقرير والتوتال):
   - حجز عادي: الإجمالي الكلي (غرفة + خدمات + دخول مبكر).
   - حجز مدفوع أونلاين: سعر الغرفة اتدفع للمنصة، فالفندق بيحصّل بس الخدمات الإضافية
     والدخول المبكر (الإجمالي - سعر الغرفة). amountPaid في الحالتين = اللي الفندق حصّله فعلاً. */
/* سعر الغرفة اللي اتدفع أونلاين: المنصة دفعت سعر الغرفة اللي اتحجز بس - الرسوم والدخول المبكر وليالي التمديد
   في الفندق بتتحصّل في الفندق (onlineRoomAmount؛ لو مش موجود = إجمالي الغرفة). نفس booking_hotel_total في القاعدة. */
export function onlineRoomCovered(b) {
  const room = Number(b?.totalRoom) || 0;
  const pd = b?.paymentDetails || {};
  if (!pd.onlinePaid) return 0;
  return pd.onlineRoomAmount != null && pd.onlineRoomAmount !== "" ? Math.min(room, Number(pd.onlineRoomAmount) || 0) : room;
}
export function bookingHotelTotal(b) {
  const gt = bookingGrandTotal(b);
  return b.paymentDetails?.onlinePaid ? Math.max(0, gt - onlineRoomCovered(b)) : gt;
}
export function bookingAmountDue(b) {
  return Math.max(0, bookingHotelTotal(b) - (Number(b.amountPaid) || 0));
}

/* خدمات بعملة غير عملة الحجز (من غير سعر صرف - كل عملة لوحدها، زي booking_other_due في القاعدة):
   otherCharges = { EGP: { laundry, cafeteria, tours, pickup, cafeteriaPaid } }، otherPaid = { EGP: 200 } */
export const EXTRA_KEYS = ["laundry", "cafeteria", "tours", "pickup"];
export const otherChargeTotal = (c) => EXTRA_KEYS.reduce((s, k) => s + (Number(c?.[k]) || 0), 0);
export function otherTotals(b) {
  const out = {};
  for (const [cur, c] of Object.entries(b?.otherCharges || {})) { const t = otherChargeTotal(c); if (t > 0) out[cur] = Math.round(t * 100) / 100; }
  return out;
}
export function otherPaidOf(b) {
  const out = {};
  for (const [cur, v] of Object.entries(b?.otherPaid || {})) if (Number(v) > 0) out[cur] = Number(v);
  return out;
}
export function otherDue(b) {
  const out = {};
  for (const [cur, t] of Object.entries(otherTotals(b))) { const d = Math.round((t - (Number(b?.otherPaid?.[cur]) || 0)) * 100) / 100; if (d > 0.004) out[cur] = d; }
  return out;
}
/* كل المتبقي على الحجز لكل عملة: [{ currency, due }] - عملة الحجز الأول */
/* سعر العملة بالمصري متحدد على الحجز (fxRates = { USD: 50 } يعني الدولار بـ ٥٠ جنيه؛ الجنيه = ١).
   بترجّع كام وحدة من عملة الدفعة = وحدة واحدة من عملة الحجز، أو null لو السعر مش متحدد - نفس calma_booking_fx_rate في القاعدة. */
export function bookingFxRate(b, cur) {
  const r = (c) => (c === "EGP" ? 1 : Number(b?.fxRates?.[c]) > 0 ? Number(b.fxRates[c]) : null);
  const rb = r(b?.currency), rp = r(cur);
  return rb && rp ? rb / rp : null;
}
/* دفعة بعملة cur على الحجز ده محتاجة سعر أنهي عملات بالمصري لسه مش متحدد (عملة الحجز و/أو عملة الدفعة).
   عملة الحجز نفسها أو عملة عليها خدمات = مش محتاجة سعر. */
export function fxRatesNeeded(b, cur) {
  if (!b || !cur || cur === b.currency || (b.otherCharges || {})[cur]) return [];
  return [b.currency, cur].filter((c, i, a) => c !== "EGP" && a.indexOf(c) === i && !(Number(b.fxRates?.[c]) > 0));
}

/* العملات اللي الجيست يقدر يدفع بيها غير عملة الحجز بسعر الحجز (الجنيه + أي عملة سعرها متحدد) */
export function fxCurrencies(b) {
  return ["EGP", ...Object.keys(b?.fxRates || {})].filter((c, i, a) => a.indexOf(c) === i && c !== b?.currency && bookingFxRate(b, c));
}

export function bookingDueLines(b) {
  const lines = [];
  const d = bookingAmountDue(b);
  if (d > 0.004) lines.push({ currency: b.currency, due: d });
  for (const [cur, v] of Object.entries(otherDue(b))) lines.push({ currency: cur, due: v });
  return lines;
}
export const bookingHasDue = (b) => bookingDueLines(b).length > 0;
export const formatMoneyLines = (lines) => lines.map((l) => `${fmt(l.due ?? l.amount)} ${l.currency}`).join(" + ");

/* المبلغ المطلوب رده للنزيل لو فيه طلب رد فلوس معلّق (refundPending):
   حجز ملغي => كل المدفوع، حجز لسه شغال/خرج بدري => الزيادة عن الإجمالي بس.
   نفس حساب decide_booking_refund في قاعدة البيانات بالظبط. */
export function refundDueAmount(b) {
  if (!b || !b.refundPending) return 0;
  const paid = Number(b.amountPaid) || 0;
  if (b.status === "ملغي") return Math.max(0, paid);
  return Math.max(0, paid - bookingGrandTotal(b));
}

/* لما موظف الشيفت بيكتب في اليومية وفي نفس اللحظة تعديل تاني اتكتب على نفس
   السجل (رد فلوس من مدير الحجوزات، أو تحصيل حجز من شاشة تانية) - بدل ما تعديلاته
   تضيع، بنطبّق بس الخانات اللي هو غيّرها فعلاً (مقارنة بنسخته الأصلية base)
   فوق آخر نسخة من السيرفر (fresh). خانة هو ما لمسهاش بتتاخد من السيرفر زي ما هي. */
export function rebaseShiftRecord(base, mine, fresh) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const skip = new Set(["rows", "hotelRows", "cafeteriaRows", "bookingCollections", "updatedAt", "closed", "closedBy", "closedAt"]);
  const out = { ...fresh };
  Object.keys(mine).forEach((k) => { if (!skip.has(k) && !same(mine[k], base?.[k])) out[k] = mine[k]; });
  // الصفوف (الغرف وبنود الفندق): نطبّق بس الخانات اللي الموظف غيّرها فعلاً فوق نسخة السيرفر
  const r2 = (n) => Math.round(n * 100) / 100;
  const mergeRows = (baseRows, mineRows, freshRows, { structural = false } = {}) => {
    // بند اتمسح/اتضاف عند الموظف (طول مختلف عن النسخة الأصلية): المطابقة بالمكان بتبوّظ (بند بيتكرر وبند بيتمسح ويرجع)،
    // وبنود الفندق بيكتبها الموظف نفسه بس - فنسخته هي الصح
    if (structural && (mineRows || []).length !== (baseRows || []).length) return (mineRows || []).slice();
    const rows = (freshRows || []).slice();
    (mineRows || []).forEach((row, i) => {
      const b = baseRows?.[i];
      if (!b) { rows.push(row); return; }
      if (!rows[i] || same(row, b)) return;
      const merged = { ...rows[i] };
      Object.keys(row).forEach((k) => {
        if (same(row[k], b[k])) return;
        // الموظف كتب مبلغ تحصيل في خانة والسيرفر زوّد تحصيل حجز في نفس الخانة: بنجمع الاتنين (مش الأحدث يمسح التاني)
        if (k === "collectionAmt" && !same(rows[i][k], b[k])) {
          merged[k] = r2((Number(rows[i][k]) || 0) + ((Number(row[k]) || 0) - (Number(b[k]) || 0)));
          return;
        }
        merged[k] = row[k];
      });
      rows[i] = merged;
    });
    return rows;
  };
  out.rows = mergeRows(base?.rows, mine.rows, fresh.rows);
  out.hotelRows = mergeRows(base?.hotelRows, mine.hotelRows, fresh.hotelRows, { structural: true });
  out.cafeteriaRows = mergeRows(base?.cafeteriaRows, mine.cafeteriaRows, fresh.cafeteriaRows);
  return out;
}

/* حالة الفلوس لحجز ملغي (أو اترد منه فلوس) بنص واضح - بتظهر دايمًا في قائمة الحجوزات:
   kind = pending | refunded | kept | holding | none. بترجّع null لحجز شغال ماحصلش فيه رد. */
export function refundStatusOf(b) {
  if (!b) return null;
  const paid = Number(b.amountPaid) || 0;
  const cur = b.currency || "";
  const fmtN = (n) => (Number(n) || 0).toLocaleString(NUM_LOCALE);
  if (b.refundPending && refundDueAmount(b) > 0) return { kind: "pending", text: `طلب رد فلوس معلّق: ${fmtN(refundDueAmount(b))} ${cur} - منتظر قرار مدير الحجوزات` };
  if (b.refundDecision === "refunded" && Number(b.refundedAmount) > 0) return { kind: "refunded", text: `اترد للنزيل ${fmtN(b.refundedAmount)} ${cur}${b.refundedBy ? " (بواسطة " + b.refundedBy + ")" : ""}` };
  if (b.status !== "ملغي") return null;
  if (paid > 0) return { kind: "kept", text: `ملغي - الـ ${fmtN(paid)} ${cur} المتحصّلة فضلت في الفندق` };
  return { kind: "none", text: "ملغي من غير فلوس متحصّلة" };
}

/* اسم الفندق اللي بيظهر في ترويسة التقرير المطبوع - غيّريه هنا لاسم فندق
   العميل وقت التسليم (مرة واحدة بس). ممكن تسيبيه فاضي ("") لو مش عايزة اسم
   فندق يظهر، هيفضل شعار Calma بس. */
export const HOTEL_NAME = "فندق Calma";

/* اسم مجموعة الفنادق (الجروب) - بيظهر في التقرير المجمّع للمدير العام */
export const GROUP_NAME = "H&S";
export const GROUP_TITLE = "مجموعة H&S للفنادق";
/* لون مميّز لكل فندق (بالترتيب) - بيظهر في شريط الفنادق وخط الهيدر عشان تعرف إنت في أنهي فندق */
export const HOTEL_ACCENTS = ["#1F6B66", "#5B4BA6", "#B07A12", "#A63D63", "#2E6B9E", "#2F7A4F"];
export const hotelAccent = (_hotels, id) => HOTEL_ACCENTS[(Math.max(1, Number(id) || 1) - 1) % HOTEL_ACCENTS.length];

export const SHIFTS = [
  { key: "morning", label: "الشيفت الصباحي", time: "8ص - 4م" },
  { key: "evening", label: "الشيفت المسائي", time: "4م - 12ص" },
  { key: "night", label: "الشيفت الليلي", time: "12ص - 8ص" },
];

export const ROLES = [
  { key: "staff", label: "موظف الشيفت" },
  { key: "shift_manager", label: "مدير الشيفت" },
  { key: "reservations", label: "مدير الحجوزات" },
  { key: "accounts", label: "مديرة الحسابات" },
  { key: "gm", label: "المدير العام" },
  // حساب المطوّر: واحد بس ومخفي من قايمة الموظفين (مابيتعملش من الواجهة) - تعديلاته بتظهر في سجل الحركة باسمه
  { key: "dev", label: "المطوّر", hidden: true },
];
export const ASSIGNABLE_ROLES = ROLES.filter((r) => !r.hidden);

export const TAB_LABELS = { board: "لوحة الغرف", ledger: "اليومية", bookings: "الحجوزات", reports: "التقارير", activity: "سجل الحركة", users: "إدارة المستخدمين" };

/* staff: يشتغل باليومية والحجوزات (عرض + إضافة حجز مباشر) وحالة الغرف (بقيود).
   كل حاجة باينة للمدير العام باينة كمان لمديرة الحسابات ومدير الحجوزات - عرض بس، غير الصلاحيات المحددة لكل دور. */
export const PERMISSIONS = {
  staff: { tabs: ["board", "ledger", "bookings"], correctLedger: "day", editLedger: true, closeShift: true, editBookings: false, canCreateBookings: true, editRoomStatus: true, roomStatusRestricted: true, viewReports: false, viewActivity: false, manageUsers: false, markPaymentReceived: true, moveGuest: true, editBookingPrice: true, reopenShift: false },
  // markPaymentReceived بقت false لمدير الحجوزات عمدًا - شغله يضيف الحجوزات
  // ويحدد سعرها بس، أما "استلمنا الفلوس فعليًا ولا لأ" فده قرار موظف الشيفت
  // اللي قدام النزيل فعليًا، مش مدير الحجوزات. هو يقدر يشوف المتبقي/المتحصّل
  // (متابعة بس) لكن ميقدرش يغيّره.
  // reopenShift: لو موظف قفل شيفته بالغلط، مدير الحجوزات والمدير العام بس
  // يقدروا يفتحوه تاني (انظر قسم ١٦ في schema.sql).
  reservations: { tabs: ["board", "bookings", "ledger", "reports", "activity", "users"], editLedger: false, closeShift: false, editBookings: true, canCreateBookings: true, editRoomStatus: true, roomStatusRestricted: false, viewReports: true, viewActivity: true, moveGuest: true, manageUsers: false, markPaymentReceived: false, reopenShift: true },
  accounts: { tabs: ["board", "ledger", "bookings", "reports", "activity", "users"], editLedger: false, closeShift: false, editBookings: false, canCreateBookings: false, editRoomStatus: false, roomStatusRestricted: false, viewReports: true, viewActivity: true, manageUsers: false, markPaymentReceived: false, reopenShift: false },
  // مدير الشيفت: كل شغل موظف الشيفت + يشوف التقارير وسجل الحركة + يفتح شيفت اتقفل بالغلط + يلغي اختيار شيفت غلط
  // + يصحّح يوميات شيفتات اليوم حتى لو اتقفلت (correctLedger: "today" = النهارده + اليومين اللي فاتوا) + يعدّل كل تفاصيل الحجز (editBookingFull) والدفعات المتسجّلة عليه.
  shift_manager: { editGuestServices: true, tabs: ["board", "ledger", "bookings", "reports", "activity", "users"], editLedger: true, closeShift: true, editBookings: false, canCreateBookings: true, editRoomStatus: true, roomStatusRestricted: true, viewReports: true, viewActivity: true, manageUsers: false, manageClaims: true, markPaymentReceived: true, moveGuest: true, editBookingPrice: true, reopenShift: true, correctLedger: "today", editPriorPaid: true, editBookingFull: true },
  // المطوّر: كل صلاحيات كل الأدوار. مابياخدش شيفت: بيشتغل على الشيفت المفتوح في الفندق (يومية/تحصيل/إقفال)، ويصحّح أي يومية في أي يوم.
  dev: { editGuestServices: true, tabs: ["board", "ledger", "bookings", "reports", "activity", "users"], editLedger: true, closeShift: true, editBookings: true, canCreateBookings: true, editRoomStatus: true, roomStatusRestricted: false, viewReports: true, viewActivity: true, manageUsers: true, manageClaims: true, markPaymentReceived: true, moveGuest: true, reopenShift: true, correctLedger: "any", editPriorPaid: true, editBookingPrice: true, devTools: true, editBookingFull: true },
  gm: { tabs: ["board", "ledger", "bookings", "reports", "activity", "users"], manageClaims: true, editLedger: false, closeShift: false, editBookings: false, canCreateBookings: false, editRoomStatus: false, roomStatusRestricted: false, viewReports: true, viewActivity: true, manageUsers: true, markPaymentReceived: false, reopenShift: true },
};

// جهات الحجز مثبّتة على الخمسة دول بس (مش نص حر تاني) - نفس فكرة تثبيت
// العملات وطرق الدفع بالظبط. "بوكينج" يقصد بيه Booking.com و"تريب دوت كوم"
// يقصد بيه Trip.com.
export const BOOKING_SOURCES = ["مباشر", "سوشيال ميديا", "Booking.com", "Expedia", "Trip.com", "أخرى"];
/* جهة الحجز للعرض: "أخرى" بتتكتب بملحوظتها (مثلًا "أخرى - سمسار أحمد") */
export const sourceLabel = (b) => (b?.source === "أخرى" && b?.sourceNote ? `أخرى - ${b.sourceNote}` : b?.source || "");
/* قائمة اختيار جهة الحجز اللي تعرض القيمة المحفوظة فعليًا حتى لو كانت جهة
   قديمة (زي "Airbnb" أو "وسيط" من قبل التثبيت) مش موجودة في BOOKING_SOURCES
   الجديدة - من غيرها الـ <select> هيعرض فاضي لحجز قديم من غير ما يغيّر
   القيمة المحفوظة فعليًا. */
export function sourceOptionsFor(currentValue) {
  return currentValue && !BOOKING_SOURCES.includes(currentValue) ? [...BOOKING_SOURCES, currentValue] : BOOKING_SOURCES;
}
export const BOOKING_STATUSES = ["مؤكد", "تم تسجيل الدخول", "تم تسجيل الخروج", "ملغي"];

/* شيلنا خيار "متاحة يدويًا" نهائيًا - مفيش فايدة منه لأن الغرفة أصلاً بترجع
   "متاحة" تلقائيًا لوحدها من حساب الحجوزات لحظة ما معندهاش حجز نشط أو قادم،
   فمكنش له أي استخدام حقيقي يفرق عن الوضع التلقائي. */
export const MANUAL_STATUS_OPTIONS = [
  { key: "auto", label: "رجّع الحالة التلقائية" },
  { key: "maintenance", label: "صيانة" },
  { key: "cleaning", label: "تحت التنظيف" },
];
// "غادر مبكرًا" مابقتش حالة يدوية: بتتحسب لوحدها من الحجز (زرار "غادر مبكرًا" في بطاقة الغرفة بيقصّر الإقامة).
export const STATUS_LABELS = { auto: "تلقائي", maintenance: "صيانة", cleaning: "تحت التنظيف", early_checkout: "غادر مبكرًا" };

/* لون "مشغولة - متبقي فلوس" لازم يكون واضح وبارز ومختلف تمامًا عن باقي
   الألوان (دي أهم حالة تحتاج متابعة فورية - فيه فلوس متأخرة على نزيل).
   و"مشغولة - متحصّلة" بقى أصفر قاتم (مستردي/خردلي) واضح ومختلف عن باقي
   الألوان كمان. */
export const STATUS_COLORS = { available: "#2F7A4A", occupied_paid: "#8C6D00", occupied_unpaid: "#E63946", reserved: "#6B4FA0", maintenance: "#6B5B4D", cleaning: "#2E6B9E", early_checkout: "#C9702B" };

/* الغرفة بقت بس رقمها واسمها (الاسم/الكود المكتوب فعليًا على باب الغرفة في
   الفندق) المسجّلين في قاعدة البيانات - مفيش نوع غرفة ولا سعر ثابت ولا سعة
   ولا أسرّة محفوظة على الغرفة نفسها. كل تفاصيل الحجز (السعر، العملة، عدد
   الأفراد، إلخ) بتتحدد وقت إنشاء/تعديل الحجز في شاشة الحجوزات نفسها، مش من
   بيانات الغرفة. الأسماء دي نسخة احتياطية (fallback) بس لحد ما البيانات
   تتحمّل من قاعدة البيانات - التعديل الحقيقي لأسماء الغرف يتم من هناك
   (supabase/schema.sql أو تعديل مباشر في جدول rooms). */
export const ROOMS_DEFAULT = [
  { number: 601, name: "(t)601داخلي" },
  { number: 602, name: "602(S/D)داخلي" },
  { number: 603, name: "603(T)تراس" },
  { number: 604, name: "(W)604(D)" },
  { number: 605, name: "(b)605(D)" },
  { number: 606, name: "(W)606(T)" },
  { number: 607, name: "(W)607(T)" },
  { number: 608, name: "(b)608(D)" },
  { number: 609, name: "(b)609(D)" },
  { number: 610, name: "(W)610(D)" },
  { number: 611, name: "(W)611(D)" },
  { number: 612, name: "(b)612(D)" },
  { number: 613, name: "(B)613(T)" },
  { number: 614, name: "(W)614(Q)" },
  { number: 615, name: "615(S)داخلي" },
  { number: 616, name: "616(S)داخلي" },
];

// التسمية الكاملة الجاهزة للعرض/السجل لغرفة معينة - "غرفة" + اسمها الحقيقي
// لو متسجل، وإلا "غرفة" + رقمها كاحتياط (مثلاً لو غرفة جديدة اتضافت في
// قاعدة البيانات من غير اسم لسه).
export function roomLabel(rooms, number) {
  const { ltr, word } = roomDisplay(rooms, number);
  return `غرفة \u2066${ltr}\u2069${word ? " " + word : ""}`;
}

/* أسامي الغرف متسجّلة بأشكال مختلفة: "602(S/D)داخلي" و"(W)606(T)" و"(t)601داخلي" - الرقم مرة في الأول ومرة
   في النص. لو اتعرضت زي ما هي جوه صفحة عربي، المتصفح بيقلب ترتيب الأقواس والرقم وكل غرفة بتطلع بشكل.
   فبنفكّ الاسم لأجزاءه ونعرضه دايمًا بنفس الترتيب: الرقم ← الأكواد اللي بين الأقواس ← الكلمة العربي
   ("606 (T)(W)" ، "601 (t) داخلي"). الاسم المتسجّل في قاعدة البيانات مابيتغيّرش. */
export function roomNameParts(name, number) {
  const raw = String(name || "").trim();
  if (!raw) return { num: String(number ?? ""), codes: [], word: "" };
  const numM = raw.match(/\d+/);
  const num = numM ? numM[0] : String(number ?? "");
  const at = numM ? numM.index : -1;
  const all = [...raw.matchAll(/\(([^)]*)\)/g)].map((m) => ({ code: m[1].trim(), at: m.index })).filter((c) => c.code);
  const codes = [...all.filter((c) => c.at > at), ...all.filter((c) => c.at < at)].map((c) => c.code);
  const word = raw.replace(/\([^)]*\)/g, " ").replace(/\d+/, " ").replace(/\s+/g, " ").trim();
  return { num, codes, word };
}
export function roomDisplay(rooms, number) {
  const r = rooms?.find((x) => x.number === number);
  const { num, codes, word } = roomNameParts(r && r.name, number);
  return { ltr: [num, codes.map((c) => `(${c})`).join("")].filter(Boolean).join(" "), word };
}

import { useState, useEffect, useMemo } from "react";
import { Download, ShieldAlert } from "lucide-react";
import { stackLabels } from "./shared";
import { fmt, currencyKeysOf } from "../domain/money";
import { accrualRevenue, hotelKpis, receivablesAging, advanceDeposits, expenseLedger, collectionsJournal, electronicPayments, cashBook, expenseFloatBook, incomeStatement, fxTotals, toCSV, describeAuditEvent, AGING_BUCKETS, SERVICE_LABELS } from "../domain/accounting";
import { listMoneyAudit, AUDIT_LIMIT } from "../data/audit";
import { settleOldDues } from "../data/payments";
import { todayStr, addDays } from "../domain/dates";

/* التقارير المحاسبية: نفس الفترة والفندق المختارين في شاشة التقارير.
   كل جدول ليه زرار "تصدير Excel" (ملف CSV بيفتح في Excel بالعربي). */

const TABS = [
  { key: "summary", label: "الملخص المالي" },
  { key: "daily", label: "الإيراد اليومي" },
  { key: "cash", label: "دفتر الخزينة والعهدة" },
  { key: "float", label: "دفتر عهدة المصاريف" },
  { key: "collections", label: "يومية التحصيلات" },
  { key: "epay", label: "الفيزا والتحويلات والأونلاين" },
  { key: "expenses", label: "دفتر المصروفات" },
  { key: "ar", label: "مديونيات النزلاء والعرابين" },
  { key: "audit", label: "سجل التدقيق" },
];

const moneyText = (obj) => { const cs = currencyKeysOf(obj || {}); return cs.length ? cs.map((c) => `${fmt(obj[c])} ${c}`).join(" + ") : "0"; };
function M({ obj }) {
  const cs = currencyKeysOf(obj || {});
  if (!cs.length) return <bdi dir="ltr">0</bdi>;
  return cs.map((c) => <bdi key={c} dir="ltr" style={{ display: "block", whiteSpace: "nowrap" }}>{fmt(obj[c])} {c}</bdi>);
}
const MI = ({ obj }) => <bdi dir="ltr" style={{ whiteSpace: "nowrap" }}>{moneyText(obj)}</bdi>;
const A = ({ v, c }) => <bdi dir="ltr" style={{ whiteSpace: "nowrap", color: v < 0 ? "var(--rust)" : undefined }}>{fmt(v)}{c ? " " + c : ""}</bdi>;

function download(name, csv) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* جدول بأعمدة: { h: عنوان, r: (row) => عرض, x: (row) => قيمة الملف } */
function Table({ title, cols, rows, file, testid, empty = "مفيش بيانات في الفترة دي", note }) {
  return (
    <div className="cx-card" style={{ padding: 12, marginBottom: 14 }} data-testid={testid}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
        <div style={{ fontSize: 15.5, fontWeight: 700, color: "var(--ink)" }}>{title} <span style={{ fontSize: 12.5, color: "var(--muted)", fontWeight: 400 }}>({rows.length})</span></div>
        {file && rows.length > 0 && <button className="cx-btn cx-btn-outline cx-no-print" style={{ fontSize: 12.5 }} onClick={() => download(file, toCSV(cols.map((c) => c.h), rows.map((r) => cols.map((c) => (c.x ? c.x(r) : c.r(r))))))}><Download size={13} /> تصدير Excel</button>}
      </div>
      {note && <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 6 }}>{note}</div>}
      {rows.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 13, padding: "6px 0" }}>{empty}</div> : (
        <div style={{ overflowX: "auto" }}>
          <table ref={stackLabels} className="cx-table cx-stack" style={{ fontSize: 12.5 }}>
            <thead><tr>{cols.map((c) => <th key={c.h} className="cx-th">{c.h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.h}>{c.r(r)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const Kpi = ({ label, children, testid }) => (
  <div className="cx-card" style={{ padding: "12px 14px" }} data-testid={testid}><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{label}</div><div style={{ fontWeight: 800, fontSize: 15.5 }}>{children}</div></div>
);

/* تسوية الأرصدة القديمة: معاينة الأول (إيه اللي هيتقفل) وبعدين تأكيد بسبب مكتوب */
function SettleOldDues({ hotelId, hotelName }) {
  const [open, setOpen] = useState(false);
  const [before, setBefore] = useState(addDays(todayStr(), -1));   // امبارح: اللي خارج النهارده لسه ممكن يدفع
  const [skip, setSkip] = useState(() => new Set());   // حجوزات المالك شال علامتها في المعاينة (حقيقية - مايتسوّوش)
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function run(apply) {
    setBusy(true); setMsg("");
    const exclude = [...skip];
    const r = await settleOldDues({ hotelId, before, note, apply, exclude });
    setBusy(false);
    if (r.error) { setMsg(r.error); return; }
    if (apply) { setPreview(null); setMsg(`تمت تسوية ${r.data?.count || 0} حجز. الصفحة هتتحدّث دلوقتي.`); setTimeout(() => window.location.reload(), 1500); return; }
    setPreview(r.data); setSkip(new Set());
  }
  if (!open) return <button className="cx-btn cx-btn-outline cx-no-print" data-testid="settle-old-open" style={{ marginBottom: 12, fontSize: 13 }} onClick={() => setOpen(true)}>تسوية الأرصدة القديمة (بداية على نضيف)</button>;
  return (
    <div className="cx-card cx-no-print" data-testid="settle-old" style={{ padding: 12, marginBottom: 14, border: "1px solid var(--rust)" }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>تسوية الأرصدة القديمة - {hotelName}</div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>بتقفل المتبقي على الحجوزات اللي إقامتها خلصت (خرجت لحد التاريخ اللي تختاره)، من غير ما يدخل أي يومية أو خزينة. اللي مقيم دلوقتي أو جاي بعدين مابيتلمسش، وتقدر تشيل علامة أي حجز حقيقي من القايمة. العملية بتتسجّل في سجل الحركة وسجل التدقيق باسمك، ومينفعش ترجع منها.</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div><label style={{ fontSize: 12.5, color: "var(--muted)", display: "block" }}>حجوزات خرجت لحد</label><input className="cx-input" type="date" data-testid="settle-old-date" style={{ width: 160 }} value={before} max={todayStr()} onChange={(e) => { setBefore(e.target.value); setPreview(null); setSkip(new Set()); }} /></div>
        <div style={{ flex: 1, minWidth: 200 }}><label style={{ fontSize: 12.5, color: "var(--muted)", display: "block" }}>السبب (إجباري)</label><input className="cx-input" data-testid="settle-old-note" maxLength={200} placeholder="مثلًا: أرصدة غلط من قبل تشغيل السيستم" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="cx-btn cx-btn-outline" data-testid="settle-old-preview" disabled={busy} onClick={() => run(false)}>معاينة</button>
        <button className="cx-btn cx-btn-outline" disabled={busy} onClick={() => { setOpen(false); setPreview(null); setMsg(""); }}>إلغاء</button>
      </div>
      {msg && <div data-testid="settle-old-msg" style={{ marginTop: 8, fontSize: 13, fontWeight: 700 }}>{msg}</div>}
      {preview && (
        <div style={{ marginTop: 10 }}>
          {preview.count === 0 ? <div style={{ fontSize: 13 }}>مفيش حجوزات عليها متبقي لحد التاريخ ده.</div> : (<>
            {(() => {
              const chosen = preview.items.filter((x) => !skip.has(x.id));
              const tot = {};
              chosen.forEach((x) => { if (x.due > 0.004) tot[x.currency] = Math.round(((tot[x.currency] || 0) + x.due) * 100) / 100; Object.entries(x.other || {}).forEach(([c, v]) => { tot[c] = Math.round(((tot[c] || 0) + Number(v)) * 100) / 100; }); });
              const toggle = (id) => setSkip((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
              return (<>
                <div style={{ fontSize: 13, marginBottom: 6 }}>هيتقفل المتبقي على <b data-testid="settle-old-count">{chosen.length}</b> حجز من {preview.count}، بإجمالي <b><MI obj={tot} /></b>. <span style={{ color: "var(--muted)" }}>شيل العلامة من أي حجز حقيقي عايز تسيبه.</span></div>
                <div style={{ maxHeight: 260, overflowY: "auto", fontSize: 12.5, marginBottom: 8 }}>
                  {preview.items.map((x) => (
                    <label key={x.id} style={{ display: "flex", gap: 6, alignItems: "center", borderBottom: "1px solid var(--hair)", padding: "3px 0", opacity: skip.has(x.id) ? 0.5 : 1 }}>
                      <input type="checkbox" data-testid="settle-old-item" checked={!skip.has(x.id)} onChange={() => toggle(x.id)} />
                      <span>غرفة {x.room} · {x.guest} · <bdi dir="ltr">{x.checkin} → {x.checkout}</bdi> · <MI obj={{ ...(x.due > 0.004 ? { [x.currency]: x.due } : {}), ...x.other }} /></span>
                    </label>
                  ))}
                </div>
                <button className="cx-btn cx-btn-gold" data-testid="settle-old-apply" style={{ background: "var(--rust)" }} disabled={busy || note.trim().length < 3 || chosen.length === 0} onClick={() => run(true)}>{note.trim().length < 3 ? "اكتب السبب الأول" : chosen.length === 0 ? "مفيش حجوزات متعلّمة" : `تأكيد تسوية ${chosen.length} حجز`}</button>
              </>);
            })()}
          </>)}
        </div>
      )}
    </div>
  );
}

export function AccountingReports({ records, bookings, roomsCount, from, to, hotels, group, hotelId, canAudit, canSettle }) {
  const [tab, setTab] = useState("summary");
  const hotelName = (id) => hotels.find((h) => h.id === (id ?? 1))?.name || "";
  const tag = `${from}_${to}`;
  const hcol = group ? [{ h: "الفندق", r: (x) => hotelName(x.hotelId) }] : [];

  const revenue = useMemo(() => accrualRevenue(bookings, from, to), [bookings, from, to]);
  const kpis = useMemo(() => hotelKpis(bookings, from, to, roomsCount), [bookings, from, to, roomsCount]);
  const expenses = useMemo(() => expenseLedger(records), [records]);
  const collections = useMemo(() => collectionsJournal(records), [records]);
  const cash = useMemo(() => cashBook(records), [records]);
  const efloat = useMemo(() => expenseFloatBook(records), [records]);
  const epay = useMemo(() => electronicPayments(records, bookings, from, to), [records, bookings, from, to]);
  const fx = useMemo(() => fxTotals(records), [records]);
  const income = useMemo(() => incomeStatement(revenue, expenses, fx.net), [revenue, expenses, fx]);
  const aging = useMemo(() => receivablesAging(bookings, to), [bookings, to]);
  const deposits = useMemo(() => advanceDeposits(bookings, to), [bookings, to]);

  const [audit, setAudit] = useState(null);
  const [auditErr, setAuditErr] = useState(false);
  const [onlyHigh, setOnlyHigh] = useState(true);
  useEffect(() => {
    if (tab !== "audit" || !canAudit) return undefined;
    let alive = true;
    setAudit(null); setAuditErr(false);
    listMoneyAudit(from, to).then((rows) => { if (!alive) return; if (!rows) { setAuditErr(true); return; } setAudit(rows.map(describeAuditEvent)); });
    return () => { alive = false; };
  }, [tab, from, to, canAudit]);
  const auditRows = useMemo(() => (audit || []).filter((e) => (group || e.hotelId == null || e.hotelId === hotelId) && (!onlyHigh || e.level === "high")), [audit, group, hotelId, onlyHigh]);

  const revLines = Object.entries(revenue.byCurrency);
  const svcKeys = ["laundry", "cafeteria", "tours", "pickup", "visaFee", "early"];

  return (
    <div data-testid="accounting-reports">
      <div className="cx-no-print" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }} role="tablist">
        {TABS.filter((t) => t.key !== "audit" || canAudit).map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} data-testid={"acc-tab-" + t.key} className={"cx-btn " + (tab === t.key ? "cx-btn-gold" : "cx-btn-outline")} style={{ fontSize: 13 }} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>
      <div className="cx-print-only" style={{ fontWeight: 800, fontSize: 16, marginBottom: 8 }}>{TABS.find((t) => t.key === tab)?.label}</div>

      {tab === "summary" && (<>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginBottom: 14 }}>
          <Kpi label="نسبة الإشغال" testid="acc-occupancy"><bdi dir="ltr">{kpis.occupancy}%</bdi> <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 400 }}>({kpis.sold} من {kpis.available} ليلة)</span></Kpi>
          <Kpi label="متوسط سعر الليلة (ADR)"><M obj={kpis.adr} /></Kpi>
          <Kpi label="الإيراد لكل غرفة متاحة (RevPAR)"><M obj={kpis.revpar} /></Kpi>
          <Kpi label="متوسط مدة الإقامة"><bdi dir="ltr">{kpis.alos}</bdi> ليلة <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 400 }}>({kpis.arrivals} وصول)</span></Kpi>
        </div>

        <Table title="قائمة الدخل (أساس الاستحقاق)" testid="acc-income" file={`قائمة_الدخل_${tag}.csv`}
          note="الإيراد = ليالي الإقامة اللي وقعت في الفترة + الخدمات − تبديل العملة (باقي/عملة اتصرفت للنزلاء من اليوميات). المصروفات = كل المصاريف المسجلة في اليوميات. كل عملة لوحدها من غير تحويل."
          rows={Object.entries(income).map(([c, v]) => ({ c, ...v }))}
          cols={[{ h: "العملة", r: (x) => x.c }, { h: "منها تبديل عملة والبواقي", r: (x) => <A v={x.fx} />, x: (x) => x.fx }, { h: "الإيرادات", r: (x) => <A v={x.revenue} />, x: (x) => x.revenue }, { h: "المصروفات", r: (x) => <A v={x.expenses} />, x: (x) => x.expenses },
            { h: "صافي الربح التشغيلي", r: (x) => <b><A v={x.net} /></b>, x: (x) => x.net }, { h: "هامش الربح %", r: (x) => <bdi dir="ltr">{x.margin}%</bdi>, x: (x) => x.margin }]} />

        <Table title="الإيرادات حسب البند" testid="acc-revenue-lines" file={`الإيراد_حسب_البند_${tag}.csv`}
          rows={revLines.map(([c, l]) => ({ c, ...l }))}
          cols={[{ h: "العملة", r: (x) => x.c }, { h: "إيراد الغرف", r: (x) => <A v={x.room} />, x: (x) => x.room }, { h: "منها مدفوع أونلاين للمنصة", r: (x) => <A v={x.onlineRoom} />, x: (x) => x.onlineRoom },
            ...svcKeys.map((k) => ({ h: SERVICE_LABELS[k], r: (x) => <A v={x[k]} />, x: (x) => x[k] })), { h: "الإجمالي", r: (x) => <b><A v={x.total} /></b>, x: (x) => x.total }]} />

        <Table title="المصروفات حسب البند" file={`المصروفات_حسب_البند_${tag}.csv`}
          rows={Object.entries(expenses.byCategory).map(([cat, obj]) => ({ cat, obj }))}
          cols={[{ h: "البند", r: (x) => x.cat }, { h: "المبلغ", r: (x) => <M obj={x.obj} />, x: (x) => moneyText(x.obj) }]} />

        <Table title="تحليل مصادر الحجز (القنوات)" testid="acc-sources" file={`مصادر_الحجز_${tag}.csv`}
          rows={revenue.bySource}
          cols={[{ h: "المصدر", r: (x) => x.source }, { h: "حجوزات وصلت في الفترة", r: (x) => x.bookings }, { h: "ليالي", r: (x) => x.roomNights },
            { h: "نسبة من الليالي", r: (x) => (revenue.roomNights ? Math.round((x.roomNights / revenue.roomNights) * 1000) / 10 : 0) + "%" }, { h: "الإيراد", r: (x) => <M obj={x.revenue} />, x: (x) => moneyText(x.revenue) }]} />

        <Table title="التحصيل حسب وسيلة الدفع (أساس نقدي - من اليوميات)" file={`التحصيل_حسب_الوسيلة_${tag}.csv`}
          rows={Object.entries(collections.byMethod).map(([m, obj]) => ({ m, obj }))}
          cols={[{ h: "الوسيلة", r: (x) => x.m }, { h: "المبلغ", r: (x) => <M obj={x.obj} />, x: (x) => moneyText(x.obj) }]} />

        <div className="cx-card" style={{ padding: 12, marginBottom: 14, fontSize: 13 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>أرصدة مهمة في نهاية الفترة ({to})</div>
          <div>مديونيات على النزلاء: <b><MI obj={aging.grand} /></b></div>
          <div>عرابين على حجوزات جاية (التزام على الفندق): <b><MI obj={deposits.total} /></b></div>
        </div>
      </>)}

      {tab === "daily" && (
        <Table title="الإيراد اليومي (ليالي + خدمات)" testid="acc-daily" file={`الإيراد_اليومي_${tag}.csv`} rows={revenue.daily}
          note={`نسبة الإشغال لكل يوم = الليالي المباعة ÷ ${roomsCount} غرفة`}
          cols={[{ h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "ليالي مباعة", r: (x) => x.roomNights },
            { h: "الإشغال %", r: (x) => (roomsCount ? Math.round((x.roomNights / roomsCount) * 1000) / 10 : 0) + "%" }, { h: "الإيراد", r: (x) => <M obj={x.revenue} />, x: (x) => moneyText(x.revenue) }]} />
      )}

      {tab === "cash" && (<>
        <div className="cx-card" style={{ padding: 12, marginBottom: 14, fontSize: 13 }}>
          إجمالي العجز: <b style={{ color: "var(--rust)" }}><MI obj={cash.variance.shortage} /></b> · إجمالي الزيادة: <b><MI obj={cash.variance.surplus} /></b>
          <div style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 4 }}>الرصيد الدفتري = عهدة الخزينة المستلمة (مش عهدة المصاريف) + التحصيل الكاش − المصاريف المدفوعة من الخزينة. الفرق = العهدة اللي استلمها الشيفت اللي بعده − الرصيد الدفتري (بالسالب = عجز).</div>
        </div>
        <Table title="دفتر الخزينة (الكاش) شيفت بشيفت" testid="acc-cashbook" file={`دفتر_الخزينة_${tag}.csv`} rows={cash.rows}
          cols={[...hcol, { h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "الشيفت", r: (x) => x.shift }, { h: "الموظف", r: (x) => x.staffName },
            { h: "عهدة الخزينة أول الشيفت", r: (x) => <M obj={x.opening} />, x: (x) => moneyText(x.opening) }, { h: "تحصيل كاش", r: (x) => <M obj={x.cashIn} />, x: (x) => moneyText(x.cashIn) },
            { h: "مصاريف من الخزينة", r: (x) => <M obj={x.expenses} />, x: (x) => moneyText(x.expenses) }, { h: "الرصيد الدفتري", r: (x) => <b><M obj={x.closing} /></b>, x: (x) => moneyText(x.closing) },
            { h: "استلمه الشيفت اللي بعده", r: (x) => (x.nextOpening ? <><M obj={x.nextOpening} /><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{x.nextStaff}</div></> : "—"), x: (x) => (x.nextOpening ? moneyText(x.nextOpening) : "") },
            { h: "الفرق", r: (x) => (Object.keys(x.diff).length ? <b style={{ color: Object.values(x.diff).some((v) => v < 0) ? "var(--rust)" : "#2F7A4A" }}><M obj={x.diff} /></b> : "✓"), x: (x) => moneyText(x.diff) },
            { h: "الحالة", r: (x) => (x.closed ? "مقفول" : "مفتوح") }]} />
      </>)}

      {tab === "float" && (<>
        <div className="cx-card" data-testid="acc-float-totals" style={{ padding: 12, marginBottom: 14, fontSize: 13, lineHeight: 1.9 }}>
          الإدارة سلّمت للعهدة في الفترة: <b><MI obj={efloat.totals.received} /></b> · اتصرف منها: <b><MI obj={efloat.totals.spent} /></b> · رجع للإدارة آخر اليوم: <b><MI obj={efloat.totals.returned} /></b> · لسه في إيد شيفت مفتوح: <b><MI obj={efloat.totals.inHand} /></b>
          <br />عجز في تسليم العهدة: <b style={{ color: "var(--rust)" }}><MI obj={efloat.totals.shortage} /></b> · زيادة: <b><MI obj={efloat.totals.surplus} /></b>
          <div style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 4 }}>الباقي = استلم من الشيفت اللي قبله + استلم من الإدارة − صرف. الفرق = اللي الشيفت اللي بعده استلمه − الباقي (بالسالب = عجز في التسليم). آخر شيفت في اليوم بيرجّع الباقي للإدارة والصبح بيبدأ من صفر. تفاصيل كل مصروف في "دفتر المصروفات".</div>
        </div>
        <Table title="دفتر عهدة المصاريف شيفت بشيفت" testid="acc-float" file={`دفتر_عهدة_المصاريف_${tag}.csv`} rows={efloat.rows}
          cols={[...hcol, { h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "الشيفت", r: (x) => x.shift }, { h: "الموظف", r: (x) => x.staffName },
            { h: "استلم من الشيفت اللي قبله", r: (x) => <M obj={x.opening} />, x: (x) => moneyText(x.opening) }, { h: "استلم من الإدارة", r: (x) => <M obj={x.received} />, x: (x) => moneyText(x.received) },
            { h: "صرف", r: (x) => <M obj={x.spent} />, x: (x) => moneyText(x.spent) },
            { h: "الباقي معاه", r: (x) => <b style={x.overdrawn ? { color: "var(--rust)" } : undefined}><M obj={x.closing} /></b>, x: (x) => moneyText(x.closing) },
            { h: "استلمه الشيفت اللي بعده", r: (x) => (x.nextOpening ? <><M obj={x.nextOpening} /><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{x.nextStaff}</div></> : x.returnedToMgmt ? "رجع للإدارة" : "—"), x: (x) => (x.nextOpening ? moneyText(x.nextOpening) : x.returnedToMgmt ? "رجع للإدارة" : "") },
            { h: "الفرق", r: (x) => (Object.keys(x.diff).length ? <b style={{ color: Object.values(x.diff).some((v) => v < 0) ? "var(--rust)" : "#2F7A4A" }}><M obj={x.diff} />{Object.values(x.diff).some((v) => v < 0) && <div style={{ fontSize: 11.5 }}>بين {x.staffName} و{x.nextStaff}</div>}</b> : "✓"), x: (x) => moneyText(x.diff) },
            { h: "الحالة", r: (x) => (x.closed ? "مقفول" : "مفتوح") }]} />
      </>)}

      {tab === "collections" && (
        <Table title="يومية التحصيلات التفصيلية" testid="acc-collections" file={`يومية_التحصيلات_${tag}.csv`} rows={collections.items}
          note={`الإجمالي: ${moneyText(collections.total)} · المبالغ بالسالب = رد فلوس لنزيل`}
          cols={[...hcol, { h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "الشيفت", r: (x) => x.shift }, { h: "الموظف", r: (x) => x.staffName },
            { h: "المكان", r: (x) => x.where }, { h: "البيان", r: (x) => x.desc }, { h: "الوسيلة", r: (x) => x.method }, { h: "العملة", r: (x) => x.currency }, { h: "المبلغ", r: (x) => <A v={x.amount} />, x: (x) => x.amount }]} />
      )}

      {tab === "epay" && (<>
        <Table title="ملخص حسب وسيلة الدفع" testid="acc-epay-methods" file={`ملخص_الوسائل_${tag}.csv`} rows={epay.byMethod}
          note="فيزا / فودافون كاش / انستاباي / تحويل بنكي من اليوميات - قارنها بكشف البنك والمحافظ. المبالغ بالسالب = رد فلوس."
          cols={[{ h: "الوسيلة", r: (x) => x.method }, { h: "عدد العمليات", r: (x) => x.count }, { h: "الإجمالي", r: (x) => <M obj={x.total} />, x: (x) => moneyText(x.total) }]} />
        <Table title="تفاصيل كل عملية" testid="acc-epay-lines" file={`عمليات_الفيزا_والتحويلات_${tag}.csv`} rows={epay.lines}
          note={epay.missing ? `⚠ ${epay.missing} عملية من غير تفاصيل (مفيش آخر ٤ أرقام أو اسم/رقم المرسل) - متعلّمة بالأحمر.` : "كل العمليات عليها تفاصيلها."}
          cols={[...hcol, { h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "الشيفت", r: (x) => x.shift }, { h: "الموظف", r: (x) => x.staffName },
            { h: "الوسيلة", r: (x) => x.method }, { h: "المكان", r: (x) => x.where }, { h: "البيان", r: (x) => x.desc },
            { h: "اسم المرسل", r: (x) => x.name || (x.missing ? <span style={{ color: "var(--rust)" }}>ناقص</span> : "—"), x: (x) => x.name },
            { h: "رقم الموبايل / آخر ٤ أرقام", r: (x) => (x.number ? <bdi dir="ltr">{x.number}</bdi> : x.missing ? <span style={{ color: "var(--rust)" }}>ناقص</span> : "—"), x: (x) => x.number },
            { h: "رقم العملية", r: (x) => x.ref || "—", x: (x) => x.ref }, { h: "العملة", r: (x) => x.currency }, { h: "المبلغ", r: (x) => <A v={x.amount} />, x: (x) => x.amount }]} />
        <Table title="الحجوزات المدفوعة أونلاين - ملخص حسب المنصة" testid="acc-online-platforms" file={`الأونلاين_حسب_المنصة_${tag}.csv`} rows={epay.byPlatform}
          note="سعر الغرفة اللي النزيل دفعه للمنصة (تاريخ الدخول في الفترة) - المفروض يتحوّل للفندق بعد العمولة. الخدمات اللي اتحصّلت في الفندق مش هنا (موجودة في اليوميات)."
          cols={[{ h: "المنصة", r: (x) => x.platform }, { h: "عدد الحجوزات", r: (x) => x.count }, { h: "الليالي", r: (x) => x.nights }, { h: "المبلغ", r: (x) => <M obj={x.total} />, x: (x) => moneyText(x.total) }]} />
        <Table title="تفاصيل الحجوزات المدفوعة أونلاين" testid="acc-online-bookings" file={`الحجوزات_الأونلاين_${tag}.csv`} rows={epay.online}
          cols={[...hcol, { h: "رقم الحجز", r: (x) => x.code }, { h: "النزيل", r: (x) => x.guestName }, { h: "الغرفة", r: (x) => x.room }, { h: "المنصة", r: (x) => x.platform },
            { h: "دخول", r: (x) => <bdi dir="ltr">{x.checkin}</bdi>, x: (x) => x.checkin }, { h: "خروج", r: (x) => <bdi dir="ltr">{x.checkout}</bdi>, x: (x) => x.checkout }, { h: "ليالي", r: (x) => x.nights },
            { h: "رقم الحجز على المنصة", r: (x) => x.ref || "—", x: (x) => x.ref }, { h: "الحالة", r: (x) => x.status }, { h: "العملة", r: (x) => x.currency }, { h: "المبلغ", r: (x) => <b><A v={x.amount} /></b>, x: (x) => x.amount }]} />
      </>)}

      {tab === "expenses" && (
        <Table title="دفتر المصروفات التفصيلي" testid="acc-expenses" file={`دفتر_المصروفات_${tag}.csv`} rows={expenses.items}
          note={`الإجمالي: ${moneyText(expenses.total)}`}
          cols={[...hcol, { h: "التاريخ", r: (x) => <bdi dir="ltr">{x.date}</bdi>, x: (x) => x.date }, { h: "الشيفت", r: (x) => x.shift }, { h: "الموظف", r: (x) => x.staffName },
            { h: "البند", r: (x) => x.category }, { h: "البيان", r: (x) => x.desc }, { h: "المكان", r: (x) => x.where }, { h: "العملة", r: (x) => x.currency }, { h: "المبلغ", r: (x) => <A v={x.amount} />, x: (x) => x.amount }]} />
      )}

      {tab === "ar" && (<>
        {canSettle && !group && <SettleOldDues hotelId={hotelId} hotelName={hotelName(hotelId)} />}
        {canSettle && group && <div className="cx-no-print" style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>تسوية الأرصدة القديمة بتتعمل لكل فندق لوحده - اختار الفندق من فوق.</div>}
        <Table title={`أعمار مديونيات النزلاء في ${to}`} testid="acc-aging" file={`أعمار_المديونيات_${to}.csv`}
          rows={AGING_BUCKETS.map((b) => ({ label: b.label, obj: aging.totals[b.key], n: aging.items.filter((i) => i.bucket === b.key).length }))}
          cols={[{ h: "الفترة", r: (x) => x.label }, { h: "عدد الحجوزات", r: (x) => x.n }, { h: "المبلغ", r: (x) => <M obj={x.obj} />, x: (x) => moneyText(x.obj) }]} />
        <Table title="تفاصيل المديونيات (الأقدم الأول)" file={`المديونيات_تفصيلي_${to}.csv`} rows={aging.items}
          note="مبني على الحجوزات المحمّلة (آخر ٣ شهور + حجوزات الفترة المختارة)."
          cols={[...hcol, { h: "رقم الحجز", r: (x) => x.code }, { h: "النزيل", r: (x) => x.guestName }, { h: "الموبايل", r: (x) => <bdi dir="ltr">{x.phone}</bdi>, x: (x) => x.phone }, { h: "الغرفة", r: (x) => x.room },
            { h: "المصدر", r: (x) => x.source }, { h: "دخول", r: (x) => <bdi dir="ltr">{x.checkin}</bdi>, x: (x) => x.checkin }, { h: "خروج", r: (x) => <bdi dir="ltr">{x.checkout}</bdi>, x: (x) => x.checkout },
            { h: "عمر الدين (يوم)", r: (x) => (x.bucket === "inhouse" ? "مقيم" : x.age), x: (x) => (x.bucket === "inhouse" ? "مقيم" : x.age) }, { h: "المتبقي", r: (x) => x.lines.map((l) => <A key={l.currency} v={l.due} c={l.currency} />), x: (x) => x.lines.map((l) => `${l.due} ${l.currency}`).join(" + ") }]} />
        <Table title={`العرابين والدفعات المقدمة (حجوزات بعد ${to})`} testid="acc-deposits" file={`العرابين_${to}.csv`} rows={deposits.items}
          note={`الإجمالي: ${moneyText(deposits.total)} - فلوس اتحصّلت لسه ماقابلهاش إقامة (لو اتلغى الحجز ممكن تترد).`}
          cols={[...hcol, { h: "رقم الحجز", r: (x) => x.code }, { h: "النزيل", r: (x) => x.guestName }, { h: "الغرفة", r: (x) => x.room }, { h: "دخول", r: (x) => <bdi dir="ltr">{x.checkin}</bdi>, x: (x) => x.checkin },
            { h: "إجمالي الحجز", r: (x) => <A v={x.grandTotal} c={x.currency} />, x: (x) => x.grandTotal }, { h: "المدفوع مقدمًا", r: (x) => <b><A v={x.paid} c={x.currency} /></b>, x: (x) => x.paid }, { h: "العملة", r: (x) => x.currency }, { h: "الوسيلة", r: (x) => (x.online ? "أونلاين" : x.method || "") }]} />
      </>)}

      {tab === "audit" && canAudit && (<>
        <div className="cx-no-print" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, fontSize: 13 }}>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={onlyHigh} onChange={(e) => setOnlyHigh(e.target.checked)} data-testid="acc-audit-only-high" /> الحركات الحساسة بس (مسح، إلغاء، تقليل مدفوع، تخفيض سعر، تعديل عهدة)</label>
        </div>
        {auditErr ? <div style={{ color: "var(--rust)", fontSize: 13 }}>تعذر تحميل سجل التدقيق.</div> : !audit ? <div style={{ color: "var(--muted)", fontSize: 13 }}>جارِ التحميل...</div> : (
          <Table title={<><ShieldAlert size={15} style={{ verticalAlign: "middle" }} /> سجل التدقيق المالي</>} testid="acc-audit" file={`سجل_التدقيق_${tag}.csv`} rows={auditRows}
            note={`كل تعديل على الفلوس بيتسجل تلقائيًا في قاعدة البيانات ومحدش يقدر يعدّله أو يمسحه.${audit.length >= AUDIT_LIMIT ? ` (أول ${AUDIT_LIMIT} حركة بس - صغّر الفترة)` : ""}`}
            cols={[{ h: "الوقت", r: (x) => <bdi dir="ltr">{new Date(x.ts).toLocaleString("en-GB", { timeZone: "Africa/Cairo" })}</bdi>, x: (x) => x.ts }, ...(group ? [{ h: "الفندق", r: (x) => hotelName(x.hotelId) }] : []),
              { h: "المستخدم", r: (x) => x.actor }, { h: "النوع", r: (x) => <b style={{ color: x.level === "high" ? "var(--rust)" : undefined }}>{x.kind}</b>, x: (x) => x.kind }, { h: "التفاصيل", r: (x) => x.text }]} />
        )}
      </>)}
    </div>
  );
}

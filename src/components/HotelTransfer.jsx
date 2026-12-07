import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { useHotel } from "../lib/hotelContext";
import { getRooms } from "../data/rooms";
import { getBookingsOverlapping } from "../data/bookings";
import { transferBookingToHotel } from "../data/payments";
import { bookingHotelTotal, fmt, PAYMENT_METHODS } from "../domain/money";
import { todayStr, addDays, nightsBetween } from "../domain/dates";
import { roomStart } from "../domain/bookingLogic";
import { guarded } from "../lib/busy";

/* نقل النزيل لفندق تاني من فنادقنا في نص الإقامة (قرار المالك):
   الحجز بيتقسم لحجزين - الأولاني لحد يوم النقل (بالخدمات اللي اتعملت)، والتاني في الفندق التاني لآخر الإقامة بنفس السعر والعملة،
   والأكواد فاضية (الموظف هناك بيملاها). الفلوس المدفوعة زيادة عن حساب الجزء الأولاني بتتنقل ليومية الشيفت المفتوح في الفندق التاني. */
export function transferPreview(b, date) {
  const nAll = nightsBetween(b.checkin, b.checkout), n1 = nightsBetween(b.checkin, date);
  const total1 = Math.round((Number(b.totalRoom) || 0) * n1 / nAll * 100) / 100;
  const total2 = Math.round(((Number(b.totalRoom) || 0) - total1) * 100) / 100;
  const hotel1 = bookingHotelTotal({ ...b, checkout: date, totalRoom: total1 });
  const paid = Number(b.amountPaid) || 0, prior = Number(b.paymentDetails?.priorPaid) || 0;
  const moved = b.paymentDetails?.onlinePaid ? 0 : Math.max(0, Math.round(Math.min(paid - hotel1, paid - prior) * 100) / 100);
  return { n1, n2: nAll - n1, total1, total2, moved };
}

export function HotelTransferPanel({ booking: b, showToast, onLog, onRefresh, onClose }) {
  const { hotels, hotelId } = useHotel();
  const others = (hotels || []).filter((h) => h.id !== (b.hotelId ?? hotelId) && h.active !== false);
  const minDate = addDays(b.checkin, 1), maxDate = addDays(b.checkout, -1);
  const [toHotel, setToHotel] = useState("");
  const [date, setDate] = useState(() => { const t = todayStr(); return t < minDate ? minDate : t > maxDate ? maxDate : t; });
  const [room, setRoom] = useState("");
  const [method, setMethod] = useState("كاش");
  const [free, setFree] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setFree(null); setRoom("");
    if (!toHotel || !date) return undefined;
    (async () => {
      const [rooms, bks] = await Promise.all([getRooms(), getBookingsOverlapping(date, b.checkout)]);
      if (!live) return;
      if (!rooms || !bks) { setFree([]); showToast("تعذر تحميل غرف الفندق التاني - جرّب تاني"); return; }
      setFree(rooms.filter((r) => r.hotelId === Number(toHotel) && !bks.some((x) => x.room === r.number && x.status !== "ملغي" && roomStart(x) < b.checkout && date < x.checkout && x.checkout > roomStart(x))));
    })();
    return () => { live = false; };
  }, [toHotel, date, b.checkout, showToast]);

  const validDate = date && date >= minDate && date <= maxDate;
  const pv = validDate ? transferPreview(b, date) : null;
  const hName = others.find((h) => h.id === Number(toHotel))?.name || "";

  async function confirm() {
    if (!toHotel || !room || !validDate) { showToast("اختار الفندق والغرفة ويوم النقل"); return; }
    setBusy(true);
    try {
      await guarded("hotel-transfer:" + b.id, async () => {
        const res = await transferBookingToHotel({ bookingId: b.id, room: Number(room), date, method, expectedUpdatedAt: b.updatedAt });
        if (res?.error) { showToast(res.error); if (onRefresh) onRefresh(); return; }
        const d = res.data || {};
        const money = Number(d.moved) > 0 ? ` - واتحوّل ${fmt(d.moved)} ${d.currency} ليومية ${d.toHotel}` : "";
        onLog(`نقل نزيل لفندق تاني - ${b.guestName}: من ${d.fromHotel} (غرفة ${b.room}) إلى ${d.toHotel} (غرفة ${room}) من ${date}${money}`);
        showToast(`اتنقل ${b.guestName} لـ ${d.toHotel} غرفة ${room} من ${date}${money}. أكواد الأفراد هناك فاضية - الموظف يملاها`);
        onClose();
        if (onRefresh) await onRefresh();
      });
    } finally { setBusy(false); }
  }

  return (
    <div data-testid="hotel-transfer-panel" style={{ background: "#fff", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>نقل {b.guestName} لفندق تاني <span style={{ fontWeight: 400, color: "var(--muted)" }}>- الحجز بيتقسم: الجزء اللي فات (والخدمات) بيفضل هنا، والباقي بيبقى حجز جديد في الفندق التاني بنفس السعر والعملة، والفلوس الزيادة بتتحوّل ليومية الشيفت المفتوح هناك</span></div>
      {others.length === 0 ? <div style={{ fontSize: 13, color: "var(--rust)" }}>مفيش فندق تاني شغال</div> : (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select className="cx-select" aria-label="الفندق التاني" data-testid="transfer-hotel" style={{ width: 200 }} value={toHotel} onChange={(e) => setToHotel(e.target.value)}>
            <option value="">اختار الفندق...</option>
            {others.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          <label style={{ fontSize: 13, display: "flex", gap: 4, alignItems: "center" }}>من يوم
            <input className="cx-input" type="date" data-testid="transfer-date" min={minDate} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 150 }} />
          </label>
          {toHotel && (free === null ? <span style={{ fontSize: 13, color: "var(--muted)" }}>جارِ تحميل الغرف...</span> : free.length === 0 ? <span style={{ fontSize: 13, color: "var(--rust)" }}>مفيش غرفة فاضية هناك طول المدة دي</span> : (
            <select className="cx-select" aria-label="الغرفة في الفندق التاني" data-testid="transfer-room" style={{ width: 200 }} value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">اختار الغرفة ({free.length} فاضية)</option>
              {free.map((r) => <option key={r.number} value={r.number}>{r.name ? `${r.number} - ${r.name}` : r.number}</option>)}
            </select>
          ))}
        </div>
      )}
      {pv && (
        <div data-testid="transfer-preview" style={{ fontSize: 12.5, color: "var(--ink)", lineHeight: 1.8 }}>
          هنا: {pv.n1} ليلة ({fmt(pv.total1)} {b.currency}) · {hName || "الفندق التاني"}: {pv.n2} ليلة ({fmt(pv.total2)} {b.currency})
          {pv.moved > 0 ? (
            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <b>فلوس هتتحوّل: {fmt(pv.moved)} {b.currency}</b> (بالسالب في يومية شيفتك، وبالموجب في يومية الشيفت المفتوح هناك) - بوسيلة
              <select className="cx-select" aria-label="وسيلة الفلوس المحوّلة" data-testid="transfer-method" style={{ width: 170, fontSize: 12.5 }} value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          ) : <div style={{ color: "var(--muted)" }}>مفيش فلوس هتتحوّل (المدفوع مش أكتر من حساب الجزء اللي هنا)</div>}
        </div>
      )}
      <div style={{ display: "flex", gap: 6 }}>
        <button className="cx-btn cx-btn-gold" data-testid="transfer-confirm" disabled={!toHotel || !room || !validDate || busy} onClick={confirm}><Building2 size={13} /> نقل للفندق التاني</button>
        <button className="cx-btn cx-btn-outline" onClick={onClose}>إلغاء</button>
      </div>
    </div>
  );
}

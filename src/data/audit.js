import { supabase } from "../lib/supabaseClient";
import { addDays } from "../domain/dates";

/* سجل التدقيق المالي (money_audit) لفترة - للقراءة بس (العميل مايقدرش يكتب فيه).
   التاريخ بيتحسب بتوقيت القاهرة: بنجيب يوم زيادة من كل ناحية ونفلتر هنا.
   بترجّع null لو القراءة فشلت (مثلاً الدور مالوش صلاحية) - مش قايمة فاضية مضلّلة. */
const cairoDay = (ts) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
export const AUDIT_LIMIT = 2000;
export async function listMoneyAudit(from, to) {
  const { data, error } = await supabase.from("money_audit").select("id, ts, actor, tbl, row_id, action, old_val, new_val")
    .gte("ts", addDays(from, -1)).lt("ts", addDays(to, 2)).order("ts", { ascending: false }).limit(AUDIT_LIMIT);
  if (error || !data) return null;
  return data.filter((e) => { const d = cairoDay(e.ts); return d >= from && d <= to; });
}
export { cairoDay };

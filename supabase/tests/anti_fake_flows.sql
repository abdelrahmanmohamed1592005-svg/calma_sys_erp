-- ======================================================================
-- AF) الحجوزات الوهمية والتخريب (قسم ٢٢ في schema.sql)
--     بتتشغّل من money_flows.sql (نفس المستخدمين: gm1 / res1 / st1 / st2 / acc1).
--     التواريخ بعيدة (+٥٠٠ يوم) عشان ماتتعارضش مع حجوزات الاختبارات التانية.
-- ======================================================================
insert into shift_claims(date, shift_key, username, name)
select hotel_today(), 'night', 'st1', 'st1' where not exists (select 1 from shift_claims where date = hotel_today() and username = 'st1');

-- حجز بتاريخ قديم / تاريخ مزيّف
select t.reject('AF1 الموظف مايسجّلش حجز دخوله من سنين', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (601, 'AF1', date '2020-01-01', date '2020-01-05', 100)$q$), 'أكتر من 7 يوم');
select t.reject('AF1 مدير الحجوزات مايسجّلش حجز دخوله من شهرين', t.dml('res1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (601, 'AF1r', hotel_today() - 60, hotel_today() - 55, 100)$q$), 'أكتر من 31 يوم');
select t.reject('AF2 حجز جديد "خرج" من أسبوع = تاريخ مزيّف', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, status) values (601, 'AF2', hotel_today() - 6, hotel_today() - 5, 'تم تسجيل الخروج')$q$), 'تاريخ مزيّف');
-- غرفة مقفولة للأبد
select t.reject('AF3 إقامة ٥٠ سنة مرفوضة', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (601, 'AF3', hotel_today() + 500, hotel_today() + 20000, 100)$q$), 'أكتر من سنة');
select t.reject('AF3 حجز بعد ١٠ سنين مرفوض', t.dml('res1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (601, 'AF3b', hotel_today() + 3650, hotel_today() + 3651, 100)$q$), 'أكتر من سنتين');
-- من غير اسم
select t.reject('AF4 حجز من غير اسم نزيل', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (601, '   ', hotel_today() + 500, hotel_today() + 501, 100)$q$), 'اسم النزيل');
-- الحالات الطبيعية لسه شغّالة
select t.pass('AF5 حجز طبيعي النهارده', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room, price_night) values (601, 'AF5', hotel_today() + 500, hotel_today() + 502, 200, 100)$q$));
select t.pass('AF5 حجز تاني طبيعي', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room, price_night) values (602, 'AF5b', hotel_today() + 497, hotel_today() + 499, 200, 100)$q$));
select t.reject('AF3 تمديد حجز لسنين مرفوض', t.dml('res1', $q$update bookings set checkout = checkin + 5000 where guest_name = 'AF5'$q$), 'أكتر من سنة');
select t.reject('AF4 مسح اسم النزيل من حجز', t.dml('res1', $q$update bookings set guest_name = '' where guest_name = 'AF5'$q$), 'اسم النزيل');
select t.chk('AF5 إنشاء الحجز اتسجّل في سجل المراجعة باسم النزيل والموظف (حتى من غير فلوس)',
  exists (select 1 from money_audit where tbl = 'bookings' and action = 'insert' and actor = 'st1' and new_val ->> 'guest_name' = 'AF5'));

-- موظف الشيفت مايعدّلش حجوزات خلصت من زمان
select set_config('request.jwt.claim.sub', '', false);  -- تجهيز بيانات من غير هوية مستخدم
insert into bookings(room, guest_name, checkin, checkout, total_room, created_at) values (603, 'AF6old', hotel_today() - 40, hotel_today() - 30, 100, now() - interval '40 days');
select t.reject('AF6 الموظف مايمسحش اسم نزيل حجز خلص من شهر', t.dml('st1', $q$update bookings set guest_name = 'HACKED' where guest_name = 'AF6old'$q$), 'أكتر من ٧ أيام');
select t.pass('AF6 مدير الحجوزات يعدّله عادي', t.dml('res1', $q$update bookings set notes = 'مراجعة' where guest_name = 'AF6old'$q$));
select t.pass('AF6 الموظف يعدّل تليفون نزيل حالي', t.dml('st1', $q$update bookings set phone = '0100' where guest_name = 'AF5'$q$));
select t.chk('AF6 تعديل التليفون بيتسجّل في سجل المراجعة', exists (select 1 from money_audit where tbl = 'bookings' and action = 'update' and actor = 'st1' and new_val ->> 'phone' = '0100'));

-- المسح
select t.reject('AF7 مدير الحجوزات مايمسحش حجز خلص (بيضيّع أثر النزيل)', t.dml('res1', $q$delete from bookings where guest_name = 'AF6old'$q$), 'مايتمسحش');
select t.pass('AF7 حجز مستقبلي اتعمل غلط بيتمسح عادي', t.dml('res1', $q$delete from bookings where guest_name = 'AF5b'$q$));
select t.chk('AF7 المسح حافظ الحجز كامل في سجل المراجعة', exists (select 1 from money_audit where tbl = 'bookings' and action = 'delete' and actor = 'res1' and old_val ->> 'guest_name' = 'AF5b' and old_val ? 'code'));
select set_config('request.jwt.claim.sub', '', false);  -- تجهيز بيانات من غير هوية مستخدم
insert into bookings(room, guest_name, checkin, checkout, total_room) select 604 + g, 'AFbulk', hotel_today() + 660, hotel_today() + 661, 10 from generate_series(0, 4) g;
select t.reject('AF8 مسح ٥ حجوزات في طلب واحد ممنوع', t.dml('res1', $q$delete from bookings where guest_name = 'AFbulk'$q$), 'طلب واحد');
select t.eqn('AF8 مفيش حاجة اتمسحت', (select count(*) from bookings where guest_name = 'AFbulk'), 5);
select set_config('request.jwt.claim.sub', '', false);  -- تجهيز بيانات من غير هوية مستخدم
insert into bookings(room, guest_name, checkin, checkout, total_room) select 601 + (g % 16), 'AFmass', hotel_today() + 900 + (g / 16) * 2, hotel_today() + 901 + (g / 16) * 2, 10 from generate_series(0, 59) g;
select t.reject('AF8 تعديل ٦٠ حجز في طلب واحد ممنوع', t.dml('res1', $q$update bookings set guest_name = 'x' where guest_name = 'AFmass'$q$), 'طلب واحد');
select t.eqn('AF8 مفيش اسم اتغيّر', (select count(*) from bookings where guest_name = 'AFmass'), 60);

-- معدل الإغراق (الحد بيتقلّل هنا مؤقتًا)
update calma_limits set value = 1 where key = 'booking_inserts_per_hour';
select t.reject('AF9 إغراق حجوزات من نفس الحساب بيتوقف', t.dml('st1', $q$insert into bookings(room, guest_name, checkin, checkout, total_room) values (610, 'AF9', hotel_today() + 680, hotel_today() + 681, 10)$q$), 'ساعة واحدة');
update calma_limits set value = 1 where key = 'booking_deletes_per_hour';
select t.reject('AF9 مسح متكرر من نفس الحساب بيتوقف', t.dml('res1', $q$delete from bookings where guest_name = 'AFbulk' and room = 604$q$), 'ساعة واحدة');
update calma_limits set value = 1000000 where key in ('booking_inserts_per_hour', 'booking_deletes_per_hour');

-- سجل الحركة مايتغرقش
select t.reject('AF11 ٥٠٠٠ سطر وهمي في سجل الحركة في طلب واحد', t.dml('st1', $q$insert into activity_log(action) select 'x' from generate_series(1, 5000)$q$), 'طلب واحد');
select t.pass('AF11 سطر عادي في سجل الحركة', t.dml('st1', $q$insert into activity_log(action) values ('عملية عادية')$q$));
update calma_limits set value = 0 where key = 'activity_per_hour';
select t.reject('AF11 إغراق سجل الحركة سطر سطر بيتوقف', t.dml('st1', $q$insert into activity_log(action) values ('x')$q$), 'ساعة واحدة');
update calma_limits set value = 1000000 where key = 'activity_per_hour';

-- إقفال الشيفت بأرقام مزيّفة: الأرقام المحفوظة دايمًا حساب السيرفر
select set_config('request.jwt.claim.sub', '', false);  -- تجهيز بيانات من غير هوية مستخدم
insert into shift_records(hotel_id, date, shift_key, staff_name, staff_username, handover, expense_float, rows)
values (1, hotel_today() + 2, 'evening', 'st1', 'st1', '{"EGP": 100}', false, jsonb_build_array(
  jsonb_build_object('room', 605, 'expenseDesc', 'x', 'expenseAmt', 40, 'expenseCategory', 'أخرى', 'expenseCurrency', 'EGP',
    'collectionDesc', 'AFsh', 'collectionAmt', 300, 'collectionMethod', 'كاش', 'collectionCurrency', 'EGP', 'paymentDetails', '{}'::jsonb, 'notes', '')));
select t.pass('AF12 الموظف بيقفل شيفته وباعت أرقام مزيّفة', t.dml('st1', $q$update shift_records set closed = true, closing_cash = '{"EGP": 1}', total_collections = '{"EGP": 1}', by_method_currency = '{}' where date = hotel_today() + 2 and shift_key = 'evening'$q$));
select t.eqn('AF12 رصيد الخزينة المحفوظ = العهدة + التحصيل - المصاريف (مش الرقم المزيّف)', (select calma_num(closing_cash ->> 'EGP') from shift_records where date = hotel_today() + 2 and shift_key = 'evening'), 360);
select t.eqn('AF12 إجمالي التحصيل المحفوظ حقيقي', (select calma_num(total_collections ->> 'EGP') from shift_records where date = hotel_today() + 2 and shift_key = 'evening'), 300);
select t.eqn('AF12 التحصيل حسب الوسيلة حقيقي', (select calma_num(by_method_currency -> 'كاش' ->> 'EGP') from shift_records where date = hotel_today() + 2 and shift_key = 'evening'), 300);

-- "مدفوع قبل السيستم" اتلغى: الدالة بترفض لأي حد
select t.reject('AF13 موظف الشيفت مايسجّلش مدفوع قبل السيستم', t.dml('st1', $q$select set_booking_prior_paid((select id from bookings where guest_name = 'AF5'), 50, null, null)$q$), 'اتلغى');
select t.reject('AF13 المدير العام كمان', t.dml('gm1', $q$select set_booking_prior_paid((select id from bookings where guest_name = 'AF5'), 50, null, null)$q$), 'اتلغى');

-- تسوية الأرصدة القديمة (بداية على نضيف)
select set_config('request.jwt.claim.sub', '', false);
insert into bookings(hotel_id, room, guest_name, checkin, checkout, total_room, price_night, currency, other_charges, status)
values (1, 605, 'AF14', date '2001-01-01', date '2001-01-03', 1000, 500, 'EGP', '{"USD": {"cafeteria": 10}}', 'تم تسجيل الخروج');
update bookings set amount_paid = 300 where guest_name = 'AF14';
insert into bookings(hotel_id, room, guest_name, checkin, checkout, total_room, price_night, currency, status)
values (1, 606, 'AF14keep', date '2001-01-05', date '2001-01-06', 400, 400, 'EGP', 'تم تسجيل الخروج'),
       (1, 607, 'AF14stay', date '2001-01-30', date '2001-02-05', 600, 100, 'EGP', 'تم تسجيل الدخول');
select t.reject('AF14 موظف الشيفت مايسوّيش أرصدة', t.try('st1', $q$select settle_old_dues(1, date '2001-01-31', 'غلط قديم', true)$q$), 'المطوّر بس');
select t.reject('AF14 مدير الحجوزات مايسوّيش أرصدة', t.try('res1', $q$select settle_old_dues(1, date '2001-01-31', 'غلط قديم', true)$q$), 'المطوّر بس');
select t.reject('AF14 من غير سبب مرفوضة', t.try('dv1', $q$select settle_old_dues(1, date '2001-01-31', ' ', true)$q$), 'سبب التسوية');
select t.reject('AF14 تاريخ في المستقبل مرفوض', t.try('dv1', $q$select settle_old_dues(1, hotel_today() + 1, 'غلط قديم', true)$q$), 'النهارده أو قبله');
select t.pass('AF14 المعاينة بتشتغل', t.try('dv1', $q$select settle_old_dues(1, date '2001-01-31', null, false)$q$));
select t.eqn('AF14 المعاينة ماغيّرتش حاجة', (select amount_paid from bookings where guest_name = 'AF14'), 300);
select t.reject('AF14 المدير العام مايسوّيش', t.try('gm1', $q$select settle_old_dues(1, date '2001-01-31', 'غلط قديم', true)$q$), 'المطوّر بس');
select t.reject('AF14 الحسابات ماتسوّيش', t.try('acc1', $q$select settle_old_dues(1, date '2001-01-31', 'غلط قديم', true)$q$), 'المطوّر بس');
select t.pass('AF14 المطوّر بيسوّي (وشال علامة حجز حقيقي)', t.try('dv1', $q$select settle_old_dues(1, date '2001-01-31', 'أرصدة غلط من قبل السيستم', true, jsonb_build_array((select id from bookings where guest_name = 'AF14keep')))$q$));
select t.eqn('AF14 الحجز اللي اتشالت علامته فضل عليه متبقيه', (select coalesce(amount_paid, 0) from bookings where guest_name = 'AF14keep'), 0);
select t.eqn('AF14 النزيل اللي لسه مقيم (خروجه بعد التاريخ) مااتلمسش', (select coalesce(amount_paid, 0) from bookings where guest_name = 'AF14stay'), 0);
select t.eqn('AF14 المدفوع بقى = الإجمالي', (select amount_paid from bookings where guest_name = 'AF14'), 1000);
select t.eqn('AF14 المتسوّى متعلّم priorPaid', (select calma_num(payment_details ->> 'priorPaid') from bookings where guest_name = 'AF14'), 700);
select t.eqn('AF14 خدمات الدولار اتقفلت', (select calma_num(other_paid ->> 'USD') from bookings where guest_name = 'AF14'), 10);
select t.eqn('AF14 والدولار متعلّم priorOther', (select calma_num(payment_details -> 'priorOther' ->> 'USD') from bookings where guest_name = 'AF14'), 10);
select t.chk('AF14 مفيش متبقي على الحجز', (select booking_hotel_total(b) - b.amount_paid < 0.005 and booking_other_due(b) = '{}'::jsonb from bookings b where guest_name = 'AF14'));
select t.chk('AF14 مادخلش أي يومية', not exists (select 1 from shift_records, jsonb_array_elements(rows) r where r ->> 'bookingId' = (select id::text from bookings where guest_name = 'AF14')));
select t.pass('AF14 تعديل الحجز من الشاشة', t.dml('res1', $q$update bookings set payment_details = '{"senderName": "", "senderNumber": "", "ref": "", "onlinePaid": false}'::jsonb, notes = 'x' where guest_name = 'AF14'$q$));
select t.eqn('AF14 تعديل الشاشة مامسحش التسوية', (select calma_num(payment_details -> 'priorOther' ->> 'USD') from bookings where guest_name = 'AF14'), 10);

-- المطوّر يمسح استهلاك كافيتيريا مسجّل عليه هو (قرار المالك)
select set_config('request.jwt.claim.sub', '', false);
insert into staff_cafeteria(hotel_id, day, shift_key, consumer_username, consumer_name, description, amount, currency)
values (1, hotel_today(), 'morning', 'dv1', 'dv1', 'AF15 بيبسي', 5, 'EGP');
select t.pass('AF15 المطوّر بيمسح استهلاكه هو', t.dml('dv1', $q$delete from staff_cafeteria where description = 'AF15 بيبسي'$q$));
select t.chk('AF15 الاستهلاك اتمسح', not exists (select 1 from staff_cafeteria where description = 'AF15 بيبسي'));

-- المطوّر يمسح استهلاك عليه سداد كمان
select set_config('request.jwt.claim.sub', '', false);
insert into staff_cafeteria(hotel_id, day, shift_key, consumer_username, consumer_name, description, amount, currency, paid_amount)
values (1, hotel_today(), 'morning', 'dv1', 'dv1', 'AF16 بيبسي', 15, 'EGP', 10);
select t.pass('AF16 المطوّر بيمسح استهلاك عليه سداد', t.dml('dv1', $q$delete from staff_cafeteria where description = 'AF16 بيبسي'$q$));
-- سجل التدقيق للمطوّر بس
select t.eq('AF17 المدير العام مابيشوفش سجل التدقيق', t.try('gm1', $q$do $d$ begin if (select count(*) from money_audit) > 0 then raise exception 'شايف'; end if; end $d$$q$), null);
select t.eq('AF17 الحسابات ماتشوفش سجل التدقيق', t.try('acc1', $q$do $d$ begin if (select count(*) from money_audit) > 0 then raise exception 'شايف'; end if; end $d$$q$), null);
select t.reject('AF17 المطوّر بيشوف سجل التدقيق', t.try('dv1', $q$do $d$ begin if (select count(*) from money_audit) > 0 then raise exception 'شايف'; end if; end $d$$q$), 'شايف');
select t.chk('AF17 التسوية اتسجّلت في سجل التدقيق مش سجل الحركة', exists (select 1 from money_audit where tbl = 'settlement' and actor = 'dv1') and not exists (select 1 from activity_log where action like 'تسوية أرصدة قديمة%'));

select set_config('request.jwt.claim.sub', '', false);
insert into activity_log(username, action) values ('dv1', 'تسوية أرصدة قديمة: AF18');
select t.eq('AF18 المدير العام مابيشوفش تسوية قديمة في سجل الحركة', t.try('gm1', $q$do $d$ begin if exists (select 1 from activity_log where action like '%AF18%') then raise exception 'شايف'; end if; end $d$$q$), null);
select t.reject('AF18 المطوّر بيشوفها', t.try('dv1', $q$do $d$ begin if exists (select 1 from activity_log where action like '%AF18%') then raise exception 'شايف'; end if; end $d$$q$), 'شايف');

-- حدود الحماية نفسها مقفولة على الواجهة
select t.reject('AF10 المدير العام مايقدرش يغيّر حدود الحماية', t.dml('gm1', $q$update calma_limits set value = 999999$q$), 'permission denied');
select t.reject('AF10 محدش من الواجهة يقفل جلسات حد', t.dml('gm1', $q$select calma_revoke_sessions(id) from profiles$q$), 'permission denied');

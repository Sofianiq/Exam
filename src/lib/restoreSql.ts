// تحويل النسخة الاحتياطية (JSON من الإعدادات ← النسخ الاحتياطي) إلى ملفات SQL تُشغَّل بالترتيب في مشروع Supabase جديد
// بعد تشغيل supabase/schema.sql. دون هذا التحويل لا تنفع النسخة عند فقدان قاعدة البيانات.
//
// - ترفض الملفات العمل على قاعدة فيها طلبة أو مواد أو حسابات (لا تُستبدل بيانات موجودة).
// - تُعطَّل قوادح النظام أثناء الإدخال وحده، فتعود السجلات كما كانت (الحالات والتواريخ ورموز التحقق).
// - كلمات المرور ليست في النسخة: تُنشأ الحسابات بكلمات مرور عشوائية يعيد مدير النظام تعيينها.
// - الأعمدة تُطابَق بما هو موجود في قاعدة البيانات، فتصلح نسخة قديمة مع مخطط أحدث.

export type Snapshot = Record<string, unknown> & { exported_at?: string }

/** الجداول بترتيب الاعتماد بينها */
const TABLES = ['departments', 'academic_years', 'profiles', 'curriculum', 'legacy_imports', 'students', 'subjects', 'grades', 'carried_grades', 'mark_decisions', 'decision_grants', 'announcements', 'grade_appeals'] as const

export const TABLE_LABEL: Record<(typeof TABLES)[number], string> = {
  departments: 'الأقسام',
  academic_years: 'السنوات الدراسية',
  profiles: 'الحسابات',
  curriculum: 'مواد الخطة الدراسية',
  legacy_imports: 'عمليات الترحيل',
  students: 'الطلبة',
  subjects: 'المواد',
  grades: 'سجلات الدرجات',
  carried_grades: 'امتحانات المواد المحمل بها',
  mark_decisions: 'قرارات الدرجات',
  decision_grants: 'درجات القرار الممنوحة',
  announcements: 'الإعلانات',
  grade_appeals: 'طلبات إعادة النظر',
}

type Row = Record<string, unknown>
const rowsOf = (s: Snapshot, t: string): Row[] => (Array.isArray(s[t]) ? (s[t] as Row[]) : [])

/** محتوى النسخة للعرض قبل الاستعادة، أو سبب عدم صلاحيتها */
export function describeSnapshot(s: unknown): { ok: true; exportedAt: string | null; counts: [string, number][] } | { ok: false; reason: string } {
  if (!s || typeof s !== 'object') return { ok: false, reason: 'الملف ليس نسخة احتياطية من هذا النظام.' }
  const snap = s as Snapshot
  const missing = (['departments', 'academic_years', 'profiles', 'students', 'subjects', 'grades'] as const).filter((t) => !Array.isArray(snap[t]))
  if (missing.length) return { ok: false, reason: `الملف ناقص: لا يحتوي على ${missing.map((t) => TABLE_LABEL[t]).join('، ')}.` }
  return { ok: true, exportedAt: snap.exported_at ?? null, counts: TABLES.map((t) => [TABLE_LABEL[t], rowsOf(snap, t).length]) }
}

/** نص JSON داخل علامتي اقتباس لا يمكن أن تظهرا فيه */
function quote(json: string): string {
  let tag = '$j$'
  for (let i = 0; json.includes(tag); i++) tag = `$j${i}$`
  return tag + json + tag
}

const HELPERS = `-- قاعدة البيانات يجب أن تكون جديدة: شغّل supabase/schema.sql أولاً ثم هذه الملفات بالترتيب
do $$ begin
  if exists (select 1 from public.students) or exists (select 1 from public.subjects) or exists (select 1 from public.profiles) then
    raise exception 'توقفت الاستعادة: قاعدة البيانات ليست فارغة. هذه الملفات لمشروع جديد فقط.';
  end if;
end $$;

-- دالة مؤقتة تُحذف في آخر ملف: تُدخل الصفوف كما هي في الأعمدة الموجودة فعلاً (عدا المحسوبة تلقائياً)
create or replace function public.restore_rows(p_table text, p_columns text[], p_rows jsonb) returns text
language plpgsql set search_path = '' as $$
declare v_cols text; v_n int;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
  from pg_catalog.pg_attribute a
  where a.attrelid = ('public.' || p_table)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attname = any (p_columns);
  execute format('alter table public.%I disable trigger user', p_table);
  if p_table = 'settings' then
    execute format('update public.settings s set (%1$s) = (select %1$s from jsonb_populate_record(null::public.settings, $1)) where s.id = 1', v_cols) using p_rows -> 0;
  else
    execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict do nothing', p_table, v_cols) using p_rows;
  end if;
  get diagnostics v_n = row_count;
  execute format('alter table public.%I enable trigger user', p_table);
  return p_table || ': ' || v_n;
end $$;
revoke all on function public.restore_rows(text, text[], jsonb) from public, anon, authenticated;

-- حسابات الدخول: بكلمات مرور عشوائية (النسخة لا تحتوي كلمات المرور)
create or replace function public.restore_users(p_rows jsonb) returns text
language plpgsql set search_path = '' as $$
declare v_n int;
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  select '00000000-0000-0000-0000-000000000000', (p ->> 'id')::uuid, 'authenticated', 'authenticated', (p ->> 'username') || '@exam.local',
         extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf', 6)), now(), '{"provider":"email","providers":["email"]}'::jsonb,
         jsonb_build_object('full_name', p ->> 'full_name'), now(), now(), '', '', '', '', '', '', '', ''
  from jsonb_array_elements(p_rows) p
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select gen_random_uuid(), (p ->> 'id')::uuid, p ->> 'id',
         jsonb_build_object('sub', p ->> 'id', 'email', (p ->> 'username') || '@exam.local', 'email_verified', true, 'phone_verified', false), 'email', now(), now(), now()
  from jsonb_array_elements(p_rows) p
  where not exists (select 1 from auth.identities i where i.user_id = (p ->> 'id')::uuid);
  return 'users: ' || v_n;
end $$;
revoke all on function public.restore_users(jsonb) from public, anon, authenticated;

-- الصفوف الأولية التي أضافها schema.sql تُستبدل بما في النسخة
delete from public.curriculum;
update public.settings set current_year_id = null where id = 1;
delete from public.academic_years;
delete from public.departments;
`

const footer = (counts: [table: string, n: number][], admins: string[]) => `-- التأكد من أن كل الصفوف وصلت، ثم حذف الدالتين المؤقتتين
do $$ declare v_n bigint; begin
${counts.map(([t, n]) => `  select count(*) into v_n from public.${t};\n  if v_n <> ${n} then raise exception 'الاستعادة ناقصة: ${t} فيه % صفاً والمتوقع ${n}. أعد تشغيل الملفات بالترتيب.', v_n; end if;`).join('\n')}
end $$;
drop function if exists public.restore_rows(text, text[], jsonb);
drop function if exists public.restore_users(jsonb);
select 'اكتملت الاستعادة: ${counts.map(([t, n]) => `${t} ${n}`).join('، ')}' as "النتيجة";

-- الخطوة الأخيرة: ضع كلمة مرور لحساب مدير النظام، ثم أزل علامتي التعليق (--) وشغّل السطر.
-- بعد الدخول أعد تعيين كلمات مرور بقية الحسابات من صفحة «المستخدمون»، وأنشئ حسابات بوابة الطلبة من جديد.
${(admins.length ? admins : ['admin']).map((u) => `-- update auth.users set encrypted_password = extensions.crypt('ضع-كلمة-مرور-قوية', extensions.gen_salt('bf', 10)) where email = '${u.replace(/'/g, "''")}@exam.local';`).join('\n')}
`

/** أعمدة لا معنى لاستعادتها: حسابات بوابة الطلبة ليست في النسخة */
const DROP: Record<string, string[]> = { students: ['portal_account_id'] }

/** الأقدم أولاً: سجل الطالب المرحَّل يشير إلى سجله في السنة السابقة (promoted_from)، وقد يقع كل منهما في ملف */
function byYear(s: Snapshot): Row[] {
  const label = new Map(rowsOf(s, 'academic_years').map((y) => [y.id, String(y.label ?? '')]))
  const of = (r: Row) => label.get(r.year_id) ?? ''
  return [...rowsOf(s, 'students')].sort((a, b) => of(a).localeCompare(of(b)))
}

/** ملفات SQL بالترتيب؛ حجم كل منها دون حد محرر Supabase (نحو 1 ميغابايت) */
export function buildRestoreSql(snapshot: Snapshot, maxBytes = 700_000): string[] {
  const size = (s: string) => new TextEncoder().encode(s).length
  const files: string[] = []
  let cur = HELPERS
  let bytes = size(cur)
  const add = (sql: string) => {
    const n = size(sql)
    if (bytes + n > maxBytes && bytes > 0) {
      files.push(cur)
      cur = ''
      bytes = 0
    }
    cur += sql
    bytes += n
  }

  const load = (table: string, rows: Row[], call = 'restore_rows') => {
    const skip = new Set(DROP[table] ?? [])
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => !skip.has(c))
    // القيم الفارغة تُحذف من النص (تعود فارغة عند الإدخال) فيصغر الملف
    const compact = rows.map((r) => JSON.stringify(Object.fromEntries(columns.filter((c) => r[c] != null).map((c) => [c, r[c]]))))
    const limit = Math.max(20_000, Math.floor(maxBytes / 3))
    for (let i = 0; i < compact.length; ) {
      const part: string[] = []
      let n = 0
      while (i < compact.length && (!part.length || n < limit)) {
        n += size(compact[i])
        part.push(compact[i++])
      }
      const json = quote(`[${part.join(',\n')}]`)
      add(call === 'restore_users' ? `select public.restore_users(${json});\n` : `select public.restore_rows('${table}', array[${columns.map((c) => `'${c.replace(/'/g, "''")}'`).join(',')}], ${json});\n`)
    }
  }

  const profiles = rowsOf(snapshot, 'profiles').map((p) => ({ ...p, must_change_password: true }) as Row)
  for (const t of TABLES) {
    if (t === 'profiles') load('profiles', profiles.map(({ id, username, full_name }) => ({ id, username, full_name })), 'restore_users')
    load(t, t === 'profiles' ? profiles : t === 'students' ? byYear(snapshot) : rowsOf(snapshot, t))
  }
  load('settings', rowsOf(snapshot, 'settings').slice(0, 1))
  add(
    footer(
      TABLES.map((t) => [t, rowsOf(snapshot, t).length]),
      profiles.filter((p) => p.role === 'admin').map((p) => String(p.username)),
    ),
  )
  files.push(cur)
  return files.map((f, i) => `-- استعادة نسخة احتياطية${snapshot.exported_at ? ` بتاريخ ${snapshot.exported_at.slice(0, 10)}` : ''} — الملف ${i + 1} من ${files.length}\n${f}`)
}

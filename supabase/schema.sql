-- =====================================================================
--  نظام إدارة اللجنة الامتحانية
--  كلية التقنيات الصحية والطبية — جامعة السراج الأهلية
--
--  مخطط قاعدة البيانات (Supabase / PostgreSQL 15+)
--  التشغيل: Supabase Dashboard ← SQL Editor ← الصق الملف كاملاً ← Run
--  الملف قابل لإعادة التشغيل بأمان (لا يحذف البيانات الموجودة).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1) الجداول
-- ---------------------------------------------------------------------

create table if not exists public.departments (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  code         text not null unique,
  has_evening  boolean not null default false,
  stages       smallint not null default 4 check (stages between 1 and 6),
  entry_open   boolean not null default true,
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.academic_years (
  id          uuid primary key default gen_random_uuid(),
  label       text not null unique check (label ~ '^\d{4}-\d{4}$'),
  created_at  timestamptz not null default now()
);

create table if not exists public.profiles (
  id                    uuid primary key references auth.users (id) on delete cascade,
  username              text not null unique,
  full_name             text not null,
  title                 text,
  role                  text not null check (role in ('admin','dean','assistant_dean','committee','head','teacher')),
  department_id         uuid references public.departments (id) on delete set null,
  active                boolean not null default true,
  must_change_password  boolean not null default true,
  created_at            timestamptz not null default now(),
  created_by            uuid
);

create table if not exists public.settings (
  id               int primary key default 1 check (id = 1),
  university_name  text not null default 'جامعة السراج الأهلية',
  college_name     text not null default 'كلية التقنيات الصحية والطبية',
  entry_open       boolean not null default true,
  pass_mark        numeric(5,2) not null default 50,
  rounding         text not null default 'round' check (rounding in ('none','round','ceil')),
  grade_scale      jsonb not null default '[{"min":90,"label":"امتياز"},{"min":80,"label":"جيد جداً"},{"min":70,"label":"جيد"},{"min":60,"label":"متوسط"},{"min":50,"label":"مقبول"},{"min":0,"label":"ضعيف"}]',
  average_mode     text not null default 'weighted' check (average_mode in ('simple','weighted')),
  idle_minutes     int not null default 60 check (idle_minutes between 5 and 600),
  current_year_id  uuid references public.academic_years (id) on delete set null,
  updated_at       timestamptz not null default now()
);

create table if not exists public.students (
  id             uuid primary key default gen_random_uuid(),
  year_id        uuid not null references public.academic_years (id) on delete cascade,
  department_id  uuid not null references public.departments (id) on delete cascade,
  stage          smallint not null check (stage between 1 and 6),
  shift          text not null check (shift in ('morning','evening')),
  seq            int not null,
  full_name      text not null check (length(trim(full_name)) > 0),
  status         text not null default 'active' check (status in ('active','withdrawn','postponed')),
  notes          text,
  created_at     timestamptz not null default now(),
  unique (year_id, department_id, stage, shift, full_name)
);
create index if not exists students_class_idx on public.students (year_id, department_id, stage, shift, seq);

create table if not exists public.subjects (
  id                uuid primary key default gen_random_uuid(),
  year_id           uuid not null references public.academic_years (id) on delete cascade,
  department_id     uuid not null references public.departments (id) on delete cascade,
  stage             smallint not null check (stage between 1 and 6),
  shift             text not null check (shift in ('morning','evening')),
  term              smallint not null check (term in (1,2)),
  name              text not null check (length(trim(name)) > 0),
  code              text,
  units             numeric(4,1),
  teacher_ids       uuid[] not null default '{}',
  coursework_max    numeric(5,2) not null default 40,
  cw_practical_max  numeric(5,2) not null default 15,
  practical_max     numeric(5,2) not null default 25,
  final_max         numeric(5,2) generated always as (100 - coursework_max - practical_max) stored,
  status            text not null default 'draft' check (status in ('draft','submitted','returned','approved')),
  status_note       text,
  submitted_at      timestamptz,
  submitted_by      uuid,
  reviewed_at       timestamptz,
  reviewed_by       uuid,
  sort              int not null default 0,
  created_at        timestamptz not null default now(),
  check (coursework_max >= 0 and practical_max >= 0 and coursework_max + practical_max <= 100),
  check (cw_practical_max >= 0 and cw_practical_max <= coursework_max),
  unique (year_id, department_id, stage, shift, term, name)
);
create index if not exists subjects_class_idx on public.subjects (year_id, department_id, stage, shift, term);
create index if not exists subjects_teachers_idx on public.subjects using gin (teacher_ids);

create table if not exists public.grades (
  subject_id       uuid not null references public.subjects (id) on delete cascade,
  student_id       uuid not null references public.students (id) on delete cascade,
  cw_theory        numeric(5,2),
  cw_practical     numeric(5,2),
  final_practical  numeric(5,2),
  final_theory     numeric(5,2),
  special          text check (special in ('absent','postponed','banned')),
  note             text,
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  primary key (subject_id, student_id)
);
create index if not exists grades_student_idx on public.grades (student_id);

-- الخطة الدراسية لكل قسم (تُستورد منها المواد في كل سنة دراسية)
create table if not exists public.curriculum (
  id               uuid primary key default gen_random_uuid(),
  department_id    uuid not null references public.departments (id) on delete cascade,
  stage            smallint not null check (stage between 1 and 6),
  term             smallint not null check (term in (1,2)),
  sort             int not null default 0,
  name             text not null check (length(trim(name)) > 0),
  name_en          text,
  category         text,
  language         text,
  theory_hours     numeric(4,1) not null default 0,
  practical_hours  numeric(4,1) not null default 0,
  units            numeric(4,1) not null default 0,
  created_at       timestamptz not null default now(),
  unique (department_id, stage, term, name)
);

-- ترقيات الإصدار الثاني: الدور الثاني، اسم رئيس القسم، قواعد النتيجة
alter table public.departments add column if not exists head_name text;
alter table public.settings add column if not exists second_round_cap numeric(5,2);
alter table public.settings add column if not exists max_failed_subjects int not null default 2;
alter table public.grades add column if not exists r2_final_practical numeric(5,2);
alter table public.grades add column if not exists r2_final_theory numeric(5,2);
alter table public.grades add column if not exists r2_special text check (r2_special in ('absent','postponed','banned'));
alter table public.subjects add column if not exists r2_status text not null default 'draft'
  check (r2_status in ('draft','submitted','returned','approved'));
alter table public.subjects add column if not exists r2_note text;
alter table public.subjects add column if not exists r2_submitted_at timestamptz;
alter table public.subjects add column if not exists r2_reviewed_at timestamptz;
alter table public.subjects add column if not exists r2_reviewed_by uuid;

-- ترقيات الإصدار الثالث: المواد التقويمية (الوزارية)، حجب الدرجات عن التدريسيين، الإعلانات
alter table public.subjects add column if not exists ministerial boolean not null default false;
alter table public.subjects add column if not exists final_min numeric(5,2);
alter table public.curriculum add column if not exists ministerial boolean not null default false;
alter table public.settings add column if not exists hide_grades_when_closed boolean not null default true;
do $$ begin
  alter table public.subjects add constraint subjects_final_min_check
    check (final_min is null or (final_min >= 0 and final_min <= 100 - coursework_max));
exception when duplicate_object then null; end $$;

create table if not exists public.announcements (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (length(trim(title)) > 0),
  body           text not null default '',
  level          text not null default 'info' check (level in ('info','important','urgent')),
  department_id  uuid references public.departments (id) on delete cascade,
  audience       text not null default 'all' check (audience in ('all','teachers','heads')),
  pinned         boolean not null default false,
  expires_at     timestamptz,
  created_by     uuid default auth.uid(),
  created_by_name text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists announcements_created_idx on public.announcements (created_at desc);

-- ترقيات الإصدار الرابع: التدريسي في أكثر من قسم، رمز التحقق من النتيجة، أسماء الموقعين على النتيجة
alter table public.profiles add column if not exists extra_department_ids uuid[] not null default '{}';
alter table public.settings add column if not exists dean_name text;
alter table public.settings add column if not exists committee_head_name text;
alter table public.students add column if not exists verify_code text;
update public.students set verify_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)) where verify_code is null;
alter table public.students alter column verify_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
alter table public.students alter column verify_code set not null;
create unique index if not exists students_verify_code_idx on public.students (verify_code);

-- ترقيات الإصدار الخامس: ترحيل بيانات النظام السابق، درجات القرار، خصم الدور الثاني، الرقم الجامعي
alter table public.settings add column if not exists second_round_deduction numeric(5,2) not null default 10;
alter table public.subjects add column if not exists r2_deduction numeric(5,2);
alter table public.subjects add column if not exists legacy boolean not null default false;
alter table public.subjects add column if not exists legacy_meta jsonb;
alter table public.grades add column if not exists decision numeric(5,2);
alter table public.grades add column if not exists r2_decision numeric(5,2);
alter table public.grades add column if not exists final_override numeric(5,2);
alter table public.grades add column if not exists legacy jsonb;
alter table public.students add column if not exists student_no text;
alter table public.students add column if not exists gender text;
do $$ begin
  alter table public.settings add constraint settings_r2_deduction_check check (second_round_deduction between 0 and 50);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.subjects add constraint subjects_r2_deduction_check check (r2_deduction is null or r2_deduction between 0 and 50);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.grades add constraint grades_decision_check check (
    (decision is null or decision between 0 and 100) and (r2_decision is null or r2_decision between 0 and 100)
    and (final_override is null or final_override between 0 and 100));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.students add constraint students_gender_check check (gender is null or gender in ('male','female'));
exception when duplicate_object then null; end $$;
create index if not exists students_no_idx on public.students (student_no) where student_no is not null;

-- سجل عمليات الترحيل: صف واحد لكل صف دراسي (سنة/قسم/مرحلة/دراسة) لمنع التكرار وإتاحة التراجع
create table if not exists public.legacy_imports (
  id                uuid primary key default gen_random_uuid(),
  year_id           uuid not null references public.academic_years (id) on delete cascade,
  department_id     uuid not null references public.departments (id) on delete cascade,
  stage             smallint not null check (stage between 1 and 6),
  shift             text not null check (shift in ('morning','evening')),
  checksum          text not null,
  files             jsonb not null default '[]',
  counts            jsonb not null default '{}',
  report            jsonb,
  imported_at       timestamptz not null default now(),
  imported_by       uuid default auth.uid(),
  imported_by_name  text,
  unique (year_id, department_id, stage, shift)
);
alter table public.subjects add column if not exists legacy_import_id uuid references public.legacy_imports (id) on delete set null;
alter table public.students add column if not exists legacy_import_id uuid references public.legacy_imports (id) on delete set null;

-- ترقيات الإصدار السادس: بوابة الطالب (تطبيق مستقل يقرأ ما تنشره اللجنة فقط)
-- الطالب لا يصل إلى جداول الدرجات إطلاقاً: عند «النشر» تُحفظ لكل طالب نسخة جاهزة (سعيه أو نتيجته بالتقديرات)
-- وتقرؤها البوابة بدوال محددة، فلا يتأثر نظام اللجنة بعدد الطلبة المتصلين.
create table if not exists public.portal_settings (
  id          int primary key default 1 check (id = 1),
  enabled     boolean not null default true,
  portal_url  text,
  exam_url    text,
  notice      text,
  updated_at  timestamptz not null default now()
);
insert into public.portal_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.portal_accounts (
  id               uuid primary key default gen_random_uuid(),
  login_id         text not null unique,
  code_hash        text not null,
  -- الرمز الأولي المطبوع في البطاقة؛ يُمسح نهائياً عندما يغيّر الطالب رمزه
  initial_code     text,
  student_no       text unique,
  disabled         boolean not null default false,
  created_at       timestamptz not null default now(),
  code_changed_at  timestamptz,
  last_login_at    timestamptz,
  login_count      int not null default 0
);
alter table public.students add column if not exists portal_account_id uuid references public.portal_accounts (id) on delete set null;
create index if not exists students_portal_account_idx on public.students (portal_account_id) where portal_account_id is not null;

-- الإصدار 17: ترحيل الطلبة إلى السنة الجديدة من نتائجهم المعتمدة (CLAUDE.md القسم 3-د).
-- promoted_from سجل الطالب في السنة السابقة الذي رُحّل منه؛ ولا يُرحَّل السجل مرتين
alter table public.students add column if not exists promoted_from uuid references public.students (id) on delete set null;
create unique index if not exists students_promoted_from_idx on public.students (promoted_from) where promoted_from is not null;

-- الإصدار 18: المواد المستوفاة للراسب الذي يعيد السنة (CLAUDE.md القسم 3-هـ): ما اجتازه تبقى درجته في سجله الجديد (final_override)
-- ومعها سنة اجتيازه (kept_year) وأصلها: المادة وسجل الطالب فيها. ولا يبقى معها شيء من سعي هذه السنة وامتحانها،
-- فتُقرأ في كل موضع درجةً نهائية محسومة. تُثبَّت وتُلغى بالدالتين keep_passed_subjects وrelease_kept_subjects وحدهما.
-- kept_subject_id بلا kept_year: أُلغي تثبيتها ليعيدها الطالب، فهي مادة كغيرها ولا تعود إلى ما ينتظر التثبيت
alter table public.grades add column if not exists kept_year text;
alter table public.grades add column if not exists kept_subject_id uuid references public.subjects (id) on delete set null;
alter table public.grades add column if not exists kept_student_id uuid references public.students (id) on delete set null;
do $$ begin
  alter table public.grades add constraint grades_kept_check check (kept_year is null or (final_override is not null
    and num_nonnulls(cw_theory, cw_practical, final_practical, final_theory, special, decision, r2_final_practical, r2_final_theory, r2_special, r2_decision, legacy) = 0));
exception when duplicate_object then null; end $$;
create index if not exists grades_kept_idx on public.grades (subject_id) where kept_year is not null;
create index if not exists grades_kept_student_idx on public.grades (kept_student_id) where kept_student_id is not null;
-- ومادة سابقة واحدة لا تكفي لمادتين
create unique index if not exists grades_kept_once_idx on public.grades (kept_subject_id, student_id) where kept_year is not null and kept_subject_id is not null;

-- الإصدار 7: حجب نتيجة طالب مؤقتاً عن بوابة الطالب وصفحة التحقق (تبقى الدرجات كما هي داخل النظام)
alter table public.students add column if not exists result_withheld  boolean not null default false;
alter table public.students add column if not exists withheld_reason  text;
alter table public.students add column if not exists withheld_at      timestamptz;
alter table public.students add column if not exists withheld_by_name text;
create index if not exists students_withheld_idx on public.students (year_id) where result_withheld;

create table if not exists public.portal_sessions (
  token_hash    text primary key,
  account_id    uuid not null references public.portal_accounts (id) on delete cascade,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null
);
create index if not exists portal_sessions_account_idx on public.portal_sessions (account_id);

-- محاولات الدخول الفاشلة (للحد من تخمين الرموز)
create table if not exists public.portal_attempts (
  id        bigint generated always as identity primary key,
  login_id  text not null,
  ip        text,
  at        timestamptz not null default now()
);
create index if not exists portal_attempts_login_idx on public.portal_attempts (login_id, at desc);
create index if not exists portal_attempts_ip_idx on public.portal_attempts (ip, at desc);

-- ما نشرته اللجنة: سعي الفصل (coursework) أو النتيجة (results) لكل صف؛ الفصل 0 = النتيجة السنوية
create table if not exists public.portal_publications (
  year_id            uuid not null references public.academic_years (id) on delete cascade,
  department_id      uuid not null references public.departments (id) on delete cascade,
  stage              smallint not null check (stage between 1 and 6),
  shift              text not null check (shift in ('morning','evening')),
  term               smallint not null check (term in (0,1,2)),
  kind               text not null check (kind in ('coursework','results')),
  students           int not null default 0,
  published_at       timestamptz not null default now(),
  published_by       uuid,
  published_by_name  text,
  primary key (year_id, department_id, stage, shift, term, kind),
  check (kind = 'results' or term in (1,2))
);

create table if not exists public.portal_snapshots (
  student_id    uuid not null references public.students (id) on delete cascade,
  term          smallint not null check (term in (0,1,2)),
  kind          text not null check (kind in ('coursework','results')),
  data          jsonb not null,
  published_at  timestamptz not null default now(),
  primary key (student_id, term, kind)
);

-- الإصدار 10: طلبات إعادة النظر في الدرجة (الاعتراض): يقدّمها الطالب من بوابة الطالب وتنظر فيها اللجنة الامتحانية.
-- لا تُقبل إلا والباب مفتوح، ولمادة منشورة للطالب نفسه، وطلب قائم واحد لكل مادة.
alter table public.portal_settings add column if not exists appeals_open boolean not null default false;
alter table public.portal_settings add column if not exists appeals_note text;
create table if not exists public.grade_appeals (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references public.students (id) on delete cascade,
  term             smallint not null check (term in (0,1,2)),
  kind             text not null check (kind in ('coursework','results')),
  subject_name     text not null check (char_length(subject_name) between 1 and 200),
  reason           text not null check (char_length(reason) between 10 and 1000),
  status           text not null default 'pending' check (status in ('pending','reviewing','accepted','rejected')),
  response         text check (response is null or char_length(response) <= 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  handled_by       uuid references public.profiles (id) on delete set null,
  handled_by_name  text,
  handled_at       timestamptz
);
create index if not exists grade_appeals_student_idx on public.grade_appeals (student_id);
create index if not exists grade_appeals_status_idx on public.grade_appeals (status, created_at desc);

-- إعلانات موجهة للطلبة تظهر في بوابة الطالب
alter table public.announcements drop constraint if exists announcements_audience_check;
alter table public.announcements add constraint announcements_audience_check check (audience in ('all','teachers','heads','students'));

-- الإصدار 21: إعلانات بوابة الطالب. لكل إعلان نوع (عام، موعد، جدول امتحانات)، ومن يصله (المرحلة والدراسة)، ونشرٌ في وقت محدد،
-- ورابط، وتنبيه جديد للطلبة حين يُعدَّل (revision)، وعدد من اطّلع عليه. الإعلانات السابقة تبقى كما هي.
-- schedule: [{"d": "2027-01-02", "t": "09:00", "shift", "place", "off", "rows": [{"dept", "stage", "name", "place", "was": {"d", "t"}}]}]
-- التاريخ والوقت كما كُتبا، بتوقيت الكلية؛ وللموعد عنصر واحد بلا rows؛ وwas موعد الامتحان قبل تغييره؛
-- وoff يوم أُجّلت امتحاناته إلى إشعار آخر
alter table public.announcements add column if not exists kind text not null default 'general';
alter table public.announcements add column if not exists stages smallint[];
alter table public.announcements add column if not exists shift text;
alter table public.announcements add column if not exists publish_at timestamptz;
alter table public.announcements add column if not exists link_url text;
alter table public.announcements add column if not exists link_label text;
alter table public.announcements add column if not exists schedule jsonb;
alter table public.announcements add column if not exists revision int not null default 1;
alter table public.announcements add column if not exists revised_at timestamptz;
alter table public.announcements drop constraint if exists announcements_kind_check;
alter table public.announcements add constraint announcements_kind_check check (kind in ('general','event','exams'));
alter table public.announcements drop constraint if exists announcements_shift_check;
alter table public.announcements add constraint announcements_shift_check check (shift in ('morning','evening'));

-- آخر نسخة من الإعلان اطّلع عليها الطالب: صف واحد لكل طالب وإعلان
create table if not exists public.announcement_views (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  account_id      uuid not null references public.portal_accounts (id) on delete cascade,
  revision        int not null default 1,
  seen_at         timestamptz not null default now(),
  primary key (announcement_id, account_id)
);
create index if not exists announcement_views_account_idx on public.announcement_views (account_id);

-- الإصدار 22: إشعارات الهاتف. ترسلها وظيفة Supabase اسمها push (supabase/functions/push) إلى هواتف وافق أصحابها.
-- push في الإعلان: أُشّر إرساله إلى الهواتف. الإعلانات السابقة لا تُرسل.
alter table public.announcements add column if not exists push boolean not null default false;
-- مفتاحا الإرسال تولّدهما الوظيفة وتحفظهما هنا، فلا ينسخهما أحد. opened: لكل الطلبة، وإلا فلرقم دخول واحد للتجربة.
-- auth مفتاح الواجهة العام (لاستدعاء الوظيفة من هنا)، وversion رقم شيفرتها، وreached_at آخر طلب من هنا وصل إليها منذ الربط
create table if not exists public.push_config (
  id           int primary key default 1 check (id = 1),
  public_key   text,
  private_key  text,
  url          text,
  auth         text,
  opened       boolean not null default false,
  test_login   text,
  version      int,
  setup_at     timestamptz,
  reached_at   timestamptz
);
insert into public.push_config (id) values (1) on conflict (id) do nothing;
-- هاتف واحد لكل جلسة: خروج الطالب أو إعادة تعيين رمزه يحذف الجلسة، فيتوقف الإرسال إلى ذلك الهاتف
create table if not exists public.push_devices (
  id            uuid primary key default gen_random_uuid(),
  session_hash  text not null unique references public.portal_sessions (token_hash) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  created_at    timestamptz not null default now()
);
-- آخر نسخة أُرسلت من كل إعلان، وإلى كم هاتف (ما قبلته خدمة الإشعارات)
create table if not exists public.push_sends (
  announcement_id  uuid primary key references public.announcements (id) on delete cascade,
  revision         int not null,
  sent             int not null default 0,
  failed           int not null default 0,
  at               timestamptz not null default now()
);
-- ما ينتظر الإرسال. announcement_id وmsg فارغان: إشعار تجريبي
create table if not exists public.push_queue (
  id               bigint generated always as identity primary key,
  device_id        uuid not null references public.push_devices (id) on delete cascade,
  announcement_id  uuid references public.announcements (id) on delete cascade,
  tries            smallint not null default 0,
  claimed_at       timestamptz
);
-- الإصدار 23: إشعار نشر السعي والنتيجة ورد اللجنة. msg رسالة جاهزة بشكل إعلان، فترسلها الوظيفة المنشورة كما هي؛
-- وid فيها ما يفتحه التطبيق: coursework-الفصل-… أو results-الفصل-… أو appeals-…
alter table public.push_queue add column if not exists msg jsonb;
alter table public.push_queue add column if not exists at timestamptz not null default now();
create index if not exists push_queue_device_idx on public.push_queue (device_id);
create index if not exists push_queue_announcement_idx on public.push_queue (announcement_id);
-- للإعلان المجدول وما لم يكتمل إرساله: مهمة كل خمس دقائق. وبدونهما يُرسل عند النشر من نظام اللجنة وحده
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net غير متاح'; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron غير متاح'; end $$;

-- الإصدار 11: السعي مسار مستقل. التدريسي يُدخل السعي فقط ويرفعه إلى اللجنة الامتحانية فيُقفل عليه،
-- واللجنة تدققه وتعتمده (ثم يُنشر للطلبة)، ولا يُعاد فتحه للتدريسي إلا بإذن مدير النظام.
-- درجات الامتحان النهائي (والدور الثاني والحالات الخاصة) يُدخلها أعضاء اللجنة: مقرر القسم والإدارة العليا.
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subjects' and column_name = 'cw_status') then
    alter table public.subjects add column cw_status text not null default 'draft'
      check (cw_status in ('draft','submitted','returned','approved'));
    -- عند الترقية فقط: سعي القائمة المعتمدة (أو المرحّلة) معتمد ضمناً، وسعي القائمة المرسلة مرفوع
    alter table public.subjects disable trigger user;
    update public.subjects set cw_status = case when status = 'approved' or legacy then 'approved'
                                                when status = 'submitted' then 'submitted' else 'draft' end;
    alter table public.subjects enable trigger user;
  end if;
end $$;
alter table public.subjects add column if not exists cw_note text;
alter table public.subjects add column if not exists cw_submitted_at timestamptz;
alter table public.subjects add column if not exists cw_submitted_by uuid;
alter table public.subjects add column if not exists cw_reviewed_at timestamptz;
alter table public.subjects add column if not exists cw_reviewed_by uuid;
-- وقت آخر تعديل على السعي وحده (ليُعرف هل تغيّر السعي بعد نشره للطلبة دون أن يتأثر بإدخال الامتحان النهائي)
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'grades' and column_name = 'cw_updated_at') then
    alter table public.grades add column cw_updated_at timestamptz;
    alter table public.grades disable trigger user;
    update public.grades set cw_updated_at = updated_at where cw_theory is not null or cw_practical is not null;
    alter table public.grades enable trigger user;
  end if;
end $$;

-- الإصدار 12: الجنس والرقم الجامعي يُدخلان دفعة واحدة ويُسجَّل تغييرهما، والأسماء تُحفظ بترميز موحّد (NFC)،
-- وتغيير كلمة المرور يُنهي جلسات الحساب الأخرى، وتوزيع الدرجة يُفحص مع درجات الدور الثاني. (تغييرات في الدوال فقط)
create or replace function public.schema_version() returns int
language sql immutable set search_path = '' as $$ select 24 $$;

-- الإصدار 16: ما كانت الواجهة وحدها تمنعه صار ممنوعاً في قاعدة البيانات نفسها، ولا يصل إلى كل مستخدم إلا ما تحتاجه مهمته،
-- وصفحة التحقق تتسلّم التقديرات دون الدرجات. ونسخ الواجهة الأقدم المحفوظة على الأجهزة تبقى تعمل بالطرق السابقة 14 يوماً
-- من أول تشغيل لهذا الملف (strict_from)، ثم تتوقف تلك الطرق وحدها دون تشغيل شيء.
alter table public.settings add column if not exists strict_from timestamptz not null default (now() + interval '14 days');

-- الإصدار 14: المادة 8 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026 (من 2026-2027). من غاب بلا عذر عن الدور الأول، ومن لم يجتز
-- أكثر من نصف المواد، لا يدخل الدور الثاني؛ إلا إذا صدر استثناء وزاري لتلك السنة. ولا يجوز تأجيل الدور الثاني (المادة 9).
alter table public.academic_years add column if not exists allow_r2_over_half boolean not null default false;
alter table public.academic_years add column if not exists allow_r2_absent boolean not null default false;

-- الإصدار 13: امتحان المواد المحمل بها. الطالب «ناجح بالتحميل» يؤدي المادة في سنة لاحقة بسعي وامتحان جديدين (دور أول ثم ثانٍ)،
-- والدرجة المعتمدة تحل محل القديمة في سجله، والقديمة تبقى في public.grades كما هي. وكل درجة عدد صحيح (49.5 ← 50، 49.4 ← 49).
create table if not exists public.carried_grades (
  subject_id          uuid not null references public.subjects (id) on delete cascade,
  student_id          uuid not null references public.students (id) on delete cascade,
  exam_year_id        uuid not null references public.academic_years (id) on delete cascade,
  cw_theory           numeric(5,2),
  cw_practical        numeric(5,2),
  final_practical     numeric(5,2),
  final_theory        numeric(5,2),
  special             text check (special in ('absent','postponed','banned')),
  r2_final_practical  numeric(5,2),
  r2_final_theory     numeric(5,2),
  r2_special          text check (r2_special in ('absent','postponed','banned')),
  note                text check (note is null or char_length(note) <= 500),
  approved_round      smallint not null default 0 check (approved_round in (0,1,2)), -- 0 غير معتمد، 1 الدور الأول، 2 الدور الثاني
  updated_at          timestamptz not null default now(),
  updated_by_name     text,
  approved_at         timestamptz,
  approved_by_name    text,
  primary key (subject_id, student_id, exam_year_id)
);
create index if not exists carried_grades_student_idx on public.carried_grades (student_id);

-- الإصدار 15: درجات القرار (CLAUDE.md القسم 3-ج). لكل كتاب رسمي سجل بعدده وتاريخه وشروطه (mark_decisions)،
-- ولكل طالب ما أُضيف إلى كل مادة ودرجتها قبله (decision_grants): مقترح لا أثر له حتى يُعتمد، فيُكتب في grades.decision أو r2_decision.
create table if not exists public.mark_decisions (
  id               uuid primary key default gen_random_uuid(),
  year_id          uuid not null references public.academic_years (id) on delete cascade,
  marks            smallint not null check (marks between 1 and 50),
  basis            text not null default 'student' check (basis in ('student','subject')), -- الحد للطالب في مواده كلها، أو لكل مادة
  round            smallint not null check (round in (1,2)),
  scope            text not null default 'all' check (scope in ('all','ministerial','regular')),
  stages           smallint[] check (stages is null or cardinality(stages) > 0), -- null = كل المراحل
  only_change      boolean not null default false,
  adds_to          uuid unique references public.mark_decisions (id), -- يُجمع مع المتبقي من قرار سابق
  authority        text check (char_length(authority) <= 200),
  letter_no        text check (char_length(letter_no) <= 100),
  letter_date      date,
  council_ref      text check (char_length(council_ref) <= 200),
  notes            text check (char_length(notes) <= 2000),
  created_at       timestamptz not null default now(),
  created_by_name  text,
  updated_at       timestamptz not null default now(),
  updated_by_name  text
);
create index if not exists mark_decisions_year_idx on public.mark_decisions (year_id);
create table if not exists public.decision_grants (
  decision_id       uuid not null references public.mark_decisions (id) on delete cascade,
  subject_id        uuid not null references public.subjects (id) on delete cascade,
  student_id        uuid not null references public.students (id) on delete cascade,
  round             smallint not null check (round in (1,2)),
  marks             smallint not null check (marks > 0),
  before            smallint not null,
  after             smallint not null,
  created_at        timestamptz not null default now(),
  created_by_name   text,
  approved_at       timestamptz, -- null = بانتظار المصادقة
  approved_by_name  text,
  primary key (subject_id, student_id, round), -- قرار واحد للمادة في كل دور
  check (after = before + marks)
);
create index if not exists decision_grants_decision_idx on public.decision_grants (decision_id);
create index if not exists decision_grants_student_idx on public.decision_grants (student_id);

create table if not exists public.audit_log (
  id             bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  user_id        uuid,
  user_name      text,
  action         text not null,
  entity         text,
  entity_id      text,
  department_id  uuid,
  summary        text,
  details        jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_dept_idx on public.audit_log (department_id, at desc);
create index if not exists subjects_legacy_import_idx on public.subjects (legacy_import_id) where legacy_import_id is not null;
create index if not exists students_legacy_import_idx on public.students (legacy_import_id) where legacy_import_id is not null;
create index if not exists audit_log_action_idx on public.audit_log (action, id desc);

-- ---------------------------------------------------------------------
-- 2) دوال مساعدة للصلاحيات
-- ---------------------------------------------------------------------

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active
$$;

create or replace function public.my_department() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.department_id from public.profiles p where p.id = auth.uid() and p.active
$$;

-- الإدارة العليا: مدير النظام، العميد، معاون العميد
create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('admin','dean','assistant_dean'), false)
$$;

-- وضع ترحيل بيانات النظام السابق (لم يعد يُفعَّل بعد إزالة أداة الترحيل)؛ يبقى لحماية أعمدة البيانات المرحَّلة من التعديل
create or replace function public.legacy_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('app.legacy_import', true), '') = 'on' and coalesce(public.my_role() in ('admin','dean'), false)
$$;

-- من يرى كل الأقسام (الإدارة العليا + اللجنة الامتحانية)
create or replace function public.can_view_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('admin','dean','assistant_dean','committee'), false)
$$;

create or replace function public.can_manage_department(p_department_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_super()
      or (public.my_role() = 'head' and public.my_department() = p_department_id)
$$;

-- انتهت مهلة النسخ القديمة من الواجهة؟ (الإصدار 16)
create or replace function public.strict_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select now() >= strict_from from public.settings where id = 1), true)
$$;

create or replace function public.is_class_teacher(p_year uuid, p_dept uuid, p_stage smallint, p_shift text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_role() is not null and exists (
    select 1 from public.subjects s
    where s.year_id = p_year and s.department_id = p_dept and s.stage = p_stage and s.shift = p_shift
      and auth.uid() = any (s.teacher_ids)
  )
$$;

-- هل يملك المستخدم حق الكتابة في درجات المادة (بغض النظر عن القفل والحالة).
-- اللجنة الامتحانية تُدخل الامتحان النهائي في كل الأقسام (السعي للتدريسي: يمنعها grade_cw_block_reason)
create or replace function public.can_write_subject(p_subject_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subjects s
    where s.id = p_subject_id
      and ( public.is_super()
         or public.my_role() = 'committee'
         or (public.my_role() = 'head' and s.department_id = public.my_department())
         or (public.my_role() = 'teacher' and auth.uid() = any (s.teacher_ids)) )
  )
$$;

-- صفوف التدريسي (التي يدرّس فيها مادة واحدة على الأقل) — تُحسب مرة واحدة لكل استعلام داخل سياسة الطلبة
create or replace function public.my_teacher_classes()
returns table (year_id uuid, department_id uuid, stage smallint, shift text)
language sql stable security definer set search_path = '' as $$
  select distinct s.year_id, s.department_id, s.stage, s.shift
  from public.subjects s
  where (select auth.uid()) = any (s.teacher_ids) and (select public.my_role()) is not null
$$;

-- طلبة صفوف التدريسي بما تحتاجه قائمة السعي وحده: بلا رمز التحقق (يكشف نتيجة الطالب كلها) ولا بيانات البوابة والحجب والملاحظات.
-- الفراغ في القسم والمرحلة والدراسة = كل صفوفه في السنة
create or replace function public.my_class_students(p_year_id uuid, p_department_id uuid default null, p_stage smallint default null, p_shift text default null)
returns table (id uuid, year_id uuid, department_id uuid, stage smallint, shift text, seq int, full_name text, status text, student_no text, gender text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.year_id, s.department_id, s.stage, s.shift, s.seq, s.full_name, s.status, s.student_no, s.gender
  from public.students s
  join public.my_teacher_classes() t on (t.year_id, t.department_id, t.stage, t.shift) = (s.year_id, s.department_id, s.stage, s.shift)
  where s.year_id = p_year_id
    and (p_department_id is null or s.department_id = p_department_id)
    and (p_stage is null or s.stage = p_stage)
    and (p_shift is null or s.shift = p_shift)
  order by s.department_id, s.stage, s.shift, s.seq, s.id
$$;

-- لأعداد صفحة «موادي» (subject_progress): المستمرون في صفوف من يدرّس، إن لم يكن يقرأ سجلاتهم مباشرة
-- (المقابل لسياسة students_read بعد انتهاء المهلة). بلا أسماء ولا بيانات
create or replace function public.my_class_roster()
returns table (id uuid, year_id uuid, department_id uuid, stage smallint, shift text)
language sql stable security definer set search_path = '' rows 100 as $$
  select s.id, s.year_id, s.department_id, s.stage, s.shift
  from public.students s
  join public.my_teacher_classes() t on (t.year_id, t.department_id, t.stage, t.shift) = (s.year_id, s.department_id, s.stage, s.shift)
  where s.status = 'active' and (select public.strict_mode()) and not (select public.can_view_all())
    and ((select public.my_role()) <> 'head' or s.department_id is distinct from (select public.my_department()))
$$;

-- المواد التي يقرأ المستخدم سجلات درجاتها كاملة (لغير الإدارة واللجنة): مواد قسم المقرر وما يدرّسه.
-- التدريسي لا يقرأ جدول الدرجات مباشرة: يقرأ سعيه فقط بالدالة my_coursework_grades، فلا يرى الامتحان النهائي.
-- تُحسب مرة واحدة لكل استعلام بدل كل صف
create or replace function public.my_grade_subjects() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.id), '{}')
  from public.subjects s
  where (select public.my_role()) = 'head'
    and (s.department_id = (select public.my_department()) or (select auth.uid()) = any (s.teacher_ids))
$$;

-- سبب منع تعديل السعي (null = مسموح). يُقفل السعي على الجميع عدا الإدارة العليا متى رُفع إلى اللجنة أو اعتُمد،
-- أو أُرسلت القائمة النهائية أو اعتُمدت
create or replace function public.grade_cw_block_reason(p_subject_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.subjects;
  v_global boolean;
  v_dept boolean;
begin
  select * into s from public.subjects where id = p_subject_id;
  if not found then return 'المادة غير موجودة'; end if;
  if public.my_role() is null then return 'الحساب غير مفعل'; end if;
  if not public.can_write_subject(p_subject_id) then return 'ليست لديك صلاحية على درجات هذه المادة'; end if;
  if public.my_role() = 'committee' then return 'السعي يُدخله التدريسي ويرفعه، واللجنة الامتحانية تدققه وتعتمده'; end if;
  if public.is_super() then return null; end if;
  select entry_open into v_global from public.settings where id = 1;
  select entry_open into v_dept from public.departments where id = s.department_id;
  if not coalesce(v_global, true) then return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'; end if;
  if not coalesce(v_dept, true) then return 'إدخال الدرجات مغلق لهذا القسم'; end if;
  if s.cw_status = 'submitted' then return 'السعي مرفوع إلى اللجنة الامتحانية ولا يمكن تعديله إلا بإذن مدير النظام'; end if;
  if s.cw_status = 'approved' then return 'السعي معتمد من اللجنة الامتحانية ولا يمكن تعديله'; end if;
  if s.status = 'submitted' then return 'القائمة مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'; end if;
  if s.status = 'approved' then return 'القائمة معتمدة ولا يمكن تعديلها'; end if;
  return null;
end $$;

-- سبب منع تعديل درجات الامتحان النهائي والحالات الخاصة والملاحظات (null = مسموح).
-- يُدخلها أعضاء اللجنة الامتحانية (مقرر القسم والإدارة العليا) لا التدريسي
create or replace function public.grade_edit_block_reason(p_subject_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.subjects;
  v_role text := public.my_role();
  v_global boolean;
  v_dept boolean;
begin
  select * into s from public.subjects where id = p_subject_id;
  if not found then return 'المادة غير موجودة'; end if;
  if v_role is null then return 'الحساب غير مفعل'; end if;
  if not public.can_write_subject(p_subject_id) then return 'ليست لديك صلاحية على درجات هذه المادة'; end if;
  if v_role = 'teacher' then return 'درجات الامتحان النهائي يُدخلها أعضاء اللجنة الامتحانية، ومهمة التدريسي إدخال السعي فقط'; end if;
  -- الإدارة العليا واللجنة الامتحانية: في كل الأقسام وفي كل وقت (تعديل القائمة المعتمدة يتطلب ذكر السبب)
  if public.is_super() or v_role = 'committee' then return null; end if;
  select entry_open into v_global from public.settings where id = 1;
  select entry_open into v_dept from public.departments where id = s.department_id;
  if not coalesce(v_global, true) then return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'; end if;
  if not coalesce(v_dept, true) then return 'إدخال الدرجات مغلق لهذا القسم'; end if;
  if s.status = 'submitted' then return 'القائمة مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'; end if;
  if s.status = 'approved' then return 'القائمة معتمدة ولا يمكن تعديلها'; end if;
  return null;
end $$;

-- سبب منع تعديل درجات الدور الثاني (null = مسموح)
create or replace function public.grade_r2_block_reason(p_subject_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.subjects;
  v_global boolean;
  v_dept boolean;
begin
  select * into s from public.subjects where id = p_subject_id;
  if not found then return 'المادة غير موجودة'; end if;
  if public.my_role() is null then return 'الحساب غير مفعل'; end if;
  if not public.can_write_subject(p_subject_id) then return 'ليست لديك صلاحية على درجات هذه المادة'; end if;
  if public.my_role() = 'teacher' then return 'درجات الدور الثاني يُدخلها أعضاء اللجنة الامتحانية، ومهمة التدريسي إدخال السعي فقط'; end if;
  if s.status <> 'approved' then return 'يجب اعتماد نتائج الدور الأول قبل إدخال درجات الدور الثاني'; end if;
  if public.is_super() or public.my_role() = 'committee' then return null; end if;
  select entry_open into v_global from public.settings where id = 1;
  select entry_open into v_dept from public.departments where id = s.department_id;
  if not coalesce(v_global, true) then return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'; end if;
  if not coalesce(v_dept, true) then return 'إدخال الدرجات مغلق لهذا القسم'; end if;
  if s.r2_status = 'submitted' then return 'قائمة الدور الثاني مرسلة إلى اللجنة الامتحانية ولا يمكن تعديلها'; end if;
  if s.r2_status = 'approved' then return 'قائمة الدور الثاني معتمدة ولا يمكن تعديلها'; end if;
  return null;
end $$;

-- حجب الدرجات عن التدريسي عند غلق الإدخال (عام أو للقسم) إن فُعّل ذلك في الإعدادات:
-- تنتهي مهمة التدريسي بتسليم الدرجات، وما بعدها سري لا يطّلع عليه
create or replace function public.grades_hidden_for_me(p_subject_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() = 'teacher', false)
     and coalesce((select hide_grades_when_closed from public.settings where id = 1), true)
     and exists (
       select 1 from public.subjects s join public.departments d on d.id = s.department_id
       where s.id = p_subject_id
         and (not coalesce((select entry_open from public.settings where id = 1), true) or not d.entry_open)
     )
$$;

-- سعي طلبة المواد التي يدرّسها المستخدم: درجات السعي والحالة الخاصة والملاحظة فقط، فلا يطّلع التدريسي
-- على الامتحان النهائي (ولا على أي شيء عند حجب الدرجات بعد غلق الإدخال). ومن هو مستوفٍ للمادة يعرفه بسنة اجتيازها دون درجته
drop function if exists public.my_coursework_grades(uuid[]);
create or replace function public.my_coursework_grades(p_subject_ids uuid[])
returns table (subject_id uuid, student_id uuid, cw_theory numeric, cw_practical numeric, special text, note text, updated_at timestamptz, kept_year text)
language sql stable security definer set search_path = '' as $$
  select g.subject_id, g.student_id, g.cw_theory, g.cw_practical, g.special, g.note, coalesce(g.cw_updated_at, g.updated_at), g.kept_year
  from public.grades g
  join public.subjects s on s.id = g.subject_id
  where g.subject_id = any (p_subject_ids)
    and auth.uid() = any (s.teacher_ids)
    and public.my_role() is not null
    and not public.grades_hidden_for_me(s.id)
$$;

-- المستوفون للمادة من سنة سابقة: لا يُعدّون من طلبتها في متابعة الإنجاز (يحتاجها التدريسي أيضاً، وهو لا يقرأ جدول الدرجات)
create or replace function public.kept_students(p_subject_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array_agg(g.student_id) from public.grades g join public.subjects s on s.id = g.subject_id
  where g.subject_id = p_subject_id and g.kept_year is not null
    -- بلا مستخدم = محرر SQL
    and ((select auth.uid()) is null or (select public.can_view_all())
         or ((select public.my_role()) = 'head' and s.department_id = (select public.my_department()))
         or ((select public.my_role()) is not null and (select auth.uid()) = any (s.teacher_ids)))
$$;

-- من يقرأ الإعلان: الإدارة واللجنة كل الإعلانات، وغيرهم إعلانات الكلية العامة وإعلانات أقسامهم التي حان نشرها ولم تنتهِ
create or replace function public.can_read_announcement(a public.announcements) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_view_all()
      or a.created_by = auth.uid()
      or ( (a.expires_at is null or a.expires_at > now())
       and (a.publish_at is null or a.publish_at <= now())
       and ( a.department_id is null
          or a.department_id = public.my_department()
          or a.department_id = any (coalesce((select p.extra_department_ids from public.profiles p where p.id = auth.uid()), '{}'))
          or exists (select 1 from public.subjects s where s.department_id = a.department_id and auth.uid() = any (s.teacher_ids)) )
       and ( a.audience = 'all'
          or (a.audience = 'teachers' and public.my_role() in ('teacher','head'))
          or (a.audience = 'heads' and public.my_role() = 'head') ) )
$$;

-- ---------------------------------------------------------------------
-- 3) حساب الدرجات
-- ---------------------------------------------------------------------

create or replace function public.apply_rounding(p numeric) returns numeric
language sql stable set search_path = '' as $$
  -- قاعدة ثابتة لا إعداد: نصف درجة فأكثر تُجبر إلى الأعلى وما دونها يُهمل (CLAUDE.md القسم 2 البند 2)
  select round(p)
$$;

-- المجموع النهائي (null إذا كانت الدرجة ناقصة أو للطالب حالة خاصة)
create or replace function public.grade_total(s public.subjects, g public.grades) returns numeric
language sql stable set search_path = '' as $$
  select case
    when g.subject_id is null or g.special is not null then null
    when (s.coursework_max - s.cw_practical_max > 0 and g.cw_theory is null)
      or (s.cw_practical_max > 0 and g.cw_practical is null)
      or (s.practical_max > 0 and g.final_practical is null)
      or (s.final_max > 0 and g.final_theory is null) then null
    else public.apply_rounding(coalesce(g.cw_theory,0) + coalesce(g.cw_practical,0)
                             + coalesce(g.final_practical,0) + coalesce(g.final_theory,0) + coalesce(g.decision,0))
  end
$$;

-- هل الطالب ناجح في الدور الأول؟ المجموع ≥ درجة النجاح، وفي المادة التقويمية (الوزارية)
-- يُشترط أيضاً بلوغ الحد الأدنى في الامتحان النهائي (مثلاً 30 من 60). null = الدرجات غير مكتملة
create or replace function public.grade_passed(s public.subjects, g public.grades) returns boolean
language sql stable set search_path = '' as $$
  select case
    when public.grade_total(s, g) is null then null
    else public.grade_total(s, g) >= (select pass_mark from public.settings where id = 1)
     and (s.final_min is null or coalesce(g.final_practical,0) + coalesce(g.final_theory,0) >= s.final_min)
  end
$$;

-- مجموع الدور الثاني: السعي ثابت + درجات الامتحان النهائي للدور الثاني (+ درجات القرار إن وُجدت).
-- يُخصم من الناجح في الدور الثاني «خصم الدور الثاني» (10 درجات افتراضياً) دون النزول عن درجة النجاح،
-- ثم يُطبق سقف الدور الثاني إن وُجد. المؤجل بعذر لا خصم عليه ولا سقف لأن دوره الثاني يُعد دوراً أول
create or replace function public.grade_r2_total(s public.subjects, g public.grades) returns numeric
language sql stable set search_path = '' as $$
  with x as (
    select public.apply_rounding(coalesce(g.cw_theory,0) + coalesce(g.cw_practical,0) + coalesce(g.r2_final_practical,0)
                               + coalesce(g.r2_final_theory,0) + coalesce(g.r2_decision,0)) as raw,
           st.pass_mark,
           coalesce(st.second_round_cap, 100) as cap,
           coalesce(s.r2_deduction, st.second_round_deduction, 0) as ded
    from public.settings st where st.id = 1
  )
  select case
    when g.subject_id is null or g.r2_special is not null then null
    when (s.coursework_max - s.cw_practical_max > 0 and g.cw_theory is null)
      or (s.cw_practical_max > 0 and g.cw_practical is null)
      or (s.practical_max > 0 and g.r2_final_practical is null)
      or (s.final_max > 0 and g.r2_final_theory is null) then null
    when g.special = 'postponed' then x.raw
    else least(
      case when x.ded > 0 and x.raw >= x.pass_mark
                and (s.final_min is null or coalesce(g.r2_final_practical,0) + coalesce(g.r2_final_theory,0) >= s.final_min)
           then greatest(x.pass_mark, round(x.raw - x.ded))
           else x.raw end,
      x.cap)
  end
  from x
$$;

-- هل الطالب ناجح في الدور الثاني؟ (نفس شرط المادة التقويمية على امتحان الدور الثاني)
create or replace function public.grade_r2_passed(s public.subjects, g public.grades) returns boolean
language sql stable set search_path = '' as $$
  select case
    when public.grade_r2_total(s, g) is null then null
    else public.grade_r2_total(s, g) >= (select pass_mark from public.settings where id = 1)
     and (s.final_min is null or coalesce(g.r2_final_practical,0) + coalesce(g.r2_final_theory,0) >= s.final_min)
  end
$$;

-- تقدير درجة من السُّلّم (مطابق لـ gradeLabel وlowestLabel في src/lib/calc.ts): من لم يجتز وإن بلغ درجة النجاح فتقديره الأدنى
create or replace function public.grade_label(p_total numeric, p_passed boolean default true) returns text
language sql stable set search_path = '' as $$
  with b as (select (x ->> 'min')::numeric as low, x ->> 'label' as label
             from public.settings st, jsonb_array_elements(st.grade_scale) x where st.id = 1)
  select case when p_total is null then null
              when p_passed is not false or p_total < (select pass_mark from public.settings where id = 1)
                then coalesce((select label from b where low <= p_total order by low desc limit 1), (select label from b order by low limit 1))
              else (select label from b order by low limit 1) end
$$;

-- الراسبون في الدور الأول (المادة 8 من تعليمات 11 لسنة 2026، من 2026-2027) لكل طالب مع السبب:
-- absence غاب بلا عذر عن الدور الأول في مادة، half لم يجتز أكثر من نصف مواد الفصلين، null يحق له الدور الثاني (أو للسنة استثناء وزاري).
-- مطابق للدالة round1Bar في src/lib/calc.ts. داخلي: يُقرأ عبر الدالتين أدناه فقط.
create or replace view public.round1_bars with (security_invoker = true) as
select r.student_id, r.year_id, r.department_id,
       case when r.absent > 0 and not r.allow_r2_absent then 'absence'
            when r.terms = 2 and r.failed > ceil(r.n / 2.0) and not r.allow_r2_over_half then 'half' end as reason
from (
  select st.id as student_id, st.year_id, st.department_id, y.allow_r2_absent, y.allow_r2_over_half,
         count(*) as n, count(distinct s.term) as terms,
         count(*) filter (where g.special = 'absent') as absent,
         -- المؤجل بعذر لا يُعدّ، والمحروم يُعدّ، والدرجة الناقصة (total فارغ) لا يُحكم عليها
         count(*) filter (where g.special in ('absent', 'banned')
                            or (g.special is null and (t.total < cfg.pass_mark or (t.total is not null and t.exam < s.final_min)))) as failed
  from public.students st
  join public.academic_years y on y.id = st.year_id and y.label >= '2026-2027'
  join public.subjects s on s.year_id = st.year_id and s.department_id = st.department_id and s.stage = st.stage and s.shift = st.shift
  cross join (select pass_mark from public.settings where id = 1) cfg
  -- من القوائم المعتمدة وحدها (ما لم يُعتمد قد يتغير)؛ والدرجة المثبتة بقرار محسومة، فلا تُعدّ
  left join public.grades g on g.subject_id = s.id and g.student_id = st.id and g.final_override is null and s.status = 'approved'
  cross join lateral (
    select case when s.practical_max > 0 then g.final_practical else 0 end + case when s.final_max > 0 then g.final_theory else 0 end as exam,
           round(case when s.coursework_max - s.cw_practical_max > 0 then g.cw_theory else 0 end
               + case when s.cw_practical_max > 0 then g.cw_practical else 0 end
               + case when s.practical_max > 0 then g.final_practical else 0 end
               + case when s.final_max > 0 then g.final_theory else 0 end
               + coalesce(g.decision, 0)) as total
  ) t
  group by st.id, st.year_id, st.department_id, y.allow_r2_absent, y.allow_r2_over_half
) r;
revoke all on public.round1_bars from public, anon, authenticated;

create or replace function public.round1_barred(p_student_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select b.reason from public.round1_bars b
  where b.student_id = p_student_id
    -- بلا مستخدم = محرر SQL؛ وحساب معطّل أو تدريسي لا يصله شيء
    and (auth.uid() is null or public.can_view_all() or (public.my_role() = 'head' and b.department_id = public.my_department()))
$$;

-- الراسبون في الدور الأول لسنة كاملة دفعة واحدة (لصفحة المتابعة).
-- معلنة volatile عمداً: لتُحسب مرة واحدة للسنة، لا مرة لكل مادة، عند استعمالها داخل subject_progress
create or replace function public.round1_barred_in(p_year_id uuid) returns uuid[]
language plpgsql volatile security definer set search_path = '' as $$
declare v_all boolean := auth.uid() is null or public.can_view_all(); v_dept uuid := case when public.my_role() = 'head' then public.my_department() end;
begin
  if not v_all and v_dept is null then return '{}'; end if;
  return coalesce((select array_agg(b.student_id) from public.round1_bars b
                   where b.year_id = p_year_id and b.reason is not null and (v_all or b.department_id = v_dept)), '{}');
end $$;

-- الاستثناء الوزاري يُفعَّل من صفحة الإعدادات (set_year_exceptions) ليُسجَّل في سجل العمليات، لا بتعديل الجدول مباشرة
create or replace function public.years_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and (new.allow_r2_over_half or new.allow_r2_absent)
       or tg_op = 'UPDATE' and (new.allow_r2_over_half, new.allow_r2_absent) is distinct from (old.allow_r2_over_half, old.allow_r2_absent) then
      raise exception 'الاستثناء الوزاري يُفعَّل من صفحة الإعدادات فقط' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists years_guard on public.academic_years;
create trigger years_guard before insert or update on public.academic_years for each row execute function public.years_guard();

-- ---------------------------------------------------------------------
-- 4) سجل العمليات
-- ---------------------------------------------------------------------

-- تعمل بصلاحيات المستدعي: تُستدعى فقط من داخل دوال النظام الموثوقة والقوادح،
-- ولا يستطيع أي مستخدم كتابة سجل مزيف مباشرة لأنه لا يملك صلاحية الإضافة على audit_log.
-- التفاصيل بلا حقول فارغة (الإصدار 20): غياب الحقل يعني أنه فارغ، فيقل حجم السجل ولا تنقص منه معلومة.
-- ولا يُحذف من السجل سطر، والعمليات السابقة تبقى كما كُتبت
create or replace function public.write_audit(
  p_action text, p_entity text, p_entity_id text, p_department_id uuid, p_summary text, p_details jsonb
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.audit_log (user_id, user_name, action, entity, entity_id, department_id, summary, details)
  values (auth.uid(),
          coalesce((select full_name from public.profiles where id = auth.uid()), 'النظام'),
          p_action, p_entity, p_entity_id, p_department_id, p_summary, jsonb_strip_nulls(p_details));
end $$;

-- عمليات يسجلها التطبيق نفسه (الدخول، الخروج، التصدير، الطباعة)
create or replace function public.log_client_event(p_action text, p_summary text default null, p_details jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- لحساب مفعّل في النظام وحده، وبنص محدود الطول
  if public.my_role() is null then return; end if;
  if p_action not in ('auth.login','auth.logout','report.export','report.print','backup.export') then
    raise exception 'نوع عملية غير مسموح';
  end if;
  perform public.write_audit(p_action, 'session', null, public.my_department(), left(p_summary, 500),
    case when length(p_details::text) <= 4000 then p_details end);
end $$;

-- ---------------------------------------------------------------------
-- 5) القوادح (Triggers)
-- ---------------------------------------------------------------------

-- 5.1 حماية وتدقيق الدرجات
create or replace function public.grades_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  st public.students;
  v_reason text;
  v_cw_theory_max numeric;
  v_cw boolean;
  v_sn boolean;
  v_r1 boolean;
  v_r2 boolean;
  v_total numeric;
  v_has_reason boolean := coalesce(trim(current_setting('app.change_reason', true)), '') <> '';
  v_legacy boolean := public.legacy_mode();
  v_decision boolean := coalesce(current_setting('app.decision_rpc', true), '') = 'on'; -- من دوال درجات القرار (القسم 6.6)
  v_kept boolean := coalesce(current_setting('app.kept_rpc', true), '') = 'on'; -- من دالتي المواد المستوفاة (القسم 6.8)
begin
  -- الحذف المتسلسل (عند حذف مادة أو طالب أو سنة) تم التحقق من صلاحيته على الجدول الأصل
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;

  -- ترحيل بيانات النظام السابق (من دالة الترحيل فقط): درجات معتمدة أصلاً، فلا تنطبق عليها قيود الإدخال اليومي
  if v_legacy and tg_op = 'INSERT' then
    select * into s from public.subjects where id = new.subject_id;
    select * into st from public.students where id = new.student_id;
    if s.legacy is not true or st.id is null or st.year_id <> s.year_id or st.department_id <> s.department_id
       or st.stage <> s.stage or st.shift <> s.shift then
      raise exception 'سجل ترحيل غير صالح' using errcode = '22023';
    end if;
    if new.cw_theory not between 0 and s.coursework_max - s.cw_practical_max
       or new.final_theory not between 0 and s.final_max or new.r2_final_theory not between 0 and s.final_max then
      raise exception 'درجة خارج المدى في بيانات الترحيل (%)', s.name using errcode = '22023';
    end if;
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end if;

  -- المواد المستوفاة: تُثبَّت وتُلغى بدالتيها وحدهما (وفيهما فحص الصلاحية)، ولا تُدخل فيها درجة قبل إلغاء التثبيت
  if v_kept and tg_op <> 'DELETE' then
    if not exists (select 1 from public.students x join public.subjects y on (x.year_id, x.department_id, x.stage, x.shift) = (y.year_id, y.department_id, y.stage, y.shift)
                   where x.id = new.student_id and y.id = new.subject_id) then
      raise exception 'الطالب لا ينتمي إلى صف هذه المادة' using errcode = '22023';
    end if;
    new.cw_updated_at := now(); -- مادة خرجت من سعي الطالب أو عادت إليه
    new.updated_at := now();
    new.updated_by := auth.uid();
    return new;
  end if;
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1
     and to_jsonb(new) - 'kept_subject_id' - 'kept_student_id' = to_jsonb(old) - 'kept_subject_id' - 'kept_student_id' then
    return new; -- حُذفت المادة أو السنة التي اجتازها فيها: تبقى الدرجة وسنتها، ويفرغ المرجع وحده
  end if;
  if (tg_op = 'INSERT' and new.kept_year is not null)
     or (tg_op = 'UPDATE' and (new.kept_year, new.kept_subject_id, new.kept_student_id) is distinct from (old.kept_year, old.kept_subject_id, old.kept_student_id)) then
    raise exception 'المواد المستوفاة تُثبَّت ويُلغى تثبيتها من صفحة «ترحيل الطلبة» فقط' using errcode = '42501';
  end if;
  if tg_op <> 'INSERT' and old.kept_year is not null and (tg_op = 'DELETE'
       or num_nonnulls(new.cw_theory, new.cw_practical, new.final_practical, new.final_theory, new.special, new.r2_final_practical, new.r2_final_theory, new.r2_special) > 0
       or new.final_override is distinct from old.final_override) then
    raise exception '% مستوفٍ لهذه المادة من %، فلا تُدخل له فيها درجة. إن كان عليه أن يعيدها فألغِ التثبيت من صفحة «ترحيل الطلبة»',
      (select full_name from public.students where id = old.student_id), old.kept_year using errcode = '42501';
  end if;

  -- سجل الدرجة لطالب ومادة بعينهما: لا يُنقل إلى غيرهما (تُعدَّل الدرجة نفسها فتُفحص وتُسجَّل)
  if tg_op = 'UPDATE' and (new.subject_id, new.student_id) is distinct from (old.subject_id, old.student_id) then
    raise exception 'سجل الدرجة لا يُنقل إلى طالب آخر أو مادة أخرى' using errcode = '42501';
  end if;

  -- الدرجة المثبتة وبيانات النظام السابق: للإدارة العليا فقط
  if tg_op <> 'DELETE' and not public.is_super() and (
       (tg_op = 'INSERT' and (new.final_override is not null or new.legacy is not null))
    or (tg_op = 'UPDATE' and (new.final_override, new.legacy) is distinct from (old.final_override, old.legacy))) then
    raise exception 'الدرجة المثبتة تُعدَّل من قبل الإدارة فقط' using errcode = '42501';
  end if;
  -- درجات القرار تُعتمد وتُلغى بدوالها وحدها (لكل منها كتاب وسجل)، ولا تتغير درجة مادة لها قرار معتمد قبل إلغائه
  if not v_decision then
    if (tg_op = 'INSERT' and (new.decision is not null or new.r2_decision is not null))
       or (tg_op = 'UPDATE' and (new.decision, new.r2_decision) is distinct from (old.decision, old.r2_decision)) then
      raise exception 'درجات القرار تُعتمد وتُلغى من صفحة «درجات القرار» فقط' using errcode = '42501';
    end if;
    if tg_op <> 'INSERT' and (tg_op = 'DELETE'
         or (old.cw_theory, old.cw_practical, old.final_practical, old.final_theory, old.special, old.r2_final_practical, old.r2_final_theory, old.r2_special, old.final_override)
            is distinct from (new.cw_theory, new.cw_practical, new.final_practical, new.final_theory, new.special, new.r2_final_practical, new.r2_final_theory, new.r2_special, new.final_override))
       and exists (select 1 from public.decision_grants dg where dg.subject_id = old.subject_id and dg.student_id = old.student_id and dg.approved_at is not null) then
      raise exception 'لـ % درجة قرار معتمدة في هذه المادة. ألغِها من صفحة «درجات القرار» قبل تعديل درجته',
        (select full_name from public.students where id = old.student_id) using errcode = '42501';
    end if;
  end if;

  -- في عملية الحفظ (insert ... on conflict) إذا كان السجل موجوداً فالتحقق يتم في قادح التعديل
  -- الذي يرى القيم القديمة والجديدة معاً
  if tg_op = 'INSERT' and exists (select 1 from public.grades g
                                  where g.subject_id = new.subject_id and g.student_id = new.student_id) then
    if not public.can_write_subject(new.subject_id) then
      raise exception 'ليست لديك صلاحية على درجات هذه المادة' using errcode = '42501';
    end if;
    return new;
  end if;

  -- ما الذي تغيّر: السعي، أم الحالة الخاصة والملاحظة، أم الامتحان النهائي للدور الأول، أم الدور الثاني؟
  -- (لكلٍّ صلاحياته وحالته)
  if tg_op = 'UPDATE' then
    v_cw := (old.cw_theory, old.cw_practical) is distinct from (new.cw_theory, new.cw_practical);
    v_sn := (old.special, old.note) is distinct from (new.special, new.note);
    v_r1 := (old.final_practical, old.final_theory, old.decision, old.final_override)
            is distinct from (new.final_practical, new.final_theory, new.decision, new.final_override);
    v_r2 := (old.r2_final_practical, old.r2_final_theory, old.r2_special, old.r2_decision)
            is distinct from (new.r2_final_practical, new.r2_final_theory, new.r2_special, new.r2_decision);
  elsif tg_op = 'INSERT' then
    v_cw := (new.cw_theory, new.cw_practical) is distinct from (null::numeric, null::numeric);
    v_sn := (new.special, new.note) is distinct from (null::text, null::text);
    v_r1 := (new.final_practical, new.final_theory) is distinct from (null::numeric, null::numeric);
    v_r2 := (new.r2_final_practical, new.r2_final_theory, new.r2_special) is distinct from (null::numeric, null::numeric, null::text);
  else
    v_cw := true;
    v_sn := false;
    v_r1 := true;
    v_r2 := false;
  end if;

  select * into s from public.subjects where id = coalesce(new.subject_id, old.subject_id);

  -- سجل فارغ: يكفي أن يملك المستخدم إدخال السعي أو الامتحان النهائي
  if tg_op = 'INSERT' and not (v_cw or v_sn or v_r1 or v_r2) then
    v_reason := public.grade_cw_block_reason(s.id);
    if v_reason is not null and public.grade_edit_block_reason(s.id) is not null then
      raise exception '%', v_reason using errcode = '42501';
    end if;
  end if;

  if v_cw then
    v_reason := public.grade_cw_block_reason(s.id);
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
    if (s.cw_status = 'approved' or s.status = 'approved') and not v_has_reason then
      raise exception 'تعديل سعي معتمد يتطلب ذكر سبب التعديل' using errcode = '22023';
    end if;
  end if;
  -- الغياب والحرمان والتأجيل والملاحظة: يسجّلها التدريسي مع السعي (بقواعد السعي)،
  -- ويسجّلها أعضاء اللجنة الامتحانية مع الامتحان النهائي (بقواعد القائمة النهائية)
  if v_sn then
    if public.my_role() = 'teacher' then
      v_reason := public.grade_cw_block_reason(s.id);
    else
      v_reason := public.grade_edit_block_reason(s.id);
    end if;
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
    if s.status = 'approved' and not v_has_reason then
      raise exception 'تعديل قائمة معتمدة يتطلب ذكر سبب التعديل' using errcode = '22023';
    end if;
  end if;
  if v_r1 then
    v_reason := public.grade_edit_block_reason(s.id);
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
    if s.status = 'approved' and not v_has_reason then
      raise exception 'تعديل قائمة معتمدة يتطلب ذكر سبب التعديل' using errcode = '22023';
    end if;
  end if;
  if v_r2 then
    v_reason := public.grade_r2_block_reason(s.id);
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
    if s.r2_status = 'approved' and not v_has_reason then
      raise exception 'تعديل قائمة الدور الثاني المعتمدة يتطلب ذكر سبب التعديل' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;

  select * into st from public.students where id = new.student_id;
  if not found or st.year_id <> s.year_id or st.department_id <> s.department_id
     or st.stage <> s.stage or st.shift <> s.shift then
    raise exception 'الطالب لا ينتمي إلى صف هذه المادة' using errcode = '22023';
  end if;

  -- تجاهل المكونات غير المستخدمة في هذه المادة
  if s.cw_practical_max = 0 then new.cw_practical := null; end if;
  if s.practical_max = 0 then new.final_practical := null; end if;
  if s.final_max = 0 then new.final_theory := null; end if;
  if s.practical_max = 0 then new.r2_final_practical := null; end if;
  if s.final_max = 0 then new.r2_final_theory := null; end if;
  v_cw_theory_max := s.coursework_max - s.cw_practical_max;
  if v_cw_theory_max = 0 then new.cw_theory := null; end if;

  -- كل درجة عدد صحيح: يُجبر ما تغيّر في هذه العملية وحده (فلا تتبدّل درجة قديمة لأن غيرها عُدّل)
  if tg_op = 'INSERT' or new.cw_theory is distinct from old.cw_theory then new.cw_theory := round(new.cw_theory); end if;
  if tg_op = 'INSERT' or new.cw_practical is distinct from old.cw_practical then new.cw_practical := round(new.cw_practical); end if;
  if tg_op = 'INSERT' or new.final_practical is distinct from old.final_practical then new.final_practical := round(new.final_practical); end if;
  if tg_op = 'INSERT' or new.final_theory is distinct from old.final_theory then new.final_theory := round(new.final_theory); end if;
  if tg_op = 'INSERT' or new.r2_final_practical is distinct from old.r2_final_practical then new.r2_final_practical := round(new.r2_final_practical); end if;
  if tg_op = 'INSERT' or new.r2_final_theory is distinct from old.r2_final_theory then new.r2_final_theory := round(new.r2_final_theory); end if;

  if new.cw_theory < 0 or new.cw_theory > v_cw_theory_max then
    raise exception 'درجة السعي (النظري) يجب أن تكون بين 0 و %', v_cw_theory_max using errcode = '22023';
  end if;
  if new.cw_practical < 0 or new.cw_practical > s.cw_practical_max then
    raise exception 'درجة السعي (العملي) يجب أن تكون بين 0 و %', s.cw_practical_max using errcode = '22023';
  end if;
  if new.final_practical < 0 or new.final_practical > s.practical_max then
    raise exception 'درجة العملي النهائي يجب أن تكون بين 0 و %', s.practical_max using errcode = '22023';
  end if;
  if new.final_theory < 0 or new.final_theory > s.final_max then
    raise exception 'درجة الامتحان النهائي يجب أن تكون بين 0 و %', s.final_max using errcode = '22023';
  end if;
  if new.r2_final_practical < 0 or new.r2_final_practical > s.practical_max then
    raise exception 'درجة العملي النهائي (الدور الثاني) يجب أن تكون بين 0 و %', s.practical_max using errcode = '22023';
  end if;
  if new.r2_final_theory < 0 or new.r2_final_theory > s.final_max then
    raise exception 'درجة الامتحان النهائي (الدور الثاني) يجب أن تكون بين 0 و %', s.final_max using errcode = '22023';
  end if;

  -- الدور الثاني للطلبة غير الناجحين في الدور الأول فقط (السعي الفصلي ثابت)
  if (new.r2_final_practical, new.r2_final_theory, new.r2_special) is distinct from (null::numeric, null::numeric, null::text) then
    v_total := public.grade_total(s, new);
    if new.special is null and v_total is null then
      raise exception 'درجات الدور الأول للطالب غير مكتملة' using errcode = '22023';
    end if;
    if new.special is null and public.grade_passed(s, new) then
      raise exception 'الطالب ناجح في الدور الأول ولا يحتاج إلى دور ثانٍ' using errcode = '22023';
    end if;
    if exists (select 1 from public.academic_years y where y.id = s.year_id and y.label >= '2026-2027') then
      if new.r2_special = 'postponed' then
        raise exception 'لا يجوز تأجيل امتحان الدور الثاني (المادة 9 من تعليمات الامتحانات الجامعية رقم 11 لسنة 2026)' using errcode = '22023';
      end if;
      v_reason := case when v_r2 and not v_decision then public.round1_barred(new.student_id) end;
      if v_reason = 'absence' then
        raise exception 'الغائب بلا عذر عن الدور الأول راسب ولا يحق له الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026). إن كان غيابه بعذر مشروع فسجّله «مؤجلاً» في الدور الأول' using errcode = '22023';
      elsif v_reason = 'half' then
        raise exception 'الطالب لم يجتز أكثر من نصف المواد في الدور الأول، فهو راسب ولا يحق له الدور الثاني (المادة 8 من تعليمات 11 لسنة 2026)' using errcode = '22023';
      end if;
    end if;
  end if;

  -- وقت آخر تعديل على السعي يضبطه النظام وحده
  if v_cw then
    new.cw_updated_at := now();
  elsif tg_op = 'UPDATE' then
    new.cw_updated_at := old.cw_updated_at;
  else
    new.cw_updated_at := null;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists grades_guard on public.grades;
create trigger grades_guard before insert or update or delete on public.grades
  for each row execute function public.grades_guard();

create or replace function public.grades_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  v_student text;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return null; end if;
  -- كان الترحيل يُسجَّل مرة واحدة للصف كاملاً
  if public.legacy_mode() then return null; end if;
  if tg_op = 'UPDATE' and (old.cw_theory, old.cw_practical, old.final_practical, old.final_theory, old.special, old.note,
                           old.r2_final_practical, old.r2_final_theory, old.r2_special, old.decision, old.r2_decision, old.final_override, old.kept_year)
       is not distinct from (new.cw_theory, new.cw_practical, new.final_practical, new.final_theory, new.special, new.note,
                             new.r2_final_practical, new.r2_final_theory, new.r2_special, new.decision, new.r2_decision, new.final_override, new.kept_year) then
    return null;
  end if;
  select * into s from public.subjects where id = coalesce(new.subject_id, old.subject_id);
  select full_name into v_student from public.students where id = coalesce(new.student_id, old.student_id);
  if tg_op <> 'INSERT' then
    v_old := jsonb_build_object('cw_theory', old.cw_theory, 'cw_practical', old.cw_practical,
      'final_practical', old.final_practical, 'final_theory', old.final_theory, 'special', old.special, 'note', old.note,
      'r2_final_practical', old.r2_final_practical, 'r2_final_theory', old.r2_final_theory, 'r2_special', old.r2_special,
      'decision', old.decision, 'r2_decision', old.r2_decision, 'final_override', old.final_override)
      || case when old.kept_year is null then '{}'::jsonb else jsonb_build_object('kept_year', old.kept_year) end;
  end if;
  if tg_op <> 'DELETE' then
    v_new := jsonb_build_object('cw_theory', new.cw_theory, 'cw_practical', new.cw_practical,
      'final_practical', new.final_practical, 'final_theory', new.final_theory, 'special', new.special, 'note', new.note,
      'r2_final_practical', new.r2_final_practical, 'r2_final_theory', new.r2_final_theory, 'r2_special', new.r2_special,
      'decision', new.decision, 'r2_decision', new.r2_decision, 'final_override', new.final_override)
      || case when new.kept_year is null then '{}'::jsonb else jsonb_build_object('kept_year', new.kept_year) end;
  end if;
  perform public.write_audit(
    case tg_op when 'INSERT' then 'grade.create' when 'UPDATE' then 'grade.update' else 'grade.delete' end,
    'grade', coalesce(new.subject_id, old.subject_id)::text, s.department_id,
    s.name || ' — ' || coalesce(v_student, ''),
    jsonb_build_object('subject_id', s.id, 'student_id', coalesce(new.student_id, old.student_id),
                       'old', v_old, 'new', v_new,
                       'reason', nullif(trim(coalesce(current_setting('app.change_reason', true), '')), '')));
  return null;
end $$;

drop trigger if exists grades_audit on public.grades;
create trigger grades_audit after insert or update or delete on public.grades
  for each row execute function public.grades_audit();

-- 5.2 حماية المواد
create or replace function public.subjects_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_has_grades boolean;
  v_legacy boolean := public.legacy_mode();
begin
  if tg_op = 'INSERT' then
    if not v_legacy then
      new.legacy := false; new.legacy_import_id := null; new.legacy_meta := null; -- تُنشأ مواد النظام السابق بدالة الترحيل فقط
    end if;
    if coalesce(current_setting('app.status_rpc', true), '') <> 'on' then
      new.status := 'draft';
      new.status_note := null;
      new.submitted_at := null; new.submitted_by := null;
      new.reviewed_at := null;  new.reviewed_by := null;
      new.r2_status := 'draft'; new.r2_note := null;
      new.r2_submitted_at := null; new.r2_reviewed_at := null; new.r2_reviewed_by := null;
      new.cw_status := 'draft'; new.cw_note := null;
      new.cw_submitted_at := null; new.cw_submitted_by := null; new.cw_reviewed_at := null; new.cw_reviewed_by := null;
    end if;
    return new;
  end if;

  select exists (select 1 from public.grades g where g.subject_id = old.id
                 and (g.cw_theory is not null or g.cw_practical is not null or g.final_practical is not null
                      or g.final_theory is not null or g.special is not null
                      or g.r2_final_practical is not null or g.r2_final_theory is not null)) into v_has_grades;

  if tg_op = 'DELETE' then
    if v_has_grades and not public.is_super() then
      raise exception 'لا يمكن حذف مادة تحتوي على درجات. تواصل مع الإدارة.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- UPDATE
  if not v_legacy then
    new.legacy := old.legacy; new.legacy_import_id := old.legacy_import_id; new.legacy_meta := old.legacy_meta;
  end if;
  if coalesce(current_setting('app.status_rpc', true), '') <> 'on' and
     (new.status, new.status_note, new.submitted_at, new.submitted_by, new.reviewed_at, new.reviewed_by,
      new.r2_status, new.r2_note, new.r2_submitted_at, new.r2_reviewed_at, new.r2_reviewed_by,
      new.cw_status, new.cw_note, new.cw_submitted_at, new.cw_submitted_by, new.cw_reviewed_at, new.cw_reviewed_by)
       is distinct from (old.status, old.status_note, old.submitted_at, old.submitted_by, old.reviewed_at, old.reviewed_by,
                         old.r2_status, old.r2_note, old.r2_submitted_at, old.r2_reviewed_at, old.r2_reviewed_by,
                         old.cw_status, old.cw_note, old.cw_submitted_at, old.cw_submitted_by, old.cw_reviewed_at, old.cw_reviewed_by) then
    raise exception 'تغيير حالة القائمة يتم من خلال أزرار الإرسال والتدقيق فقط' using errcode = '42501';
  end if;

  if (new.year_id, new.department_id, new.stage, new.shift) is distinct from (old.year_id, old.department_id, old.stage, old.shift)
     and (v_has_grades or exists (select 1 from public.grades g where g.subject_id = old.id and g.kept_year is not null)) then
    raise exception 'لا يمكن نقل مادة تحتوي على درجات إلى صف آخر' using errcode = '42501';
  end if;

  -- الفصل والوحدات ونوع المادة تغيّر معدلاً ونتيجةً أُرسلت أو اعتُمدت: للإدارة العليا وحدها بعد ذلك (ويُسجَّل)
  if (new.term, new.units, new.ministerial) is distinct from (old.term, old.units, old.ministerial)
     and old.status in ('submitted','approved') and not public.is_super() then
    raise exception 'لا يمكن تعديل الفصل أو الوحدات أو نوع المادة في قائمة مرسلة أو معتمدة. راجع الإدارة.' using errcode = '42501';
  end if;

  if (new.coursework_max, new.cw_practical_max, new.practical_max, new.final_min, new.r2_deduction)
       is distinct from (old.coursework_max, old.cw_practical_max, old.practical_max, old.final_min, old.r2_deduction) then
    if (old.status in ('submitted','approved') or old.cw_status in ('submitted','approved')) and not public.is_super() then
      raise exception 'لا يمكن تعديل توزيع الدرجات لقائمة مرسلة أو معتمدة' using errcode = '42501';
    end if;
    if exists (select 1 from public.grades g where g.subject_id = old.id and (
         g.cw_theory > new.coursework_max - new.cw_practical_max
      or (new.cw_practical_max = 0 and g.cw_practical is not null)
      or g.cw_practical > new.cw_practical_max
      or (new.practical_max = 0 and g.final_practical is not null)
      or g.final_practical > new.practical_max
      or g.final_theory > 100 - new.coursework_max - new.practical_max
      or (new.practical_max = 0 and g.r2_final_practical is not null)
      or g.r2_final_practical > new.practical_max
      or g.r2_final_theory > 100 - new.coursework_max - new.practical_max))
       or exists (select 1 from public.carried_grades c where c.subject_id = old.id and (
         c.cw_theory > new.coursework_max - new.cw_practical_max or c.cw_practical > new.cw_practical_max
      or greatest(c.final_practical, c.r2_final_practical) > new.practical_max
      or greatest(c.final_theory, c.r2_final_theory) > 100 - new.coursework_max - new.practical_max)) then
      raise exception 'توزيع الدرجات الجديد لا يتوافق مع درجات مُدخلة مسبقاً. عدّل الدرجات أولاً.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists subjects_guard on public.subjects;
create trigger subjects_guard before insert or update or delete on public.subjects
  for each row execute function public.subjects_guard();

-- إسناد مادة لتدريسي من قسم آخر يربطه بقسم المادة تلقائياً (يظهر في قائمة تدريسيي القسم وتصله إعلاناته)
create or replace function public.subjects_link_teachers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p
     set extra_department_ids = array_append(p.extra_department_ids, new.department_id)
   where p.id = any (new.teacher_ids)
     and p.role = 'teacher'
     and p.department_id is distinct from new.department_id
     and not (new.department_id = any (p.extra_department_ids));
  return null;
end $$;

drop trigger if exists subjects_link_teachers on public.subjects;
create trigger subjects_link_teachers after insert or update of teacher_ids, department_id on public.subjects
  for each row execute function public.subjects_link_teachers();

create or replace function public.subjects_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.legacy_mode() then return null; end if; -- يُسجَّل الترحيل مرة واحدة
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'status' - 'status_note' - 'submitted_at' - 'submitted_by' - 'reviewed_at' - 'reviewed_by'
                           - 'r2_status' - 'r2_note' - 'r2_submitted_at' - 'r2_reviewed_at' - 'r2_reviewed_by'
                           - 'cw_status' - 'cw_note' - 'cw_submitted_at' - 'cw_submitted_by' - 'cw_reviewed_at' - 'cw_reviewed_by')
                        = (to_jsonb(old) - 'status' - 'status_note' - 'submitted_at' - 'submitted_by' - 'reviewed_at' - 'reviewed_by'
                           - 'r2_status' - 'r2_note' - 'r2_submitted_at' - 'r2_reviewed_at' - 'r2_reviewed_by'
                           - 'cw_status' - 'cw_note' - 'cw_submitted_at' - 'cw_submitted_by' - 'cw_reviewed_at' - 'cw_reviewed_by') then
    return null; -- تغيّر الحالة يُسجَّل في set_subject_status و set_cw_status
  end if;
  perform public.write_audit(
    case tg_op when 'INSERT' then 'subject.create' when 'UPDATE' then 'subject.update' else 'subject.delete' end,
    'subject', coalesce(new.id, old.id)::text, coalesce(new.department_id, old.department_id),
    coalesce(new.name, old.name),
    case when tg_op = 'UPDATE' then jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new))
         else to_jsonb(coalesce(new, old)) end);
  return null;
end $$;

drop trigger if exists subjects_audit on public.subjects;
create trigger subjects_audit after insert or update or delete on public.subjects
  for each row execute function public.subjects_audit();

-- 5.3 حماية الطلبة
create or replace function public.students_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.full_name := regexp_replace(trim(normalize(new.full_name, NFC)), '\s+', ' ', 'g');
    new.verify_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)); -- لا يُختار يدوياً
    if not public.legacy_mode() then new.legacy_import_id := null; end if;
    new.result_withheld := false; new.withheld_reason := null; new.withheld_at := null; new.withheld_by_name := null;
    return new;
  end if;
  if exists (select 1 from public.grades g where g.student_id = old.id
             and (g.cw_theory is not null or g.cw_practical is not null or g.final_practical is not null
                  or g.final_theory is not null or g.special is not null)) then
    if tg_op = 'DELETE' and not public.is_super() then
      raise exception 'لا يمكن حذف طالب لديه درجات مسجلة. يمكنك تغيير حالته إلى منسحب أو مؤجل.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (new.year_id, new.department_id, new.stage, new.shift)
                            is distinct from (old.year_id, old.department_id, old.stage, old.shift) then
      raise exception 'لا يمكن نقل طالب لديه درجات إلى صف آخر' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if (new.year_id, new.department_id, new.stage, new.shift) is distinct from (old.year_id, old.department_id, old.stage, old.shift)
     and exists (select 1 from public.grades g where g.student_id = old.id and g.kept_year is not null) then
    raise exception 'للطالب مواد مستوفاة مثبتة في صفه. ألغِ تثبيتها من صفحة «ترحيل الطلبة» قبل نقله' using errcode = '42501';
  end if;
  new.full_name := regexp_replace(trim(normalize(new.full_name, NFC)), '\s+', ' ', 'g');
  new.verify_code := old.verify_code; -- رمز التحقق من النتيجة ثابت لا يُعدَّل
  if not public.legacy_mode() then new.legacy_import_id := old.legacy_import_id; end if;
  -- حجب النتيجة لا يتغير إلا عبر set_result_withheld
  if coalesce(current_setting('app.withhold', true), '') <> 'on' or not public.can_view_all() then
    new.result_withheld := old.result_withheld; new.withheld_reason := old.withheld_reason;
    new.withheld_at := old.withheld_at; new.withheld_by_name := old.withheld_by_name;
  end if;
  return new;
end $$;

drop trigger if exists students_guard on public.students;
create trigger students_guard before insert or update or delete on public.students
  for each row execute function public.students_guard();

-- ربط الطالب بحساب البوابة يتم من دوال البوابة وحدها، وبسجله السابق من دالة الترحيل وحدها (تعمل بصلاحيات المالك).
-- بصلاحيات المستدعي عمداً: يُعرف بها الطلب المباشر من واجهة البيانات (كما في years_guard)
create or replace function public.students_portal_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon')
     and new.portal_account_id is distinct from (case when tg_op = 'UPDATE' then old.portal_account_id end) then
    raise exception 'ربط الطالب بحساب البوابة يتم من صفحة «بوابة الطلبة» فقط' using errcode = '42501';
  end if;
  if current_user in ('authenticated', 'anon')
     and new.promoted_from is distinct from (case when tg_op = 'UPDATE' then old.promoted_from end) then
    raise exception 'ربط الطالب بسجله في السنة السابقة يتم من صفحة «ترحيل الطلبة» فقط' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists students_portal_guard on public.students;
create trigger students_portal_guard before insert or update on public.students
  for each row execute function public.students_portal_guard();

create or replace function public.students_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then return null; end if; -- الإضافة الجماعية تُسجَّل في add_students
  if public.legacy_mode() then return null; end if; -- يُسجَّل الترحيل مرة واحدة
  if coalesce(current_setting('app.student_details', true), '') = 'on' then return null; end if; -- يُسجَّل مرة واحدة في set_student_details
  if tg_op = 'UPDATE' and (new.full_name, new.status, new.notes, new.gender, new.student_no, new.year_id, new.department_id, new.stage, new.shift)
                          is not distinct from (old.full_name, old.status, old.notes, old.gender, old.student_no, old.year_id, old.department_id, old.stage, old.shift) then
    return null; -- تغيير الترتيب فقط
  end if;
  perform public.write_audit(
    case tg_op when 'UPDATE' then 'student.update' else 'student.delete' end,
    'student', old.id::text, old.department_id, old.full_name,
    case when tg_op = 'UPDATE' then jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)) else to_jsonb(old) end);
  return null;
end $$;

drop trigger if exists students_audit on public.students;
create trigger students_audit after update or delete on public.students
  for each row execute function public.students_audit();

-- 5.4 تدقيق الإعدادات والأقسام
create or replace function public.settings_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.entry_open is distinct from old.entry_open then
    perform public.write_audit(case when new.entry_open then 'entry.open' else 'entry.close' end,
      'settings', null, null,
      case when new.entry_open then 'فتح إدخال الدرجات لجميع الأقسام' else 'غلق إدخال الدرجات لجميع الأقسام' end, null);
  end if;
  if (to_jsonb(new) - 'entry_open' - 'updated_at') is distinct from (to_jsonb(old) - 'entry_open' - 'updated_at') then
    perform public.write_audit('settings.update', 'settings', null, null, 'تعديل إعدادات النظام',
      jsonb_build_object('old', to_jsonb(old) - 'updated_at', 'new', to_jsonb(new) - 'updated_at'));
  end if;
  return new;
end $$;

drop trigger if exists settings_audit on public.settings;
create trigger settings_audit before update on public.settings
  for each row execute function public.settings_audit();

-- مواعيد الإعلان بعد فحصها: مرتبة بالتاريخ والوقت، وبالحقول المعروفة وحدها، وبلا صفوف فارغة.
-- إعلان قسم لا يحمل امتحان قسم آخر، ولا يُقبل تاريخ أو وقت أو مرحلة أو قسم غير صالح
create or replace function public.announcement_schedule(p jsonb, p_kind text, p_department uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  c_none constant text := case p_kind when 'event' then 'حدد تاريخ الموعد' else 'أضف إلى الجدول امتحاناً واحداً على الأقل' end;
  c_time constant text := '^([01]\d|2[0-3]):[0-5]\d$';
  s jsonb; r jsonb; v_rows jsonb; v_out jsonb := '[]'; v_n int := 0; v_name text;
begin
  if p_kind = 'general' then return null; end if;
  if jsonb_typeof(p) is distinct from 'array' then raise exception '%', c_none; end if;
  for s in select value from jsonb_array_elements(p) loop
    begin
      if coalesce(s ->> 'd', '') !~ '^\d{4}-\d{2}-\d{2}$' or to_char((s ->> 'd')::date, 'YYYY-MM-DD') <> s ->> 'd' then raise data_exception; end if;
    exception when data_exception then
      raise exception 'تاريخ غير صالح: %', coalesce(s ->> 'd', 'فارغ');
    end;
    if s ->> 't' is not null and s ->> 't' !~ c_time then raise exception 'وقت غير صالح: %', s ->> 't'; end if;
    if s ->> 'shift' is not null and s ->> 'shift' not in ('morning','evening') then raise exception 'نوع الدراسة غير صالح'; end if;
    v_rows := null;
    if p_kind = 'exams' then
      v_rows := '[]';
      for r in select value from jsonb_array_elements(case when jsonb_typeof(s -> 'rows') = 'array' then s -> 'rows' else '[]'::jsonb end) loop
        v_name := left(trim(regexp_replace(coalesce(r ->> 'name', ''), '\s+', ' ', 'g')), 160);
        continue when v_name = '';
        if coalesce(r ->> 'stage', '') !~ '^[1-6]$' then raise exception 'مرحلة غير صالحة لامتحان «%»', v_name; end if;
        if not exists (select 1 from public.departments d where d.id::text = r ->> 'dept') then raise exception 'حدد قسم امتحان «%»', v_name; end if;
        if r ->> 'dept' <> p_department::text then raise exception 'في الجدول امتحان لقسم آخر غير القسم الذي يُنشر له الإعلان' using errcode = '42501'; end if;
        v_rows := v_rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('dept', r ->> 'dept', 'stage', (r ->> 'stage')::int, 'name', v_name,
          'place', nullif(left(trim(coalesce(r ->> 'place', '')), 80), ''),
          'was', case when r -> 'was' ->> 'd' ~ '^\d{4}-\d{2}-\d{2}$' and coalesce(r -> 'was' ->> 't', '00:00') ~ c_time
                      then jsonb_build_object('d', r -> 'was' ->> 'd', 't', r -> 'was' ->> 't') end)));
        v_n := v_n + 1;
      end loop;
      continue when v_rows = '[]';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('d', s ->> 'd', 't', s ->> 't', 'shift', case when p_kind = 'exams' then s ->> 'shift' end,
      'place', nullif(left(trim(coalesce(s ->> 'place', '')), 80), ''), 'off', case when p_kind = 'exams' and s -> 'off' = 'true' then true end, 'rows', v_rows)));
  end loop;
  if v_out = '[]' then raise exception '%', c_none; end if;
  if p_kind = 'event' and jsonb_array_length(v_out) > 1 then raise exception 'للموعد تاريخ واحد'; end if;
  if v_n > 1000 or jsonb_array_length(v_out) > 200 then raise exception 'الجدول أكبر من الحد المسموح'; end if;
  return (select jsonb_agg(x order by x ->> 'd', x ->> 't' nulls first, x ->> 'shift' nulls first) from jsonb_array_elements(v_out) x);
end $$;

-- الجدول سطوراً للسجل: «2027-01-02 09:00 · القسم · المرحلة · المادة»
create or replace function public.announcement_lines(p jsonb) returns setof text
language sql stable set search_path = '' as $$
  select concat_ws(' · ', concat_ws(' ', s ->> 'd', s ->> 't'), case s ->> 'shift' when 'morning' then 'صباحي' when 'evening' then 'مسائي' end, d.name,
                   'المرحلة ' || (r ->> 'stage'), r ->> 'name', coalesce(r ->> 'place', s ->> 'place'), case when s -> 'off' = 'true' then 'مؤجل إلى إشعار آخر' end)
  from jsonb_array_elements(p) s
  left join lateral jsonb_array_elements(s -> 'rows') r on true
  left join public.departments d on d.id::text = r ->> 'dept'
$$;

-- الإعلانات: تثبيت الكاتب واسمه، ومنع مقرر القسم من النشر خارج قسمه، وفحص الجدول والرابط، وتسجيل العملية بما تغيّر فيها
create or replace function public.announcements_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_gone text; v_added text;
begin
  if tg_op = 'DELETE' then
    perform public.write_audit('announcement.delete', 'announcement', old.id::text, old.department_id, 'حذف إعلان: ' || old.title, null);
    return old;
  end if;
  if not public.is_super() and not (public.my_role() = 'head' and new.department_id is not distinct from public.my_department() and new.department_id is not null) then
    raise exception 'ليست لديك صلاحية نشر إعلان لهذه الجهة' using errcode = '42501';
  end if;
  new.schedule := public.announcement_schedule(new.schedule, new.kind, new.department_id);
  new.link_url := nullif(trim(coalesce(new.link_url, '')), '');
  new.link_label := case when new.link_url is not null then nullif(left(trim(coalesce(new.link_label, '')), 60), '') end;
  if new.link_url is not null and (new.link_url !~* '^https?://[^[:space:]<>"]+$' or length(new.link_url) > 1000) then
    raise exception 'الرابط غير صالح: يبدأ بـ https:// وبلا فراغات';
  end if;
  -- المراحل والدراسة لإعلان الطلبة وحده؛ وجدول الامتحانات يصل إلى أقسامه وتحدد صفوفه المرحلة والدراسة
  if new.audience <> 'students' or new.kind = 'exams' then
    new.stages := null;
    new.shift := null;
  end if;
  new.stages := (select array_agg(distinct x order by x) from unnest(new.stages) x);
  if exists (select 1 from unnest(new.stages) x where x is null or x not between 1 and 6) then raise exception 'المرحلة غير صالحة'; end if;
  if tg_op = 'INSERT' then
    new.revision := 1;
    new.revised_at := null;
    new.created_by := auth.uid();
    new.created_by_name := (select coalesce(nullif(trim(coalesce(p.title, '') || ' ' || p.full_name), ''), p.full_name)
                            from public.profiles p where p.id = auth.uid());
    new.created_at := now();
    perform public.write_audit('announcement.create', 'announcement', new.id::text, new.department_id, 'نشر إعلان: ' || new.title, null);
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    -- من ينشر يطلب التنبيه برفع الرقم: يعود الإعلان جديداً عند كل طالب، وإلا فالتعديل لا ينبّه أحداً
    new.revised_at := case when new.revision > old.revision then now() else old.revised_at end;
    new.revision := old.revision + case when new.revision > old.revision then 1 else 0 end;
    select jsonb_object_agg(k, to_jsonb(old) -> k), jsonb_object_agg(k, to_jsonb(new) -> k) into v_old, v_new
      from unnest(array['title','body','level','audience','department_id','kind','stages','shift','pinned','publish_at','expires_at','link_url','link_label','revision','push']) k
      where to_jsonb(old) -> k is distinct from to_jsonb(new) -> k;
    if old.schedule is distinct from new.schedule then
      select string_agg(x, e'\n') into v_gone from (select * from public.announcement_lines(old.schedule) except select * from public.announcement_lines(new.schedule) order by 1) q(x);
      select string_agg(x, e'\n') into v_added from (select * from public.announcement_lines(new.schedule) except select * from public.announcement_lines(old.schedule) order by 1) q(x);
      v_old := coalesce(v_old, '{}') || jsonb_build_object('schedule', v_gone);
      v_new := coalesce(v_new, '{}') || jsonb_build_object('schedule', v_added);
    end if;
    perform public.write_audit('announcement.update', 'announcement', new.id::text, new.department_id, 'تعديل إعلان: ' || new.title,
      case when v_new is not null then jsonb_build_object('old', v_old, 'new', v_new) end);
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists announcements_guard on public.announcements;
create trigger announcements_guard before insert or update or delete on public.announcements
  for each row execute function public.announcements_guard();

create or replace function public.departments_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.entry_open is distinct from old.entry_open then
    perform public.write_audit(case when new.entry_open then 'entry.open' else 'entry.close' end,
      'department', new.id::text, new.id,
      case when new.entry_open then 'فتح إدخال الدرجات — ' else 'غلق إدخال الدرجات — ' end || new.name, null);
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'entry_open') is not distinct from (to_jsonb(old) - 'entry_open') then
    return null;
  end if;
  perform public.write_audit(
    case tg_op when 'INSERT' then 'department.create' when 'UPDATE' then 'department.update' else 'department.delete' end,
    'department', coalesce(new.id, old.id)::text, null, coalesce(new.name, old.name), null);
  return null;
end $$;

drop trigger if exists departments_audit on public.departments;
create trigger departments_audit after insert or update or delete on public.departments
  for each row execute function public.departments_audit();

-- إضافة سنة دراسية أو حذفها (الحذف يزيل طلبتها ودرجاتها كلها)
create or replace function public.years_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_audit(case tg_op when 'INSERT' then 'year.create' else 'year.delete' end, 'academic_year',
    coalesce(new.id, old.id)::text, null, case tg_op when 'INSERT' then 'إضافة السنة الدراسية ' else 'حذف السنة الدراسية ' end || coalesce(new.label, old.label), null);
  return null;
end $$;
drop trigger if exists years_audit on public.academic_years;
create trigger years_audit after insert or delete on public.academic_years
  for each row execute function public.years_audit();

-- ---------------------------------------------------------------------
-- 6) واجهات العمليات (RPC)
-- ---------------------------------------------------------------------

-- 6.1 حفظ مجموعة درجات دفعة واحدة.
-- يُحدَّث في كل سجل ما أُرسل من حقوله فقط، فلا يمحو حفظُ أحد المستخدمين ما أدخله غيره في الحقول الأخرى
-- (التدريسي في السعي واللجنة في الامتحان النهائي في الوقت نفسه). التدريسي تُقبل منه حقول السعي
-- والحالة الخاصة (غائب/محروم/مؤجل) والملاحظة فقط.
-- تعمل بصلاحيات المالك لأن التدريسي لا يقرأ جدول الدرجات؛ والتحقق الكامل من الصلاحيات في القادح grades_guard
create or replace function public.save_grades(p_subject_id uuid, p_rows jsonb, p_reason text default null)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_block text;
  v_keys text[] := array['cw_theory','cw_practical','final_practical','final_theory','special','note',
                         'r2_final_practical','r2_final_theory','r2_special'];
  v_has text[];
  r jsonb;
begin
  if public.my_role() is null then raise exception 'الحساب غير مفعل' using errcode = '42501'; end if;
  -- رسالة واضحة بدل خطأ الصلاحيات العام عندما تكون الدرجات محجوبة عن التدريسي (الإدخال مغلق)
  if public.grades_hidden_for_me(p_subject_id) then
    v_block := public.grade_cw_block_reason(p_subject_id);
    raise exception '%', coalesce(v_block, 'إدخال الدرجات مغلق حالياً') using errcode = '42501';
  end if;
  if not public.can_write_subject(p_subject_id) then
    raise exception 'ليست لديك صلاحية على درجات هذه المادة' using errcode = '42501';
  end if;
  if public.my_role() = 'teacher' then
    v_keys := array['cw_theory','cw_practical','special','note'];
  end if;
  if p_reason is not null and length(trim(p_reason)) > 0 then
    perform set_config('app.change_reason', trim(p_reason), true);
  end if;
  for r in select x.value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x loop
    select coalesce(array_agg(k), '{}') into v_has from jsonb_object_keys(r) k where k = any (v_keys);
    insert into public.grades as g (subject_id, student_id, cw_theory, cw_practical, final_practical, final_theory, special, note,
                                    r2_final_practical, r2_final_theory, r2_special)
    values (p_subject_id, (r ->> 'student_id')::uuid,
            case when 'cw_theory' = any (v_has) then (r ->> 'cw_theory')::numeric end,
            case when 'cw_practical' = any (v_has) then (r ->> 'cw_practical')::numeric end,
            case when 'final_practical' = any (v_has) then (r ->> 'final_practical')::numeric end,
            case when 'final_theory' = any (v_has) then (r ->> 'final_theory')::numeric end,
            case when 'special' = any (v_has) then nullif(r ->> 'special', '') end,
            case when 'note' = any (v_has) then nullif(trim(r ->> 'note'), '') end,
            case when 'r2_final_practical' = any (v_has) then (r ->> 'r2_final_practical')::numeric end,
            case when 'r2_final_theory' = any (v_has) then (r ->> 'r2_final_theory')::numeric end,
            case when 'r2_special' = any (v_has) then nullif(r ->> 'r2_special', '') end)
    on conflict (subject_id, student_id) do update set
      cw_theory          = case when 'cw_theory' = any (v_has) then excluded.cw_theory else g.cw_theory end,
      cw_practical       = case when 'cw_practical' = any (v_has) then excluded.cw_practical else g.cw_practical end,
      final_practical    = case when 'final_practical' = any (v_has) then excluded.final_practical else g.final_practical end,
      final_theory       = case when 'final_theory' = any (v_has) then excluded.final_theory else g.final_theory end,
      special            = case when 'special' = any (v_has) then excluded.special else g.special end,
      note               = case when 'note' = any (v_has) then excluded.note else g.note end,
      r2_final_practical = case when 'r2_final_practical' = any (v_has) then excluded.r2_final_practical else g.r2_final_practical end,
      r2_final_theory    = case when 'r2_final_theory' = any (v_has) then excluded.r2_final_theory else g.r2_final_theory end,
      r2_special         = case when 'r2_special' = any (v_has) then excluded.r2_special else g.r2_special end;
  end loop;
  return now();
end $$;

-- 6.2 إضافة طلبة بالنسخ واللصق مع الحفاظ على التسلسل
create or replace function public.add_students(
  p_year_id uuid, p_department_id uuid, p_stage smallint, p_shift text, p_names text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_seq int;
  v_name text;
  v_added int := 0;
  v_skipped text[] := '{}';
begin
  if not public.can_manage_department(p_department_id) then
    raise exception 'ليست لديك صلاحية إضافة طلبة لهذا القسم' using errcode = '42501';
  end if;
  select coalesce(max(seq), 0) into v_seq from public.students
   where year_id = p_year_id and department_id = p_department_id and stage = p_stage and shift = p_shift;
  foreach v_name in array p_names loop
    v_name := regexp_replace(trim(normalize(v_name, NFC)), '\s+', ' ', 'g');
    continue when v_name = '';
    if exists (select 1 from public.students where year_id = p_year_id and department_id = p_department_id
               and stage = p_stage and shift = p_shift and full_name = v_name) then
      v_skipped := v_skipped || v_name;
      continue;
    end if;
    v_seq := v_seq + 1;
    insert into public.students (year_id, department_id, stage, shift, seq, full_name)
    values (p_year_id, p_department_id, p_stage, p_shift, v_seq, v_name);
    v_added := v_added + 1;
  end loop;
  if v_added > 0 then
    perform public.write_audit('student.import', 'class', null, p_department_id,
      'إضافة ' || v_added || ' طالب — المرحلة ' || p_stage || ' — ' || case p_shift when 'morning' then 'صباحي' else 'مسائي' end,
      jsonb_build_object('year_id', p_year_id, 'stage', p_stage, 'shift', p_shift, 'count', v_added));
  end if;
  return jsonb_build_object('added', v_added, 'skipped', to_jsonb(v_skipped));
end $$;

-- إكمال الجنس والرقم الجامعي لمجموعة طلبة: [{"id": …, "gender": "male"|"female"|null, "student_no": …}]
-- الحقل غير المرسل يبقى كما هو. يعيد عدد من تغيّرت بياناتهم، ويُسجَّل سجل واحد بالقيم قبل التعديل وبعده.
create or replace function public.set_student_details(p_rows jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
  v_changes jsonb;
  v_department uuid;
begin
  if exists (select 1 from jsonb_array_elements(p_rows) e
             left join public.students s on s.id = (e ->> 'id')::uuid
             where s.id is null or not public.can_manage_department(s.department_id)) then
    raise exception 'ليست لديك صلاحية تعديل بيانات بعض هؤلاء الطلبة' using errcode = '42501';
  end if;
  perform set_config('app.student_details', 'on', true);
  with wanted as (
    select s.id, s.full_name, s.department_id, s.gender as old_gender, s.student_no as old_no,
           case when x.e ? 'gender' then x.e ->> 'gender' else s.gender end as gender,
           case when x.e ? 'student_no' then nullif(trim(x.e ->> 'student_no'), '') else s.student_no end as student_no
    from (select distinct on (e ->> 'id') e from jsonb_array_elements(p_rows) with ordinality as a(e, i) order by e ->> 'id', i desc) x
    join public.students s on s.id = (x.e ->> 'id')::uuid
  ), changed as (
    select * from wanted w where (w.gender, w.student_no) is distinct from (w.old_gender, w.old_no)
  ), done as (
    update public.students s set gender = c.gender, student_no = c.student_no from changed c where s.id = c.id returning s.id
  )
  select count(*), (array_agg(c.department_id))[1],
         jsonb_agg(jsonb_build_object('name', c.full_name, 'old', jsonb_build_object('gender', c.old_gender, 'student_no', c.old_no),
                                      'new', jsonb_build_object('gender', c.gender, 'student_no', c.student_no)) order by c.full_name)
    into v_n, v_department, v_changes
  from done d join changed c on c.id = d.id;
  perform set_config('app.student_details', '', true);
  if v_n > 0 then
    perform public.write_audit('student.details', 'class', null, v_department,
      'إكمال الجنس والرقم الجامعي لـ ' || v_n || ' طالب', jsonb_build_object('changes', v_changes));
  end if;
  return v_n;
end $$;

-- 6.3 إعادة ترتيب الطلبة يدوياً
create or replace function public.reorder_students(p_ids uuid[])
returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.students s set seq = o.ord
  from unnest(p_ids) with ordinality as o(id, ord)
  where s.id = o.id;
end $$;

-- 6.4 تغيير حالة القائمة: إرسال / إعادة / اعتماد / إعادة فتح (للدور الأول أو الثاني)
drop function if exists public.set_subject_status(uuid, text, text);
create or replace function public.set_subject_status(
  p_subject_id uuid, p_status text, p_note text default null, p_round smallint default 1
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  v_role text := public.my_role();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_reason text;
  v_cur text;
  v_label text;
begin
  select * into s from public.subjects where id = p_subject_id for update;
  if not found then raise exception 'المادة غير موجودة'; end if;
  if v_role is null then raise exception 'الحساب غير مفعل' using errcode = '42501'; end if;
  if p_round not in (1, 2) then raise exception 'دور امتحاني غير معروف'; end if;
  if p_round = 2 and s.status <> 'approved' then
    raise exception 'يجب اعتماد نتائج الدور الأول قبل إجراءات الدور الثاني' using errcode = '22023';
  end if;
  v_cur := case when p_round = 1 then s.status else s.r2_status end;
  v_label := case when p_round = 1 then '' else ' (الدور الثاني)' end;

  if p_status = 'submitted' then
    if v_cur not in ('draft','returned') then
      raise exception 'لا يمكن إرسال القائمة في حالتها الحالية' using errcode = '22023';
    end if;
    v_reason := case when p_round = 1 then public.grade_edit_block_reason(p_subject_id)
                     else public.grade_r2_block_reason(p_subject_id) end;
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
  elsif p_status in ('approved','returned') then
    if v_role not in ('admin','dean','assistant_dean','committee') then
      raise exception 'التدقيق والاعتماد من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501';
    end if;
    if p_status = 'approved' and v_cur = 'approved' then
      raise exception 'القائمة معتمدة مسبقاً' using errcode = '22023';
    end if;
    if p_status = 'returned' and v_cur = 'approved' and not public.is_super() then
      raise exception 'إعادة فتح قائمة معتمدة من صلاحية الإدارة العليا فقط' using errcode = '42501';
    end if;
    if p_status = 'returned' and v_cur not in ('submitted','approved') then
      raise exception 'لا يمكن إعادة قائمة لم تُرسل' using errcode = '22023';
    end if;
    if p_status = 'returned' and v_note is null then
      raise exception 'يرجى كتابة ملاحظة توضح سبب الإعادة' using errcode = '22023';
    end if;
  elsif p_status = 'draft' then
    if not public.is_super() then
      raise exception 'إعادة القائمة إلى مسودة من صلاحية الإدارة العليا فقط' using errcode = '42501';
    end if;
  else
    raise exception 'حالة غير معروفة';
  end if;

  perform set_config('app.status_rpc', 'on', true);
  if p_round = 1 then
    -- اعتماد القائمة النهائية اعتمادٌ لسعيها أيضاً (السعي جزء منها)
    update public.subjects set
      status = p_status,
      status_note = case when p_status = 'submitted' then status_note else v_note end,
      submitted_at = case when p_status = 'submitted' then now() else submitted_at end,
      submitted_by = case when p_status = 'submitted' then auth.uid() else submitted_by end,
      reviewed_at  = case when p_status in ('approved','returned') then now() else reviewed_at end,
      reviewed_by  = case when p_status in ('approved','returned') then auth.uid() else reviewed_by end,
      cw_reviewed_at = case when p_status = 'approved' and cw_status <> 'approved' and coursework_max > 0 then now() else cw_reviewed_at end,
      cw_reviewed_by = case when p_status = 'approved' and cw_status <> 'approved' and coursework_max > 0 then auth.uid() else cw_reviewed_by end,
      cw_status = case when p_status = 'approved' and coursework_max > 0 then 'approved' else cw_status end
    where id = p_subject_id;
  else
    update public.subjects set
      r2_status = p_status,
      r2_note = case when p_status = 'submitted' then r2_note else v_note end,
      r2_submitted_at = case when p_status = 'submitted' then now() else r2_submitted_at end,
      r2_reviewed_at  = case when p_status in ('approved','returned') then now() else r2_reviewed_at end,
      r2_reviewed_by  = case when p_status in ('approved','returned') then auth.uid() else r2_reviewed_by end
    where id = p_subject_id;
  end if;
  perform set_config('app.status_rpc', 'off', true);

  perform public.write_audit('subject.' || p_status, 'subject', s.id::text, s.department_id,
    s.name || case p_status when 'submitted' then ' — إرسال إلى اللجنة'
                            when 'approved' then ' — اعتماد'
                            when 'returned' then ' — إعادة للتعديل'
                            else ' — إعادة إلى مسودة' end || v_label,
    jsonb_build_object('from', v_cur, 'to', p_status, 'note', v_note, 'round', p_round));
end $$;

-- 6.4.1 السعي: رفعه إلى اللجنة (التدريسي أو من يملك إدخاله) / اعتماده (اللجنة والإدارة) / إعادة فتحه للتدريسي (مدير النظام)
create or replace function public.set_cw_status(p_subject_id uuid, p_status text, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  v_role text := public.my_role();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_reason text;
begin
  select * into s from public.subjects where id = p_subject_id for update;
  if not found then raise exception 'المادة غير موجودة'; end if;
  if v_role is null then raise exception 'الحساب غير مفعل' using errcode = '42501'; end if;
  if s.coursework_max <= 0 then raise exception 'لا يوجد سعي في هذه المادة' using errcode = '22023'; end if;

  if p_status = 'submitted' then
    if s.cw_status not in ('draft','returned') then
      raise exception 'لا يمكن رفع السعي في حالته الحالية' using errcode = '22023';
    end if;
    v_reason := public.grade_cw_block_reason(p_subject_id);
    if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
  elsif p_status = 'approved' then
    if v_role not in ('admin','dean','assistant_dean','committee') then
      raise exception 'تدقيق السعي واعتماده من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501';
    end if;
    if s.cw_status = 'approved' then raise exception 'السعي معتمد مسبقاً' using errcode = '22023'; end if;
    if s.cw_status <> 'submitted' and not public.is_super() then
      raise exception 'لا يمكن اعتماد سعي لم يُرفع إلى اللجنة بعد' using errcode = '22023';
    end if;
  elsif p_status = 'returned' then
    if v_role <> 'admin' then
      raise exception 'إعادة فتح السعي للتدريسي من صلاحية مدير النظام فقط' using errcode = '42501';
    end if;
    if s.cw_status not in ('submitted','approved') then
      raise exception 'السعي ليس مرفوعاً ولا معتمداً' using errcode = '22023';
    end if;
    if s.status in ('submitted','approved') then
      raise exception 'القائمة النهائية مرسلة أو معتمدة: أعدها للتعديل أولاً ثم أعد فتح السعي' using errcode = '22023';
    end if;
    if v_note is null then raise exception 'يرجى كتابة ملاحظة توضح سبب إعادة الفتح' using errcode = '22023'; end if;
  else
    raise exception 'حالة غير معروفة';
  end if;

  perform set_config('app.status_rpc', 'on', true);
  update public.subjects set
    cw_status = p_status,
    cw_note = case when p_status = 'submitted' then cw_note else v_note end,
    cw_submitted_at = case when p_status = 'submitted' then now() else cw_submitted_at end,
    cw_submitted_by = case when p_status = 'submitted' then auth.uid() else cw_submitted_by end,
    cw_reviewed_at = case when p_status in ('approved','returned') then now() else cw_reviewed_at end,
    cw_reviewed_by = case when p_status in ('approved','returned') then auth.uid() else cw_reviewed_by end
  where id = p_subject_id;
  perform set_config('app.status_rpc', 'off', true);

  perform public.write_audit('subject.cw_' || p_status, 'subject', s.id::text, s.department_id,
    s.name || case p_status when 'submitted' then ' — رفع السعي إلى اللجنة الامتحانية'
                            when 'approved' then ' — اعتماد السعي'
                            else ' — إعادة فتح السعي للتدريسي' end,
    jsonb_build_object('from', s.cw_status, 'to', p_status, 'note', v_note));
end $$;

-- 6.5 فتح / غلق إدخال الدرجات (للكل أو لقسم محدد)
create or replace function public.set_entry_open(p_open boolean, p_department_id uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super() then
    raise exception 'فتح وغلق الإدخال من صلاحية الإدارة العليا فقط' using errcode = '42501';
  end if;
  if p_department_id is null then
    update public.settings set entry_open = p_open where id = 1;
  else
    update public.departments set entry_open = p_open where id = p_department_id;
  end if;
end $$;

-- 6.6 نسخ المواد بين الصفوف (صباحي ← مسائي، أو من سنة سابقة)
create or replace function public.copy_subjects(
  p_from_year uuid, p_from_dept uuid, p_from_stage smallint, p_from_shift text, p_from_term smallint,
  p_to_year uuid, p_to_dept uuid, p_to_stage smallint, p_to_shift text, p_to_term smallint,
  p_with_teachers boolean default true
) returns int
language plpgsql security invoker set search_path = '' as $$
declare v_count int;
begin
  if not public.can_manage_department(p_to_dept) then
    raise exception 'ليست لديك صلاحية على القسم الهدف' using errcode = '42501';
  end if;
  insert into public.subjects (year_id, department_id, stage, shift, term, name, code, units, teacher_ids,
                               coursework_max, cw_practical_max, practical_max, sort, ministerial, final_min)
  select p_to_year, p_to_dept, p_to_stage, p_to_shift, p_to_term, s.name, s.code, s.units,
         case when p_with_teachers then s.teacher_ids else '{}'::uuid[] end,
         s.coursework_max, s.cw_practical_max, s.practical_max, s.sort, s.ministerial, s.final_min
  from public.subjects s
  where s.year_id = p_from_year and s.department_id = p_from_dept and s.stage = p_from_stage
    and s.shift = p_from_shift and s.term = p_from_term
  on conflict (year_id, department_id, stage, shift, term, name) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- 6.7 ترحيل بيانات النظام السابق: اكتمل الترحيل فأُزيلت دوال الاستيراد من النظام.
-- البيانات المرحَّلة (الطلبة والمواد والدرجات وسجل legacy_imports) باقية كما هي ومحمية بالقوادح نفسها.
drop function if exists public.import_legacy_class(jsonb);
drop function if exists public.undo_legacy_import(uuid);

-- ---------------------------------------------------------------------
-- 6.8 بوابة الطالب
-- ---------------------------------------------------------------------

-- من يدير البوابة (النشر والإعدادات): مدير النظام والعميد. مقرر القسم يطبع بطاقات قسمه ويعيد تعيين الرموز فقط
create or replace function public.portal_can_manage() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() in ('admin','dean'), false)
$$;

create or replace function public.portal_can_cards(p_department_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.portal_can_manage()
      or coalesce(public.my_role() = 'head' and public.my_department() = p_department_id, false)
$$;

-- أرقام عشوائية آمنة (لرقم الدخول والرمز السري)
create or replace function public.portal_random_digits(p_len int) returns text
language sql volatile set search_path = '' as $$
  select string_agg((get_byte(b, i) % 10)::text, '')
  from (select extensions.gen_random_bytes(p_len) as b) x, generate_series(0, p_len - 1) i
$$;

-- توحيد ما يكتبه الطالب: أرقام عربية/فارسية ← لاتينية، وحذف الفراغات
create or replace function public.portal_clean(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '\s', '', 'g')
$$;

-- نظرة عامة لصفحة إدارة البوابة: الصفوف وحساباتها وما نُشر وآخر تعديل على الدرجات بعد النشر
create or replace function public.portal_overview(p_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_all boolean := public.can_view_all();
  v_dept uuid := public.my_department();
  -- ما ينطبق على الصفوف كلها ويغيّر النتائج دون أن تتغير درجة: الاستثناء الوزاري للسنة، وإعدادات الاحتساب والسُّلّم
  v_rules_at timestamptz := (
    select max(l.at) from public.audit_log l
    where (l.action = 'settings.year' and l.entity_id = p_year_id::text)
       or (l.action = 'settings.update' and exists (
             select 1 from unnest(array['pass_mark','grade_scale','max_failed_subjects','second_round_deduction','second_round_cap']) k
             where l.details -> 'old' -> k is distinct from l.details -> 'new' -> k)));
begin
  if not v_all and coalesce(public.my_role(), '') <> 'head' then
    raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(ps) from public.portal_settings ps where ps.id = 1),
    'classes', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.department_id, c.stage, c.shift) from (
        select st.department_id, st.stage, st.shift,
               count(*) filter (where st.status = 'active')::int as students,
               count(*) filter (where st.status = 'active' and st.portal_account_id is not null)::int as accounts,
               count(*) filter (where st.status = 'active' and a.last_login_at is not null)::int as logged_in
        from public.students st
        left join public.portal_accounts a on a.id = st.portal_account_id
        where st.year_id = p_year_id and (v_all or st.department_id = v_dept)
        group by st.department_id, st.stage, st.shift) c), '[]'::jsonb),
    'publications', coalesce((
      select jsonb_agg(to_jsonb(p)) from public.portal_publications p
      where p.year_id = p_year_id and (v_all or p.department_id = v_dept)), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(to_jsonb(x)) from (
        select s.department_id, s.stage, s.shift, s.term,
               count(*)::int as subjects,
               count(*) filter (where s.status = 'approved')::int as approved,
               greatest(max(g.at), max(s.reviewed_at), max(s.r2_reviewed_at), max(k.at), max(e.at), max(w.at), v_rules_at) as changed_at,
               count(*) filter (where s.coursework_max > 0)::int as cw_subjects,
               count(*) filter (where s.coursework_max > 0 and s.cw_status = 'approved')::int as cw_approved,
               greatest(max(g.cw_at), max(s.cw_reviewed_at), max(e.at), max(w.at)) as cw_changed_at
        from public.subjects s
        -- تعديل المادة نفسها (اسمها أو وحداتها أو فصلها أو توزيعها) أو حذفها يغيّر ما نُشر دون أن تتغير درجة،
        -- ومن نقلها من فصل إلى آخر غيّر نتيجتيهما
        left join (
          select d ->> 'department_id' as department_id, d ->> 'stage' as stage, d ->> 'shift' as shift, d ->> 'term' as term, max(l.at) as at
          from public.audit_log l
          cross join lateral unnest(case l.action when 'subject.delete' then array[l.details] else array[l.details -> 'old', l.details -> 'new'] end) d
          where l.action in ('subject.update','subject.delete') and d ->> 'year_id' = p_year_id::text
            and (l.action = 'subject.delete' or exists (
                  select 1 from unnest(array['name','units','term','ministerial','final_min','r2_deduction','coursework_max','cw_practical_max','practical_max']) q
                  where l.details -> 'old' -> q is distinct from l.details -> 'new' -> q))
          group by 1, 2, 3, 4) e on (e.department_id, e.stage, e.shift, e.term) = (s.department_id::text, s.stage::text, s.shift, s.term::text)
        -- وطالب صار منسحباً أو مؤجلاً أو عاد مستمراً
        left join (
          select st.department_id, st.stage, st.shift, max(l.at) as at
          from public.audit_log l join public.students st on st.id::text = l.entity_id
          where l.action = 'student.update' and st.year_id = p_year_id and l.details -> 'old' -> 'status' is distinct from l.details -> 'new' -> 'status'
          group by st.department_id, st.stage, st.shift) w on (w.department_id, w.stage, w.shift) = (s.department_id, s.stage, s.shift)
        left join lateral (select max(g.updated_at) as at, max(g.cw_updated_at) as cw_at
                           from public.grades g where g.subject_id = s.id) g on true
        -- اعتماد امتحان تحميل يغيّر نتيجة منشورة
        left join lateral (select max(c.approved_at) as at from public.carried_grades c where c.subject_id = s.id) k on true
        where s.year_id = p_year_id and (v_all or s.department_id = v_dept)
        group by s.department_id, s.stage, s.shift, s.term) x), '[]'::jsonb),
    'withheld', coalesce((
      select jsonb_agg(jsonb_build_object('student_id', st.id, 'full_name', st.full_name, 'department_id', st.department_id,
                         'stage', st.stage, 'shift', st.shift, 'reason', st.withheld_reason,
                         'at', st.withheld_at, 'by_name', st.withheld_by_name)
                       order by st.withheld_at desc nulls last, st.full_name)
      from public.students st
      where st.year_id = p_year_id and st.result_withheld and (v_all or st.department_id = v_dept)), '[]'::jsonb)
  );
end $$;

-- حجب نتيجة طالب مؤقتاً (أو رفع الحجب): صلاحية الإدارة العليا واللجنة الامتحانية.
-- الأثر فوري دون إعادة نشر: تختفي نتائج الطالب ورمز التحقق من بوابة الطالب، وتعرض صفحة التحقق العامة أنها محجوبة.
-- الدرجات والنتائج داخل النظام لا تتغير، والسعي المنشور يبقى ظاهراً للطالب.
create or replace function public.set_result_withheld(p_student_id uuid, p_withheld boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_on boolean := coalesce(p_withheld, false);
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
begin
  if not public.can_view_all() then
    raise exception 'حجب النتيجة من صلاحية الإدارة واللجنة الامتحانية فقط' using errcode = '42501';
  end if;
  select * into st from public.students where id = p_student_id;
  if not found then raise exception 'الطالب غير موجود'; end if;
  perform set_config('app.withhold', 'on', true);
  update public.students set
    result_withheld = v_on,
    withheld_reason = case when v_on then v_reason end,
    withheld_at = case when v_on then now() end,
    withheld_by_name = case when v_on then (select p.full_name from public.profiles p where p.id = auth.uid()) end
  where id = p_student_id;
  perform set_config('app.withhold', 'off', true);
  -- رُفع الحجب: نتيجته صارت ظاهرة له الآن، فيصله إشعارها (السنوية، وإلا فآخر فصل)
  if st.result_withheld and not v_on then
    perform public.push_published(st.id, 'results', sn.term, '{"first": true}')
    from (select x.term from public.portal_snapshots x where x.student_id = st.id and x.kind = 'results' order by x.term = 0 desc, x.term desc limit 1) sn;
  end if;
  perform public.write_audit(case when v_on then 'student.withhold' else 'student.unwithhold' end,
    'student', st.id::text, st.department_id,
    case when v_on then 'حجب نتيجة الطالب: ' else 'رفع حجب نتيجة الطالب: ' end || st.full_name,
    case when v_on then jsonb_build_object('reason', v_reason) end);
end $$;

create or replace function public.portal_save_settings(p_enabled boolean, p_portal_url text, p_exam_url text, p_notice text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_can_manage() then
    raise exception 'إدارة بوابة الطالب من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  update public.portal_settings set
    enabled = coalesce(p_enabled, enabled),
    portal_url = nullif(trim(coalesce(p_portal_url, '')), ''),
    exam_url = coalesce(nullif(trim(coalesce(p_exam_url, '')), ''), exam_url),
    notice = nullif(trim(coalesce(p_notice, '')), ''),
    updated_at = now()
  where id = 1;
  perform public.write_audit('portal.settings', 'portal', null, null,
    case when coalesce(p_enabled, true) then 'تحديث إعدادات بوابة الطالب' else 'إيقاف بوابة الطالب مؤقتاً' end, null);
end $$;

-- مفتاح مطابقة الأسماء: يتجاهل التشكيل والتطويل واختلاف الهمزات والتاء المربوطة والألف المقصورة والمسافات
-- (المعيار نفسه الذي تكشف به الواجهة الأسماء المكررة عند لصق الطلبة)
create or replace function public.name_key(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
           translate(regexp_replace(coalesce(p, ''), '[ً-ٰٟـ]', '', 'g'), 'أإآٱىةؤئ', 'اااايهوي'),
           '\s+', ' ', 'g'))
$$;

-- كلمات الاسم للمطابقة: «عبد الله» و«عبدالله»، و«ابو الفضل» و«ابوالفضل» تُعدّ واحدة
create or replace function public.name_words(p text) returns text[]
language sql immutable set search_path = '' as $$
  select string_to_array(regexp_replace(public.name_key(p), '(^| )(عبد|ابو) ', '\1\2', 'g'), ' ')
$$;

-- ربط سجلات الطالب في كل السنوات بحسابه في بوابة الطالب ليرى كل مراحله ونتائجه بحساب واحد،
-- أياً كانت السنة التي أُنشئت فيها الحسابات. يُربط السجل غير المربوط بحساب موجود في ثلاث حالات فقط:
--   1) سجل رُحّل من السنة السابقة وسجله فيها (promoted_from): هو الطالب نفسه، ولو صُحّح اسمه أو تكرر.
--   2) الرقم الجامعي نفسه (في أي قسم).
--   3) الاسم نفسه (بعد التطبيع) في القسم نفسه في سنة أخرى، بشروط تمنع الالتباس: حساب مرشح واحد، ولا يوجد
--      في سنة السجل طالب آخر غير مربوط بالاسم نفسه، ولا يتعارض الرقمان الجامعيان، وتسلسل المراحل معقول
--      (لا يتقدم الطالب أكثر من مرحلة في السنة ولا يتراجع).
-- ولا يُربط للحساب أكثر من سجل في السنة الواحدة.
-- وإذا كان للشخص نفسه حسابان (أُنشئ الثاني في سنة سابقة قبل أن يُعرف أنه الطالب نفسه) يُدمجان بالشروط نفسها:
-- يبقى الحساب المستخدَم، وإلا حساب السنة الأحدث (الذي طُبعت بطاقته)، وتنتقل إليه سجلات الحساب الآخر ثم يُحذف.
-- تُعيد عدد السجلات التي رُبطت أو نُقلت.
create or replace function public.portal_link_records(p_department_id uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_total int := 0;
  v_p int;
  v_a int;
  v_b int;
  v_m int;
  v_n int;
  v_keep uuid;
  v_drop uuid;
begin
  perform pg_advisory_xact_lock(hashtext('portal-accounts'));
  for i in 1..6 loop
    -- (0) دمج حسابين للشخص نفسه
    v_m := 0;
    for v_keep, v_drop in
      with r as materialized (
        select s.portal_account_id as acc, s.year_id, s.department_id, s.stage, s.student_no,
               array_to_string(public.name_words(s.full_name), ' ') as k, substring(y.label from '^\d{4}')::int as yr
        from public.students s join public.academic_years y on y.id = s.year_id
        where s.portal_account_id is not null and (p_department_id is null or s.department_id = p_department_id)),
      m as (
        select a.acc as a, b.acc as b
        from r a join r b on a.acc <> b.acc
             and ((a.student_no is not null and a.student_no = b.student_no)
                  or (a.department_id = b.department_id and a.k = b.k and a.k <> ''))
        group by a.acc, b.acc
        having bool_and(a.year_id <> b.year_id
                        and (a.student_no is null or b.student_no is null or a.student_no = b.student_no)
                        and (a.yr is null or b.yr is null
                             or (a.stage - b.stage) between least(0, a.yr - b.yr) and greatest(0, a.yr - b.yr)))),
      ok as (
        select m.a, m.b from m
        where m.a < m.b
          and (select count(*) from m m2 where m2.a = m.a) = 1
          and (select count(*) from m m3 where m3.a = m.b) = 1
          and not exists (select 1 from public.students x join public.students z on z.year_id = x.year_id
                          where x.portal_account_id = m.a and z.portal_account_id = m.b)),
      q as (
        select o.a, o.b,
               (aa.login_count > 0 or aa.code_changed_at is not null) as ua,
               (ab.login_count > 0 or ab.code_changed_at is not null) as ub,
               (select max(y.label) from public.students s join public.academic_years y on y.id = s.year_id where s.portal_account_id = o.a) as ya,
               (select max(y.label) from public.students s join public.academic_years y on y.id = s.year_id where s.portal_account_id = o.b) as yb
        from ok o join public.portal_accounts aa on aa.id = o.a join public.portal_accounts ab on ab.id = o.b)
      select case when q.ua and not q.ub then q.a when q.ub and not q.ua then q.b when q.ya >= q.yb then q.a else q.b end,
             case when q.ua and not q.ub then q.b when q.ub and not q.ua then q.a when q.ya >= q.yb then q.b else q.a end
      from q
    loop
      update public.students set portal_account_id = v_keep where portal_account_id = v_drop;
      get diagnostics v_n = row_count;
      v_m := v_m + v_n;
      delete from public.portal_accounts where id = v_drop;
    end loop;

    -- (1) بالترحيل من سنة إلى سنة
    with pick as (
      select x.id, x.acc from (
        select n.id, n.year_id, n.department_id, o.portal_account_id as acc from public.students n join public.students o on o.id = n.promoted_from
        where n.portal_account_id is null
        union all
        select o.id, o.year_id, o.department_id, n.portal_account_id from public.students n join public.students o on o.id = n.promoted_from
        where o.portal_account_id is null) x
      where x.acc is not null and (p_department_id is null or x.department_id = p_department_id)
        and not exists (select 1 from public.students c where c.portal_account_id = x.acc and c.year_id = x.year_id))
    update public.students s set portal_account_id = p.acc from pick p where s.id = p.id;
    get diagnostics v_p = row_count;

    -- (2) بالرقم الجامعي
    with known as (
      select x.sn, (array_agg(x.acc))[1] as acc
      from (select l.student_no as sn, l.portal_account_id as acc from public.students l
            where l.portal_account_id is not null and l.student_no is not null
            union
            select a.student_no, a.id from public.portal_accounts a where a.student_no is not null) x
      group by x.sn having count(distinct x.acc) = 1),
    pick as (
      select distinct on (k.acc, s.year_id) s.id, k.acc
      from public.students s join known k on k.sn = s.student_no
      where s.portal_account_id is null
        and (p_department_id is null or s.department_id = p_department_id)
        and not exists (select 1 from public.students c where c.portal_account_id = k.acc and c.year_id = s.year_id)
      order by k.acc, s.year_id, s.stage desc, s.id)
    update public.students s set portal_account_id = p.acc from pick p where s.id = p.id;
    get diagnostics v_a = row_count;

    -- (3) بالاسم في القسم نفسه
    with u as materialized (
      select s.id, s.year_id, s.department_id, s.stage, s.student_no, array_to_string(public.name_words(s.full_name), ' ') as k,
             substring(y.label from '^\d{4}')::int as yr
      from public.students s join public.academic_years y on y.id = s.year_id
      where s.portal_account_id is null and (p_department_id is null or s.department_id = p_department_id)),
    l as materialized (
      select s.portal_account_id as acc, s.year_id, s.department_id, s.stage, s.student_no, array_to_string(public.name_words(s.full_name), ' ') as k,
             substring(y.label from '^\d{4}')::int as yr
      from public.students s join public.academic_years y on y.id = s.year_id
      where s.portal_account_id is not null and (p_department_id is null or s.department_id = p_department_id)),
    amb as (select u.year_id, u.department_id, u.k from u group by 1, 2, 3 having count(*) > 1),
    cand as (
      select u.id, u.year_id, l.acc
      from u join l on l.department_id = u.department_id and l.k = u.k and l.year_id <> u.year_id
      where u.k <> ''
        and not exists (select 1 from amb a where a.year_id = u.year_id and a.department_id = u.department_id and a.k = u.k)
      group by u.id, u.year_id, l.acc
      having bool_and((u.student_no is null or l.student_no is null or u.student_no = l.student_no)
                      and (u.yr is null or l.yr is null
                           or (l.stage - u.stage) between least(0, l.yr - u.yr) and greatest(0, l.yr - u.yr)))),
    one as (select c.id, c.year_id, (array_agg(c.acc))[1] as acc from cand c group by c.id, c.year_id having count(*) = 1),
    pick as (
      select o.id, o.acc from one o
      where not exists (select 1 from public.students c where c.portal_account_id = o.acc and c.year_id = o.year_id)
        and (select count(*) from one o2 where o2.acc = o.acc and o2.year_id = o.year_id) = 1)
    update public.students s set portal_account_id = p.acc from pick p where s.id = p.id;
    get diagnostics v_b = row_count;

    v_total := v_total + v_m + v_p + v_a + v_b;
    exit when v_m + v_p + v_a + v_b = 0;
  end loop;
  -- يُثبَّت الرقم الجامعي على الحساب متى عُرف من أحد سجلاته (يقوّي الربط في السنوات القادمة)
  update public.portal_accounts a set student_no = x.sn
  from (select s.portal_account_id as acc, min(s.student_no) as sn
        from public.students s where s.portal_account_id is not null and s.student_no is not null
        group by s.portal_account_id having count(distinct s.student_no) = 1) x
  where a.id = x.acc and a.student_no is null
    and not exists (select 1 from public.portal_accounts b where b.student_no = x.sn);
  return v_total;
end $$;

-- ربط سجلات السنوات الأخرى يدوياً من صفحة «بوابة الطلبة» (لقسم واحد، أو لكل الأقسام لمن يدير البوابة)
create or replace function public.portal_link_history(p_department_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if p_department_id is null then
    if not public.portal_can_manage() then
      raise exception 'ربط سجلات كل الأقسام من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
    end if;
  elsif not public.portal_can_cards(p_department_id) then
    raise exception 'ليست لديك صلاحية إدارة حسابات طلبة هذا القسم' using errcode = '42501';
  end if;
  v_n := public.portal_link_records(p_department_id);
  if v_n > 0 then
    perform public.write_audit('portal.accounts', 'portal', null, p_department_id,
      'ربط سجلات سنوات أخرى بحسابات بوابة الطالب: ' || v_n || ' سجل', jsonb_build_object('history', v_n));
  end if;
  return jsonb_build_object('linked', v_n);
end $$;

-- فحص اكتمال سجلات الطلبة في بوابة الطالب للسنة المختارة:
--   missing: طلبة (مرحلة ثانية فما فوق) سجلاتهم الأسبق المربوطة بحسابهم أقل من المتوقع (المرحلة − 1، ولا يتجاوز عدد
--            السنوات الأسبق التي للقسم فيها طلبة في النظام)، مع سجلات مرشحة للربط اليدوي
--            (القسم نفسه، سنة أسبق، الاسمان الأولان متطابقان) — الربط التلقائي لا يطابق إلا الاسم الكامل أو الرقم الجامعي.
--   unpublished: صفوف في سنوات أسبق فيها سجلات لطلبة حاليين ولم تُنشر نتائجها بعد.
create or replace function public.portal_history_report(p_year_id uuid, p_department_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_all boolean := public.can_view_all();
  v_dept uuid := p_department_id;
  v_label text;
begin
  if not v_all then
    if coalesce(public.my_role(), '') <> 'head' then
      raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية.' using errcode = '42501';
    end if;
    v_dept := public.my_department();
  end if;
  select y.label into v_label from public.academic_years y where y.id = p_year_id;
  return (
    with cur as materialized (
      select s.id, s.full_name, s.department_id, s.stage, s.shift, s.portal_account_id as acc, s.student_no,
             public.name_words(s.full_name) as w
      from public.students s
      where s.year_id = p_year_id and s.status = 'active' and s.portal_account_id is not null and s.stage > 1
        and (v_dept is null or s.department_id = v_dept)),
    prev as materialized (
      select c.id as cur_id, e.id, e.year_id, y.label, e.department_id, e.stage, e.shift,
             exists (select 1 from public.portal_snapshots sn where sn.student_id = e.id and sn.kind = 'results') as published
      from cur c
      join public.students e on e.portal_account_id = c.acc and e.id <> c.id
      join public.academic_years y on y.id = e.year_id
      where y.label < v_label),
    -- السنوات الأسبق التي للقسم فيها طلبة مسجلون في النظام: لا يُتوقع سجل في سنة لم تُدخل بياناتها أصلاً
    dy as materialized (
      select e.department_id, count(distinct e.year_id)::int as n
      from public.students e join public.academic_years y on y.id = e.year_id
      where y.label < v_label and (v_dept is null or e.department_id = v_dept)
      group by e.department_id),
    lack as materialized (
      select x.* from (
        select c.*, (select count(*) from prev p where p.cur_id = c.id)::int as have,
               least(c.stage - 1, coalesce((select d.n from dy d where d.department_id = c.department_id), 0))::int as expected
        from cur c) x
      where x.have < x.expected),
    pool as materialized (
      select e.id, e.full_name, e.department_id, e.stage, e.shift, e.year_id, e.portal_account_id as acc, e.student_no,
             y.label, public.name_words(e.full_name) as w
      from public.students e join public.academic_years y on y.id = e.year_id
      where y.label < v_label and (v_dept is null or e.department_id = v_dept)
        and exists (select 1 from lack)),
    cand as (
      select l.id as cur_id, e.id as student_id, e.full_name, e.label as year, e.stage, e.shift,
             e.acc is not null as other_account, e.w = l.w as exact,
             row_number() over (partition by l.id order by (e.w = l.w) desc, e.label desc, e.full_name) as rn
      from lack l
      join pool e on e.department_id = l.department_id
                 and array_to_string(e.w[1:2], ' ') = array_to_string(l.w[1:2], ' ')
      where e.acc is distinct from l.acc and e.stage <= l.stage
        and (e.student_no is null or l.student_no is null or e.student_no = l.student_no)
        and not exists (select 1 from prev p where p.cur_id = l.id and p.year_id = e.year_id))
    select jsonb_build_object(
      'students', (select count(*) from cur),
      'missing_total', (select count(*) from lack),
      'missing', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'student_id', l.id, 'full_name', l.full_name, 'department_id', l.department_id, 'stage', l.stage, 'shift', l.shift,
                 'have', l.have, 'expected', l.expected,
                 'candidates', coalesce((select jsonb_agg(jsonb_build_object('student_id', c.student_id, 'full_name', c.full_name,
                                                   'year', c.year, 'stage', c.stage, 'shift', c.shift,
                                                   'other_account', c.other_account, 'exact', c.exact) order by c.rn)
                                         from cand c where c.cur_id = l.id and c.rn <= 4), '[]'::jsonb))
               order by l.department_id, l.stage, l.shift, l.full_name)
        from (select * from lack order by department_id, stage, shift, full_name limit 500) l), '[]'::jsonb),
      'unpublished', coalesce((
        select jsonb_agg(to_jsonb(u) order by u.year desc, u.department_id, u.stage, u.shift) from (
          select p.label as year, p.year_id, p.department_id, p.stage, p.shift, count(*)::int as students
          from prev p where not p.published
          group by p.label, p.year_id, p.department_id, p.stage, p.shift) u), '[]'::jsonb))
  );
end $$;

-- ربط يدوي بين سجلين للطالب نفسه في سنتين مختلفتين (بعد مراجعة بشرية للاسمين): يلتحق السجل غير المربوط بحساب
-- السجل الآخر، وإن كان لكل منهما حساب دُمج الحسابان (يبقى المستخدَم، وإلا حساب p_student_id).
create or replace function public.portal_link_pair(p_student_id uuid, p_other_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.students;
  b public.students;
  v_keep uuid;
  v_drop uuid;
  v_moved int := 0;
  ua boolean;
  ub boolean;
begin
  select * into a from public.students where id = p_student_id;
  if not found then raise exception 'الطالب غير موجود'; end if;
  select * into b from public.students where id = p_other_id;
  if not found then raise exception 'السجل الآخر غير موجود'; end if;
  if not public.portal_can_cards(a.department_id) or not public.portal_can_cards(b.department_id) then
    raise exception 'ليست لديك صلاحية إدارة حسابات طلبة هذا القسم' using errcode = '42501';
  end if;
  if a.year_id = b.year_id then
    raise exception 'السجلان في السنة الدراسية نفسها؛ الربط يكون بين سنتين مختلفتين' using errcode = '22023';
  end if;
  if a.portal_account_id is null and b.portal_account_id is null then
    raise exception 'لا حساب لأي من السجلين. أنشئ حساب الطالب أولاً من «إنشاء الحسابات الناقصة»' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('portal-accounts'));
  if a.portal_account_id is not distinct from b.portal_account_id then
    return jsonb_build_object('moved', 0);
  end if;
  if a.portal_account_id is null or b.portal_account_id is null then
    v_keep := coalesce(a.portal_account_id, b.portal_account_id);
    if exists (select 1 from public.students z where z.portal_account_id = v_keep
               and z.year_id = case when a.portal_account_id is null then a.year_id else b.year_id end) then
      raise exception 'لهذا الحساب سجل آخر في تلك السنة الدراسية' using errcode = '22023';
    end if;
    update public.students set portal_account_id = v_keep
     where id = case when a.portal_account_id is null then a.id else b.id end;
    v_moved := 1;
  else
    if exists (select 1 from public.students x join public.students z on z.year_id = x.year_id
               where x.portal_account_id = a.portal_account_id and z.portal_account_id = b.portal_account_id) then
      raise exception 'للحسابين سجلان في سنة دراسية واحدة، فلا يمكن أن يكونا للطالب نفسه' using errcode = '22023';
    end if;
    select (x.login_count > 0 or x.code_changed_at is not null) into ua from public.portal_accounts x where x.id = a.portal_account_id;
    select (x.login_count > 0 or x.code_changed_at is not null) into ub from public.portal_accounts x where x.id = b.portal_account_id;
    if ub and not ua then
      v_keep := b.portal_account_id; v_drop := a.portal_account_id;
    else
      v_keep := a.portal_account_id; v_drop := b.portal_account_id;
    end if;
    update public.students set portal_account_id = v_keep where portal_account_id = v_drop;
    get diagnostics v_moved = row_count;
    delete from public.portal_accounts where id = v_drop;
  end if;
  update public.portal_accounts acc set student_no = x.sn
  from (select min(s.student_no) as sn from public.students s
        where s.portal_account_id = v_keep and s.student_no is not null having count(distinct s.student_no) = 1) x
  where acc.id = v_keep and acc.student_no is null
    and not exists (select 1 from public.portal_accounts o where o.student_no = x.sn);
  perform public.write_audit('portal.accounts', 'portal', null, a.department_id,
    'ربط سجل سنة أخرى بحساب الطالب في البوابة: ' || a.full_name,
    jsonb_build_object('student_id', a.id, 'other_id', b.id, 'other_name', b.full_name, 'moved', v_moved));
  return jsonb_build_object('moved', v_moved);
end $$;

-- توليد حسابات الدخول لطلبة صف (أو قسم كامل). الطالب الذي له حساب من سنة سابقة (بالرقم الجامعي،
-- أو بالاسم نفسه في القسم نفسه دون التباس) يحتفظ بحسابه ورمزه، فيرى سجله في كل السنوات.
create or replace function public.portal_generate_accounts(p_year_id uuid, p_department_id uuid, p_stage smallint default null, p_shift text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_acc uuid;
  v_n int;
  v_login text;
  v_code text;
  v_created int := 0;
  v_linked int := 0;
  v_history int := 0;
  v_before int;
begin
  if not public.portal_can_cards(p_department_id) then
    raise exception 'ليست لديك صلاحية إنشاء حسابات الطلبة لهذا القسم' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('portal-accounts'));
  -- أولاً: من له حساب من سنة أخرى يُربط به (بالرقم الجامعي أو الاسم) فلا يُنشأ له حساب ثانٍ
  select count(*) into v_before from public.students s
   where s.year_id = p_year_id and s.department_id = p_department_id and s.status = 'active' and s.portal_account_id is null
     and (p_stage is null or s.stage = p_stage) and (p_shift is null or s.shift = p_shift);
  v_history := public.portal_link_records(p_department_id);
  select v_before - count(*) into v_linked from public.students s
   where s.year_id = p_year_id and s.department_id = p_department_id and s.status = 'active' and s.portal_account_id is null
     and (p_stage is null or s.stage = p_stage) and (p_shift is null or s.shift = p_shift);
  v_history := v_history - v_linked;
  for st in
    select * from public.students s
    where s.year_id = p_year_id and s.department_id = p_department_id and s.status = 'active'
      and s.portal_account_id is null
      and (p_stage is null or s.stage = p_stage) and (p_shift is null or s.shift = p_shift)
    order by s.stage, s.shift, s.seq
  loop
    v_acc := null;
    if st.student_no is not null then
      select a.id into v_acc from public.portal_accounts a where a.student_no = st.student_no;
    end if;
    if v_acc is null then
      -- الاسم نفسه في القسم نفسه في سنة أخرى: يُربط فقط إذا كان المرشح حساباً واحداً غير مستخدم في هذه السنة
      select count(distinct o.portal_account_id), (array_agg(distinct o.portal_account_id))[1] into v_n, v_acc
      from public.students o
      where o.department_id = st.department_id and o.full_name = st.full_name and o.year_id <> st.year_id
        and o.portal_account_id is not null
        and (st.student_no is null or o.student_no is null);
      if v_n <> 1 or exists (select 1 from public.students c where c.year_id = st.year_id and c.portal_account_id = v_acc) then
        v_acc := null;
      end if;
    end if;
    if v_acc is not null then
      v_linked := v_linked + 1;
    else
      loop
        v_login := (1 + get_byte(extensions.gen_random_bytes(1), 0) % 9)::text || public.portal_random_digits(6);
        exit when not exists (select 1 from public.portal_accounts a where a.login_id = v_login);
      end loop;
      v_code := public.portal_random_digits(8);
      insert into public.portal_accounts (login_id, code_hash, initial_code, student_no)
      values (v_login, extensions.crypt(v_code, extensions.gen_salt('bf', 6)), v_code, st.student_no)
      returning id into v_acc;
      v_created := v_created + 1;
    end if;
    update public.students set portal_account_id = v_acc where id = st.id;
  end loop;
  -- أخيراً: سجلات الطلبة أنفسهم في السنوات الأخرى تُربط بالحسابات الجديدة ليروا كل مراحلهم
  if v_created > 0 then
    v_history := v_history + public.portal_link_records(p_department_id);
  end if;
  if v_created + v_linked + v_history > 0 then
    perform public.write_audit('portal.accounts', 'portal', null, p_department_id,
      'إنشاء حسابات بوابة الطالب: ' || v_created || ' حساب جديد' || case when v_linked > 0 then '، ' || v_linked || ' حساب سابق' else '' end
        || case when v_history > 0 then '، وربط ' || v_history || ' سجل من سنوات أخرى' else '' end,
      jsonb_build_object('year_id', p_year_id, 'stage', p_stage, 'shift', p_shift, 'created', v_created, 'linked', v_linked, 'history', v_history));
  end if;
  return jsonb_build_object('created', v_created, 'linked', v_linked, 'history', v_history);
end $$;

-- بيانات بطاقات الدخول لصف (الرمز يظهر ما دام الطالب لم يغيّره)
create or replace function public.portal_cards(p_year_id uuid, p_department_id uuid, p_stage smallint, p_shift text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.portal_can_cards(p_department_id) then
    raise exception 'ليست لديك صلاحية عرض بطاقات هذا القسم' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'student_id', s.id, 'seq', s.seq, 'full_name', s.full_name, 'login_id', a.login_id,
             'code', a.initial_code, 'changed', a.code_changed_at is not null,
             'last_login_at', a.last_login_at, 'login_count', a.login_count) order by s.seq)
    from public.students s join public.portal_accounts a on a.id = s.portal_account_id
    where s.year_id = p_year_id and s.department_id = p_department_id and s.stage = p_stage and s.shift = p_shift
      and s.status = 'active'), '[]'::jsonb);
end $$;

-- إعادة تعيين رمز طالب (نسيه مثلاً): رمز جديد يُطبع في بطاقة جديدة، وتُلغى جلساته المفتوحة
create or replace function public.portal_reset_code(p_student_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_code text;
  v_login text;
begin
  select * into st from public.students where id = p_student_id;
  if not found or st.portal_account_id is null then
    raise exception 'لا يوجد حساب بوابة لهذا الطالب' using errcode = '22023';
  end if;
  if not public.portal_can_cards(st.department_id) then
    raise exception 'ليست لديك صلاحية إعادة تعيين رمز هذا الطالب' using errcode = '42501';
  end if;
  v_code := public.portal_random_digits(8);
  update public.portal_accounts set code_hash = extensions.crypt(v_code, extensions.gen_salt('bf', 6)),
         initial_code = v_code, code_changed_at = null, disabled = false
   where id = st.portal_account_id returning login_id into v_login;
  delete from public.portal_sessions where account_id = st.portal_account_id;
  delete from public.portal_attempts where login_id = v_login;
  perform public.write_audit('portal.reset_code', 'student', st.id::text, st.department_id,
    'إعادة تعيين رمز بوابة الطالب — ' || st.full_name, null);
  return jsonb_build_object('login_id', v_login, 'code', v_code);
end $$;

-- النشر: يستقبل النسخ الجاهزة التي حسبها نظام اللجنة بمحرك النتائج نفسه (التقديرات فقط، والسعي كمجموع)
create or replace function public.portal_publish(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_year uuid := (p->>'year_id')::uuid;
  v_dept uuid := (p->>'department_id')::uuid;
  v_stage smallint := (p->>'stage')::smallint;
  v_shift text := p->>'shift';
  v_term smallint := (p->>'term')::smallint;
  v_kind text := p->>'kind';
  v_count int;
  v_dept_name text;
  v_old jsonb;
  v_notify boolean := coalesce((p->>'notify')::boolean, false);
  v_phones int := 0;
begin
  if not public.portal_can_manage() then
    raise exception 'النشر في بوابة الطالب من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  select name into v_dept_name from public.departments where id = v_dept;
  if v_dept_name is null or v_kind not in ('coursework','results') or v_term not in (0,1,2)
     or (v_kind = 'coursework' and v_term = 0) or coalesce(v_shift, '') not in ('morning','evening')
     or not exists (select 1 from public.academic_years where id = v_year) then
    raise exception 'بيانات النشر غير صالحة' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'snapshots', '[]')) x
             where not exists (select 1 from public.students s where s.id = (x.value->>'student_id')::uuid
                               and s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage and s.shift = v_shift)) then
    raise exception 'النشر يتضمن طالباً ليس من هذا الصف' using errcode = '22023';
  end if;
  -- السعي يُنشر متى اعتمدت اللجنة الامتحانية سعي مادة واحدة على الأقل في الفصل؛ وتظهر بقية المواد للطالب
  -- «لم يُرصد بعد» بلا درجة: لا تُقبل في النشر درجةُ سعي لمادة لم تعتمد اللجنة سعيها
  if v_kind = 'coursework' then
    if exists (select 1 from public.subjects s
               where s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage and s.shift = v_shift
                 and s.term = v_term and s.coursework_max > 0)
       and not exists (select 1 from public.subjects s
               where s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage and s.shift = v_shift
                 and s.term = v_term and s.coursework_max > 0 and s.cw_status = 'approved') then
      raise exception 'لم تعتمد اللجنة الامتحانية سعي أي مادة في هذا الفصل بعد' using errcode = '22023';
    end if;
    if exists (
         select 1
         from jsonb_array_elements(coalesce(p->'snapshots', '[]')) x
         cross join lateral jsonb_array_elements(case when jsonb_typeof(x.value->'data'->'subjects') = 'array'
                                                      then x.value->'data'->'subjects' else '[]'::jsonb end) e
         join public.subjects s on s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage
                               and s.shift = v_shift and s.term = v_term and s.name = e.value->>'name'
         where s.cw_status <> 'approved' and jsonb_typeof(e.value->'cw') = 'number') then
      raise exception 'لا تُنشر درجة سعي لم تعتمده اللجنة الامتحانية' using errcode = '22023';
    end if;
  end if;
  -- ما كان منشوراً لكل طالب: من لم يتغير له شيء يبقى له وقت نشره الأول، فلا يعود «جديداً» في تطبيقه ولا يصله إشعار
  select coalesce(jsonb_object_agg(sn.student_id, jsonb_build_object('data', sn.data, 'at', sn.published_at)), '{}'::jsonb) into v_old
  from public.portal_snapshots sn join public.students s on s.id = sn.student_id
  where sn.term = v_term and sn.kind = v_kind
    and s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage and s.shift = v_shift;
  delete from public.portal_snapshots sn using public.students s
   where sn.student_id = s.id and sn.term = v_term and sn.kind = v_kind
     and s.year_id = v_year and s.department_id = v_dept and s.stage = v_stage and s.shift = v_shift;
  with n as materialized (
    select (x.value->>'student_id')::uuid as student_id, x.value->'data' as data, (v_old -> (x.value->>'student_id') ->> 'at')::timestamptz as at,
           public.snapshot_news(v_kind, v_old -> (x.value->>'student_id') -> 'data', x.value->'data') as news
    from jsonb_array_elements(coalesce(p->'snapshots', '[]')) x
    where jsonb_typeof(x.value->'data') = 'object'),
  added as (
    insert into public.portal_snapshots (student_id, term, kind, data, published_at)
    select n.student_id, v_term, v_kind, n.data, case when n.news is null then coalesce(n.at, now()) else now() end from n
    returning student_id)
  select count(*)::int, coalesce(sum(case when v_notify then public.push_published(n.student_id, v_kind, v_term, n.news) end), 0)::int into v_count, v_phones
  from added join n using (student_id);
  insert into public.portal_publications (year_id, department_id, stage, shift, term, kind, students, published_by, published_by_name)
  values (v_year, v_dept, v_stage, v_shift, v_term, v_kind, v_count, auth.uid(), (select full_name from public.profiles where id = auth.uid()))
  on conflict (year_id, department_id, stage, shift, term, kind) do update set
    students = excluded.students, published_at = now(), published_by = excluded.published_by, published_by_name = excluded.published_by_name;
  if nullif(trim(coalesce(p->>'exam_url', '')), '') is not null then
    update public.portal_settings set exam_url = trim(p->>'exam_url') where id = 1;
  end if;
  perform public.write_audit('portal.publish', 'portal', null, v_dept,
    'نشر في بوابة الطالب: ' || case when v_kind = 'coursework' then 'السعي' else 'النتيجة' end || ' — '
      || case v_term when 0 then 'السنوية' when 1 then 'الفصل الأول' else 'الفصل الثاني' end || ' — ' || v_dept_name
      || ' — المرحلة ' || v_stage || ' — ' || case v_shift when 'morning' then 'صباحي' else 'مسائي' end,
    jsonb_build_object('year_id', v_year, 'stage', v_stage, 'shift', v_shift, 'term', v_term, 'kind', v_kind, 'students', v_count, 'phones', nullif(v_phones, 0)));
  return jsonb_build_object('students', v_count) || case when v_notify then jsonb_build_object('notified', v_phones) else '{}'::jsonb end;
end $$;

create or replace function public.portal_unpublish(p_year_id uuid, p_department_id uuid, p_stage smallint, p_shift text, p_term smallint, p_kind text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.portal_can_manage() then
    raise exception 'سحب النشر من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  delete from public.portal_snapshots sn using public.students s
   where sn.student_id = s.id and sn.term = p_term and sn.kind = p_kind
     and s.year_id = p_year_id and s.department_id = p_department_id and s.stage = p_stage and s.shift = p_shift;
  delete from public.portal_publications
   where year_id = p_year_id and department_id = p_department_id and stage = p_stage and shift = p_shift
     and term = p_term and kind = p_kind;
  if found then
    perform public.write_audit('portal.unpublish', 'portal', null, p_department_id,
      'سحب النشر من بوابة الطالب: ' || case when p_kind = 'coursework' then 'السعي' else 'النتيجة' end || ' — '
        || case p_term when 0 then 'السنوية' when 1 then 'الفصل الأول' else 'الفصل الثاني' end || ' — المرحلة ' || p_stage,
      jsonb_build_object('year_id', p_year_id, 'stage', p_stage, 'shift', p_shift, 'term', p_term, 'kind', p_kind));
  end if;
end $$;

-- ===== واجهة الطالب (تُستدعى من تطبيق بوابة الطالب دون حساب في نظام اللجنة) =====

-- كل ما يراه الطالب في استجابة واحدة: بياناته وما نُشر له في كل سنواته والإعلانات الموجهة للطلبة
-- طلب إعادة النظر كما يراه الطالب (دون اسم من نظر فيه)
create or replace function public.portal_appeal_json(g public.grade_appeals) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'student_id', g.student_id, 'term', g.term, 'kind', g.kind,
    'subject_name', g.subject_name, 'reason', g.reason, 'status', g.status, 'response', g.response,
    'created_at', g.created_at, 'handled_at', g.handled_at)
$$;

-- سجل الطالب الحالي لكل حساب: أحدث سنة، فلا يصله إعلان مرحلة تركها.
-- current: مسجل في السنة الحالية أو ما بعدها؛ ومن آخر سجل له في سنة سابقة لا مرحلة له الآن ولا امتحان
create or replace view public.portal_current_students with (security_invoker = true) as
  select distinct on (s.portal_account_id) s.portal_account_id as account_id, s.id as student_id, s.department_id, s.stage, s.shift, s.status,
         coalesce(y.label >= (select c.label from public.settings x join public.academic_years c on c.id = x.current_year_id where x.id = 1), true) as current
  from public.students s join public.academic_years y on y.id = s.year_id
  where s.portal_account_id is not null
  order by s.portal_account_id, y.label desc, s.stage desc;

-- هل الإعلان لهذا الصف؟ (قبل النظر في وقت نشره وانتهائه). جدول الامتحانات يصل إلى كل قسم له فيه امتحان، بمراحله كلها.
-- الجدول وما وُجّه إلى مرحلة أو دراسة: للمسجلين في السنة الحالية وحدهم (p_current)
create or replace function public.announcement_targets(a public.announcements, p_department uuid, p_stage smallint, p_shift text, p_current boolean) returns boolean
language sql stable set search_path = '' as $$
  select a.audience = 'students' and (a.department_id is null or a.department_id = p_department)
     and (a.stages is null or p_stage = any (a.stages)) and (a.shift is null or a.shift = p_shift)
     and (p_current or (a.stages is null and a.shift is null and a.kind <> 'exams'))
     and (a.kind <> 'exams' or a.schedule @> jsonb_build_array(jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('dept', p_department)))))
$$;

-- الإصدار 23: المواد المحملة كما أُعلنت للطالب: من نتيجته السنوية المنشورة «ناجح بالتحميل» في سنة سابقة، ما لم تُحجب.
-- ما اجتازه بعدها ونُشر اجتيازه يختفي. ومحمل هذه السنة امتحانه في السنة اللاحقة (CLAUDE.md القسم 3-أ).
-- ومن غيّر قسمه لا يُفترض أن امتحانه مع قسمه الجديد (CLAUDE.md القسم 10 البند 9)
-- هذه الدالة وportal_announcements وportal_payload بلغة plpgsql عمداً: يُخطَّط استعلامها مرة لكل اتصال.
-- وبلغة sql كان يُخطَّط مع كل فتح للتطبيق، وهو أكثر زمنه (5.4 مللي ثانية صارت 0.7)
create or replace function public.portal_carried(p_account_id uuid) returns table (name text, term smallint, stage smallint, year text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin return query
  select r ->> 'name', (x ->> 'term')::smallint, s.stage, y.label
  from public.portal_current_students me
  join public.students cur on cur.id = me.student_id
  join public.academic_years cy on cy.id = cur.year_id
  join public.students s on s.portal_account_id = me.account_id and s.department_id = cur.department_id and not s.result_withheld
  join public.academic_years y on y.id = s.year_id and y.label < cy.label
  join public.portal_snapshots sn on sn.student_id = s.id and sn.kind = 'results' and sn.term = 0 and sn.data ->> 'status' = 'pass_carry'
  cross join lateral jsonb_array_elements(case when jsonb_typeof(sn.data -> 'sections') = 'array' then sn.data -> 'sections' else '[]'::jsonb end) x
  cross join lateral jsonb_array_elements(case when jsonb_typeof(x -> 'rows') = 'array' then x -> 'rows' else '[]'::jsonb end) r
  where me.account_id = p_account_id and me.current and me.status = 'active' and r ->> 'tone' = 'carry' and r ->> 'name' <> ''
  order by y.label, x ->> 'term', r ->> 'name';
end $$;

-- هل يذكر سطر في جدول الامتحانات هذه المادة باسمها؟ «اللغة العربية + جرائم حزب البعث» يذكر مادتين، و«التشريح (نظري + عملي)» مادة.
-- ما عدا ذلك لا يُخمَّن: اسم قريب ليس الاسم نفسه
create or replace function public.exam_names(p_row text, p_subject text) returns boolean
language sql immutable set search_path = '' as $$
  select public.name_key(p_subject) <> '' and (public.name_key(p_row) = public.name_key(p_subject)
      or exists (select 1 from regexp_split_to_table(regexp_replace(p_row, '\([^)]*\)', ' ', 'g'), '\+') x where public.name_key(x) = public.name_key(p_subject)))
$$;

-- إعلانات الطالب. من جدول الامتحانات يصله قسمه وحده، ومراحله كلها (المحمل يؤدي مادة من مرحلة سابقة).
-- وامتحان المادة المحملة يُعلَّم له باسمها (carried). created_at: وقت وصوله إليه، وهو وقت النشر للإعلان المجدول
create or replace function public.portal_announcements(p_account_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin return (
  with carried as materialized (select c.stage, c.name from public.portal_carried(p_account_id) c)
  select coalesce(jsonb_agg(to_jsonb(q) order by q.pinned desc, q.created_at desc), '[]'::jsonb) from (
    select a.id, a.title, a.body, a.level, a.pinned, greatest(a.created_at, a.publish_at) as created_at, a.created_by_name, d.name as department,
           a.kind, a.link_url, a.link_label, a.revision, a.revised_at, coalesce(v.revision >= a.revision, false) as seen,
           case when a.kind <> 'exams' then a.schedule else (
             select jsonb_agg(x.s || jsonb_build_object('rows', m.rows) order by x.n)
             from jsonb_array_elements(a.schedule) with ordinality x(s, n)
             cross join lateral (select jsonb_agg(r - 'dept' || coalesce((select jsonb_build_object('carried', jsonb_agg(c.name)) from carried c
                                                                               where c.stage::text = r ->> 'stage' and public.exam_names(r ->> 'name', c.name) having count(*) > 0), '{}'::jsonb) order by i) as rows from jsonb_array_elements(x.s -> 'rows') with ordinality y(r, i) where r ->> 'dept' = me.department_id::text) m
             where m.rows is not null) end as schedule
    from public.portal_current_students me
    join public.announcements a on public.announcement_targets(a, me.department_id, me.stage, me.shift, me.current)
    left join public.departments d on d.id = a.department_id
    left join public.announcement_views v on v.announcement_id = a.id and v.account_id = me.account_id
    where me.account_id = p_account_id and (a.publish_at is null or a.publish_at <= now()) and (a.expires_at is null or a.expires_at > now())
    order by a.pinned desc, greatest(a.created_at, a.publish_at) desc
    limit 20) q);
end $$;

-- الطالب اطّلع على إعلانات: {معرّف الإعلان: رقم النسخة التي قرأها}. لا يُسجَّل إلا ما يصله، ولا نسخة لم تُنشر
create or replace function public.portal_announcements_seen(p_token text, p_seen jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := public.portal_session_account(p_token);
begin
  if v_acc is null then
    return jsonb_build_object('ok', false, 'code', 'session', 'error', 'انتهت الجلسة. سجّل الدخول مجدداً.');
  end if;
  insert into public.announcement_views as v (announcement_id, account_id, revision)
  select a.id, v_acc, least(a.revision, k.value::int)
  from jsonb_each_text(case when jsonb_typeof(p_seen) = 'object' then p_seen else '{}'::jsonb end) k
  join public.announcements a on a.id::text = k.key
  join public.portal_current_students me on me.account_id = v_acc and public.announcement_targets(a, me.department_id, me.stage, me.shift, me.current)
  where k.value ~ '^[1-9]\d{0,5}$' and (a.publish_at is null or a.publish_at <= now())
  on conflict (announcement_id, account_id) do update set revision = excluded.revision, seen_at = now() where v.revision < excluded.revision;
  return jsonb_build_object('ok', true);
end $$;

-- لمن ينشر: كم طالباً يصله كل إعلان، وكم منهم اطّلع على نسخته الأخيرة. والمقرر لإعلاناته
drop function if exists public.announcement_reach();
create function public.announcement_reach() returns table (id uuid, accounts int, seen int, phones int)
language sql stable security definer set search_path = '' as $$
  with me as materialized (select * from public.portal_current_students),
  hit as materialized (
    select a.id, a.revision, c.department_id, c.stage, c.shift, c.current, c.n
    from public.announcements a
    cross join (select department_id, stage, shift, current, count(*)::int as n from me group by 1, 2, 3, 4) c
    where a.audience = 'students' and public.can_read_announcement(a) and public.announcement_targets(a, c.department_id, c.stage, c.shift, c.current))
  select a.id, coalesce((select sum(h.n)::int from hit h where h.id = a.id), 0),
         (select count(*)::int from public.announcement_views v
            join me on me.account_id = v.account_id
            join hit h on h.id = v.announcement_id and (h.department_id, h.stage, h.shift, h.current) = (me.department_id, me.stage, me.shift, me.current)
          where v.announcement_id = a.id and v.revision >= a.revision),
         (select p.sent from public.push_sends p where p.announcement_id = a.id and p.revision = a.revision)
  from public.announcements a
  where a.audience = 'students' and public.can_read_announcement(a)
$$;

-- لمن ينشر: طلبة كل صف الذين يصلهم الإعلان (لهم حساب في البوابة)، ومن آخر سجل لهم في سنة سابقة (former: يصلهم العام وحده)،
-- ومن لا يصله لأنه بلا حساب (missing). والمقرر لقسمه
create or replace function public.announcement_audience() returns table (department_id uuid, stage smallint, shift text, accounts int, former int, missing int)
language sql stable security definer set search_path = '' as $$
  select q.department_id, q.stage, q.shift, (count(*) filter (where q.has = 'yes'))::int, (count(*) filter (where q.has = 'former'))::int, (count(*) filter (where q.has = 'no'))::int
  from (select c.department_id, c.stage, c.shift, case when c.current then 'yes' else 'former' end as has from public.portal_current_students c
        union all
        select s.department_id, s.stage, s.shift, 'no' from public.students s
        where s.portal_account_id is null and s.status = 'active' and s.year_id = (select current_year_id from public.settings where id = 1)) q
  where public.can_view_all() or (public.my_role() = 'head' and q.department_id = public.my_department())
  group by 1, 2, 3
$$;

create or replace function public.portal_payload(p_account_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin return (
  select jsonb_build_object(
    'account', (select jsonb_build_object('login_id', a.login_id, 'code_changed', a.code_changed_at is not null)
                from public.portal_accounts a where a.id = p_account_id),
    'college', (select jsonb_build_object('university_name', x.university_name, 'college_name', x.college_name)
                from public.settings x where x.id = 1),
    'notice', (select ps.notice from public.portal_settings ps where ps.id = 1),
    'exam_url', (select ps.exam_url from public.portal_settings ps where ps.id = 1),
    'records', coalesce((
      select jsonb_agg(jsonb_build_object(
               'student_id', s.id, 'full_name', s.full_name, 'year', y.label,
               'department', d.name, 'department_id', d.id, 'stage', s.stage, 'shift', s.shift, 'status', s.status,
               -- النتيجة المحجوبة: لا تُرسل النتائج ولا رمز التحقق، ويبقى السعي ظاهراً
               'verify_code', case when s.result_withheld then null else s.verify_code end,
               'withheld', s.result_withheld,
               'withheld_note', case when s.result_withheld then s.withheld_reason end,
               'items', coalesce((select jsonb_agg(jsonb_build_object('term', sn.term, 'kind', sn.kind,
                                                   'published_at', sn.published_at, 'data', sn.data)
                                                   order by sn.kind, sn.term)
                                  from public.portal_snapshots sn
                                  where sn.student_id = s.id and (not s.result_withheld or sn.kind <> 'results')), '[]'::jsonb))
             order by y.label desc, s.stage desc)
      from public.students s
      join public.academic_years y on y.id = s.year_id
      join public.departments d on d.id = s.department_id
      where s.portal_account_id = p_account_id), '[]'::jsonb),
    'announcements', public.portal_announcements(p_account_id),
    'carried', coalesce((select jsonb_agg(to_jsonb(c)) from public.portal_carried(p_account_id) c), '[]'::jsonb),
    'appeals_open', coalesce((select ps.appeals_open from public.portal_settings ps where ps.id = 1), false),
    'appeals_note', (select ps.appeals_note from public.portal_settings ps where ps.id = 1),
    'appeals', coalesce((
      select jsonb_agg(public.portal_appeal_json(g) order by g.created_at desc)
      from public.grade_appeals g join public.students s on s.id = g.student_id
      where s.portal_account_id = p_account_id), '[]'::jsonb),
    'push_key', (select c.public_key from public.push_config c where c.id = 1
                 and (c.opened or c.test_login = (select a.login_id from public.portal_accounts a where a.id = p_account_id))),
    'server_time', now()
  ));
end $$;

-- ---------------------------------------------------------------------
-- إشعارات الهاتف (الإصدار 22)
-- ---------------------------------------------------------------------

-- الطالب وافق على الإشعارات في هذا الهاتف. العنوان من خدمات إشعارات المتصفحات وحدها، فلا يُرسل الخادم إلى سواها
create or replace function public.portal_push_save(p_token text, p_sub jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_acc uuid := public.portal_session_account(p_token);
  v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
begin
  if v_acc is null then
    return jsonb_build_object('ok', false, 'code', 'session', 'error', 'انتهت الجلسة. سجّل الدخول مجدداً.');
  end if;
  if public.portal_payload(v_acc) ->> 'push_key' is null then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'إشعارات الهاتف غير متاحة حالياً.');
  end if;
  if coalesce(p_sub ->> 'endpoint', '') !~ '^https://([a-z0-9-]+\.googleapis\.com|[a-z0-9-]+\.google\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/[^[:space:]]+$'
     or length(p_sub ->> 'endpoint') > 1000
     or coalesce(p_sub ->> 'p256dh', '') !~ '^[A-Za-z0-9_-]{87}$' or coalesce(p_sub ->> 'auth', '') !~ '^[A-Za-z0-9_-]{22}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'هذا المتصفح لا يدعم إشعارات الهاتف.');
  end if;
  delete from public.push_devices where (session_hash = v_hash) <> (endpoint = p_sub ->> 'endpoint');
  insert into public.push_devices (session_hash, endpoint, p256dh, auth) values (v_hash, p_sub ->> 'endpoint', p_sub ->> 'p256dh', p_sub ->> 'auth')
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.portal_push_remove(p_token text) returns jsonb
language sql security definer set search_path = '' as $$
  delete from public.push_devices where session_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  select jsonb_build_object('ok', true)
$$;

-- الهواتف التي يجوز الإرسال إليها الآن: جلسة سارية، وحساب غير موقوف، والإشعارات مفتوحة له
create or replace view public.push_ready_devices with (security_invoker = true) as
  select d.id, d.endpoint, d.p256dh, d.auth, a.id as account_id, a.login_id
  from public.push_devices d
  join public.portal_sessions s on s.token_hash = d.session_hash and s.expires_at > now()
  join public.portal_accounts a on a.id = s.account_id and not a.disabled
  join public.push_config c on c.id = 1 and c.public_key is not null and (c.opened or c.test_login = a.login_id)
  join public.portal_settings p on p.id = 1 and p.enabled;

-- امتحانات الطالب القادمة من جدول، ما يُكتب في إشعاره: امتحانات صفه، وامتحان المادة المحملة من مرحلتها.
-- p_carried: مواده المحملة [{stage, name}]، يجلبها المستدعي بـ lateral: استدعاء portal_carried من داخل هذه الدالة يعيد تخطيطها لكل طالب
drop function if exists public.push_exams(jsonb, uuid, smallint, text);
create or replace function public.push_exams(p_schedule jsonb, p_department uuid, p_stage smallint, p_shift text, p_carried jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('d', s ->> 'd', 't', s ->> 't', 'off', s -> 'off',
                     'name', (r ->> 'name') || case when (r ->> 'stage')::int = p_stage then '' else ' (محملة)' end, 'place', r ->> 'place', 'was', r -> 'was'))
                   order by s ->> 'd', s ->> 't')
  from jsonb_array_elements(p_schedule) s, jsonb_array_elements(s -> 'rows') r
  where r ->> 'dept' = p_department::text and coalesce(s ->> 'shift', p_shift) = p_shift
    and s ->> 'd' >= to_char(now() at time zone 'Asia/Baghdad', 'YYYY-MM-DD')
    and ((r ->> 'stage')::int = p_stage or exists (select 1 from jsonb_array_elements(p_carried) c where c ->> 'stage' = r ->> 'stage' and public.exam_names(r ->> 'name', c ->> 'name')))
$$;

-- إعلانات حان إرسالها ولم تُرسل نسختها هذه
create or replace function public.push_pending() returns setof public.announcements
language sql stable set search_path = '' as $$
  select a.* from public.announcements a left join public.push_sends p on p.announcement_id = a.id
  where a.push and a.audience = 'students' and coalesce(p.revision, 0) < a.revision
    and (a.publish_at is null or a.publish_at <= now()) and (a.expires_at is null or a.expires_at > now())
$$;

-- يُدخل ما حان إرساله إلى الطابور مرة واحدة لكل نسخة. الجدول لمن له فيه امتحان قادم وحده
create or replace function public.push_enqueue() returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; v_n int;
begin
  -- لا يُستهلك الإعلان قبل ربط الوظيفة
  if not exists (select 1 from public.push_config where id = 1 and public_key is not null) then return; end if;
  for a in select * from public.push_pending() loop
    insert into public.push_sends as p (announcement_id, revision) values (a.id, a.revision)
    on conflict (announcement_id) do update set revision = excluded.revision, sent = 0, failed = 0, at = now() where p.revision < excluded.revision;
    get diagnostics v_n = row_count;
    continue when v_n = 0;
    delete from public.push_queue where announcement_id = a.id;
    insert into public.push_queue (device_id, announcement_id)
    select d.id, a.id
    from public.push_ready_devices d
    join public.portal_current_students me on me.account_id = d.account_id and public.announcement_targets(a, me.department_id, me.stage, me.shift, me.current)
    left join lateral (select jsonb_agg(jsonb_build_object('stage', c.stage, 'name', c.name)) as v from public.portal_carried(me.account_id) c where a.kind = 'exams') load on true
    where (a.kind <> 'exams' or (me.status = 'active' and public.push_exams(a.schedule, me.department_id, me.stage, me.shift, load.v) is not null))
      and not exists (select 1 from public.announcement_views v where v.announcement_id = a.id and v.account_id = d.account_id and v.revision >= a.revision);
  end loop;
end $$;

-- رسالة إلى هواتف طالب واحد. تعيد عدد الهواتف
create or replace function public.push_message(p_account uuid, p_id text, p_title text, p_body text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  insert into public.push_queue (device_id, msg)
  select d.id, jsonb_build_object('id', p_id, 'kind', 'general', 'level', 'info', 'title', p_title, 'body', p_body, 'revision', 1)
  from public.push_ready_devices d where d.account_id = p_account;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.portal_term_text(p_term int) returns text
language sql immutable set search_path = '' as $$ select case p_term when 1 then 'الفصل الأول' when 2 then 'الفصل الثاني' else 'السنوية' end $$;
create or replace function public.portal_stage_text(p_stage int) returns text
language sql immutable set search_path = '' as $$ select 'المرحلة ' || (array['الأولى','الثانية','الثالثة','الرابعة','الخامسة','السادسة'])[p_stage] $$;

-- ما الجديد للطالب بين ما نُشر له سابقاً وما يُنشر الآن؟ فارغ: لا شيء (ولو اختلف ترتيب الصف أو همزة في اسم).
-- السعي: fresh مواد ظهرت درجتها، وedited مواد تغيّرت، وcomplete رُصدت كلها. والنتيجة: first أول مرة، وإلا فتغيّرت الحالة أو تقدير مادة
create or replace function public.snapshot_news(p_kind text, p_old jsonb, p_new jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_kind = 'results' then (
    with sig as (
      select o, jsonb_build_array(d ->> 'status', d ->> 'statusText', d ->> 'overallLabel', (
               select jsonb_agg(jsonb_build_array(x ->> 'term', public.name_key(r ->> 'name'), r ->> 'label', r ->> 'note') order by x ->> 'term', public.name_key(r ->> 'name'))
               from jsonb_array_elements(case when jsonb_typeof(d -> 'sections') = 'array' then d -> 'sections' else '[]'::jsonb end) x,
                    jsonb_array_elements(case when jsonb_typeof(x -> 'rows') = 'array' then x -> 'rows' else '[]'::jsonb end) r)) as v
      from (values (1, p_old), (2, p_new)) q(o, d))
    select case when p_old is null or a.v is distinct from b.v then jsonb_build_object('first', p_old is null) end from sig a join sig b on a.o = 1 and b.o = 2)
  else (
    select case when bool_or(q.fresh or q.edited) then jsonb_build_object('fresh', coalesce(jsonb_agg(q.name order by q.n) filter (where q.fresh), '[]'::jsonb),
             'edited', coalesce(jsonb_agg(q.name order by q.n) filter (where q.edited), '[]'::jsonb), 'complete', bool_and(q.now)) end
    from (select e ->> 'name' as name, n, jsonb_typeof(e -> 'cw') = 'number' as now,
                 jsonb_typeof(e -> 'cw') = 'number' and coalesce(jsonb_typeof(o.cw) <> 'number', true) as fresh,
                 jsonb_typeof(e -> 'cw') = 'number' and jsonb_typeof(o.cw) = 'number' and e -> 'cw' <> o.cw as edited
          from jsonb_array_elements(case when jsonb_typeof(p_new -> 'subjects') = 'array' then p_new -> 'subjects' else '[]'::jsonb end) with ordinality w(e, n)
          left join lateral (select x -> 'cw' as cw from jsonb_array_elements(case when jsonb_typeof(p_old -> 'subjects') = 'array' then p_old -> 'subjects' else '[]'::jsonb end) x
                             where public.name_key(x ->> 'name') = public.name_key(e ->> 'name') limit 1) o on true) q)
  end
$$;

-- إشعار الطالب بما نُشر له: اسم المادة للسعي بلا درجتها، و«جاهزة للعرض» للنتيجة بلا حالته. تعيد عدد الهواتف
create or replace function public.push_published(p_student uuid, p_kind text, p_term int, p_news jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  st public.students;
  v_term text := public.portal_term_text(p_term);
  v_stage text;
  v_names text[];
  v_new boolean;
begin
  select * into st from public.students where id = p_student;
  if p_news is null or st.portal_account_id is null or st.status <> 'active' or (p_kind = 'results' and st.result_withheld) then return 0; end if;
  v_stage := public.portal_stage_text(st.stage);
  if p_kind = 'results' then
    -- نُشرت مع السنوية نتيجة فصل ولم يخرج إشعارها بعد: إشعار واحد بالسنوية، ففيها الفصلان
    if p_term = 0 then
      delete from public.push_queue q using public.push_ready_devices d
      where d.account_id = st.portal_account_id and q.device_id = d.id and q.claimed_at is null and q.msg ->> 'id' in (format('results-1-%s', st.id), format('results-2-%s', st.id));
    elsif exists (select 1 from public.push_queue q join public.push_ready_devices d on d.id = q.device_id
                  where d.account_id = st.portal_account_id and q.claimed_at is null and q.msg ->> 'id' = format('results-0-%s', st.id)) then
      return 0;
    end if;
    v_term := case when p_term = 0 then 'النتيجة السنوية' else 'نتيجة ' || v_term end;
    return public.push_message(st.portal_account_id, format('results-%s-%s', p_term, st.id),
      case when (p_news ->> 'first')::boolean then v_term || ' جاهزة للعرض' else 'تحديث على ' || v_term end,
      v_stage || '، ' || (select y.label from public.academic_years y where y.id = st.year_id) || '.');
  end if;
  v_new := p_news -> 'fresh' <> '[]';
  v_names := array(select jsonb_array_elements_text(p_news -> case when v_new then 'fresh' else 'edited' end));
  -- لكل نشر إشعاره في الهاتف: سعي مادة لا يمحو إشعار مادة قبلها
  return public.push_message(st.portal_account_id, format('coursework-%s-%s-%s', p_term, left(md5(p_news::text || now()::text), 8), st.id),
    case when cardinality(v_names) = 1 then case when v_new then 'نُشر سعي مادة ' else 'تحديث سعي مادة ' end || v_names[1]
         else case when v_new then 'نُشر سعي ' else 'تحديث على سعي ' end || v_term end,
    case when cardinality(v_names) = 1 then 'سعي ' || v_term || '، ' || v_stage || '.' || case when v_new and (p_news ->> 'complete')::boolean then ' رُصدت كل المواد.' else '' end
         else v_stage || ': ' || case when v_new and (p_news ->> 'complete')::boolean then 'رُصدت كل المواد' else array_to_string(v_names, '، ') end || '.' end);
end $$;

-- للوظيفة وحدها: دفعة من الطابور ومعها ما يُكتب في كل إشعار. وما لم يصل خبره خلال ثلاث دقائق يُعاد، ثلاث مرات على الأكثر
create or replace function public.push_claim(p_limit int default 100, p_tick boolean default false, p_version int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.push_enqueue();
  update public.push_config set version = coalesce(p_version, version), reached_at = case when p_tick then now() else reached_at end
   where id = 1 and (p_tick or version is distinct from coalesce(p_version, version));
  -- وما مضى عليه يوم لم يعد خبراً
  delete from public.push_queue q where (q.tries >= 3 and q.claimed_at < now() - interval '3 minutes') or q.at < now() - interval '1 day'
     or not exists (select 1 from public.push_ready_devices d where d.id = q.device_id);
  with next as (
    select q.id from public.push_queue q where q.claimed_at is null or (q.claimed_at < now() - interval '3 minutes' and q.tries < 3)
    order by q.id limit least(greatest(p_limit, 1), 500) for update skip locked),
  got as (update public.push_queue q set claimed_at = now(), tries = q.tries + 1 from next where q.id = next.id returning q.*)
  select jsonb_agg(jsonb_build_object('id', g.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth,
           'a', coalesce(g.msg, case when a.id is not null then jsonb_build_object('id', a.id, 'kind', a.kind, 'level', a.level, 'title', a.title, 'body', left(a.body, 400), 'revision', a.revision,
                  'when', case when a.kind = 'event' then a.schedule -> 0 end,
                  'exams', case when a.kind = 'exams' then public.push_exams(a.schedule, me.department_id, me.stage, me.shift, load.v) end) end)))
    into v
    from got g join public.push_ready_devices d on d.id = g.device_id
    left join public.announcements a on a.id = g.announcement_id
    left join public.portal_current_students me on me.account_id = d.account_id
    left join lateral (select jsonb_agg(jsonb_build_object('stage', c.stage, 'name', c.name)) as v from public.portal_carried(me.account_id) c where a.kind = 'exams') load on true;
  return jsonb_build_object('items', coalesce(v, '[]'::jsonb),
    'keys', (select jsonb_build_object('public', c.public_key, 'private', c.private_key) from public.push_config c where c.id = 1),
    'more', exists (select 1 from public.push_queue where claimed_at is null));
end $$;

-- للوظيفة وحدها: [{id, r}] حيث r: ok وصل إلى خدمة الإشعارات، gone أُلغي الاشتراك فيُحذف الهاتف، retry يُعاد لاحقاً، fail لا يُعاد
create or replace function public.push_report(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with r as (
    select q.id, q.device_id, q.announcement_id, case when x ->> 'r' = 'retry' and q.tries >= 3 then 'fail' else x ->> 'r' end as r
    from jsonb_array_elements(p) x join public.push_queue q on q.id = (x ->> 'id')::bigint),
  n as (
    update public.push_sends s set sent = s.sent + c.ok, failed = s.failed + c.bad
    from (select announcement_id, count(*) filter (where r = 'ok')::int as ok, count(*) filter (where r in ('gone','fail'))::int as bad
          from r where announcement_id is not null group by 1) c where s.announcement_id = c.announcement_id),
  gone as (delete from public.push_devices d using r where r.r = 'gone' and d.id = r.device_id)
  delete from public.push_queue q using r where q.id = r.id and r.r <> 'retry';
end $$;

-- يوقظ الوظيفة من هنا (pg_net). المفتاح الجديد sb_publishable مكانه apikey وحده؛ والقديم رمز JWT يُرسل في Authorization كذلك
create or replace function public.push_call() returns void
language plpgsql security definer set search_path = '' as $$
declare c public.push_config;
begin
  select * into c from public.push_config where id = 1;
  if c.url is null or c.public_key is null then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)' using c.url, '{"action": "tick"}'::jsonb,
    jsonb_strip_nulls(jsonb_build_object('Content-Type', 'application/json', 'apikey', c.auth, 'Authorization', case when c.auth like 'eyJ%' then 'Bearer ' || c.auth end));
end $$;

-- كل خمس دقائق: طلب إن كان للوظيفة عمل، وإلا فلا
create or replace function public.push_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_pending()) or exists (select 1 from public.push_queue where claimed_at is null or claimed_at < now() - interval '3 minutes') then
    perform public.push_call();
  end if;
  -- سجل المهمة نفسها لا يكبر
  begin
    execute $q$delete from cron.job_run_details where end_time < now() - interval '1 day'$q$;
  exception when others then null; end;
end $$;

-- للوظيفة وحدها، بعد أن تتأكد أن الطالب بالربط يدير البوابة: تحفظ المفتاحين أول مرة، ولا يتغيران بعدها فتبقى اشتراكات الطلبة
create or replace function public.push_setup(p_public text, p_private text, p_url text, p_auth text, p_version int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.push_config set public_key = coalesce(public_key, p_public), private_key = case when public_key is null then p_private else private_key end,
    url = p_url, auth = p_auth, version = p_version, setup_at = now(), reached_at = null where id = 1;
  begin
    execute $q$select cron.schedule('portal-push', '*/5 * * * *', 'select public.push_tick()')$q$;
  exception when others then null; end;
  -- تجربة الطريق من قاعدة البيانات إلى الوظيفة: تكتب الوظيفة reached_at إن وصل الطلب
  begin
    perform public.push_call();
  exception when others then null; end;
end $$;

-- لمن ينشر: هل الإشعارات مربوطة، ولمن فُتحت، وكم طالباً فعّلها. ورقم التجربة لمن يدير البوابة
create or replace function public.push_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.push_config; v_cron boolean := false;
begin
  if not public.can_view_all() and coalesce(public.my_role(), '') <> 'head' then
    raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية.' using errcode = '42501';
  end if;
  select * into c from public.push_config where id = 1;
  begin
    execute $q$select exists (select 1 from cron.job where jobname = 'portal-push' and active)$q$ into v_cron;
  exception when others then null; end;
  return jsonb_build_object('ready', c.public_key is not null, 'opened', c.opened, 'scheduled', v_cron, 'reached', c.reached_at is not null,
    'checking', c.reached_at is null and c.setup_at > now() - interval '40 seconds', 'version', c.version,
    'test_login', case when public.portal_can_manage() then c.test_login end,
    'students', (select count(distinct d.account_id) from public.push_ready_devices d),
    'test_phones', (select count(*) from public.push_ready_devices d where d.login_id = c.test_login));
end $$;

create or replace function public.push_save(p_opened boolean, p_test_login text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_login text := nullif(regexp_replace(public.portal_clean(p_test_login), '\D', '', 'g'), ''); v_was boolean := (select opened from public.push_config where id = 1);
begin
  if not public.portal_can_manage() then
    raise exception 'إدارة بوابة الطالب من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  if v_login is not null and not exists (select 1 from public.portal_accounts where login_id = v_login) then raise exception 'لا حساب في البوابة برقم الدخول %', v_login; end if;
  update public.push_config set opened = coalesce(p_opened, false), test_login = v_login where id = 1;
  if v_was is distinct from coalesce(p_opened, false) then
    perform public.write_audit('portal.settings', 'portal', null, null, case when p_opened then 'فتح إشعارات الهاتف لكل الطلبة' else 'إيقاف إشعارات الهاتف' end, null);
  end if;
end $$;

-- إشعار تجريبي إلى هواتف رقم التجربة وحده. يعيد عدد الهواتف
create or replace function public.push_test() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not public.portal_can_manage() then
    raise exception 'إدارة بوابة الطالب من صلاحية مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  insert into public.push_queue (device_id) select d.id from public.push_ready_devices d where d.login_id = (select test_login from public.push_config where id = 1);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- رمز يسهل تخمينه: خانة واحدة مكررة، أو جزء مكرر (121212)، أو متسلسل (123456 و654321)، أو رقم الدخول نفسه
create or replace function public.portal_weak_code(p_code text, p_login text) returns boolean
language sql immutable set search_path = '' as $$
  select p_code ~ '^(.{1,4})\1+$' or p_code = p_login
      or position(p_code in '01234567890123456789') > 0 or position(p_code in '98765432109876543210') > 0
$$;

-- تسجيل الدخول برقم الدخول والرمز السري. تُعاد الأخطاء كبيانات (لا كاستثناء) كي تُحفظ المحاولة الفاشلة
create or replace function public.portal_login(p_login text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_login text := regexp_replace(public.portal_clean(p_login), '\D', '', 'g');
  v_code text := public.portal_clean(p_code);
  v_ip text := nullif(trim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1)), '');
  a public.portal_accounts;
  v_token text;
begin
  if not coalesce((select enabled from public.portal_settings where id = 1), true) then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'بوابة الطالب مغلقة مؤقتاً. حاول لاحقاً.');
  end if;
  if length(v_login) < 4 or length(v_code) < 4 then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'أدخل رقم الدخول والرمز السري كما في بطاقتك.');
  end if;
  if (select count(*) from public.portal_attempts t where t.login_id = v_login and t.at > now() - interval '15 minutes') >= 5
     or (select count(*) from public.portal_attempts t where t.login_id = v_login and t.at > now() - interval '24 hours') >= 20
     or (v_ip is not null and (select count(*) from public.portal_attempts t where t.ip = v_ip and t.at > now() - interval '15 minutes') >= 40) then
    return jsonb_build_object('ok', false, 'code', 'locked',
      'error', 'محاولات كثيرة غير صحيحة. انتظر 15 دقيقة ثم حاول مجدداً، أو راجع مقرر القسم لإعادة تعيين الرمز.');
  end if;
  select * into a from public.portal_accounts where login_id = v_login;
  if not found or a.disabled or a.code_hash <> extensions.crypt(v_code, a.code_hash) then
    -- رقم غير موجود: يُعامل كالموجود (يُحسب الرمز أيضاً)، ولعدد المحاولات المسجلة له حد: 500 في ربع ساعة من كل الأجهزة
    if a.id is null then
      perform extensions.crypt(v_code, '$2a$06$abcdefghijklmnopqrstuu5s5cIoE3gnT3JwQfYCLPxV2pTxN3pzK');
    end if;
    if a.id is not null or (select count(*) from (select 1 from public.portal_attempts t where t.at > now() - interval '15 minutes' limit 500) q) < 500 then
      insert into public.portal_attempts (login_id, ip) values (v_login, left(v_ip, 64));
    end if;
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'رقم الدخول أو الرمز السري غير صحيح.');
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  delete from public.portal_sessions s where s.account_id = a.id
     and (s.expires_at < now() or s.token_hash in (
            select o.token_hash from public.portal_sessions o where o.account_id = a.id order by o.last_seen_at desc offset 9));
  insert into public.portal_sessions (token_hash, account_id, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), a.id, now() + interval '60 days');
  update public.portal_accounts set last_login_at = now(), login_count = login_count + 1 where id = a.id;
  delete from public.portal_attempts where login_id = v_login;
  -- تنظيف دوري خفيف للمحاولات القديمة
  delete from public.portal_attempts where at < now() - interval '2 days';
  return jsonb_build_object('ok', true, 'token', v_token, 'data', public.portal_payload(a.id));
end $$;

create or replace function public.portal_session_account(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select s.account_id from public.portal_sessions s join public.portal_accounts a on a.id = s.account_id
  where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and s.expires_at > now() and not a.disabled
$$;

-- بيانات الطالب بجلسته الحالية (تُستدعى عند فتح التطبيق وعند السحب للتحديث)
create or replace function public.portal_me(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := public.portal_session_account(p_token);
begin
  if v_acc is null then
    return jsonb_build_object('ok', false, 'code', 'session', 'error', 'انتهت الجلسة. سجّل الدخول مجدداً.');
  end if;
  if not coalesce((select enabled from public.portal_settings where id = 1), true) then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'بوابة الطالب مغلقة مؤقتاً. حاول لاحقاً.');
  end if;
  -- تمديد الجلسة مرة في الساعة على الأكثر (لتقليل الكتابة)
  update public.portal_sessions set last_seen_at = now(), expires_at = now() + interval '60 days'
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and last_seen_at < now() - interval '1 hour';
  return jsonb_build_object('ok', true, 'data', public.portal_payload(v_acc));
end $$;

-- تغيير الرمز السري (اختياري للطالب): يُمسح الرمز الأولي المطبوع وتُلغى الجلسات الأخرى
create or replace function public.portal_change_code(p_token text, p_current text, p_new text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_acc uuid := public.portal_session_account(p_token);
  v_new text := public.portal_clean(p_new);
  a public.portal_accounts;
begin
  if v_acc is null then
    return jsonb_build_object('ok', false, 'code', 'session', 'error', 'انتهت الجلسة. سجّل الدخول مجدداً.');
  end if;
  select * into a from public.portal_accounts where id = v_acc;
  if (select count(*) from public.portal_attempts t where t.login_id = a.login_id and t.at > now() - interval '15 minutes') >= 5 then
    return jsonb_build_object('ok', false, 'code', 'locked', 'error', 'محاولات كثيرة غير صحيحة. انتظر 15 دقيقة ثم حاول مجدداً.');
  end if;
  if a.code_hash <> extensions.crypt(public.portal_clean(p_current), a.code_hash) then
    insert into public.portal_attempts (login_id) values (a.login_id);
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'الرمز الحالي غير صحيح.');
  end if;
  if length(v_new) < 6 or length(v_new) > 64 then
    return jsonb_build_object('ok', false, 'code', 'weak', 'error', 'الرمز الجديد يجب ألا يقل عن 6 خانات.');
  end if;
  if public.portal_weak_code(v_new, a.login_id) then
    return jsonb_build_object('ok', false, 'code', 'weak', 'error', 'هذا الرمز سهل التخمين. لا تختر رمزاً متسلسلاً أو مكرراً مثل 123456 أو 000000.');
  end if;
  update public.portal_accounts set code_hash = extensions.crypt(v_new, extensions.gen_salt('bf', 10)),
         initial_code = null, code_changed_at = now() where id = v_acc;
  delete from public.portal_sessions where account_id = v_acc
     and token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.portal_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.portal_sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

-- ---------------------------------------------------------------------
-- طلبات إعادة النظر في الدرجة (الاعتراض)
-- ---------------------------------------------------------------------

-- يقدّمه الطالب بجلسته في البوابة لمادة منشورة له (السعي أو النتيجة). تُعاد الأخطاء كبيانات
create or replace function public.portal_appeal_create(p_token text, p_student_id uuid, p_term smallint, p_kind text, p_subject text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_acc uuid := public.portal_session_account(p_token);
  v_subject text := left(trim(coalesce(p_subject, '')), 200);
  v_reason text := left(regexp_replace(trim(coalesce(p_reason, '')), '[[:space:]]+', ' ', 'g'), 1000);
  st public.students;
  sn public.portal_snapshots;
  a public.grade_appeals;
begin
  if v_acc is null then
    return jsonb_build_object('ok', false, 'code', 'session', 'error', 'انتهت الجلسة. سجّل الدخول مجدداً.');
  end if;
  if not coalesce((select enabled from public.portal_settings where id = 1), true) then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'بوابة الطالب مغلقة مؤقتاً. حاول لاحقاً.');
  end if;
  if not coalesce((select appeals_open from public.portal_settings where id = 1), false) then
    return jsonb_build_object('ok', false, 'code', 'closed', 'error', 'باب طلبات إعادة النظر مغلق حالياً. تابع إعلانات اللجنة الامتحانية.');
  end if;
  select * into st from public.students where id = p_student_id and portal_account_id = v_acc;
  if not found or coalesce(p_kind, '') not in ('coursework','results') or coalesce(p_term, -1) not in (0,1,2) then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'تعذر تقديم الطلب لهذا السجل.');
  end if;
  if p_kind = 'results' and st.result_withheld then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'نتيجتك محجوبة مؤقتاً؛ راجع اللجنة الامتحانية.');
  end if;
  select * into sn from public.portal_snapshots where student_id = st.id and term = p_term and kind = p_kind;
  if not found or not jsonb_path_exists(sn.data, '$.** ? (@.name == $n)', jsonb_build_object('n', v_subject)) then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'المادة غير موجودة في ما نُشر لك.');
  end if;
  -- لا طلب لإعادة النظر في سعي لم يُرصد بعد (لم تعتمده اللجنة أو لم يُدخل)
  if p_kind = 'coursework' and jsonb_path_exists(sn.data, '$.subjects[*] ? (@.name == $n && @.cw == null)', jsonb_build_object('n', v_subject)) then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'error', 'لم يُرصد سعي هذه المادة بعد؛ يمكنك طلب إعادة النظر بعد نشره.');
  end if;
  if char_length(v_reason) < 10 then
    return jsonb_build_object('ok', false, 'code', 'weak', 'error', 'اكتب سبب الطلب بوضوح (10 أحرف على الأقل).');
  end if;
  if exists (select 1 from public.grade_appeals g where g.student_id = st.id and g.term = p_term and g.kind = p_kind
               and g.subject_name = v_subject and g.status in ('pending','reviewing')) then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'error', 'لديك طلب قائم لهذه المادة؛ انتظر رد اللجنة الامتحانية.');
  end if;
  if (select count(*) from public.grade_appeals g join public.students s on s.id = g.student_id
      where s.portal_account_id = v_acc and g.created_at > now() - interval '24 hours') >= 10 then
    return jsonb_build_object('ok', false, 'code', 'locked', 'error', 'طلبات كثيرة خلال يوم واحد. حاول غداً.');
  end if;
  insert into public.grade_appeals (student_id, term, kind, subject_name, reason)
  values (st.id, p_term, p_kind, v_subject, v_reason) returning * into a;
  return jsonb_build_object('ok', true, 'appeal', public.portal_appeal_json(a));
end $$;

-- رد اللجنة الامتحانية: قيد المراجعة، أو مقبول، أو مرفوض مع رد يظهر للطالب
create or replace function public.appeal_respond(p_id uuid, p_status text, p_response text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.grade_appeals;
  st public.students;
  v_resp text := nullif(left(trim(coalesce(p_response, '')), 1000), '');
  v_final boolean := p_status in ('accepted','rejected');
begin
  if not public.can_view_all() then
    raise exception 'النظر في طلبات إعادة النظر من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501';
  end if;
  if coalesce(p_status, '') not in ('pending','reviewing','accepted','rejected') then
    raise exception 'حالة غير صالحة' using errcode = '22023';
  end if;
  if v_final and v_resp is null then
    raise exception 'اكتب رد اللجنة الذي سيظهر للطالب' using errcode = '22023';
  end if;
  select * into a from public.grade_appeals where id = p_id for update;
  if not found then raise exception 'الطلب غير موجود'; end if;
  select * into st from public.students where id = a.student_id;
  update public.grade_appeals set
    status = p_status,
    response = coalesce(v_resp, case when v_final then null else response end),
    updated_at = now(),
    handled_by = auth.uid(),
    handled_by_name = (select p.full_name from public.profiles p where p.id = auth.uid()),
    handled_at = case when v_final then now() else handled_at end
  where id = p_id;
  -- يصل الطالبَ أن الرد وصل، والقبول أو الرفض يقرؤه في التطبيق
  if p_status <> a.status and p_status <> 'pending' and st.portal_account_id is not null then
    perform public.push_message(st.portal_account_id, 'appeals-' || a.id,
      case when v_final then 'وصل رد اللجنة على طلب إعادة النظر' else 'طلب إعادة النظر قيد المراجعة' end,
      'مادة ' || a.subject_name || '، ' || case when a.kind = 'coursework' then 'سعي ' || public.portal_term_text(a.term)
        when a.term = 0 then 'النتيجة السنوية' else 'نتيجة ' || public.portal_term_text(a.term) end || '.');
  end if;
  perform public.write_audit('appeal.respond', 'appeal', a.id::text, st.department_id,
    'طلب إعادة النظر — ' || st.full_name || ' — ' || a.subject_name || ': ' ||
    case p_status when 'accepted' then 'مقبول' when 'rejected' then 'مرفوض' when 'reviewing' then 'قيد المراجعة' else 'جديد' end,
    jsonb_build_object('status', p_status, 'response', v_resp));
end $$;

-- فتح باب طلبات إعادة النظر أو إغلاقه، مع ملاحظة للطلبة (مثل آخر موعد)
create or replace function public.portal_set_appeals(p_open boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_view_all() then
    raise exception 'ليست لديك صلاحية لتنفيذ هذه العملية.' using errcode = '42501';
  end if;
  update public.portal_settings set appeals_open = coalesce(p_open, false),
         appeals_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), updated_at = now() where id = 1;
  perform public.write_audit('portal.appeals', 'portal', null, null,
    case when coalesce(p_open, false) then 'فتح باب طلبات إعادة النظر' else 'إغلاق باب طلبات إعادة النظر' end, null);
end $$;

-- ---------------------------------------------------------------------
-- 7) إدارة الحسابات
--    اسم المستخدم يُحوَّل داخلياً إلى بريد وهمي: username@exam.local
-- ---------------------------------------------------------------------

create or replace function public._create_user(
  p_username text, p_password text, p_full_name text, p_role text, p_department_id uuid, p_title text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := gen_random_uuid();
  v_username text := lower(trim(p_username));
  v_email text;
begin
  -- حماية إضافية: عند الاستدعاء عبر واجهة الـ API يجب أن يملك المستخدم صلاحية إنشاء هذا الدور
  -- (حتى لو مُنحت صلاحية التنفيذ خطأً، مثلاً بعد استعادة نسخة احتياطية)
  if (session_user = 'authenticator' or coalesce(current_setting('request.jwt.claims', true), '') <> '')
     and not public.can_manage_role(p_role, p_department_id) then
    raise exception 'ليست لديك صلاحية إنشاء هذا النوع من الحسابات' using errcode = '42501';
  end if;
  if v_username !~ '^[a-z0-9][a-z0-9._-]{2,31}$' then
    raise exception 'اسم المستخدم يجب أن يتكون من 3 إلى 32 حرفاً إنجليزياً أو رقماً (يسمح بـ . _ -)' using errcode = '22023';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'كلمة المرور يجب أن لا تقل عن 8 أحرف' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 then
    raise exception 'يرجى كتابة الاسم الكامل' using errcode = '22023';
  end if;
  if p_role not in ('admin','dean','assistant_dean','committee','head','teacher') then
    raise exception 'دور غير معروف' using errcode = '22023';
  end if;
  if p_role = 'head' and p_department_id is null then
    raise exception 'يجب تحديد القسم لحساب مقرر القسم' using errcode = '22023';
  end if;
  v_email := v_username || '@exam.local';
  if exists (select 1 from public.profiles where username = v_username)
     or exists (select 1 from auth.users where email = v_email) then
    raise exception 'اسم المستخدم "%" مستخدم مسبقاً', v_username using errcode = '23505';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', trim(p_full_name)), now(), now(),
    '', '', '', '', '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid, v_uid::text,
          jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
          'email', now(), now(), now());

  insert into public.profiles (id, username, full_name, title, role, department_id, created_by)
  values (v_uid, v_username, regexp_replace(trim(p_full_name), '\s+', ' ', 'g'), nullif(trim(coalesce(p_title, '')), ''),
          p_role, p_department_id, auth.uid());
  return v_uid;
end $$;

-- هل يحق للمستخدم الحالي إنشاء/إدارة حساب بهذا الدور؟
create or replace function public.can_manage_role(p_role text, p_department_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case public.my_role()
    when 'admin' then true
    when 'dean' then p_role <> 'admin'
    when 'assistant_dean' then p_role in ('committee','head','teacher')
    when 'head' then p_role = 'teacher' and p_department_id is not distinct from public.my_department()
    else false end
$$;

create or replace function public.can_manage_user(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user_id
                 and p.id <> auth.uid()
                 and public.can_manage_role(p.role, p.department_id))
$$;

create or replace function public.create_account(
  p_username text, p_password text, p_full_name text, p_role text,
  p_department_id uuid default null, p_title text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_dept uuid := p_department_id;
begin
  if public.my_role() = 'head' then v_dept := public.my_department(); end if;
  if not public.can_manage_role(p_role, v_dept) then
    raise exception 'ليست لديك صلاحية إنشاء هذا النوع من الحسابات' using errcode = '42501';
  end if;
  v_uid := public._create_user(p_username, p_password, p_full_name, p_role, v_dept, p_title);
  perform public.write_audit('user.create', 'profile', v_uid::text, v_dept,
    'إنشاء حساب: ' || trim(p_full_name) || ' (' || lower(trim(p_username)) || ')',
    jsonb_build_object('role', p_role));
  return v_uid;
end $$;

create or replace function public.update_account(
  p_user_id uuid, p_full_name text, p_title text, p_role text, p_department_id uuid, p_active boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.profiles;
  v_dept uuid := p_department_id;
begin
  select * into v_old from public.profiles where id = p_user_id;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if public.my_role() = 'head' then v_dept := public.my_department(); end if;
  if not public.can_manage_user(p_user_id) or not public.can_manage_role(p_role, v_dept) then
    raise exception 'ليست لديك صلاحية تعديل هذا الحساب' using errcode = '42501';
  end if;
  if p_role = 'head' and v_dept is null then
    raise exception 'يجب تحديد القسم لحساب مقرر القسم' using errcode = '22023';
  end if;
  if v_old.role = 'admin' and (p_role <> 'admin' or not p_active)
     and (select count(*) from public.profiles where role = 'admin' and active) <= 1 then
    raise exception 'لا يمكن إلغاء آخر حساب مدير نظام' using errcode = '42501';
  end if;
  update public.profiles set
    full_name = regexp_replace(trim(p_full_name), '\s+', ' ', 'g'),
    title = nullif(trim(coalesce(p_title, '')), ''),
    role = p_role, department_id = v_dept, active = p_active,
    extra_department_ids = case when p_role = 'teacher' then array_remove(extra_department_ids, v_dept) else '{}' end
  where id = p_user_id;
  update auth.users set banned_until = case when p_active then null else now() + interval '100 years' end,
                        updated_at = now()
  where id = p_user_id;
  perform public.write_audit('user.update', 'profile', p_user_id::text, coalesce(v_dept, v_old.department_id),
    'تعديل حساب: ' || v_old.full_name,
    jsonb_build_object('old', to_jsonb(v_old), 'new', jsonb_build_object('full_name', p_full_name, 'title', p_title,
      'role', p_role, 'department_id', v_dept, 'active', p_active)));
end $$;

-- الاستثناء الوزاري لسنة دراسية من أحكام المادة 8 (يدخل الدور الثاني من لم يجتز أكثر من النصف، أو من غاب بلا عذر)
create or replace function public.set_year_exceptions(p_year_id uuid, p_over_half boolean, p_absent boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare y public.academic_years;
begin
  if coalesce(public.my_role(), '') not in ('admin', 'dean') then
    raise exception 'الاستثناء الوزاري يفعّله مدير النظام أو العميد فقط' using errcode = '42501';
  end if;
  select * into y from public.academic_years where id = p_year_id for update;
  if not found then raise exception 'السنة الدراسية غير موجودة' using errcode = '22023'; end if;
  if y.label < '2026-2027' then raise exception 'تسري المادة 8 من السنة الدراسية 2026-2027' using errcode = '22023'; end if;
  if (y.allow_r2_over_half, y.allow_r2_absent) is not distinct from (p_over_half, p_absent) then return; end if;
  update public.academic_years set allow_r2_over_half = p_over_half, allow_r2_absent = p_absent where id = p_year_id;
  perform public.write_audit('settings.year', 'academic_year', p_year_id::text, null, 'أحكام الدور الأول — ' || y.label,
    jsonb_build_object('old', jsonb_build_object('allow_r2_over_half', y.allow_r2_over_half, 'allow_r2_absent', y.allow_r2_absent),
                       'new', jsonb_build_object('allow_r2_over_half', p_over_half, 'allow_r2_absent', p_absent)));
end $$;

-- 6.5 امتحان المواد المحمل بها ----------------------------------------------------------------

-- هل اجتاز الطالب المادة في سنتها بعد الدور الثاني؟ (null = لم تُحسم بعد)
create or replace function public.grade_final_passed(s public.subjects, g public.grades) returns boolean
language sql stable set search_path = '' as $$
  select case
    when g.subject_id is null or s.status <> 'approved' then null
    when g.final_override is not null then round(g.final_override) >= (select pass_mark from public.settings where id = 1)
    when g.special is null and public.grade_total(s, g) is null then null
    when g.special is null and public.grade_passed(s, g) then true
    when s.r2_status <> 'approved' then null
    when g.r2_special is not null then false
    else public.grade_r2_passed(s, g)
  end
$$;

-- درجات التحميل بصيغة سجل درجات، ومادتها بخصم الدور الثاني العام: فتُحسب بدوال الاحتساب نفسها
create or replace function public.carried_as_grade(c public.carried_grades) returns public.grades
language sql immutable set search_path = '' as $$ select jsonb_populate_record(null::public.grades, to_jsonb(c)) $$;
create or replace function public.carried_subject(s public.subjects) returns public.subjects
language sql immutable set search_path = '' as $$ select jsonb_populate_record(s, '{"r2_deduction": null}'::jsonb) $$;

create or replace function public.carried_block_reason(p_subject_id uuid, p_approve boolean default false) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s public.subjects;
begin
  select * into s from public.subjects where id = p_subject_id;
  if not found then return 'المادة غير موجودة'; end if;
  if public.can_view_all() then return null; end if;
  if public.my_role() is distinct from 'head' or public.my_department() is distinct from s.department_id then
    return 'ليست لديك صلاحية على درجات مواد التحميل لهذا القسم';
  end if;
  if p_approve then return 'اعتماد درجات مواد التحميل وإلغاؤه من صلاحية اللجنة الامتحانية'; end if;
  if not coalesce((select entry_open from public.settings where id = 1), true) then return 'إدخال الدرجات مغلق حالياً من قبل الإدارة'; end if;
  if not coalesce((select entry_open from public.departments where id = s.department_id), true) then return 'إدخال الدرجات مغلق لهذا القسم'; end if;
  return null;
end $$;

-- حفظ درجة تحميل (الحقول غير المرسلة تبقى كما هي)، واعتمادها إن طُلب: الدور الأول أولاً، ثم الثاني لمن لم يجتز
create or replace function public.save_carried_grade(
  p_subject_id uuid, p_student_id uuid, p_exam_year_id uuid, p_values jsonb, p_approve boolean default false
) returns public.carried_grades
language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  st public.students;
  g public.grades;
  old public.carried_grades;
  c public.carried_grades;
  cg public.grades;
  v_reason text := public.carried_block_reason(p_subject_id, p_approve);
  v_exam_year text;
  v_subject_year text;
  v_max numeric;
  v_name text;
  v_r1_done boolean;
  v_r1_passed boolean;
  v_has_r2 boolean;
  v_failed int;
  v_settled boolean;
  v_terms int;
  v_me text := (select full_name from public.profiles where id = auth.uid());
  v_fields constant text[] := array['cw_theory','cw_practical','final_practical','final_theory','special','r2_final_practical','r2_final_theory','r2_special','note'];
begin
  if v_reason is not null then raise exception '%', v_reason using errcode = '42501'; end if;
  select * into s from public.subjects where id = p_subject_id;
  select * into st from public.students where id = p_student_id;
  if st.id is null or (st.year_id, st.department_id, st.stage, st.shift) is distinct from (s.year_id, s.department_id, s.stage, s.shift) then
    raise exception 'الطالب لا ينتمي إلى صف هذه المادة' using errcode = '22023';
  end if;
  if s.stage > 3 then raise exception 'لا تحميل في المرحلة الرابعة' using errcode = '22023'; end if;
  select label into v_exam_year from public.academic_years where id = p_exam_year_id;
  select label into v_subject_year from public.academic_years where id = s.year_id;
  if v_exam_year is null or v_exam_year <= v_subject_year then
    raise exception 'امتحان المادة المحمل بها يكون في سنة دراسية لاحقة لسنة التحميل (%)', v_subject_year using errcode = '22023';
  end if;
  select * into g from public.grades where subject_id = s.id and student_id = st.id;
  if public.grade_final_passed(s, g) is distinct from false then
    raise exception 'الطالب مجتاز لمادة «%» أو لم تُعتمد نتيجتها بعد الدور الثاني، فلا امتحان تحميل له فيها', s.name using errcode = '22023';
  end if;
  -- «ناجح بالتحميل» في نتيجة سنته: مواد الفصلين كلها محسومة ومعتمدة، وغير المجتاز منها ضمن حد التحميل (والراسب يعيد سنته)
  select count(*) filter (where x.p is false), coalesce(bool_and(x.p is not null), false), count(distinct x.term) into v_failed, v_settled, v_terms
  from (select s2.term, public.grade_final_passed(s2, g2) as p
        from public.subjects s2 left join public.grades g2 on g2.subject_id = s2.id and g2.student_id = st.id
        where s2.year_id = s.year_id and s2.department_id = s.department_id and s2.stage = s.stage and s2.shift = s.shift) x;
  if st.status <> 'active' or not v_settled or v_terms < 2 or public.round1_barred(st.id) is not null
     or v_failed > coalesce((select max_failed_subjects from public.settings where id = 1), 2) then
    raise exception '% ليس «ناجحاً بالتحميل» في نتيجة سنته المعتمدة، فلا امتحان تحميل له', st.full_name using errcode = '22023';
  end if;
  s := public.carried_subject(s);

  -- إدخالان للامتحان نفسه في اللحظة نفسها يتتابعان، فلا يمحو أحدهما ما كتبه الآخر
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(s.id::text || st.id::text || p_exam_year_id::text, 0));
  select * into old from public.carried_grades
   where subject_id = s.id and student_id = st.id and exam_year_id = p_exam_year_id for update;
  if old.approved_round = 2 then
    raise exception 'درجة % معتمدة. ألغِ الاعتماد قبل تعديلها', st.full_name using errcode = '42501';
  end if;
  c := jsonb_populate_record(old, coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(p_values, '{}')) e where e.key = any (v_fields)), '{}'));
  c.subject_id := s.id; c.student_id := st.id; c.exam_year_id := p_exam_year_id;
  c.note := nullif(trim(coalesce(c.note, '')), '');
  c.approved_round := coalesce(old.approved_round, 0);

  -- كل درجة عدد صحيح، والمكونات غير المستخدمة في المادة تُهمل، والحالة الخاصة بلا درجة امتحان
  c.cw_theory := case when s.coursework_max - s.cw_practical_max > 0 then round(c.cw_theory) end;
  c.cw_practical := case when s.cw_practical_max > 0 then round(c.cw_practical) end;
  c.final_practical := case when s.practical_max > 0 and c.special is null then round(c.final_practical) end;
  c.final_theory := case when s.final_max > 0 and c.special is null then round(c.final_theory) end;
  c.r2_final_practical := case when s.practical_max > 0 and c.r2_special is null then round(c.r2_final_practical) end;
  c.r2_final_theory := case when s.final_max > 0 and c.r2_special is null then round(c.r2_final_theory) end;
  select x.label, x.max into v_name, v_max from (values
      ('السعي (النظري)', c.cw_theory, s.coursework_max - s.cw_practical_max), ('السعي (العملي)', c.cw_practical, s.cw_practical_max),
      ('العملي النهائي', c.final_practical, s.practical_max), ('الامتحان النهائي', c.final_theory, s.final_max),
      ('العملي النهائي (الدور الثاني)', c.r2_final_practical, s.practical_max), ('الامتحان النهائي (الدور الثاني)', c.r2_final_theory, s.final_max)
    ) as x(label, v, max) where x.v < 0 or x.v > x.max limit 1;
  if found then raise exception 'درجة % يجب أن تكون بين 0 و %', v_name, trim_scale(v_max) using errcode = '22023'; end if;

  if c.approved_round = 1 and (c.cw_theory, c.cw_practical, c.final_practical, c.final_theory, c.special)
                              is distinct from (old.cw_theory, old.cw_practical, old.final_practical, old.final_theory, old.special) then
    raise exception 'درجات الدور الأول معتمدة. ألغِ الاعتماد قبل تعديلها' using errcode = '42501';
  end if;
  cg := public.carried_as_grade(c);
  v_r1_done := (c.special is not null or public.grade_total(s, cg) is not null)
               and not (s.coursework_max - s.cw_practical_max > 0 and c.cw_theory is null and c.special is null);
  v_r1_passed := c.special is null and coalesce(public.grade_passed(s, cg), false);
  v_has_r2 := (c.r2_final_practical, c.r2_final_theory, c.r2_special) is distinct from (null::numeric, null::numeric, null::text);
  if v_has_r2 and c.approved_round = 0 then
    raise exception 'اعتمد درجة الدور الأول قبل إدخال درجة الدور الثاني' using errcode = '22023';
  end if;
  if v_has_r2 and v_r1_passed then
    raise exception 'الطالب مجتاز في الدور الأول ولا يحتاج إلى دور ثانٍ' using errcode = '22023';
  end if;

  if p_approve then
    if c.approved_round = 0 then
      if not v_r1_done then raise exception 'أكمل درجات % قبل اعتمادها', st.full_name using errcode = '22023'; end if;
      c.approved_round := 1;
    elsif v_r1_passed then
      raise exception 'درجة % معتمدة مسبقاً', st.full_name using errcode = '22023';
    else
      if not v_has_r2 or (c.r2_special is null and public.grade_r2_total(s, cg) is null) then
        raise exception 'أكمل درجات الدور الثاني لـ % قبل اعتمادها', st.full_name using errcode = '22023';
      end if;
      c.approved_round := 2;
    end if;
    c.approved_at := now();
    c.approved_by_name := v_me;
  elsif c.approved_round = 0 and (c.cw_theory, c.cw_practical, c.final_practical, c.final_theory, c.special, c.note)
                                 is not distinct from (null::numeric, null::numeric, null::numeric, null::numeric, null::text, null::text) then
    raise exception 'أدخل درجة أو حالة واحدة على الأقل' using errcode = '22023';
  end if;
  c.updated_at := now();
  c.updated_by_name := v_me;

  insert into public.carried_grades values (c.*)
  on conflict (subject_id, student_id, exam_year_id) do update set
    cw_theory = excluded.cw_theory, cw_practical = excluded.cw_practical, final_practical = excluded.final_practical, final_theory = excluded.final_theory,
    special = excluded.special, r2_final_practical = excluded.r2_final_practical, r2_final_theory = excluded.r2_final_theory, r2_special = excluded.r2_special,
    note = excluded.note, approved_round = excluded.approved_round, updated_at = excluded.updated_at, updated_by_name = excluded.updated_by_name,
    approved_at = excluded.approved_at, approved_by_name = excluded.approved_by_name;
  perform public.write_audit(case when p_approve then 'carried.approve' else 'carried.save' end, 'carried', s.id::text, s.department_id,
    s.name || ' — ' || st.full_name || case when p_approve then ' — اعتماد ' || case c.approved_round when 1 then 'الدور الأول' else 'الدور الثاني' end else '' end,
    jsonb_build_object('subject_id', s.id, 'student_id', st.id, 'exam_year', v_exam_year,
      'old', case when old.subject_id is not null then to_jsonb(old) - 'subject_id' - 'student_id' - 'exam_year_id' - 'updated_at' - 'updated_by_name' - 'approved_at' - 'approved_by_name' end,
      'new', to_jsonb(c) - 'subject_id' - 'student_id' - 'exam_year_id' - 'updated_at' - 'updated_by_name' - 'approved_at' - 'approved_by_name'));
  return c;
end $$;

-- اعتماد مجموعة دفعة واحدة: [{"subject_id": …, "student_id": …, "exam_year_id": …}]. يفشل كله إن كان أحدها ناقصاً
create or replace function public.approve_carried_grades(p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  for r in select distinct * from jsonb_to_recordset(p_items) as x(subject_id uuid, student_id uuid, exam_year_id uuid) order by 1, 2, 3 loop
    perform public.save_carried_grade(r.subject_id, r.student_id, r.exam_year_id, '{}', true);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- إلغاء آخر اعتماد (الثاني ثم الأول) مع ذكر السبب. إلغاء اعتماد الدور الأول يمحو درجات دورٍ ثانٍ لم تُعتمد
create or replace function public.reopen_carried_grade(p_subject_id uuid, p_student_id uuid, p_exam_year_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.carried_grades;
  v_block text := public.carried_block_reason(p_subject_id, true);
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_block is not null then raise exception '%', v_block using errcode = '42501'; end if;
  if v_reason is null then raise exception 'اكتب سبب إلغاء الاعتماد' using errcode = '22023'; end if;
  select * into c from public.carried_grades where subject_id = p_subject_id and student_id = p_student_id and exam_year_id = p_exam_year_id for update;
  if coalesce(c.approved_round, 0) = 0 then raise exception 'لا يوجد اعتماد لإلغائه' using errcode = '22023'; end if;
  update public.carried_grades set
    approved_round = c.approved_round - 1,
    r2_final_practical = case when c.approved_round = 2 then c.r2_final_practical end,
    r2_final_theory = case when c.approved_round = 2 then c.r2_final_theory end,
    r2_special = case when c.approved_round = 2 then c.r2_special end,
    updated_at = now(), updated_by_name = (select full_name from public.profiles where id = auth.uid())
  where subject_id = p_subject_id and student_id = p_student_id and exam_year_id = p_exam_year_id;
  perform public.write_audit('carried.reopen', 'carried', p_subject_id::text, (select department_id from public.subjects where id = p_subject_id),
    (select s.name from public.subjects s where s.id = p_subject_id) || ' — ' || (select st.full_name from public.students st where st.id = p_student_id),
    jsonb_build_object('student_id', p_student_id, 'reason', v_reason, 'old', jsonb_build_object('approved_round', c.approved_round), 'new', jsonb_build_object('approved_round', c.approved_round - 1)));
end $$;

-- حذف إدخال لم يُعتمد
create or replace function public.delete_carried_grade(p_subject_id uuid, p_student_id uuid, p_exam_year_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.carried_grades;
  v_block text := public.carried_block_reason(p_subject_id);
begin
  if v_block is not null then raise exception '%', v_block using errcode = '42501'; end if;
  select * into c from public.carried_grades where subject_id = p_subject_id and student_id = p_student_id and exam_year_id = p_exam_year_id for update;
  if not found then return; end if;
  if c.approved_round > 0 then raise exception 'لا تُحذف درجة معتمدة. ألغِ الاعتماد أولاً' using errcode = '42501'; end if;
  delete from public.carried_grades where subject_id = p_subject_id and student_id = p_student_id and exam_year_id = p_exam_year_id;
  perform public.write_audit('carried.delete', 'carried', p_subject_id::text, (select department_id from public.subjects where id = p_subject_id),
    (select s.name from public.subjects s where s.id = p_subject_id) || ' — ' || (select st.full_name from public.students st where st.id = p_student_id),
    jsonb_build_object('student_id', p_student_id, 'old', to_jsonb(c) - 'subject_id' - 'student_id' - 'exam_year_id'));
end $$;

-- 6.6 درجات القرار ----------------------------------------------------------------------------

-- المتاح للطالب من حد القرار: الحد مع ما يُجمع معه من قرارات سابقة، ناقصاً ما سُجل للطالب منها (مقترحاً أو معتمداً).
-- ولا يتجاوز حد قرار لاحق يُجمع مع هذا القرار. مطابق للدالة leftFor في src/lib/decisions.ts
create or replace function public.decision_left(d public.mark_decisions, p_student_id uuid) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare
  h public.mark_decisions := d; -- هذا القرار، ثم كل قرار لاحق يُجمع معه
  x public.mark_decisions;
  v_cap numeric;
  v_used numeric;
  v_left numeric;
begin
  loop
    x := h; v_cap := 0; v_used := 0;
    loop
      v_cap := v_cap + x.marks;
      v_used := v_used + coalesce((select sum(g.marks) from public.decision_grants g where g.student_id = p_student_id and g.decision_id = x.id), 0);
      exit when x.adds_to is null;
      select * into x from public.mark_decisions where id = x.adds_to;
    end loop;
    if d.basis = 'subject' then return v_cap; end if;
    v_left := least(v_left, v_cap - v_used);
    select * into h from public.mark_decisions where adds_to = h.id;
    exit when not found;
  end loop;
  return v_left;
end $$;

-- سبب رفض درجات قرار لطالب في مادة (null = مقبولة). مطابق للدالة grantError في src/lib/decisions.ts.
-- p_own: درجات هذه المادة إن كانت محسوبة أصلاً ضمن المستخدم (عند الاعتماد)
create or replace function public.decision_grant_error(
  d public.mark_decisions, s public.subjects, st public.students, g public.grades, p_marks numeric, p_before numeric, p_own numeric default 0
) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_pass numeric := (select pass_mark from public.settings where id = 1);
  v_who text := coalesce(st.full_name, '') || ' — ' || coalesce(s.name, '') || ': ';
  v_ministerial boolean := s.ministerial or s.final_min is not null;
  v_special text := case d.round when 1 then g.special else g.r2_special end;
  v_exam numeric;
  v_before numeric;
  v_left numeric;
begin
  if st.id is null or s.id is null or s.year_id <> d.year_id
     or (st.year_id, st.department_id, st.stage, st.shift) is distinct from (s.year_id, s.department_id, s.stage, s.shift) then
    return v_who || 'الطالب لا ينتمي إلى صف هذه المادة';
  end if;
  if st.status <> 'active' then return st.full_name || ': طالب غير مستمر'; end if;
  if d.stages is not null and not (s.stage = any (d.stages)) then return v_who || 'المرحلة غير مشمولة بالقرار'; end if;
  if (d.scope = 'ministerial' and not v_ministerial) or (d.scope = 'regular' and v_ministerial) then return v_who || 'خارج المواد المشمولة'; end if;
  if s.status <> 'approved' then return v_who || 'القائمة غير معتمدة'; end if;
  -- لا دور ثانياً للراسب في الدور الأول (القسم 3-ب)
  if d.round = 2 and public.round1_barred(st.id) is not null then return v_who || 'راسب في الدور الأول ولا دور ثانياً له'; end if;
  if g.final_override is not null then return v_who || 'درجة مثبتة'; end if;
  if d.round = 1 then
    if v_special is null then v_before := public.grade_total(s, g); end if;
    v_exam := coalesce(g.final_practical, 0) + coalesce(g.final_theory, 0);
  else
    if g.special is null and public.grade_total(s, g) is null then return v_who || 'درجة غير مُدخلة'; end if;
    if g.special is null and public.grade_passed(s, g) then return v_who || 'مجتازة'; end if;
    if s.r2_status <> 'approved' then return v_who || 'لم تُعتمد درجة الدور الثاني'; end if;
    if v_special is null then v_before := public.grade_r2_total(s, g); end if;
    v_exam := coalesce(g.r2_final_practical, 0) + coalesce(g.r2_final_theory, 0);
  end if;
  if v_special is not null then
    return v_who || case v_special when 'absent' then 'غائب' when 'banned' then 'محروم' else 'مؤجل' end;
  end if;
  if v_before is null then return v_who || case d.round when 1 then 'درجة غير مُدخلة' else 'لم تُعتمد درجة الدور الثاني' end; end if;
  if coalesce(case d.round when 1 then g.decision else g.r2_decision end, 0) <> 0 then return v_who || 'لها درجة قرار'; end if;
  if (case d.round when 1 then public.grade_passed(s, g) else public.grade_r2_passed(s, g) end) then return v_who || 'مجتازة'; end if;
  -- الامتحان التقويمي أولاً: القرار يُضاف إلى المجموع ولا يرفع درجة الامتحان
  if s.final_min is not null and v_exam < s.final_min then
    return v_who || format('الامتحان التقويمي %s أقل من %s', trim_scale(v_exam), trim_scale(s.final_min));
  end if;
  if d.round = 1 and (g.r2_final_practical, g.r2_final_theory, g.r2_special) is distinct from (null::numeric, null::numeric, null::text) then
    return v_who || 'أدى فيها الدور الثاني';
  end if;
  if v_before is distinct from p_before then
    return v_who || format('تغيّرت الدرجة من %s إلى %s بعد إعداد القائمة', trim_scale(p_before), trim_scale(v_before));
  end if;
  if v_pass - v_before is distinct from p_marks then
    return v_who || format('تُكمَّل الدرجة إلى %s بالضبط (%s)', trim_scale(v_pass), trim_scale(v_pass - v_before));
  end if;
  v_left := public.decision_left(d, st.id) + case when d.basis = 'student' then p_own else 0 end;
  if p_marks > v_left then return v_who || format('تحتاج %s والمتاح %s', trim_scale(p_marks), trim_scale(greatest(v_left, 0))); end if;
  return null;
end $$;

-- عنوان القرار كما يُذكر في سجل العمليات وسبب التعديل
create or replace function public.decision_title(d public.mark_decisions) returns text
language sql stable set search_path = '' as $$
  select 'قرار ' || d.marks || case when d.marks between 3 and 10 then ' درجات' else ' درجة' end
         || case d.round when 1 then ' (الدور الأول)' else ' (الدور الثاني)' end
         || coalesce(' — الكتاب ' || d.letter_no, '') || coalesce(' في ' || to_char(d.letter_date, 'YYYY/MM/DD'), '')
$$;

-- سطر واحد في سجل العمليات لكل قسم شملته العملية
create or replace function public.decision_audit(p_action text, d public.mark_decisions, p_items jsonb, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in
    select s.department_id, count(distinct x.student_id) as students, count(*) as subjects, sum(x.marks) as marks,
           jsonb_agg(jsonb_build_object('student', st.full_name, 'subject', s.name, 'before', x.before, 'marks', x.marks, 'after', x.before + x.marks) order by st.full_name, s.name) as items
    from jsonb_to_recordset(p_items) as x(subject_id uuid, student_id uuid, marks numeric, before numeric)
    join public.subjects s on s.id = x.subject_id join public.students st on st.id = x.student_id
    group by s.department_id
  loop
    perform public.write_audit(p_action, 'decision', d.id::text, r.department_id, public.decision_title(d),
      jsonb_strip_nulls(jsonb_build_object('students', r.students, 'subjects', r.subjects, 'marks', r.marks, 'reason', p_reason, 'items', r.items)));
  end loop;
end $$;

-- إنشاء قرار أو تعديله. شروطه تُقفل متى سُجلت به درجات، أما الكتاب والملاحظات فتُعدَّل في أي وقت
create or replace function public.save_decision(p_id uuid, p_year_id uuid, p_values jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  old public.mark_decisions;
  d public.mark_decisions;
  prev public.mark_decisions;
  v_me text := (select full_name from public.profiles where id = auth.uid());
  v_fields constant text[] := array['marks','basis','round','scope','stages','only_change','adds_to','authority','letter_no','letter_date','council_ref','notes'];
  v_rules constant text[] := array['marks','basis','round','scope','stages','only_change','adds_to'];
begin
  if not public.can_view_all() then raise exception 'إعداد درجات القرار من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501'; end if;
  if p_id is not null then
    select * into old from public.mark_decisions where id = p_id for update;
    if not found then raise exception 'القرار غير موجود' using errcode = '22023'; end if;
  end if;
  d := jsonb_populate_record(old, coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(p_values, '{}')) e where e.key = any (v_fields)), '{}'));
  d.id := coalesce(old.id, gen_random_uuid());
  d.year_id := coalesce(old.year_id, p_year_id);
  d.basis := coalesce(d.basis, 'student');
  d.scope := coalesce(d.scope, 'all');
  d.only_change := coalesce(d.only_change, false);
  d.stages := case when cardinality(d.stages) > 0 then (select array_agg(distinct x order by x) from unnest(d.stages) x) end;
  d.authority := nullif(trim(coalesce(d.authority, '')), '');
  d.letter_no := nullif(trim(coalesce(d.letter_no, '')), '');
  d.council_ref := nullif(trim(coalesce(d.council_ref, '')), '');
  d.notes := nullif(trim(coalesce(d.notes, '')), '');
  if not exists (select 1 from public.academic_years y where y.id = d.year_id) then raise exception 'السنة الدراسية غير موجودة' using errcode = '22023'; end if;
  if d.marks is null or d.marks not between 1 and 50 then raise exception 'درجات القرار عدد صحيح بين 1 و50' using errcode = '22023'; end if;
  if d.round is null or d.round not in (1, 2) then raise exception 'حدد الدور الذي يشمله القرار' using errcode = '22023'; end if;
  if d.adds_to is not null then
    select * into prev from public.mark_decisions where id = d.adds_to;
    if prev.id is null or (prev.year_id, prev.round, prev.basis) is distinct from (d.year_id, d.round, d.basis) then
      raise exception 'يُجمع القرار مع قرار سابق في السنة والدور نفسيهما وبطريقة الاحتساب نفسها' using errcode = '22023';
    end if;
    if exists (select 1 from public.mark_decisions x where x.adds_to = d.adds_to and x.id <> d.id) then
      raise exception 'القرار السابق مجموع مع قرار آخر' using errcode = '22023';
    end if;
    -- لا يعود القرار إلى نفسه
    if exists (with recursive c as (select prev.id as id, prev.adds_to as up union select m.id, m.adds_to from public.mark_decisions m join c on m.id = c.up) select 1 from c where c.id = d.id) then
      raise exception 'لا يُجمع القرار مع نفسه' using errcode = '22023';
    end if;
  end if;
  if old.id is not null then
    if (old.round, old.basis) is distinct from (d.round, d.basis) and exists (select 1 from public.mark_decisions x where x.adds_to = d.id) then
      raise exception 'قرار آخر يُجمع مع هذا القرار، فلا يتغير دوره أو طريقة احتسابه' using errcode = '22023';
    end if;
    if (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(old)) e where e.key = any (v_rules))
       is distinct from (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(d)) e where e.key = any (v_rules))
       and exists (select 1 from public.decision_grants g join public.mark_decisions m on m.id = g.decision_id where m.id = d.id or m.adds_to = d.id) then
      raise exception 'سُجلت درجات بهذا القرار فلا تتغير شروطه. أزلها أولاً (الكتاب والملاحظات تُعدَّل في أي وقت)' using errcode = '22023';
    end if;
    if (d.letter_no is null or d.letter_date is null) and exists (select 1 from public.decision_grants g where g.decision_id = d.id and g.approved_at is not null) then
      raise exception 'للقرار درجات معتمدة، فلا يُحذف عدد الكتاب أو تاريخه' using errcode = '22023';
    end if;
  end if;
  d.created_at := coalesce(old.created_at, now());
  d.created_by_name := case when old.id is null then v_me else old.created_by_name end;
  d.updated_at := now();
  d.updated_by_name := v_me;
  insert into public.mark_decisions values (d.*)
  on conflict (id) do update set
    marks = excluded.marks, basis = excluded.basis, round = excluded.round, scope = excluded.scope, stages = excluded.stages, only_change = excluded.only_change,
    adds_to = excluded.adds_to, authority = excluded.authority, letter_no = excluded.letter_no, letter_date = excluded.letter_date,
    council_ref = excluded.council_ref, notes = excluded.notes, updated_at = excluded.updated_at, updated_by_name = excluded.updated_by_name;
  perform public.write_audit('decision.save', 'decision', d.id::text, null, public.decision_title(d),
    jsonb_build_object('old', case when old.id is not null then (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(old)) e where e.key = any (v_fields)) end,
                       'new', (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(d)) e where e.key = any (v_fields))));
  return d.id;
end $$;

create or replace function public.delete_decision(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.mark_decisions;
begin
  if not public.can_view_all() then raise exception 'إعداد درجات القرار من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501'; end if;
  select * into d from public.mark_decisions where id = p_id for update;
  if not found then return; end if;
  if exists (select 1 from public.decision_grants g where g.decision_id = d.id and g.approved_at is not null) then
    raise exception 'لا يُحذف قرار له درجات معتمدة. ألغِها أولاً' using errcode = '42501';
  end if;
  if exists (select 1 from public.mark_decisions x where x.adds_to = d.id) then
    raise exception 'قرار آخر يُجمع مع هذا القرار. عدّله أولاً' using errcode = '22023';
  end if;
  delete from public.mark_decisions where id = d.id;
  perform public.write_audit('decision.delete', 'decision', d.id::text, null, public.decision_title(d), jsonb_build_object('old', to_jsonb(d)));
end $$;

-- إعداد القائمة: [{"subject_id": …, "student_id": …, "marks": 2, "before": 48}]. مقترحة لا أثر لها في الدرجات. كلها أو لا شيء
create or replace function public.propose_decision_grants(p_decision_id uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  d public.mark_decisions; s public.subjects; st public.students; g public.grades; r record;
  v_me text := (select full_name from public.profiles where id = auth.uid());
  v_err text;
  v_n int := 0;
begin
  if not public.can_view_all() then raise exception 'إعداد درجات القرار من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501'; end if;
  -- قفل القرارات يمنع قائمتين في اللحظة نفسها من تجاوز الحد معاً
  perform 1 from public.mark_decisions m where m.year_id = (select x.year_id from public.mark_decisions x where x.id = p_decision_id) order by m.id for update;
  select * into d from public.mark_decisions where id = p_decision_id;
  if not found then raise exception 'القرار غير موجود' using errcode = '22023'; end if;
  -- مادة مقترحة من قبل بهذا القرار: يحل الجديد محلها
  delete from public.decision_grants x using jsonb_to_recordset(p_items) as i(subject_id uuid, student_id uuid)
   where x.decision_id = d.id and x.round = d.round and x.approved_at is null and x.subject_id = i.subject_id and x.student_id = i.student_id;
  for r in select distinct * from jsonb_to_recordset(p_items) as x(subject_id uuid, student_id uuid, marks numeric, before numeric) order by 2, 1 loop
    select * into s from public.subjects where id = r.subject_id;
    select * into st from public.students where id = r.student_id;
    select * into g from public.grades where subject_id = r.subject_id and student_id = r.student_id;
    if exists (select 1 from public.decision_grants x where x.subject_id = r.subject_id and x.student_id = r.student_id and x.round = d.round) then
      raise exception '% — %: لها درجة قرار مسجلة', st.full_name, s.name using errcode = '22023';
    end if;
    v_err := public.decision_grant_error(d, s, st, g, r.marks, r.before);
    if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
    insert into public.decision_grants (decision_id, subject_id, student_id, round, marks, before, after, created_by_name)
    values (d.id, s.id, st.id, d.round, r.marks, r.before, r.before + r.marks, v_me);
    v_n := v_n + 1;
  end loop;
  perform public.decision_audit('decision.propose', d, p_items);
  return v_n;
end $$;

-- إزالة مواد من القائمة قبل اعتمادها
create or replace function public.remove_decision_grants(p_decision_id uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare d public.mark_decisions; v_gone jsonb;
begin
  if not public.can_view_all() then raise exception 'إعداد درجات القرار من صلاحية اللجنة الامتحانية والإدارة' using errcode = '42501'; end if;
  select * into d from public.mark_decisions where id = p_decision_id for update;
  if not found then raise exception 'القرار غير موجود' using errcode = '22023'; end if;
  with gone as (
    delete from public.decision_grants x using jsonb_to_recordset(p_items) as i(subject_id uuid, student_id uuid)
    where x.decision_id = d.id and x.approved_at is null and x.subject_id = i.subject_id and x.student_id = i.student_id
    returning x.subject_id, x.student_id, x.marks, x.before)
  select jsonb_agg(to_jsonb(gone)) into v_gone from gone;
  if v_gone is null then return 0; end if;
  perform public.decision_audit('decision.remove', d, v_gone);
  return jsonb_array_length(v_gone);
end $$;

-- الاعتماد بعد المصادقة: يُعاد فحص كل مادة، ثم تُضاف درجات القرار إلى درجتها فتصبح 50. كلها أو لا شيء
create or replace function public.approve_decision_grants(p_decision_id uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  d public.mark_decisions; s public.subjects; st public.students; g public.grades; x public.decision_grants; r record;
  v_me text := (select full_name from public.profiles where id = auth.uid());
  v_err text;
  v_done jsonb := '[]';
begin
  if not public.is_super() then raise exception 'اعتماد درجات القرار من صلاحية مدير النظام والعميد ومعاونه' using errcode = '42501'; end if;
  perform 1 from public.mark_decisions m where m.year_id = (select y.year_id from public.mark_decisions y where y.id = p_decision_id) order by m.id for update;
  select * into d from public.mark_decisions where id = p_decision_id;
  if not found then raise exception 'القرار غير موجود' using errcode = '22023'; end if;
  if d.letter_no is null or d.letter_date is null then raise exception 'أدخل عدد الكتاب وتاريخه قبل الاعتماد' using errcode = '22023'; end if;
  perform set_config('app.decision_rpc', 'on', true), set_config('app.change_reason', public.decision_title(d), true);
  for r in select distinct * from jsonb_to_recordset(p_items) as i(subject_id uuid, student_id uuid) order by 2, 1 loop
    select * into s from public.subjects where id = r.subject_id;
    select * into st from public.students where id = r.student_id;
    select * into x from public.decision_grants where decision_id = d.id and subject_id = r.subject_id and student_id = r.student_id and approved_at is null for update;
    if not found then raise exception '% — %: ليست في قائمة المصادقة', st.full_name, s.name using errcode = '22023'; end if;
    select * into g from public.grades where subject_id = r.subject_id and student_id = r.student_id for update;
    v_err := public.decision_grant_error(d, s, st, g, x.marks, x.before, x.marks);
    if v_err is not null then raise exception '%', v_err using errcode = '22023'; end if;
    update public.grades set decision = case when d.round = 1 then x.marks else decision end, r2_decision = case when d.round = 2 then x.marks else r2_decision end
     where subject_id = s.id and student_id = st.id returning * into g;
    if not coalesce(case d.round when 1 then public.grade_passed(s, g) and public.grade_total(s, g) = x.after else public.grade_r2_passed(s, g) and public.grade_r2_total(s, g) = x.after end, false) then
      raise exception '% — %: لم تبلغ الدرجة % بعد القرار', st.full_name, s.name, x.after using errcode = '22023';
    end if;
    update public.decision_grants set approved_at = now(), approved_by_name = v_me where subject_id = s.id and student_id = st.id and round = d.round;
    v_done := v_done || jsonb_build_object('subject_id', s.id, 'student_id', st.id, 'marks', x.marks, 'before', x.before);
  end loop;
  perform set_config('app.decision_rpc', '', true), set_config('app.change_reason', '', true);
  perform public.decision_audit('decision.approve', d, v_done);
  return jsonb_array_length(v_done);
end $$;

-- إلغاء درجات معتمدة مع ذكر السبب: تعود الدرجة كما كانت قبل القرار، ويعود الطالب إلى المرشحين
create or replace function public.revoke_decision_grants(p_decision_id uuid, p_items jsonb, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  d public.mark_decisions; x public.decision_grants; r record;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_done jsonb := '[]';
begin
  if not public.is_super() then raise exception 'إلغاء درجات القرار من صلاحية مدير النظام والعميد ومعاونه' using errcode = '42501'; end if;
  if v_reason is null then raise exception 'اكتب سبب الإلغاء' using errcode = '22023'; end if;
  select * into d from public.mark_decisions where id = p_decision_id for update;
  if not found then raise exception 'القرار غير موجود' using errcode = '22023'; end if;
  perform set_config('app.decision_rpc', 'on', true), set_config('app.change_reason', 'إلغاء ' || public.decision_title(d) || ': ' || v_reason, true);
  for r in select distinct * from jsonb_to_recordset(p_items) as i(subject_id uuid, student_id uuid) order by 2, 1 loop
    delete from public.decision_grants y where y.decision_id = d.id and y.subject_id = r.subject_id and y.student_id = r.student_id and y.approved_at is not null returning * into x;
    if not found then continue; end if;
    update public.grades set decision = case when x.round = 1 then null else decision end, r2_decision = case when x.round = 2 then null else r2_decision end
     where subject_id = x.subject_id and student_id = x.student_id;
    v_done := v_done || jsonb_build_object('subject_id', x.subject_id, 'student_id', x.student_id, 'marks', x.marks, 'before', x.before);
  end loop;
  perform set_config('app.decision_rpc', '', true), set_config('app.change_reason', '', true);
  if jsonb_array_length(v_done) > 0 then perform public.decision_audit('decision.revoke', d, v_done, v_reason); end if;
  return jsonb_array_length(v_done);
end $$;

-- التحقق العام من نتيجة طالب برمز QR المطبوع على النتيجة (متاح دون تسجيل دخول).
-- يُعيد نتائج المواد المعتمدة فقط، ولا يكشف أي درجة لم تعتمدها اللجنة الامتحانية.
create or replace function public.verify_result(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_st public.students;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  if public.strict_mode() then
    raise exception 'أعد تحميل الصفحة لعرض النتيجة بنسختها الجديدة' using errcode = '22023';
  end if;
  if length(v_code) < 12 then return null; end if;
  select * into v_st from public.students where verify_code = v_code;
  if not found then return null; end if;
  return jsonb_build_object(
    'code', v_st.verify_code,
    'withheld', v_st.result_withheld,
    'student', jsonb_build_object('full_name', v_st.full_name, 'stage', v_st.stage, 'shift', v_st.shift,
                                  'status', v_st.status, 'seq', v_st.seq),
    'department', (select jsonb_build_object('name', d.name, 'head_name', d.head_name)
                   from public.departments d where d.id = v_st.department_id),
    'year', (select y.label from public.academic_years y where y.id = v_st.year_id),
    'year_exceptions', (select jsonb_build_object('allow_r2_over_half', y.allow_r2_over_half, 'allow_r2_absent', y.allow_r2_absent) from public.academic_years y where y.id = v_st.year_id),
    'settings', (select jsonb_build_object('university_name', x.university_name, 'college_name', x.college_name,
                                           'pass_mark', x.pass_mark, 'grade_scale', x.grade_scale,
                                           'average_mode', x.average_mode, 'max_failed_subjects', x.max_failed_subjects)
                 from public.settings x where x.id = 1),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', s.name, 'term', s.term, 'units', s.units, 'ministerial', s.ministerial,
               'approved', s.status = 'approved',
               'special', case when s.status = 'approved' then g.special end,
               'total', case when s.status = 'approved' then public.grade_total(s, g) end,
               'passed', case when s.status = 'approved' then public.grade_passed(s, g) end,
               'r2_approved', s.status = 'approved' and s.r2_status = 'approved',
               'r2_special', case when s.status = 'approved' and s.r2_status = 'approved' then g.r2_special end,
               'r2_total', case when s.status = 'approved' and s.r2_status = 'approved' then public.grade_r2_total(s, g) end,
               'r2_passed', case when s.status = 'approved' and s.r2_status = 'approved' then public.grade_r2_passed(s, g) end,
               'override', case when s.status = 'approved' then g.final_override end,
               'by_decision', s.status = 'approved' and coalesce(g.decision, 0) > 0,
               'r2_by_decision', s.status = 'approved' and s.r2_status = 'approved' and coalesce(g.r2_decision, 0) > 0,
               -- امتحان التحميل المعتمد (آخر سنة): يحل محل الدرجة أعلاه، وتبقى هي معروضة كدرجة سابقة
               'carried', case when c.subject_id is not null and public.grade_final_passed(s, g) = false then jsonb_build_object(
                 'year', c.exam_year, 'special', c.special,
                 'total', public.grade_total(cs, c.cg), 'passed', public.grade_passed(cs, c.cg),
                 'r2_approved', c.approved_round = 2,
                 'r2_special', case when c.approved_round = 2 then c.r2_special end,
                 'r2_total', case when c.approved_round = 2 then public.grade_r2_total(cs, c.cg) end,
                 'r2_passed', case when c.approved_round = 2 then public.grade_r2_passed(cs, c.cg) end) end
             ) order by s.term, s.sort, s.name)
      from public.subjects s
      cross join lateral public.carried_subject(s) cs
      left join public.grades g on g.subject_id = s.id and g.student_id = v_st.id
      left join lateral (
        select x.subject_id, x.special, x.r2_special, x.approved_round, y.label as exam_year, public.carried_as_grade(x) as cg
        from public.carried_grades x join public.academic_years y on y.id = x.exam_year_id
        where x.subject_id = s.id and x.student_id = v_st.id and x.approved_round > 0
        order by y.label desc limit 1) c on true
      where s.year_id = v_st.year_id and s.department_id = v_st.department_id
        and s.stage = v_st.stage and s.shift = v_st.shift
        and not v_st.result_withheld), '[]'::jsonb) -- النتيجة المحجوبة لا تُعرض موادها
  );
end $$;

-- التحقق من الإصدار 16: كالدالة أعلاه لكنها ترسل التقديرات لا الدرجات (المادة 17 من تعليمات 11 لسنة 2026: النتائج بالتقديرات)،
-- إذ كان حامل الرمز يستطيع قراءة درجاته الرقمية مما يصل إلى متصفحه وإن لم تعرضها الصفحة. ومعها تقدير المعدل لكل فصل وللسنة
create or replace function public.verified_result(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_st public.students;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  if length(v_code) < 12 then return null; end if;
  select * into v_st from public.students where verify_code = v_code;
  if not found then return null; end if;
  return (
    -- كل درجة تُحسب مرة واحدة هنا بدوال الاحتساب نفسها، ثم لا يخرج منها إلا تقديرها
    with x as materialized (
      select s.name, s.term, s.units, s.sort, s.ministerial, s.status = 'approved' as ok, s.status = 'approved' and s.r2_status = 'approved' as ok2,
             g.special, g.r2_special, round(g.final_override) as fixed, g.kept_year, coalesce(g.decision, 0) > 0 as dec, coalesce(g.r2_decision, 0) > 0 as r2_dec,
             case when s.status = 'approved' then public.grade_total(s, g) end as t1,
             case when s.status = 'approved' then public.grade_passed(s, g) end as p1,
             case when s.status = 'approved' and s.r2_status = 'approved' then public.grade_r2_total(s, g) end as t2,
             case when s.status = 'approved' and s.r2_status = 'approved' then public.grade_r2_passed(s, g) end as p2,
             case when g.final_override is not null then public.grade_final_passed(s, g) end as fixed_passed,
             -- امتحان التحميل المعتمد، لمن لم يجتز المادة في سنتها
             c.exam_year, c.special as c_special, c.approved_round = 2 as c_ok2, c.r2_special as c_r2_special,
             case when c.exam_year is not null then public.grade_total(cs, c.cg) end as ct1,
             case when c.exam_year is not null then public.grade_passed(cs, c.cg) end as cp1,
             case when c.approved_round = 2 then public.grade_r2_total(cs, c.cg) end as ct2,
             case when c.approved_round = 2 then public.grade_r2_passed(cs, c.cg) end as cp2
      from public.subjects s
      cross join lateral public.carried_subject(s) cs
      left join public.grades g on g.subject_id = s.id and g.student_id = v_st.id
      left join lateral (
        select k.special, k.r2_special, k.approved_round, y.label as exam_year, public.carried_as_grade(k) as cg
        from public.carried_grades k join public.academic_years y on y.id = k.exam_year_id
        where k.subject_id = s.id and k.student_id = v_st.id and k.approved_round > 0 and public.grade_final_passed(s, g) = false
        order by y.label desc limit 1) c on true
      where s.year_id = v_st.year_id and s.department_id = v_st.department_id and s.stage = v_st.stage and s.shift = v_st.shift
        and not v_st.result_withheld), -- النتيجة المحجوبة لا تُعرض موادها
    -- الدرجة السارية لكل مادة: كما في finalTotal في computeRow، وامتحان التحميل المعتمد يحل محل درجة لم يجتزها الطالب
    f as (
      select x.term, case when x.units > 0 then x.units else 1 end as u,
             case when not x.ok then null
                  when x.exam_year is not null then
                    case when x.c_special is null and x.cp1 then x.ct1 when x.c_ok2 then case when x.c_r2_special is null then x.ct2 end else x.ct1 end
                  when x.fixed is not null then x.fixed
                  when x.special is null and x.p1 is not false then x.t1
                  when x.r2_special is not null and x.ok2 then null
                  else coalesce(x.t2, x.t1) end as v
      from x),
    a as (
      select t.scope, round(sum(f.v * f.u) / sum(f.u), 2) as avg
      from f join (values (0), (1), (2)) t(scope) on t.scope in (0, f.term)
      where f.v is not null and (t.scope > 0 or (select count(distinct x.term) from x) = 2)
      group by t.scope)
    select jsonb_build_object(
      'code', v_st.verify_code,
      'withheld', v_st.result_withheld,
      'student', jsonb_build_object('full_name', v_st.full_name, 'stage', v_st.stage, 'shift', v_st.shift, 'status', v_st.status, 'seq', v_st.seq),
      'department', (select jsonb_build_object('name', d.name, 'head_name', d.head_name) from public.departments d where d.id = v_st.department_id),
      'year', y.label,
      'year_exceptions', jsonb_build_object('allow_r2_over_half', y.allow_r2_over_half, 'allow_r2_absent', y.allow_r2_absent),
      'settings', (select jsonb_build_object('university_name', q.university_name, 'college_name', q.college_name, 'pass_mark', q.pass_mark,
                                             'grade_scale', q.grade_scale, 'max_failed_subjects', q.max_failed_subjects)
                   from public.settings q where q.id = 1),
      'averages', coalesce((select jsonb_object_agg(a.scope, public.grade_label(a.avg)) from a), '{}'::jsonb),
      'subjects', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'name', x.name, 'term', x.term, 'units', x.units, 'ministerial', x.ministerial, 'approved', x.ok,
                 'special', case when x.ok then x.special end, 'label', public.grade_label(x.t1, x.p1), 'passed', x.p1,
                 'r2_approved', x.ok2,
                 'r2_special', case when x.ok2 then x.r2_special end, 'r2_label', public.grade_label(x.t2, x.p2), 'r2_passed', x.p2,
                 -- الدرجة المثبتة (بيانات النظام السابق): تقديرها وهل بلغت النجاح
                 'fixed', case when x.ok and x.fixed is not null then jsonb_build_object('label', public.grade_label(x.fixed), 'passed', x.fixed_passed) end,
                 'kept', case when x.ok then x.kept_year end, -- مستوفاة: سنة اجتيازها
                 'by_decision', x.ok and x.dec, 'r2_by_decision', x.ok2 and x.r2_dec,
                 'carried', case when x.exam_year is not null then jsonb_build_object(
                   'year', x.exam_year, 'special', x.c_special, 'label', public.grade_label(x.ct1, x.cp1), 'passed', x.cp1,
                   'r2_approved', x.c_ok2, 'r2_special', case when x.c_ok2 then x.c_r2_special end,
                   'r2_label', public.grade_label(x.ct2, x.cp2), 'r2_passed', x.cp2) end
               ) order by x.term, x.sort, x.name) from x), '[]'::jsonb))
    from public.academic_years y where y.id = v_st.year_id);
end $$;

-- الأقسام الإضافية التي يدرّس فيها التدريسي: الإدارة تحدد أي قائمة، ومقرر القسم يربط قسمه أو يلغي ربطه فقط
create or replace function public.set_teacher_departments(p_user_id uuid, p_department_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_p public.profiles;
  v_new uuid[];
  v_changed uuid[];
  v_me uuid := public.my_department();
begin
  select * into v_p from public.profiles where id = p_user_id;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if v_p.role <> 'teacher' then
    raise exception 'ربط الأقسام متاح لحسابات التدريسيين فقط' using errcode = '22023';
  end if;
  v_new := array(select distinct x from unnest(coalesce(p_department_ids, '{}')) x
                 where x is distinct from v_p.department_id and exists (select 1 from public.departments d where d.id = x)
                 order by x);
  v_changed := array((select x from unnest(v_new) x except select y from unnest(v_p.extra_department_ids) y)
                     union (select y from unnest(v_p.extra_department_ids) y except select x from unnest(v_new) x));
  if not public.is_super() and (
       public.my_role() is distinct from 'head' or v_me is null
       or exists (select 1 from unnest(v_changed) z where z is distinct from v_me)) then
    raise exception 'ليست لديك صلاحية على أقسام هذا التدريسي' using errcode = '42501';
  end if;
  if cardinality(v_changed) = 0 then return; end if;
  update public.profiles set extra_department_ids = v_new where id = p_user_id;
  perform public.write_audit('user.departments', 'profile', p_user_id::text, coalesce(v_me, v_p.department_id),
    'تعديل الأقسام التي يدرّس فيها: ' || v_p.full_name,
    jsonb_build_object('old', v_p.extra_department_ids, 'new', v_new));
end $$;

-- إنهاء جلسات حساب بعد تغيير كلمة مروره (تُستثنى الجلسة p_keep): من كان داخلاً بكلمة المرور القديمة يخرج عند تجديد جلسته.
-- أي منع من Supabase على جدول الجلسات لا يُفشل تغيير كلمة المرور نفسه.
create or replace function public.end_sessions(p_user_id uuid, p_keep uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.sessions where user_id = p_user_id and id is distinct from p_keep;
exception when others then
  raise warning 'تعذر إنهاء الجلسات السابقة: %', sqlerrm;
end $$;

create or replace function public.reset_password(p_user_id uuid, p_password text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_p public.profiles;
begin
  select * into v_p from public.profiles where id = p_user_id;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if not public.can_manage_user(p_user_id) then
    raise exception 'ليست لديك صلاحية على هذا الحساب' using errcode = '42501';
  end if;
  if length(coalesce(p_password, '')) < 8 then
    raise exception 'كلمة المرور يجب أن لا تقل عن 8 أحرف' using errcode = '22023';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = p_user_id;
  update public.profiles set must_change_password = true where id = p_user_id;
  -- من يعيد تعيين كلمة مرور حسابه نفسه يبقى داخلاً
  if p_user_id is distinct from auth.uid() then perform public.end_sessions(p_user_id); end if;
  perform public.write_audit('user.reset_password', 'profile', p_user_id::text, v_p.department_id,
    'إعادة تعيين كلمة مرور: ' || v_p.full_name, null);
end $$;

create or replace function public.delete_account(p_user_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_p public.profiles;
begin
  select * into v_p from public.profiles where id = p_user_id;
  if not found then raise exception 'الحساب غير موجود'; end if;
  if public.my_role() not in ('admin','dean') or not public.can_manage_user(p_user_id) then
    raise exception 'حذف الحسابات من صلاحية مدير النظام والعميد فقط' using errcode = '42501';
  end if;
  if v_p.role = 'admin' and (select count(*) from public.profiles where role = 'admin' and active) <= 1 then
    raise exception 'لا يمكن حذف آخر حساب مدير نظام' using errcode = '42501';
  end if;
  update public.subjects set teacher_ids = array_remove(teacher_ids, p_user_id) where p_user_id = any (teacher_ids);
  delete from auth.users where id = p_user_id;
  perform public.write_audit('user.delete', 'profile', p_user_id::text, v_p.department_id,
    'حذف حساب: ' || v_p.full_name || ' (' || v_p.username || ')', null);
end $$;

create or replace function public.change_my_password(p_current text, p_new text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- الجلسة الحالية كما في رمز الدخول (تبقى، وتنتهي بقية جلسات الحساب)
  v_session text := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '');
begin
  if auth.uid() is null then raise exception 'غير مسجل الدخول' using errcode = '42501'; end if;
  if length(coalesce(p_new, '')) < 8 then
    raise exception 'كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = auth.uid()
                 and encrypted_password = extensions.crypt(p_current, encrypted_password)) then
    raise exception 'كلمة المرور الحالية غير صحيحة' using errcode = '28P01';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = auth.uid();
  update public.profiles set must_change_password = false where id = auth.uid();
  if v_session is not null then perform public.end_sessions(auth.uid(), v_session::uuid); end if;
  perform public.write_audit('user.change_password', 'profile', auth.uid()::text, public.my_department(),
    'تغيير كلمة المرور الشخصية', null);
end $$;

-- إنشاء أول حساب مدير نظام (يُشغَّل مرة واحدة من SQL Editor)
create or replace function public.create_first_admin(p_username text, p_password text, p_full_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid;
begin
  if exists (select 1 from public.profiles where role = 'admin') then
    raise exception 'يوجد حساب مدير نظام مسبقاً';
  end if;
  v_uid := public._create_user(p_username, p_password, p_full_name, 'admin', null, null);
  update public.profiles set must_change_password = false where id = v_uid;
  return v_uid;
end $$;

-- مدير نظام نسي كلمة مروره ولا مدير غيره يعيد تعيينها: تُشغَّل من SQL Editor وحده (README)
create or replace function public.recover_admin(p_username text, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (select id from public.profiles where username = lower(trim(p_username)) and role = 'admin');
begin
  if v_id is null then raise exception 'لا يوجد حساب مدير نظام باسم «%»', p_username using errcode = '22023'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'كلمة المرور يجب أن لا تقل عن 8 أحرف' using errcode = '22023'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), banned_until = null, updated_at = now() where id = v_id;
  -- كُتبت في محرر SQL فقد تبقى في سجل استعلاماته: تُغيَّر عند أول دخول
  update public.profiles set active = true, must_change_password = true where id = v_id;
  perform public.end_sessions(v_id);
  perform public.write_audit('user.reset_password', 'profile', v_id::text, null, 'إعادة تعيين كلمة مرور مدير النظام من محرر SQL', null);
end $$;

-- 6.7 ترحيل الطلبة إلى السنة الجديدة (CLAUDE.md القسم 3-د) ----------------------------------------
-- القائمة يراجعها المستخدم في صفحة «ترحيل الطلبة» (src/app/promotion.ts)، وهنا يُعاد احتساب النتائج لحظة التنفيذ ثم يُضاف الطلبة.

-- نتيجة السنة لكل طالب مستمر في الصف: pass أو carry أو fail، وopen لم تُحسم (مطابقة لـ annualOutcome في src/lib/calc.ts).
-- من القوائم المعتمدة وحدها، ولا يدخل فيها امتحان التحميل اللاحق. اجتياز المادة هنا كما في grade_final_passed، بلا دوال متداخلة:
-- استدعاؤها لكل درجة في الكلية كلها يقارب المهلة التي تسمح بها Supabase
create or replace function public.annual_outcomes(p_year_id uuid, p_department_id uuid, p_stage smallint, p_shift text)
returns table (student_id uuid, outcome text)
language sql stable security definer set search_path = '' as $$
  with cfg as (select pass_mark, coalesce(max_failed_subjects, 2) as max_failed from public.settings where id = 1),
  marks as (
    select st.id, s, g, public.grade_total(s, g) as total
    from public.students st
    join public.subjects s on s.year_id = st.year_id and s.department_id = st.department_id and s.stage = st.stage and s.shift = st.shift
    left join public.grades g on g.subject_id = s.id and g.student_id = st.id
    where st.year_id = p_year_id and st.department_id = p_department_id and st.stage = p_stage and st.shift = p_shift and st.status = 'active'
  ), judged as (
    select m.id, (m.s).term as term,
           (m.s).status = 'approved' and ((m.g).final_override is not null or (m.g).special is not null or m.total is not null) as entered,
           case when (m.s).status <> 'approved' then null
                when (m.g).final_override is not null then round((m.g).final_override) >= cfg.pass_mark
                when m.total is null and (m.g).special is null then null
                when m.total >= cfg.pass_mark and ((m.s).final_min is null or coalesce((m.g).final_practical, 0) + coalesce((m.g).final_theory, 0) >= (m.s).final_min) then true
                -- لم يجتز الدور الأول: الحكم للدور الثاني، والمؤجل فيه ينتظر
                when (m.s).r2_status <> 'approved' or (m.g).r2_special = 'postponed' then null
                when (m.g).r2_special is not null then false
                else (select r2.total >= cfg.pass_mark
                             and ((m.s).final_min is null or coalesce((m.g).r2_final_practical, 0) + coalesce((m.g).r2_final_theory, 0) >= (m.s).final_min)
                      from (select public.grade_r2_total(m.s, m.g) as total) r2 where r2.total is not null) end as passed
    from marks m cross join cfg
  ), summed as (
    select j.id, count(distinct j.term) as terms, bool_and(coalesce(j.entered, false)) as entered,
           bool_or(j.passed is null) as waiting, count(*) filter (where not j.passed) as failed
    from judged j group by j.id
  )
  select x.id, case when x.terms < 2 or not x.entered then 'open'
                    when b.reason is not null then 'fail'
                    when x.waiting then 'open'
                    when x.failed = 0 then 'pass'
                    when p_stage <= 3 and x.failed <= cfg.max_failed then 'carry'
                    else 'fail' end
  from summed x cross join cfg left join public.round1_bars b on b.student_id = x.id and b.year_id = p_year_id and b.department_id = p_department_id
$$;

-- أسطر الترحيل كما راجعها المستخدم مع بيانات الطالب في السنة المنتهية
create or replace function public.promotion_rows(p_from_year_id uuid, p_rows jsonb)
returns table (id uuid, full_name text, department_id uuid, stage smallint, shift text, seq int, gender text, student_no text, status text,
               last_stage boolean, to_stage smallint, result text, move text, reason text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.department_id, s.stage, s.shift, s.seq, s.gender, nullif(trim(s.student_no), ''), s.status,
         s.stage >= d.stages, (s.stage + case when r.move = 'next' then 1 else 0 end)::smallint, r.result, r.move, nullif(trim(r.reason), '')
  from jsonb_to_recordset(p_rows) as r(id uuid, result text, move text, reason text)
  join public.students s on s.id = r.id and s.year_id = p_from_year_id
  join public.departments d on d.id = s.department_id
$$;

-- p_rows: [{"id": سجله في السنة المنتهية، "result": نتيجته كما راجعها المستخدم، "move": "next" أو "stay"، "reason": ما احتاج إلى قراره أو null}]،
-- وp_seen: طلبة السنة الجديدة كما عُرضوا عليه. أي اختلاف يرفض الترحيل كله ولا يُضاف أحد. تعيد عدد من أُضيفوا.
create or replace function public.promote_students(p_from_year_id uuid, p_to_year_id uuid, p_rows jsonb, p_seen uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_from text := (select label from public.academic_years where id = p_from_year_id);
  v_to text := (select label from public.academic_years where id = p_to_year_id);
  v_words constant jsonb := '{"pass": "ناجح", "carry": "ناجح بالتحميل", "fail": "راسب", "open": "لم تُحسم", "postponed": "مؤجل", "withdrawn": "منسحب"}';
  v_departments uuid[];
  v_names text;
  v_n int;
  c record;
begin
  if v_from is null or v_to is null or left(v_to, 4)::int <> left(v_from, 4)::int + 1 then
    raise exception 'الترحيل يكون إلى السنة الدراسية التالية مباشرة' using errcode = '22023';
  end if;
  if coalesce(jsonb_array_length(p_rows), 0) = 0 then raise exception 'لم يُختر أحد للترحيل' using errcode = '22023'; end if;
  select count(distinct r.id), array_agg(distinct r.department_id) into v_n, v_departments from public.promotion_rows(p_from_year_id, p_rows) r;
  if exists (select 1 from unnest(v_departments) d where not public.can_manage_department(d)) then
    raise exception 'ليست لديك صلاحية إضافة طلبة لهذا القسم' using errcode = '42501';
  end if;
  if v_n <> jsonb_array_length(p_rows) then
    raise exception 'لم يُرحَّل أحد، لأن القائمة لا تطابق طلبة السنة %. راجعها بعد تحديثها', v_from using errcode = '22023';
  end if;

  -- ترحيلان في اللحظة نفسها يتتابعان
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('promotion'));
  if exists (select 1 from public.students t where t.year_id = p_to_year_id and t.department_id = any (v_departments) and t.id <> all (coalesce(p_seen, '{}'))) then
    raise exception 'لم يُرحَّل أحد، لأن طلبة أُضيفوا إلى السنة % بعد فتح هذه الصفحة. راجع القائمة بعد تحديثها', v_to using errcode = '22023';
  end if;

  with r as materialized (select * from public.promotion_rows(p_from_year_id, p_rows)),
  o as materialized (
    select x.student_id, x.outcome from (select distinct r.department_id, r.stage, r.shift from r) k
    cross join lateral public.annual_outcomes(p_from_year_id, k.department_id, k.stage, k.shift) x),
  now_is as (
    select r.full_name, r.result, case when r.status = 'active' then coalesce(o.outcome, 'open') else r.status end as result_now
    from r left join o on o.student_id = r.id)
  select string_agg(x.full_name || ' (كانت: ' || coalesce(v_words ->> x.result, '—') || '، وهي الآن: ' || (v_words ->> x.result_now) || ')', '، ') into v_names
  from (select * from now_is n where n.result is distinct from n.result_now order by n.full_name limit 5) x;
  if v_names is not null then
    raise exception 'لم يُرحَّل أحد، لأن نتائج تغيّرت بعد فتح هذه الصفحة: %. راجع القائمة بعد تحديثها', v_names using errcode = '22023';
  end if;

  -- الناجح والمحمل إلى المرحلة التالية، والراسب والمؤجل في مرحلتهما؛ وبقاء الناجح في مرحلته بقرار مذكور السبب
  select string_agg(r.full_name, '، ') into v_names from public.promotion_rows(p_from_year_id, p_rows) r
  where not coalesce(case r.move when 'next' then r.result in ('pass', 'carry') and not r.last_stage
                                 when 'stay' then r.result in ('fail', 'postponed') or (r.result in ('pass', 'carry') and r.reason is not null) end, false);
  if v_names is not null then raise exception 'وجهة لا تجيزها نتيجة الطالب: %', v_names using errcode = '22023'; end if;

  select string_agg(r.full_name, '، ') into v_names from public.promotion_rows(p_from_year_id, p_rows) r
  where exists (select 1 from public.students t where t.year_id = p_to_year_id and (t.promoted_from = r.id or trim(t.student_no) = r.student_no));
  if v_names is not null then
    raise exception 'مسجل في السنة % من قبل (بالترحيل، أو بالرقم الجامعي نفسه): %', v_to, v_names using errcode = '22023';
  end if;

  select string_agg(distinct x.full_name, '، ') into v_names from (
    select r.full_name from public.promotion_rows(p_from_year_id, p_rows) r group by r.department_id, r.to_stage, r.shift, r.full_name having count(*) > 1
    union all
    select r.full_name from public.promotion_rows(p_from_year_id, p_rows) r
    join public.students t on t.year_id = p_to_year_id and (t.department_id, t.stage, t.shift, t.full_name) = (r.department_id, r.to_stage, r.shift, r.full_name)) x;
  if v_names is not null then
    raise exception 'في الصف الجديد نفسه طالبان بالاسم نفسه: %. ميّز الاسم أولاً بإضافة اسم الجد أو اللقب', v_names using errcode = '22023';
  end if;

  -- المنتقلون بترتيب السنة السابقة، ثم من يعيدون المرحلة، بعد من سُجل في الصف من قبل
  insert into public.students (year_id, department_id, stage, shift, seq, full_name, gender, student_no, promoted_from)
  select p_to_year_id, r.department_id, r.to_stage, r.shift,
         coalesce((select max(t.seq) from public.students t
                   where t.year_id = p_to_year_id and t.department_id = r.department_id and t.stage = r.to_stage and t.shift = r.shift), 0)
         + row_number() over (partition by r.department_id, r.to_stage, r.shift order by r.move = 'stay', r.seq, r.full_name),
         r.full_name, r.gender, r.student_no, r.id
  from public.promotion_rows(p_from_year_id, p_rows) r;
  get diagnostics v_n = row_count;

  for c in
    select r.department_id, r.stage, r.shift, count(*) as n,
           jsonb_agg(jsonb_build_object('name', r.full_name, 'result', r.result, 'move', r.move, 'reason', r.reason) order by r.seq, r.full_name) as students
    from public.promotion_rows(p_from_year_id, p_rows) r join public.departments d on d.id = r.department_id
    group by r.department_id, d.sort, r.stage, r.shift order by d.sort, r.stage, r.shift desc
  loop
    perform public.write_audit('student.promote', 'class', null, c.department_id,
      'ترحيل ' || c.n || ' طالب من ' || v_from || ' إلى ' || v_to || ' — المرحلة ' || c.stage || ' — ' || case c.shift when 'morning' then 'صباحي' else 'مسائي' end,
      jsonb_build_object('from_year_id', p_from_year_id, 'to_year_id', p_to_year_id, 'stage', c.stage, 'shift', c.shift, 'students', c.students));
  end loop;
  return v_n;
end $$;

-- التراجع عن ترحيل صف (بصفه في السنة المنتهية): يحذف من أُضيفوا منه ما لم تُدخل درجة لأحدهم في السنة الجديدة
create or replace function public.undo_promotion(p_from_year_id uuid, p_department_id uuid, p_stage smallint, p_shift text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_students jsonb;
  v_graded text;
  v_to text;
begin
  if not public.can_manage_department(p_department_id) then
    raise exception 'ليست لديك صلاحية حذف طلبة من هذا القسم' using errcode = '42501';
  end if;
  select array_agg(t.id), min(y.label), jsonb_agg(jsonb_build_object('name', t.full_name, 'stage', t.stage, 'shift', t.shift) order by t.stage, t.seq),
         string_agg(t.full_name, '، ') filter (where exists (
           select 1 from public.grades g where g.student_id = t.id and g.kept_year is null -- المستوفاة من سنة سابقة ليست درجة أُدخلت
           and num_nonnulls(g.cw_theory, g.cw_practical, g.final_practical, g.final_theory, g.special, g.r2_final_practical, g.r2_final_theory, g.r2_special, g.final_override) > 0))
    into v_ids, v_to, v_students, v_graded
  from public.students o join public.students t on t.promoted_from = o.id join public.academic_years y on y.id = t.year_id
  where o.year_id = p_from_year_id and o.department_id = p_department_id and o.stage = p_stage and o.shift = p_shift;
  if v_ids is null then raise exception 'لم يُرحَّل أحد من هذا الصف' using errcode = '22023'; end if;
  if v_graded is not null then
    raise exception 'لا يمكن التراجع بعد إدخال درجات في السنة % لـ: %', v_to, v_graded using errcode = '42501';
  end if;
  perform set_config('app.student_details', 'on', true); -- يُسجَّل مرة واحدة أدناه لا لكل طالب
  delete from public.students where id = any (v_ids);
  perform set_config('app.student_details', '', true);
  perform public.write_audit('student.promote_undo', 'class', null, p_department_id,
    'تراجع عن ترحيل ' || cardinality(v_ids) || ' طالب إلى ' || v_to || ' — المرحلة ' || p_stage || ' — ' || case p_shift when 'morning' then 'صباحي' else 'مسائي' end,
    jsonb_build_object('from_year_id', p_from_year_id, 'stage', p_stage, 'shift', p_shift, 'students', v_students));
  return cardinality(v_ids);
end $$;

-- 6.8 المواد المستوفاة للراسب الذي يعيد السنة (CLAUDE.md القسم 3-هـ)، وللعائد من تأجيل الفصل الثاني (3-و) -
-- القائمة يراجعها المستخدم في صفحة «ترحيل الطلبة» (src/app/kept.ts)، وهنا يُتحقق من كل درجة من أصلها المعتمد قبل تثبيتها.

-- الدرجة النهائية المعتمدة لمادة اجتازها الطالب (null = لم يجتزها أو لم تُحسم)
create or replace function public.grade_final_mark(s public.subjects, g public.grades) returns numeric
language sql stable set search_path = '' as $$
  select case when public.grade_final_passed(s, g) is not true then null
              when g.final_override is not null then round(g.final_override)
              when g.special is null and public.grade_passed(s, g) then public.grade_total(s, g)
              else public.grade_r2_total(s, g) end
$$;

-- اجتاز كل مواد الفصل الأول في قوائمها المعتمدة: فتأجيله للفصل الثاني وحده، وتبقى له درجاتها (القسم 3-و، المادة 22/رابعاً-ب)
create or replace function public.first_term_passed(p_student_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(public.grade_final_mark(s, g) is not null), false)
  from public.students st
  join public.subjects s on (s.year_id, s.department_id, s.stage, s.shift) = (st.year_id, st.department_id, st.stage, st.shift) and s.term = 1
  left join public.grades g on g.subject_id = s.id and g.student_id = st.id
  where st.id = p_student_id
$$;

-- سجلان للطالب نفسه في سنتين: بالترحيل، أو بحساب البوابة، أو بالرقم الجامعي، أو بالاسم نفسه إن لم يختلف رقماهما
create or replace function public.same_student(a public.students, b public.students) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(a.promoted_from = b.id or b.promoted_from = a.id or a.portal_account_id = b.portal_account_id
                  or trim(a.student_no) = trim(b.student_no) and trim(a.student_no) <> '', false)
      or (public.name_words(a.full_name) = public.name_words(b.full_name)
          and coalesce(nullif(trim(a.student_no), '') = nullif(trim(b.student_no), ''), true))
$$;

-- أسطر التثبيت كما راجعها المستخدم، ومع كل سطر سبب رفضه (null = مقبول). مطابقة لـ keptError في src/lib/kept.ts
create or replace function public.kept_rows(p_rows jsonb)
returns table (student_id uuid, subject_id uuid, full_name text, department_id uuid, name text, from_name text, mark numeric,
               kept_year text, kept_subject_id uuid, kept_student_id uuid, entered jsonb, problem text)
language sql stable security definer set search_path = '' as $$
  with r as materialized (
    select x.*, row_number() over (partition by x.student_id, x.subject_id) as again
    from jsonb_to_recordset(p_rows) as x(student_id uuid, from_id uuid, subject_id uuid, from_subject_id uuid, mark numeric)
  ), old_class as materialized (
    select distinct o.year_id, o.department_id, o.stage, o.shift from r join public.students o on o.id = r.from_id
  ), outcome as materialized (
    select a.student_id, a.outcome from old_class c cross join lateral public.annual_outcomes(c.year_id, c.department_id, c.stage, c.shift) a
  ), away as materialized ( -- المؤجل: لا تبقى له إلا مواد الفصل الأول إن اجتازها كلها، وما كان مستوفياً له من قبل
    select o.id, public.first_term_passed(o.id) as first_term
    from public.students o where o.id in (select r.from_id from r) and o.status = 'postponed'
  ), j as (
    select r.student_id, r.subject_id, r.from_id, r.mark, r.again, st, o, s, p, g, e, oy.label as old_year,
           left(oy.label, 4)::int < left(ny.label, 4)::int as earlier, u.outcome, public.grade_final_mark(p, g) as now_mark,
           w.id is not null as away, w.id is not null and g.kept_year is null as limited, w.first_term
    from r
    left join public.students st on st.id = r.student_id
    left join public.students o on o.id = r.from_id
    left join public.subjects s on s.id = r.subject_id
    left join public.subjects p on p.id = r.from_subject_id
    left join public.grades g on g.subject_id = r.from_subject_id and g.student_id = r.from_id
    left join public.grades e on e.subject_id = r.subject_id and e.student_id = r.student_id
    left join public.academic_years ny on ny.id = st.year_id
    left join public.academic_years oy on oy.id = o.year_id
    left join outcome u on u.student_id = r.from_id
    left join away w on w.id = r.from_id
  )
  select j.student_id, j.subject_id, (j.st).full_name, (j.st).department_id, (j.s).name, (j.p).name, j.now_mark,
         coalesce((j.g).kept_year, j.old_year),
         case when (j.g).kept_year is null then (j.p).id else coalesce((j.g).kept_subject_id, (j.p).id) end, -- حُذفت سنة اجتيازها الأولى: أصلها سجله السابق
         case when (j.g).kept_year is null then (j.o).id else coalesce((j.g).kept_student_id, (j.o).id) end,
         case when (j.e).kept_year is null and num_nonnulls((j.e).cw_theory, (j.e).cw_practical, (j.e).final_practical, (j.e).final_theory, (j.e).special,
                                                            (j.e).r2_final_practical, (j.e).r2_final_theory, (j.e).r2_special) > 0
              then jsonb_strip_nulls(jsonb_build_object('cw_theory', (j.e).cw_theory, 'cw_practical', (j.e).cw_practical, 'final_practical', (j.e).final_practical,
                'final_theory', (j.e).final_theory, 'special', (j.e).special, 'r2_final_practical', (j.e).r2_final_practical,
                'r2_final_theory', (j.e).r2_final_theory, 'r2_special', (j.e).r2_special)) end,
         case
           when (j.st).id is null or (j.s).id is null
             or ((j.st).year_id, (j.st).department_id, (j.st).stage, (j.st).shift) is distinct from ((j.s).year_id, (j.s).department_id, (j.s).stage, (j.s).shift)
             then 'المادة ليست من مواد صفه الجديد'
           when j.again > 1 then format('«%s» مكررة في القائمة', (j.s).name)
           when (j.st).status <> 'active' then 'غير مستمر في السنة الجديدة'
           when j.earlier is not true or ((j.o).department_id, (j.o).stage) is distinct from ((j.st).department_id, (j.st).stage)
             then 'سجله السابق ليس في المرحلة نفسها من القسم نفسه'
           when not public.same_student(j.st, j.o) then 'السجلان ليسا للطالب نفسه'
           when not j.away and j.outcome is distinct from 'fail' then format('ليس راسباً في %s', j.old_year)
           when (j.p).id is null or ((j.o).year_id, (j.o).department_id, (j.o).stage, (j.o).shift) is distinct from ((j.p).year_id, (j.p).department_id, (j.p).stage, (j.p).shift)
             then format('المادة المقابلة لـ «%s» ليست من مواد صفه في %s', (j.s).name, j.old_year)
           when j.limited and (j.p).term <> 1 then format('مؤجل في %s، فلا تبقى له درجة «%s» من الفصل الثاني', j.old_year, (j.p).name)
           when j.limited and not j.first_term then format('مؤجل في %s ولم يجتز كل مواد الفصل الأول', j.old_year)
           when j.now_mark is null then format('لم يجتز «%s» في %s', (j.p).name, j.old_year)
           when j.now_mark is distinct from j.mark then format('درجته في «%s» الآن %s، وكانت %s عند المراجعة', (j.p).name, trim_scale(j.now_mark), trim_scale(j.mark))
           when exists (select 1 from public.decision_grants dg where dg.subject_id = j.subject_id and dg.student_id = j.student_id and dg.approved_at is not null)
             then format('له درجة قرار معتمدة في «%s» هذه السنة', (j.s).name)
           when exists (select 1 from public.grades q where q.student_id = j.student_id and q.subject_id <> j.subject_id and q.kept_year is not null
                          and q.kept_subject_id = case when (j.g).kept_year is null then (j.p).id else coalesce((j.g).kept_subject_id, (j.p).id) end)
             or exists (select 1 from j k where k.student_id = j.student_id and k.subject_id <> j.subject_id and (k.p).id = (j.p).id)
             then format('«%s» مقابلة لمادة أخرى في صفه الجديد', (j.p).name)
           when ((j.s).status in ('submitted', 'approved') or (j.s).cw_status in ('submitted', 'approved')) and not public.can_view_all()
             then format('قائمة «%s» مرسلة أو معتمدة، فيثبّتها أعضاء اللجنة الامتحانية أو الإدارة', (j.s).name)
         end
  from j
$$;

create or replace function public.can_keep_passed(p_department_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.can_view_all() or public.can_manage_department(p_department_id)
$$;

-- p_rows: [{"student_id": سجله الجديد، "from_id": سجله السابق، "subject_id": المادة في صفه الجديد، "from_subject_id": المادة التي اجتازها، "mark": درجتها كما رُوجعت}].
-- كلها أو لا شيء. وما أُدخل له في المادة هذه السنة يُمسح، وتبقى قيمته في سجل العمليات. تعيد عدد ما ثُبّت
create or replace function public.keep_passed_subjects(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
  v_bad text;
  c record;
begin
  if coalesce(jsonb_array_length(p_rows), 0) = 0 then raise exception 'لا مواد لتثبيتها' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(student_id uuid) left join public.students st on st.id = x.student_id
             where st.id is null or not public.can_keep_passed(st.department_id)) then
    raise exception 'ليست لديك صلاحية تثبيت المواد المستوفاة لطلبة هذا القسم' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('promotion'));
  select jsonb_agg(to_jsonb(k)) into v_rows from public.kept_rows(p_rows) k;
  select string_agg(x.who, '، ') into v_bad
  from (select distinct coalesce(e ->> 'full_name' || ' (', '(') || (e ->> 'problem') || ')' as who
        from jsonb_array_elements(v_rows) e where e ->> 'problem' is not null order by 1 limit 5) x;
  if v_bad is not null then
    raise exception 'لم تُثبَّت أي مادة: %. راجع القائمة بعد تحديثها', v_bad using errcode = '22023';
  end if;

  perform set_config('app.kept_rpc', 'on', true);
  perform set_config('app.change_reason', 'مادة مستوفاة من سنة سابقة', true);
  insert into public.grades as t (subject_id, student_id, final_override, kept_year, kept_subject_id, kept_student_id)
  select x.subject_id, x.student_id, x.mark, x.kept_year, x.kept_subject_id, x.kept_student_id
  from jsonb_to_recordset(v_rows) as x(subject_id uuid, student_id uuid, mark numeric, kept_year text, kept_subject_id uuid, kept_student_id uuid)
  on conflict (subject_id, student_id) do update set
    cw_theory = null, cw_practical = null, final_practical = null, final_theory = null, special = null, decision = null,
    r2_final_practical = null, r2_final_theory = null, r2_special = null, r2_decision = null,
    final_override = excluded.final_override, kept_year = excluded.kept_year, kept_subject_id = excluded.kept_subject_id, kept_student_id = excluded.kept_student_id
  where (t.final_override, t.kept_year, t.kept_subject_id, t.kept_student_id)
        is distinct from (excluded.final_override, excluded.kept_year, excluded.kept_subject_id, excluded.kept_student_id);
  perform set_config('app.change_reason', '', true);
  perform set_config('app.kept_rpc', '', true);

  for c in
    select x.student_id, x.full_name, x.department_id, count(*) as n,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', x.name, 'from', nullif(x.from_name, x.name), 'mark', x.mark, 'year', x.kept_year, 'entered', x.entered)) order by x.name) as subjects
    from jsonb_to_recordset(v_rows) as x(student_id uuid, full_name text, department_id uuid, name text, from_name text, mark numeric, kept_year text, entered jsonb)
    group by x.student_id, x.full_name, x.department_id order by x.full_name
  loop
    perform public.write_audit('student.keep', 'student', c.student_id::text, c.department_id,
      c.full_name || ' — عدد المواد: ' || c.n, jsonb_build_object('subjects', c.subjects));
  end loop;
  return jsonb_array_length(v_rows);
end $$;

-- إلغاء التثبيت: [{"student_id", "subject_id"}] مع ذكر السبب. يعيدها الطالب، فلا تبقى له فيها درجة (ويبقى أصلها دليلاً على أنها أُلغيت قصداً). تعيد عددها
create or replace function public.release_kept_subjects(p_rows jsonb, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_bad text;
  v_n int := 0;
  c record;
begin
  if v_reason is null then raise exception 'اكتب سبب إلغاء التثبيت' using errcode = '22023'; end if;
  if coalesce(jsonb_array_length(p_rows), 0) = 0 or exists (
       select 1 from jsonb_to_recordset(p_rows) as x(student_id uuid) left join public.students st on st.id = x.student_id
       where st.id is null or not public.can_keep_passed(st.department_id)) then
    raise exception 'ليست لديك صلاحية تثبيت المواد المستوفاة لطلبة هذا القسم' using errcode = '42501';
  end if;
  select string_agg(distinct coalesce(s.name, '—') || case when g.kept_year is null then ' (ليست مثبتة)' else ' (قائمتها مرسلة أو معتمدة، فيلغي تثبيتها أعضاء اللجنة الامتحانية أو الإدارة)' end, '، ')
    into v_bad
  from jsonb_to_recordset(p_rows) as x(student_id uuid, subject_id uuid)
  left join public.subjects s on s.id = x.subject_id left join public.grades g on g.subject_id = x.subject_id and g.student_id = x.student_id
  where g.kept_year is null or ((s.status in ('submitted', 'approved') or s.cw_status in ('submitted', 'approved')) and not public.can_view_all());
  if v_bad is not null then raise exception 'لم يُلغَ أي تثبيت: %', v_bad using errcode = '22023'; end if;

  for c in
    select st.id, st.full_name, st.department_id, count(*) as n, array_agg(s.id) as ids,
           jsonb_agg(jsonb_build_object('name', s.name, 'mark', g.final_override, 'year', g.kept_year) order by s.name) as subjects
    from (select distinct x.student_id, x.subject_id from jsonb_to_recordset(p_rows) as x(student_id uuid, subject_id uuid)) x
    join public.students st on st.id = x.student_id join public.subjects s on s.id = x.subject_id
    join public.grades g on g.subject_id = x.subject_id and g.student_id = x.student_id
    group by st.id, st.full_name, st.department_id order by st.full_name
  loop
    perform set_config('app.kept_rpc', 'on', true);
    perform set_config('app.change_reason', 'إلغاء تثبيت مادة مستوفاة: ' || v_reason, true);
    update public.grades g set final_override = null, kept_year = null, kept_subject_id = coalesce(g.kept_subject_id, g.subject_id)
    where g.student_id = c.id and g.subject_id = any (c.ids);
    perform set_config('app.change_reason', '', true);
    perform set_config('app.kept_rpc', '', true);
    perform public.write_audit('student.release', 'student', c.id::text, c.department_id,
      c.full_name || ' — عدد المواد: ' || c.n, jsonb_build_object('subjects', c.subjects, 'reason', v_reason));
    v_n := v_n + c.n;
  end loop;
  return v_n;
end $$;

-- مفتاح اسم المادة بين سنتين: بلا فرق في الهمزات والأقواس والفواصل والمسافات وصورة الأرقام (كما في subjectKey في src/lib/kept.ts)
create or replace function public.subject_key(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(public.name_key(normalize(coalesce(p, ''), NFC)), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                        '[][\s(){}«»"''.,،؛:;/\\|_+*–—-]+', '', 'g')
$$;

-- المعيدون الذين يحتاجون إلى عمل في سنة: من اجتازوا مادة لها مقابل في صفهم الجديد ولم تُثبَّت بعد (waiting)، ومن تغيّر أصل ما ثُبّت لهم (stale).
-- المعيد: راسب في السنة السابقة مباشرة، مسجل في مرحلته من القسم نفسه؛ ومعه العائد من تأجيل الفصل الثاني. وما أُلغي تثبيته قصداً لا ينتظر.
-- ومن لم يُثبَّت له شيء ينتظر أيضاً إن بقيت مادة اجتازها ومادة في صفه بلا مقابل بالاسم: قد تكون هي نفسها باسم جديد
create or replace function public.repeater_alerts(p_year_id uuid)
returns table (student_id uuid, full_name text, department_id uuid, stage smallint, shift text, waiting boolean, stale int)
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() is null or public.can_view_all() as every, case when public.my_role() = 'head' then public.my_department() end as dept),
  yr as (select left(y.label, 4)::int as n from public.academic_years y where y.id = p_year_id),
  mine as materialized (
    select st.id, st.year_id, st.department_id, st.stage, st.shift, array_to_string(public.name_words(st.full_name), ' ') as k,
           nullif(trim(st.student_no), '') as no, st.portal_account_id as acc, st.promoted_from
    from public.students st cross join me
    where st.year_id = p_year_id and st.status = 'active' and (me.every or st.department_id = me.dept)
  ), past as materialized (
    select o.id, o.year_id, o.department_id, o.stage, o.shift, array_to_string(public.name_words(o.full_name), ' ') as k,
           nullif(trim(o.student_no), '') as no, o.portal_account_id as acc, o.status = 'postponed' as away
    from public.students o join public.academic_years y on y.id = o.year_id cross join yr
    where left(y.label, 4)::int = yr.n - 1 and o.status in ('active', 'postponed')
  ), pairs as materialized (
    select distinct on (m.id) m.id, m.stage as stage_now, m.shift as shift_now, p.id as old_id, p.year_id, p.department_id, p.stage, p.shift, p.away,
           p.away and public.first_term_passed(p.id) as first_term
    from mine m join past p on p.department_id = m.department_id and p.stage = m.stage
      and (p.id = m.promoted_from or p.acc = m.acc or p.no = m.no or (p.k = m.k and coalesce(p.no = m.no, true)))
    order by m.id, p.id is distinct from m.promoted_from, p.away, p.id
  ), names as materialized ( -- مواد الصفوف الجديدة والسابقة، وعدد ما يحمل الاسم نفسه في الصف وفي الفصل (المكرر لا يُحسم)
    select s.id, s.year_id, s.department_id, s.stage, s.shift, s.term, public.subject_key(s.name) as k,
           count(*) over (partition by s.year_id, s.department_id, s.stage, s.shift, public.subject_key(s.name)) as same,
           count(*) over (partition by s.year_id, s.department_id, s.stage, s.shift, s.term, public.subject_key(s.name)) as twins
    from public.subjects s
    where (s.year_id, s.department_id, s.stage, s.shift) in (
      select p_year_id, x.department_id, x.stage_now, x.shift_now from pairs x union select x.year_id, x.department_id, x.stage, x.shift from pairs x)
  ), todo as materialized ( -- مادة في صفه لم تُثبَّت ولم يُلغَ تثبيتها
    select x.id, x.old_id, n.id as subject_id, n.term, n.k, n.same, n.twins,
           not exists (select 1 from public.grades g where g.student_id = x.id and (g.kept_year is not null or g.kept_subject_id is not null)) as untouched
    from pairs x join names n on (n.year_id, n.department_id, n.stage, n.shift) = (p_year_id, x.department_id, x.stage_now, x.shift_now)
    where not exists (select 1 from public.grades g where g.student_id = x.id and g.subject_id = n.id and (g.kept_year is not null or g.kept_subject_id is not null))
  ), had as materialized ( -- ومادة اجتازها ولم تُثبَّت في مقابل
    select x.id, n.id as subject_id, n.term, n.k, n.same, n.twins
    from pairs x join public.grades g on g.student_id = x.old_id join public.subjects p on p.id = g.subject_id join names n on n.id = p.id
    where public.grade_final_mark(p, g) is not null and (not x.away or g.kept_year is not null or (p.term = 1 and x.first_term))
      and not exists (select 1 from public.grades q where q.student_id = x.id and q.kept_year is not null and q.kept_subject_id = case when g.kept_year is null then p.id else coalesce(g.kept_subject_id, p.id) end)
  ), ready as materialized (
    select distinct x.* from pairs x join todo t on t.id = x.id join had h on h.id = x.id
    where t.k = h.k and ((t.term = h.term and t.twins = 1 and h.twins = 1) or (t.same = 1 and h.same = 1))
       or t.untouched and (not x.away or t.term = 1)
          and not exists (select 1 from names n where n.k = t.k and (n.year_id, n.department_id, n.stage, n.shift) = (x.year_id, x.department_id, x.stage, x.shift))
          and not exists (select 1 from names n where n.k = h.k and (n.year_id, n.department_id, n.stage, n.shift) = (p_year_id, x.department_id, x.stage_now, x.shift_now))
  ), failed as materialized (
    select a.student_id from (select distinct x.year_id, x.department_id, x.stage, x.shift from ready x where not x.away) c
    cross join lateral public.annual_outcomes(c.year_id, c.department_id, c.stage, c.shift) a where a.outcome = 'fail'
  ), stale as materialized (
    select g.student_id as id, count(*)::int as n
    from public.subjects s join public.grades g on g.subject_id = s.id and g.kept_year is not null
    join public.subjects p on p.id = g.kept_subject_id
    left join public.grades q on q.subject_id = g.kept_subject_id and q.student_id = g.kept_student_id
    left join public.students o on o.id = g.kept_student_id and o.status = 'postponed' and q.kept_year is null
    cross join me
    where s.year_id = p_year_id and (me.every or s.department_id = me.dept)
      and (public.grade_final_mark(p, q) is distinct from g.final_override or (o.id is not null and not public.first_term_passed(o.id)))
    group by g.student_id
  ), waiting as (select x.id from ready x where x.away or x.old_id in (select f.student_id from failed f))
  select st.id, st.full_name, st.department_id, st.stage, st.shift, w.id is not null, coalesce(l.n, 0)
  from public.students st left join waiting w on w.id = st.id left join stale l on l.id = st.id
  where st.year_id = p_year_id and st.status = 'active' and (w.id is not null or l.id is not null)
  order by st.department_id, st.stage, st.shift desc, st.seq
$$;

-- ---------------------------------------------------------------------
-- 8) عرض متابعة الإنجاز
-- ---------------------------------------------------------------------

-- نسبة الإنجاز لكل مادة. تُحسب درجات الدور الأول مباشرة داخل الاستعلام (بقراءة الإعدادات مرة واحدة)
-- بدل استدعاء دوال الحساب لكل درجة، وهي نفس قواعد grade_total / grade_passed / grade_r2_total
create or replace view public.subject_progress with (security_invoker = true) as
select s.id as subject_id, s.year_id, s.department_id, s.stage, s.shift, s.term, s.status,
       coalesce(c.n_students, 0)::int as n_students,
       coalesce(c.n_complete, 0)::int as n_complete,
       coalesce(c.n_pass, 0)::int as n_pass,
       coalesce(c.n_fail, 0)::int as n_fail,
       coalesce(c.n_special, 0)::int as n_special,
       c.avg_total,
       s.r2_status,
       coalesce(c.n_r2_needed, 0)::int as n_r2_needed,
       coalesce(c.n_r2_done, 0)::int as n_r2_done,
       s.cw_status,
       coalesce(c.n_cw_complete, 0)::int as n_cw_complete,
       -- مستوفون للمادة من سنة سابقة: من طلبة الصف لا من طلبة المادة
       coalesce(c.n_kept, 0)::int as n_kept
from public.subjects s
cross join (select pass_mark from public.settings where id = 1) cfg
join (select id, case when label >= '2026-2027' then public.round1_barred_in(id) else '{}'::uuid[] end as barred
      from public.academic_years) yr on yr.id = s.year_id
-- offset 0 يمنع PostgreSQL من نقل الدالة إلى حساب كل طالب: بدونه تُستدعى مرة لكل طالب وعمود بدل مرة لكل مادة،
-- وتبطئ كل صفحات المتابعة عشر مرات (كانت كذلك من الإصدار 18 إلى 23)
cross join lateral (select public.kept_students(s.id) as ids offset 0) kept
left join lateral (
  select count(*) filter (where not k.kept) as n_students,
         count(*) filter (where not k.kept and (x.special is not null or x.total is not null)) as n_complete,
         count(*) filter (where x.passed) as n_pass,
         count(*) filter (where not x.passed) as n_fail,
         count(*) filter (where x.special is not null) as n_special,
         round(avg(x.total), 2) as avg_total,
         count(*) filter (where b.r2) as n_r2_needed,
         count(*) filter (where b.r2 and x.r2_done) as n_r2_done,
         count(*) filter (where not k.kept and x.cw_done) as n_cw_complete,
         count(*) filter (where k.kept) as n_kept
  from (
    select a.id, a.year_id, a.department_id, a.stage, a.shift from public.students a where a.status = 'active'
    union all
    select * from public.my_class_roster()
  ) st
  left join public.grades g on g.subject_id = s.id and g.student_id = st.id
  cross join lateral (select coalesce(st.id = any (kept.ids), false) as kept) k
  cross join lateral (
    select g.special,
           t.total,
           case when t.total is null then null
                else t.total >= cfg.pass_mark
                     and (s.final_min is null or coalesce(g.final_practical, 0) + coalesce(g.final_theory, 0) >= s.final_min)
           end as passed,
           (g.r2_special is not null
             or (g.subject_id is not null
                 and not (s.coursework_max - s.cw_practical_max > 0 and g.cw_theory is null)
                 and not (s.cw_practical_max > 0 and g.cw_practical is null)
                 and not (s.practical_max > 0 and g.r2_final_practical is null)
                 and not (s.final_max > 0 and g.r2_final_theory is null))) as r2_done,
           (not (s.coursework_max - s.cw_practical_max > 0 and g.cw_theory is null)
            and not (s.cw_practical_max > 0 and g.cw_practical is null)) as cw_done
    from (select case
            when g.subject_id is null or g.special is not null then null
            when (s.coursework_max - s.cw_practical_max > 0 and g.cw_theory is null)
              or (s.cw_practical_max > 0 and g.cw_practical is null)
              or (s.practical_max > 0 and g.final_practical is null)
              or (s.final_max > 0 and g.final_theory is null) then null
            else (select round(v)
                  from (select coalesce(g.cw_theory, 0) + coalesce(g.cw_practical, 0) + coalesce(g.final_practical, 0)
                             + coalesce(g.final_theory, 0) + coalesce(g.decision, 0) as v) q)
          end as total) t
  ) x
  -- له الدور الثاني: لم يجتز الأول، وليس راسباً فيه بحكم المادة 8
  cross join lateral (select (x.special is not null or not x.passed) and not (st.id = any (yr.barred)) as r2) b
  where st.year_id = s.year_id and st.department_id = s.department_id
    and st.stage = s.stage and st.shift = s.shift
) c on true;

-- ---------------------------------------------------------------------
-- 9) سياسات أمان الصفوف (RLS)
-- ---------------------------------------------------------------------

alter table public.departments    enable row level security;
alter table public.academic_years enable row level security;
alter table public.profiles       enable row level security;
alter table public.settings       enable row level security;
alter table public.students       enable row level security;
alter table public.subjects       enable row level security;
alter table public.grades         enable row level security;
alter table public.audit_log      enable row level security;
alter table public.curriculum     enable row level security;
alter table public.announcements  enable row level security;
alter table public.legacy_imports enable row level security;
-- جداول بوابة الطالب بلا سياسات: لا تُقرأ ولا تُكتب إلا عبر دوال البوابة
alter table public.portal_settings     enable row level security;
alter table public.portal_accounts     enable row level security;
alter table public.portal_sessions     enable row level security;
alter table public.portal_attempts     enable row level security;
alter table public.portal_publications enable row level security;
alter table public.portal_snapshots    enable row level security;
alter table public.announcement_views  enable row level security;
alter table public.push_config         enable row level security;
alter table public.push_devices        enable row level security;
alter table public.push_sends          enable row level security;
alter table public.push_queue          enable row level security;
alter table public.grade_appeals       enable row level security;
alter table public.carried_grades      enable row level security;
alter table public.mark_decisions      enable row level security;
alter table public.decision_grants     enable row level security;
drop policy if exists appeals_read on public.grade_appeals;
create policy appeals_read on public.grade_appeals for select to authenticated using (
  (select public.can_view_all())
  or ((select public.my_role()) = 'head'
      and exists (select 1 from public.students s where s.id = student_id and s.department_id = (select public.my_department())))
);

drop policy if exists legacy_imports_read on public.legacy_imports;
create policy legacy_imports_read on public.legacy_imports for select to authenticated using ((select public.is_super()));

drop policy if exists departments_read on public.departments;
create policy departments_read on public.departments for select to authenticated using ((select public.my_role()) is not null);
-- الإضافة والتعديل للإدارة العليا، والحذف (يزيل الطلبة والدرجات) لمدير النظام والعميد كما في صفحة الإعدادات
drop policy if exists departments_write on public.departments;
drop policy if exists departments_insert on public.departments;
create policy departments_insert on public.departments for insert to authenticated with check (public.is_super());
drop policy if exists departments_update on public.departments;
create policy departments_update on public.departments for update to authenticated using (public.is_super()) with check (public.is_super());
drop policy if exists departments_delete on public.departments;
create policy departments_delete on public.departments for delete to authenticated using (public.my_role() in ('admin','dean'));

drop policy if exists years_read on public.academic_years;
create policy years_read on public.academic_years for select to authenticated using ((select public.my_role()) is not null);
drop policy if exists years_write on public.academic_years;
drop policy if exists years_insert on public.academic_years;
create policy years_insert on public.academic_years for insert to authenticated with check (public.is_super());
drop policy if exists years_update on public.academic_years;
create policy years_update on public.academic_years for update to authenticated using (public.is_super()) with check (public.is_super());
drop policy if exists years_delete on public.academic_years;
create policy years_delete on public.academic_years for delete to authenticated using (public.my_role() in ('admin','dean'));

drop policy if exists profiles_read on public.profiles;
-- الحساب المعطّل يقرأ سجله وحده (فتعرف الواجهة أنه معطّل وتُخرجه)، ومن لا حساب له في النظام لا يقرأ شيئاً
create policy profiles_read on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.my_role()) is not null);

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using ((select public.my_role()) is not null);
drop policy if exists settings_write on public.settings;
create policy settings_write on public.settings for update to authenticated
  using (public.my_role() in ('admin','dean')) with check (public.my_role() in ('admin','dean'));

drop policy if exists students_read on public.students;
-- ملاحظة أداء: الدوال داخل (select …) تُحسب مرة واحدة للاستعلام كله وليس لكل صف
create policy students_read on public.students for select to authenticated using (
  (select public.can_view_all())
  or ((select public.my_role()) = 'head' and department_id = (select public.my_department()))
  -- التدريسي يقرأ طلبته بالدالة my_class_students؛ والقراءة المباشرة لنسخ الواجهة الأقدم من الإصدار 16 حتى تنتهي مهلتها
  or (not (select public.strict_mode()) and (year_id, department_id, stage, shift) in (select t.year_id, t.department_id, t.stage, t.shift from public.my_teacher_classes() t))
);
drop policy if exists students_insert on public.students;
create policy students_insert on public.students for insert to authenticated
  with check (public.can_manage_department(department_id));
drop policy if exists students_update on public.students;
create policy students_update on public.students for update to authenticated
  using (public.can_manage_department(department_id)) with check (public.can_manage_department(department_id));
drop policy if exists students_delete on public.students;
create policy students_delete on public.students for delete to authenticated
  using (public.can_manage_department(department_id));

drop policy if exists subjects_read on public.subjects;
create policy subjects_read on public.subjects for select to authenticated using (
  (select public.can_view_all())
  or ((select public.my_role()) = 'head' and department_id = (select public.my_department()))
  or ((select public.my_role()) is not null and (select auth.uid()) = any (teacher_ids))
);
drop policy if exists subjects_insert on public.subjects;
create policy subjects_insert on public.subjects for insert to authenticated
  with check (public.can_manage_department(department_id));
drop policy if exists subjects_update on public.subjects;
create policy subjects_update on public.subjects for update to authenticated
  using (public.can_manage_department(department_id)) with check (public.can_manage_department(department_id));
drop policy if exists subjects_delete on public.subjects;
create policy subjects_delete on public.subjects for delete to authenticated
  using (public.can_manage_department(department_id));

drop policy if exists grades_read on public.grades;
create policy grades_read on public.grades for select to authenticated
  using ((select public.can_view_all()) or subject_id = any ((select public.my_grade_subjects())::uuid[]));
drop policy if exists grades_insert on public.grades;
create policy grades_insert on public.grades for insert to authenticated
  with check (public.can_write_subject(subject_id));
drop policy if exists grades_update on public.grades;
create policy grades_update on public.grades for update to authenticated
  using (public.can_write_subject(subject_id)) with check (public.can_write_subject(subject_id));
drop policy if exists grades_delete on public.grades;
create policy grades_delete on public.grades for delete to authenticated
  using (public.can_write_subject(subject_id));

drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to authenticated
  using (public.can_read_announcement(announcements));
drop policy if exists announcements_insert on public.announcements;
create policy announcements_insert on public.announcements for insert to authenticated
  with check (public.is_super() or (public.my_role() = 'head' and department_id = public.my_department()));
drop policy if exists announcements_update on public.announcements;
create policy announcements_update on public.announcements for update to authenticated
  using (public.is_super() or (public.my_role() = 'head' and created_by = auth.uid()))
  with check (public.is_super() or (public.my_role() = 'head' and department_id = public.my_department()));
drop policy if exists announcements_delete on public.announcements;
create policy announcements_delete on public.announcements for delete to authenticated
  using (public.is_super() or (public.my_role() = 'head' and created_by = auth.uid()));

drop policy if exists curriculum_read on public.curriculum;
create policy curriculum_read on public.curriculum for select to authenticated using ((select public.my_role()) is not null);
drop policy if exists curriculum_write on public.curriculum;
create policy curriculum_write on public.curriculum for all to authenticated
  using (public.can_manage_department(department_id)) with check (public.can_manage_department(department_id));

-- درجات مواد التحميل: الإدارة واللجنة، ومقرر القسم لقسمه (الكتابة عبر الدوال فقط)
drop policy if exists carried_read on public.carried_grades;
create policy carried_read on public.carried_grades for select to authenticated using (
  (select public.can_view_all()) or ((select public.my_role()) = 'head' and exists (
    select 1 from public.subjects s where s.id = subject_id and s.department_id = (select public.my_department())))
);

-- درجات القرار: الإدارة واللجنة، ومقرر القسم لقسمه (الكتابة عبر الدوال فقط)
drop policy if exists decisions_read on public.mark_decisions;
create policy decisions_read on public.mark_decisions for select to authenticated using ((select public.can_view_all()) or (select public.my_role()) = 'head');
drop policy if exists decision_grants_read on public.decision_grants;
create policy decision_grants_read on public.decision_grants for select to authenticated using (
  (select public.can_view_all()) or ((select public.my_role()) = 'head' and exists (
    select 1 from public.subjects s where s.id = subject_id and s.department_id = (select public.my_department())))
);

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (
  (select public.can_view_all()) or ((select public.my_role()) = 'head' and department_id = (select public.my_department()))
);

-- ---------------------------------------------------------------------
-- 10) الصلاحيات على مستوى قاعدة البيانات
-- ---------------------------------------------------------------------

revoke all on all tables in schema public from anon;
revoke all on public.portal_settings, public.portal_accounts, public.portal_sessions, public.portal_attempts,
  public.portal_publications, public.portal_snapshots, public.announcement_views, public.portal_current_students,
  public.push_config, public.push_devices, public.push_sends, public.push_queue, public.push_ready_devices from anon, authenticated;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.departments, public.academic_years, public.students,
  public.subjects, public.grades, public.curriculum, public.announcements to authenticated;
grant select, update on public.settings to authenticated;
grant select on public.profiles, public.audit_log, public.subject_progress, public.legacy_imports to authenticated;
revoke insert, update, delete on public.profiles, public.audit_log, public.legacy_imports from authenticated;
-- طلبات إعادة النظر: القراءة حسب الصلاحية، والكتابة عبر الدوال فقط
grant select on public.grade_appeals to authenticated;
revoke insert, update, delete on public.grade_appeals from anon, authenticated;
grant select on public.carried_grades to authenticated;
revoke insert, update, delete, truncate on public.carried_grades from anon, authenticated;
grant select on public.mark_decisions, public.decision_grants to authenticated;
revoke insert, update, delete, truncate on public.mark_decisions, public.decision_grants from anon, authenticated;

-- لا يحتاجها التطبيق (إفراغ الجداول لا تمنعه سياسات الصفوف)
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public._create_user(text, text, text, text, uuid, text) from authenticated;
revoke execute on function public.create_first_admin(text, text, text), public.recover_admin(text, text) from authenticated;
revoke execute on function public.write_audit(text, text, text, uuid, text, jsonb) from authenticated;
revoke execute on function public.end_sessions(uuid, uuid) from authenticated;
revoke execute on function public.decision_left(public.mark_decisions, uuid), public.decision_title(public.mark_decisions),
  public.decision_grant_error(public.mark_decisions, public.subjects, public.students, public.grades, numeric, numeric, numeric),
  public.decision_audit(text, public.mark_decisions, jsonb, text) from authenticated;
revoke execute on function public.annual_outcomes(uuid, uuid, smallint, text), public.promotion_rows(uuid, jsonb), public.kept_rows(jsonb),
  public.first_term_passed(uuid) from authenticated;
grant execute on function
  public.my_role(), public.my_department(), public.is_super(), public.can_view_all(),
  public.can_manage_department(uuid), public.is_class_teacher(uuid, uuid, smallint, text),
  public.my_teacher_classes(), public.my_class_students(uuid, uuid, smallint, text), public.my_class_roster(), public.strict_mode(), public.my_grade_subjects(),
  public.can_write_subject(uuid), public.grade_edit_block_reason(uuid), public.grade_r2_block_reason(uuid),
  public.grade_cw_block_reason(uuid), public.my_coursework_grades(uuid[]), public.set_cw_status(uuid, text, text),
  public.apply_rounding(numeric), public.grade_total(public.subjects, public.grades),
  public.grade_r2_total(public.subjects, public.grades),
  public.grade_passed(public.subjects, public.grades),
  public.grade_r2_passed(public.subjects, public.grades),
  public.grades_hidden_for_me(uuid), public.can_read_announcement(public.announcements),
  public.log_client_event(text, text, jsonb),
  public.save_grades(uuid, jsonb, text),
  public.add_students(uuid, uuid, smallint, text, text[]),
  public.set_student_details(jsonb), public.schema_version(),
  public.round1_barred(uuid), public.round1_barred_in(uuid), public.set_year_exceptions(uuid, boolean, boolean),
  public.grade_final_passed(public.subjects, public.grades), public.carried_as_grade(public.carried_grades), public.carried_subject(public.subjects),
  public.carried_block_reason(uuid, boolean), public.save_carried_grade(uuid, uuid, uuid, jsonb, boolean),
  public.approve_carried_grades(jsonb), public.reopen_carried_grade(uuid, uuid, uuid, text), public.delete_carried_grade(uuid, uuid, uuid),
  public.save_decision(uuid, uuid, jsonb), public.delete_decision(uuid), public.propose_decision_grants(uuid, jsonb),
  public.remove_decision_grants(uuid, jsonb), public.approve_decision_grants(uuid, jsonb), public.revoke_decision_grants(uuid, jsonb, text),
  public.reorder_students(uuid[]),
  public.promote_students(uuid, uuid, jsonb, uuid[]), public.undo_promotion(uuid, uuid, smallint, text),
  public.keep_passed_subjects(jsonb), public.release_kept_subjects(jsonb, text), public.repeater_alerts(uuid), public.kept_students(uuid),
  public.set_subject_status(uuid, text, text, smallint),
  public.set_entry_open(boolean, uuid),
  public.copy_subjects(uuid, uuid, smallint, text, smallint, uuid, uuid, smallint, text, smallint, boolean),
  public.can_manage_role(text, uuid), public.can_manage_user(uuid),
  public.create_account(text, text, text, text, uuid, text),
  public.update_account(uuid, text, text, text, uuid, boolean),
  public.reset_password(uuid, text),
  public.delete_account(uuid),
  public.change_my_password(text, text),
  public.set_teacher_departments(uuid, uuid[]),
  public.verify_result(text), public.verified_result(text), public.grade_label(numeric, boolean),
  public.legacy_mode(),
  public.portal_can_manage(), public.portal_can_cards(uuid),
  public.portal_overview(uuid), public.portal_save_settings(boolean, text, text, text),
  public.portal_generate_accounts(uuid, uuid, smallint, text), public.portal_cards(uuid, uuid, smallint, text),
  public.portal_reset_code(uuid), public.portal_publish(jsonb),
  public.portal_unpublish(uuid, uuid, smallint, text, smallint, text),
  public.set_result_withheld(uuid, boolean, text),
  public.portal_link_history(uuid),
  public.portal_history_report(uuid, uuid), public.portal_link_pair(uuid, uuid),
  public.announcement_reach(), public.announcement_audience(),
  public.push_overview(), public.push_save(boolean, text), public.push_test(),
  public.appeal_respond(uuid, text, text), public.portal_set_appeals(boolean, text)
to authenticated;

-- دوال داخلية للبوابة لا تُستدعى مباشرة
revoke execute on function public.portal_payload(uuid), public.portal_session_account(text), public.portal_random_digits(int),
  public.portal_link_records(uuid), public.portal_appeal_json(public.grade_appeals), public.portal_weak_code(text, text),
  public.portal_announcements(uuid), public.announcement_targets(public.announcements, uuid, smallint, text, boolean),
  public.announcement_schedule(jsonb, text, uuid), public.announcement_lines(jsonb),
  public.push_exams(jsonb, uuid, smallint, text, jsonb), public.portal_carried(uuid), public.exam_names(text, text), public.push_message(uuid, text, text, text),
  public.portal_term_text(int), public.portal_stage_text(int), public.snapshot_news(text, jsonb, jsonb), public.push_published(uuid, text, int, jsonb),
  public.push_pending(), public.push_enqueue(), public.push_claim(int, boolean, int), public.push_report(jsonb),
  public.push_call(), public.push_tick(), public.push_setup(text, text, text, text, int)
  from public, anon, authenticated;
-- وظيفة الإرسال push
grant usage on schema public to service_role;
grant execute on function public.push_claim(int, boolean, int), public.push_report(jsonb), public.push_tick(), public.push_setup(text, text, text, text, int) to service_role;
-- واجهة الطالب: متاحة دون حساب في نظام اللجنة (التحقق برقم الدخول والرمز ثم برمز الجلسة)
grant execute on function public.portal_login(text, text), public.portal_me(text),
  public.portal_change_code(text, text, text), public.portal_logout(text), public.portal_clean(text),
  public.portal_appeal_create(text, uuid, smallint, text, text, text), public.portal_announcements_seen(text, jsonb),
  public.portal_push_save(text, jsonb), public.portal_push_remove(text)
to anon, authenticated;

-- صفحة التحقق من النتيجة عامة: يستطيع أي شخص يحمل رمز النتيجة التحقق منها دون حساب
grant usage on schema public to anon;
grant execute on function public.verify_result(text), public.verified_result(text) to anon;

-- ---------------------------------------------------------------------
-- 11) البيانات الأولية
-- ---------------------------------------------------------------------

insert into public.departments (name, code, has_evening, sort) values
  ('تقنيات التخدير',          'ANS', true,  1),
  ('تقنيات الأشعة والسونار',  'RAD', true,  2),
  ('تقنيات صناعة الأسنان',    'DEN', false, 3),
  ('تقنيات صحة المجتمع',      'CHT', true,  4),
  ('تقنيات التجميل والليزر',  'COS', false, 5)
on conflict (name) do nothing;

insert into public.academic_years (label) values ('2025-2026'), ('2026-2027')
on conflict (label) do nothing;

-- <plans> (مولَّد تلقائياً من scripts/plans_data.py — لا تعدّله يدوياً)
-- الخطط الدراسية الرسمية 2025-2026: التخدير، الأشعة والسونار، صناعة الأسنان، صحة المجتمع (المراحل الأربع)
insert into public.curriculum (department_id, stage, term, sort, name, name_en, category, language, theory_hours, practical_hours, units)
select d.id, v.stage, v.term, v.sort, v.name, v.name_en, v.category, v.language, v.th, v.pr, v.units
from public.departments d
cross join (values
  (1, 1, 1, 'الفيزياء الطبية 1', 'Medical Physics (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 2, 'التشريح 1', 'Anatomy (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 3, 'الفسلجة العامة 1', 'General Physiology (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 4, 'الكيمياء العامة', 'General Chemistry', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 5, 'البايولوجي', 'Biology', 'مساعدة', 'English', 2, 4, 4),
  (1, 1, 6, 'مبادئ الحاسوب', 'Computer Fundamentals', 'عامة', 'English', 1, 2, 2),
  (1, 1, 7, 'حقوق الانسان والديمقراطية', 'Human Rights and Democracy', 'عامة', 'العربية', 2, 0, 2),
  (1, 1, 8, 'المصطلحات الطبية 1', 'Medical Terminology (1)', 'عامة', 'English', 1, 0, 1),
  (1, 1, 9, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 1, 'الفيزياء الطبية 2', 'Medical Physics (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 2, 'التشريح 2', 'Anatomy (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 3, 'الفسلجة العامة 2', 'General Physiology (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 4, 'الكيمياء الحيوية', 'Biochemistry', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 5, 'المايكروبايولوجي', 'Microbiology', 'مساعدة', 'English', 2, 4, 4),
  (1, 2, 6, 'المصطلحات الطبية 2', 'Medical Terminology (2)', 'عامة', 'English', 1, 0, 1),
  (1, 2, 7, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (2, 1, 1, 'اسس التخدير 1', 'Basics of Anesthesia (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 2, 'اسس اجهزة التخدير 1', 'Basics of Anesthetic Equipment (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 3, 'الفسلجة التطبيقية 1', 'Applied Physiology (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 4, 'اسس الجراحة 1', 'Basics of Surgery (1)', 'تخصصية / اساسية', 'English', 1, 4, 3),
  (2, 1, 5, 'اسس الطب الباطني 1', 'Basics of Medicine (1)', 'مساعدة', 'English', 2, 4, 4),
  (2, 1, 6, 'الدوائيات 1', 'Pharmacology (1)', 'مساعدة', 'English', 2, 2, 3),
  (2, 1, 7, 'المصطلحات الطبية', 'Medical Terminology', 'عامة', 'English', 2, 0, 2),
  (2, 1, 8, 'تطبيقات الحاسوب', 'Computer Applications', 'عامة', 'English', 1, 2, 2),
  (2, 1, 9, 'جرائم نظام البعث في العراق', 'Crimes of the Baath Regime in Iraq', 'مساعدة', 'العربية', 2, 0, 2),
  (2, 1, 10, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (2, 2, 1, 'اسس التخدير 2', 'Basics of Anesthesia (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 2, 'اسس اجهزة التخدير 2', 'Basics of Anesthetic Equipment (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 3, 'الفسلجة التطبيقية 2', 'Applied Physiology (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 4, 'اسس الجراحة 2', 'Basics of Surgery (2)', 'تخصصية / اساسية', 'English', 1, 4, 3),
  (2, 2, 5, 'اسس الطب الباطني 2', 'Basics of Medicine (2)', 'مساعدة', 'English', 2, 4, 4),
  (2, 2, 6, 'الدوائيات 2', 'Pharmacology (2)', 'مساعدة', 'English', 2, 2, 3),
  (2, 2, 7, 'الاحصاء', 'Statistics', 'مساعدة', 'English', 1, 2, 2),
  (2, 2, 8, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (3, 1, 1, 'التخدير 1', 'Anesthesia (1)', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (3, 1, 2, 'اسس العناية المركزة 1', 'Basics of Intensive Care (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 1, 3, 'تقنيات أجهزة التخدير 1', 'Anaesthetic Equipment Technology (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 1, 4, 'الطب الباطني 1', 'Medicine (1)', 'مساعدة', 'English', 2, 4, 4),
  (3, 1, 5, 'الجراحة 1', 'Surgery (1)', 'تخصصية / اساسية', 'English', 1, 3, 2),
  (3, 2, 1, 'التخدير 2', 'Anesthesia (2)', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (3, 2, 2, 'اسس العناية المركزة 2', 'Basics of Intensive Care (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 2, 3, 'تقنيات أجهزة التخدير 2', 'Anaesthetic Equipment Technology (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 2, 4, 'الطب الباطني 2', 'Medicine (2)', 'مساعدة', 'English', 2, 4, 4),
  (3, 2, 5, 'الجراحة 2', 'Surgery (2)', 'تخصصية / اساسية', 'English', 1, 3, 2),
  (4, 1, 1, 'تخدير متقدم 1', 'Advanced Anesthesia (1)', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (4, 1, 2, 'تقنية اجهزة التخدير المتقدم 1', 'Advanced Anaesthetic Equipment Technology (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 1, 3, 'تقنيات العناية المركزة 1', 'Intensive Care Technology (1)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 1, 4, 'الطب الباطني المتقدم 1', 'Advanced Medicine (1)', 'تخصصية / اساسية', 'English', 2, 3, 3),
  (4, 1, 5, 'طب الالم', 'Pain Medicine', 'مساعدة', 'English', 2, 3, 3),
  (4, 1, 6, 'اخلاقيات المهنة', 'Professional Ethics', 'مساعدة', 'العربية', 2, 0, 2),
  (4, 2, 1, 'تخدير متقدم 2', 'Advanced Anesthesia (2)', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (4, 2, 2, 'تقنية اجهزة التخدير المتقدم 2', 'Advanced Anaesthetic Equipment Technology (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 3, 'تقنيات العناية المركزة 2', 'Intensive Care Technology (2)', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 4, 'الطب الباطني المتقدم 2', 'Advanced Medicine (2)', 'تخصصية / اساسية', 'English', 2, 3, 3),
  (4, 2, 5, 'طب الطوارئ', 'Emergency Medicine', 'مساعدة', 'English', 2, 3, 3),
  (4, 2, 6, 'مشروع التخرج', 'Graduation Project', 'مساعدة', 'English', 0, 6, 4)
) as v(stage, term, sort, name, name_en, category, language, th, pr, units)
where d.code = 'ANS'
on conflict (department_id, stage, term, name) do nothing;

insert into public.curriculum (department_id, stage, term, sort, name, name_en, category, language, theory_hours, practical_hours, units)
select d.id, v.stage, v.term, v.sort, v.name, v.name_en, v.category, v.language, v.th, v.pr, v.units
from public.departments d
cross join (values
  (1, 1, 1, 'تشريح الهيكل العظمي', 'Anatomy of Skeleton', 'تخصصية', 'English', 2, 3, 3),
  (1, 1, 2, 'الفيزياء العامة', 'General Physics', 'مساعدة', 'English', 2, 3, 3),
  (1, 1, 3, 'علم الفسلجة العام', 'General Physiology', 'مساعدة', 'English', 2, 3, 3),
  (1, 1, 4, 'البايولوجي', 'Biology', 'مساعدة', 'English', 2, 3, 3),
  (1, 1, 5, 'الكيمياء العامة', 'General Chemistry', 'مساعدة', 'English', 2, 3, 3),
  (1, 1, 6, 'مبادئ الحاسوب', 'Computer Fundamentals', 'عامة', 'English', 1, 2, 2),
  (1, 1, 7, 'حقوق الانسان والديمقراطية', 'Human Rights and Democracy', 'عامة', 'العربية', 2, 0, 2),
  (1, 1, 8, 'المصطلحات الطبية 1', 'Medical Terminology (1)', 'عامة', 'English', 1, 0, 1),
  (1, 1, 9, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 1, 'تشريح اجهزة الجسم', 'Anatomy of Body Systems', 'تخصصية', 'English', 2, 3, 3),
  (1, 2, 2, 'فيزياء الذرة', 'Physics of Atom', 'مساعدة', 'English', 2, 3, 3),
  (1, 2, 3, 'علم الفسلجة الوظيفي', 'Systemic Physiology', 'مساعدة', 'English', 2, 3, 3),
  (1, 2, 4, 'البايولوجي الاشعاعي', 'Radiobiology', 'مساعدة', 'English', 2, 4, 4),
  (1, 2, 5, 'اسس التمريض', 'Principles of Nursing', 'مساعدة', 'English', 2, 4, 4),
  (1, 2, 6, 'المصطلحات الطبية 2', 'Medical Terminology (2)', 'عامة', 'English', 1, 0, 1),
  (1, 2, 7, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (2, 1, 1, 'تقنيات الاجهزة الشعاعية التقليدية', 'Conventional Radiological Equipment Techniques', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 2, 'تقنيات التصوير الشعاعي للاطراف العليا', 'Radiographic Techniques for Upper Limbs', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 3, 'فحوصات شعاعية خاصة للجهاز الهضمي والعظام', 'Special Radiological Procedures of GIT and Bones', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 4, 'التشريح الشعاعي للرأس والاطراف العليا', 'Radiological Anatomy of Head and Upper Limbs', 'تخصصية', 'English', 2, 4, 4),
  (2, 1, 5, 'اساسيات الفيزياء الشعاعية', 'Fundamentals of Radio-physics', 'مساعدة', 'English', 2, 3, 3),
  (2, 1, 6, 'اساسيات الوقاية من الاشعاع', 'Fundamentals of Radiation Protection', 'مساعدة', 'English', 2, 3, 3),
  (2, 1, 7, 'تطبيقات الحاسوب', 'Computer Applications', 'عامة', 'English', 1, 2, 2),
  (2, 1, 8, 'جرائم نظام البعث في العراق', 'Crimes of the Baath Regime in Iraq', 'عامة', 'العربية', 2, 0, 2),
  (2, 1, 9, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (2, 2, 1, 'تقنيات أجهزة التصوير المقطعي المحوسب', 'Computed Tomography Equipment Techniques', 'تخصصية', 'English', 2, 5, 4),
  (2, 2, 2, 'تقنيات التصوير الشعاعي للاطراف السفلى', 'Radiographic Techniques for Lower Limbs', 'تخصصية', 'English', 2, 5, 4),
  (2, 2, 3, 'فحوصات شعاعية خاصة للجهاز الصفراوي والتناسلي', 'Special Radiological Procedures of Biliary and Reproductive System', 'تخصصية', 'English', 2, 5, 4),
  (2, 2, 4, 'التشريح الشعاعي للاطراف السفلى', 'Radiological Anatomy of Lower Limbs', 'تخصصية', 'English', 2, 4, 4),
  (2, 2, 5, 'فيزياء التصوير المقطعي المحوسب', 'Physics of Computed Tomography', 'مساعدة', 'English', 2, 3, 3),
  (2, 2, 6, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (3, 1, 1, 'تقنيات أجهزة الرنين المغناطيسي', 'MRI Equipment Techniques', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 2, 'تقنيات التصوير الشعاعي للرأس والعمود الفقري', 'Radiographic Techniques for Head and Spinal Cord', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 3, 'فحوصات شعاعية خاصة للرأس والثدي والجهاز التنفسي', 'Special Radiological Procedures of Head, Breast and Respiratory System', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 4, 'التشريح الشعاعي للدماغ والعمود الفقري', 'Radiological Anatomy of Brain and Spinal Column', 'تخصصية', 'English', 2, 2, 3),
  (3, 1, 5, 'علم الأمراض العام', 'General Pathology', 'مساعدة', 'English', 2, 2, 3),
  (3, 1, 6, 'فيزياء الرنين المغناطيسي', 'Physics of Magnetic Resonance', 'مساعدة', 'English', 1, 3, 2),
  (3, 1, 7, 'مخاطر الإشعاع البايولوجية', 'Biological Radiation Hazards', 'مساعدة', 'English', 2, 3, 3),
  (3, 2, 1, 'تقنيات أجهزة السونار', 'Ultrasound Equipment Techniques', 'تخصصية', 'English', 2, 4, 4),
  (3, 2, 2, 'تقنيات التصوير الشعاعي للصدر والبطن', 'Radiographic Techniques of Thorax and Abdomen', 'تخصصية', 'English', 2, 4, 4),
  (3, 2, 3, 'فحوصات شعاعية خاصة لجهاز القلب والأوعية الدموية والجهاز العصبي', 'Special Radiological Procedures of Cardiovascular and Central Nervous System', 'تخصصية', 'English', 2, 4, 4),
  (3, 2, 4, 'التشريح الشعاعي للصدر والبطن', 'Radiological Anatomy of Thorax and Abdomen', 'تخصصية', 'English', 2, 2, 3),
  (3, 2, 5, 'علم الأمراض الوظيفي', 'Systemic Pathology', 'مساعدة', 'English', 2, 2, 3),
  (3, 2, 6, 'فيزياء الامواج فوق الصوتية', 'Physics of Ultrasound', 'مساعدة', 'English', 1, 3, 2),
  (4, 1, 1, 'التصوير المقطعي المحوسب للرأس والعمود الفقري', 'CT Imaging of Head and Spinal Cord', 'تخصصية', 'English', 2, 5, 4),
  (4, 1, 2, 'مبادئ التصوير بالرنين المغناطيسي وفحوصات الرأس', 'MRI Principles and Head Exam', 'تخصصية', 'English', 2, 5, 4),
  (4, 1, 3, 'التصوير بالموجات فوق الصوتية للبطن', 'Abdominal Ultrasound Imaging', 'تخصصية', 'English', 2, 5, 4),
  (4, 1, 4, 'طب الامراض الباطنية', 'Medicine of Internal Diseases', 'مساعدة', 'English', 2, 3, 3),
  (4, 1, 5, 'الاحصاء الحيوي وتطبيقات الحاسوب', 'Biostatistics and Computer Applications', 'مساعدة', 'English', 2, 4, 4),
  (4, 2, 1, 'التصوير المقطعي المحوسب للصدر والبطن والحوض', 'CT Imaging of Chest, Abdomen and Pelvis', 'تخصصية', 'English', 2, 5, 4),
  (4, 2, 2, 'التصوير بالرنين المغناطيسي للجهاز العضلي والعظمي والبطن والحوض', 'MRI of Musculoskeletal System, Abdomen and Pelvis', 'تخصصية', 'English', 2, 5, 4),
  (4, 2, 3, 'التصوير بالموجات فوق الصوتية للأمراض النسائية والتوليد', 'Obstetric and Gynecologic Ultrasound Imaging', 'تخصصية', 'English', 2, 5, 4),
  (4, 2, 4, 'طب الامراض الجراحية', 'Medicine of Surgical Diseases', 'مساعدة', 'English', 2, 3, 3),
  (4, 2, 5, 'اخلاقيات المهنة', 'Professional Ethics', 'عامة', 'العربية', 2, 0, 2),
  (4, 2, 6, 'مشروع التخرج', 'Graduation Project', 'تخصصية', 'English', 0, 6, 4)
) as v(stage, term, sort, name, name_en, category, language, th, pr, units)
where d.code = 'RAD'
on conflict (department_id, stage, term, name) do nothing;

insert into public.curriculum (department_id, stage, term, sort, name, name_en, category, language, theory_hours, practical_hours, units)
select d.id, v.stage, v.term, v.sort, v.name, v.name_en, v.category, v.language, v.th, v.pr, v.units
from public.departments d
cross join (values
  (1, 1, 1, 'المادة السنية (أساسي)', 'Dental Materials (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (1, 1, 2, 'تقنيات أجهزة الأسنان (أساسي)', 'Dental Equipment Technologies (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (1, 1, 3, 'تشريح الأسنان (أساسي)', 'Dental Anatomy (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (1, 1, 4, 'السلامة المهنية', 'Occupational Safety', 'تخصصية', 'English', 2, 0, 2),
  (1, 1, 5, 'المصطلحات الطبية 1', 'Medical Terms (1)', 'عامة', 'English', 1, 0, 1),
  (1, 1, 6, 'حقوق الانسان والديمقراطية', 'Human Rights and Democracy', 'عامة', 'العربية', 2, 0, 2),
  (1, 1, 7, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 1, 'المادة السنية (متوسط)', 'Dental Materials (Intermediate)', 'تخصصية', 'English', 2, 5, 4),
  (1, 2, 2, 'تقنيات أجهزة الأسنان (متقدم)', 'Dental Equipment Technologies (Advanced)', 'تخصصية', 'English', 2, 5, 4),
  (1, 2, 3, 'تشريح الأسنان (متقدم)', 'Dental Anatomy (Advanced)', 'تخصصية', 'English', 2, 5, 4),
  (1, 2, 4, 'فيزياء عامة', 'General Physics', 'مساعدة', 'English', 2, 4, 4),
  (1, 2, 5, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 6, 'مبادئ الحاسوب', 'Computer Fundamentals', 'عامة', 'العربية', 1, 2, 2),
  (1, 2, 7, 'المصطلحات الطبية 2', 'Medical Terms (2)', 'عامة', 'English', 1, 0, 1),
  (2, 1, 1, 'المادة السنية (متقدم)', 'Dental Materials (Advanced)', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 2, 'الطقم الكامل (أساسي)', 'Complete Denture (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 3, 'التيجان (أساسي)', 'Crowns (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (2, 1, 4, 'انسجة الفم', 'Oral Histology', 'مساعدة', 'English', 2, 3, 3),
  (2, 1, 5, 'كيمياء (أساسي)', 'Chemistry (Basic)', 'مساعدة', 'English', 2, 4, 4),
  (2, 1, 6, 'جرائم نظام البعث في العراق', 'Crimes of the Baath Regime in Iraq', 'عامة', 'العربية', 2, 0, 2),
  (2, 1, 7, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (2, 2, 1, 'الطقم الجزئي المتحرك (أساسي)', 'Removable Partial Denture (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (2, 2, 2, 'التيجان (متقدم)', 'Crowns (Advanced)', 'تخصصية', 'English', 2, 5, 4),
  (2, 2, 3, 'فسلجة الفم', 'Oral Physiology', 'مساعدة', 'English', 2, 4, 4),
  (2, 2, 4, 'تشريح الرأس والرقبة', 'Anatomy of Head and Neck', 'مساعدة', 'English', 2, 4, 4),
  (2, 2, 5, 'كيمياء (متقدم)', 'Chemistry (Advanced)', 'مساعدة', 'English', 2, 4, 4),
  (2, 2, 6, 'اللغة العربية 2', 'Arabic Language (2)', 'عامة', 'العربية', 1, 0, 1),
  (2, 2, 7, 'تطبيقات الحاسوب', 'Computer Applications', 'عامة', 'العربية', 1, 2, 2),
  (3, 1, 1, 'الطقم الجزئي المتحرك (متوسط)', 'Removable Partial Denture (Intermediate)', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 2, 'الطقم الكامل (متوسط)', 'Complete Denture (Intermediate)', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 3, 'الجسور (أساسي)', 'Bridge (Basic)', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 4, 'تقويم الأسنان (أساسي)', 'Orthodontic (Basic)', 'تخصصية', 'English', 2, 4, 4),
  (3, 1, 5, 'امراض الفم', 'Oral Pathology', 'مساعدة', 'English', 1, 2, 2),
  (3, 2, 1, 'الجسور (متقدم)', 'Bridge (Advanced)', 'تخصصية', 'English', 2, 5, 4),
  (3, 2, 2, 'تعويضات الوجه والفكين (أساسي)', 'Maxillofacial Prosthesis (Basic)', 'تخصصية', 'English', 2, 5, 4),
  (3, 2, 3, 'تقويم الأسنان (متوسط)', 'Orthodontic (Intermediate)', 'تخصصية', 'English', 2, 5, 4),
  (3, 2, 4, 'بكتيريا الفم', 'Oral Bacteriology', 'مساعدة', 'English', 2, 3, 3),
  (3, 2, 5, 'طرائق البحث', 'Research Methods', 'عامة', 'English', 1, 0, 1),
  (4, 1, 1, 'الطقم الجزئي المتحرك (متقدم 1)', 'Removable Partial Denture (Advanced 1)', 'تخصصية', 'English', 2, 4, 4),
  (4, 1, 2, 'الطقم الكامل (متقدم 1)', 'Complete Denture (Advanced 1)', 'تخصصية', 'English', 2, 4, 4),
  (4, 1, 3, 'التيجان والجسور (أساسي)', 'Crown and Bridge (Basic)', 'تخصصية', 'English', 2, 4, 4),
  (4, 1, 4, 'تقويم الأسنان (متقدم 1)', 'Orthodontic (Advanced 1)', 'تخصصية', 'English', 2, 4, 4),
  (4, 1, 5, 'تعويضات الوجه والفكين (متوسط)', 'Maxillofacial Prosthesis (Intermediate)', 'تخصصية', 'English', 2, 4, 4),
  (4, 1, 6, 'زراعة الأسنان', 'Dental Implant', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 1, 'الطقم الجزئي المتحرك (متقدم 2)', 'Removable Partial Denture (Advanced 2)', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 2, 'الطقم الكامل (متقدم 2)', 'Complete Denture (Advanced 2)', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 3, 'التيجان والجسور (متقدم)', 'Crown and Bridge (Advanced)', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 4, 'تقويم الأسنان (متقدم 2)', 'Orthodontic (Advanced 2)', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 5, 'تعويضات الوجه والفكين (متقدم)', 'Maxillofacial Prosthesis (Advanced)', 'تخصصية', 'English', 2, 4, 4),
  (4, 2, 6, 'اخلاقيات المهنة', 'Professional Ethics', 'عامة', 'العربية', 2, 0, 2),
  (4, 2, 7, 'مشروع التخرج', 'Graduation Project', 'تخصصية', 'English', 0, 6, 4)
) as v(stage, term, sort, name, name_en, category, language, th, pr, units)
where d.code = 'DEN'
on conflict (department_id, stage, term, name) do nothing;

insert into public.curriculum (department_id, stage, term, sort, name, name_en, category, language, theory_hours, practical_hours, units)
select d.id, v.stage, v.term, v.sort, v.name, v.name_en, v.category, v.language, v.th, v.pr, v.units
from public.departments d
cross join (values
  (1, 1, 1, 'تقنيات الأجهزة الطبية', 'Techniques for Medical Device', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 2, 'علم الاحياء المجهرية الطبية 1', 'Medical Microbiology 1', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (1, 1, 3, 'مبادئ صحة المجتمع 1', 'Principles of Community Health 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 4, 'الكيمياء السريرية 1', 'Clinical Chemistry 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 5, 'التشريح العام 1', 'General Anatomy 1', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (1, 1, 6, 'علم وظائف الاعضاء 1', 'Physiology 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 1, 7, 'مصطلحات طبية', 'Medical Terminology (1)', 'عامة', 'English', 1, 0, 1),
  (1, 1, 8, 'حقوق الانسان والديمقراطية', 'Human Rights and Democracy', 'عامة', 'العربية', 2, 0, 2),
  (1, 1, 9, 'اللغة العربية', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 1, 'علم الاحياء المجهرية الطبية 2', 'Medical Microbiology 2', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (1, 2, 2, 'مبادئ صحة المجتمع 2', 'Principles of Community Health 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 3, 'الكيمياء السريرية 2', 'Clinical Chemistry 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 4, 'التشريح العام 2', 'General Anatomy 2', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (1, 2, 5, 'علم وظائف الاعضاء 2', 'Physiology 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (1, 2, 6, 'اللغة العربية', 'Arabic Language', 'عامة', 'العربية', 1, 0, 1),
  (1, 2, 7, 'مبادئ الحاسوب', 'Computer Fundamentals', 'عامة', 'العربية', 1, 2, 2),
  (1, 2, 8, 'مصطلحات طبية 2', 'Medical Terminology (2)', 'عامة', 'English', 1, 0, 1),
  (2, 1, 1, 'علم التغذية 1', 'Nutrition 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 2, 'امراض انتقالية 1', 'Communicable Diseases 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 3, 'علم الدوائيات 1', 'Pharmacology 1', 'تخصصية / مساعدة', 'English', 2, 2, 3),
  (2, 1, 4, 'علم الوبائيات 1', 'Epidemiology 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 5, 'صحة بيئة 1', 'Environmental Health 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 1, 6, 'تطبيقات الحاسوب', 'Computer Applications', 'عامة', 'العربية', 1, 2, 2),
  (2, 1, 7, 'جرائم نظام البعث في العراق', 'Crimes of the Baath Regime in Iraq', 'عامة', 'العربية', 2, 0, 2),
  (2, 1, 8, 'اللغة العربية 1', 'Arabic Language (1)', 'عامة', 'العربية', 1, 0, 1),
  (2, 2, 1, 'علم التغذية 2', 'Nutrition 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 2, 'امراض انتقالية 2', 'Communicable Diseases 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 3, 'علم الدوائيات 2', 'Pharmacology 2', 'تخصصية / مساعدة', 'English', 2, 2, 3),
  (2, 2, 4, 'علم الوبائيات 2', 'Epidemiology 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 5, 'إحصاء طبي حياتي', 'Biostatistics', 'تخصصية / اساسية', 'English', 2, 2, 3),
  (2, 2, 6, 'صحة بيئة 2', 'Environmental Health 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (2, 2, 7, 'اللغة العربية', 'Arabic Language', 'عامة', 'العربية', 1, 0, 1),
  (3, 1, 1, 'القوانين والرقابة الصحية', 'Health Laws and Supervision', 'تخصصية / اساسية', 'العربية', 2, 4, 4),
  (3, 1, 2, 'التلوث البيئي', 'Environmental Pollution', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 1, 3, 'علم الحشرات الطبية', 'Medical Entomology', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (3, 1, 4, 'الاحصاء الحياتي المتقدم 1', 'Advanced Vital Statistics 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 1, 5, 'امراض مزمنة 1', 'Chronic Diseases 1', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (3, 2, 1, 'علم السموم', 'Toxicology', 'تخصصية / اساسية', 'English', 2, 2, 3),
  (3, 2, 2, 'طرق بحث', 'Methodology', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 2, 3, 'مسح صحي', 'Health Survey', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 2, 4, 'الإدارة الصحية', 'Health Management', 'تخصصية / مساعدة', 'English', 2, 0, 2),
  (3, 2, 5, 'الاحصاء الحياتي المتقدم 2', 'Advanced Vital Statistics 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (3, 2, 6, 'امراض مزمنة 2', 'Chronic Diseases 2', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (4, 1, 1, 'خدمات صحة المجتمع 1', 'Community Health Services 1', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (4, 1, 2, 'الصحة والسلامة المهنية 1', 'Occupational Health 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 1, 3, 'علم الوبائيات السريرية 1', 'Clinical Epidemiology 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 1, 4, 'التثقيف الصحي', 'Health Education', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (4, 1, 5, 'الامراض غير الانتقالية 1', 'Non Communicable Diseases 1', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 1, 6, 'الصحة الدولية', 'International Health', 'تخصصية / مساعدة', 'English', 2, 4, 4),
  (4, 2, 1, 'خدمات صحة المجتمع 2', 'Community Health Services 2', 'تخصصية / اساسية', 'English', 2, 5, 4),
  (4, 2, 2, 'الصحة والسلامة المهنية 2', 'Occupational Health 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 3, 'السيطرة على الامراض الانتقالية', 'Control of Communicable Diseases', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 4, 'علم الوبائيات السريرية 2', 'Clinical Epidemiology 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 5, 'الامراض غير الانتقالية 2', 'Non Communicable Diseases 2', 'تخصصية / اساسية', 'English', 2, 4, 4),
  (4, 2, 6, 'مشروع بحث', 'Research Project', 'تخصصية / مساعدة', 'English', 0, 6, 4),
  (4, 2, 7, 'اخلاقيات المهنة', 'Professional Ethics', 'عامة', 'العربية', 2, 0, 2)
) as v(stage, term, sort, name, name_en, category, language, th, pr, units)
where d.code = 'CHT'
on conflict (department_id, stage, term, name) do nothing;
-- </plans>

insert into public.settings (id, current_year_id)
values (1, (select id from public.academic_years where label = '2026-2027'))
on conflict (id) do nothing;

-- الإصدار 13: جبر الكسور والمعدل الموزون قاعدتان ثابتتان، فيُضبط الإعدادان القديمان عليهما (لا أثر له إن كانا كذلك)
update public.settings set rounding = 'round', average_mode = 'weighted' where id = 1 and (rounding, average_mode) is distinct from ('round', 'weighted');

-- بوابة الطالب: ربط سجلات الطلبة في السنوات الأخرى بحساباتهم الموجودة ليروا كل مراحلهم (آمن عند إعادة التشغيل،
-- ولا أثر له إن لم تُنشأ حسابات بعد). يظهر العدد في نتيجة التشغيل.
select public.portal_link_records(null) as "سجلات رُبطت بحسابات الطلبة";

-- ---------------------------------------------------------------------
-- 12) أول حساب مدير نظام
--     غيّر اسم المستخدم وكلمة المرور ثم أزل علامتي التعليق (--) وشغّل السطر:
-- ---------------------------------------------------------------------
-- select public.create_first_admin('admin', 'ضع-كلمة-مرور-قوية', 'مدير النظام');

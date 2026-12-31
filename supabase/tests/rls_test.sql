-- اختبارات الصلاحيات وقواعد العمل — تُشغَّل عبر supabase/tests/run.sh
\set ON_ERROR_STOP 1
\pset pager off
\pset tuples_only on
\o /dev/null
set client_min_messages = warning;

create schema t;
grant usage on schema t to authenticated, anon;
create function t.expect_error(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like then
      raise exception 'TEST FAIL: expected error like "%", got: %', p_like, sqlerrm;
    end if;
    return;
  end;
  raise exception 'TEST FAIL: expected error like "%" but succeeded: %', p_like, p_sql;
end $$;
create function t.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then raise exception 'TEST FAIL: %', p_msg; end if;
end $$;
grant execute on all functions in schema t to authenticated, anon;

-- ===== التهيئة =====
select public.create_first_admin('admin', 'secret123', 'مدير النظام') as admin_id \gset
select t.ok((select count(*) = 1 from auth.users where email = 'admin@exam.local'
             and encrypted_password = extensions.crypt('secret123', encrypted_password)), 'admin password hash');
select t.ok((select count(*) = 1 from auth.identities where user_id = :'admin_id'), 'admin identity');
select t.expect_error($$select public.create_first_admin('admin2','secret123','x')$$, '%مسبقاً%');

select id as y from public.academic_years where label = '2026-2027' \gset
select id as rad from public.departments where code = 'RAD' \gset
select id as ans from public.departments where code = 'ANS' \gset

\set as_admin 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''admin_id'')::text, false); set role authenticated;'
:as_admin

select t.ok(public.my_role() = 'admin', 'admin role');
select public.create_account('dean', 'secret123', 'العميد', 'dean') as dean_id \gset
select public.create_account('asst', 'secret123', 'معاون العميد', 'assistant_dean') as asst_id \gset
select public.create_account('cmt', 'secret123', 'عضو اللجنة', 'committee') as cmt_id \gset
select public.create_account('radhead', 'secret123', 'مقرر الأشعة', 'head', :'rad') as radhead_id \gset
select public.create_account('anshead', 'secret123', 'مقرر التخدير', 'head', :'ans') as anshead_id \gset
select public.create_account('tch1', 'secret123', 'تدريسي الأشعة', 'teacher', :'rad', 'م.م') as t1_id \gset
select public.create_account('tch2', 'secret123', 'تدريسي التخدير', 'teacher', :'ans') as t2_id \gset
select t.expect_error($$select public.create_account('tch1','secret123','مكرر','teacher')$$, '%مستخدم مسبقاً%');
select t.expect_error($$select public.create_account('ب','secret123','اسم','teacher')$$, '%اسم المستخدم%');
select t.expect_error($$select public.create_account('okname','1234567','اسم','teacher')$$, '%8 أحرف%');
select t.expect_error($$select public.create_account('nohead','secret123','بدون قسم','head')$$, '%تحديد القسم%');

\set as_dean 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''dean_id'')::text, false); set role authenticated;'
\set as_asst 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''asst_id'')::text, false); set role authenticated;'
\set as_cmt 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''cmt_id'')::text, false); set role authenticated;'
\set as_radhead 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''radhead_id'')::text, false); set role authenticated;'
\set as_anshead 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''anshead_id'')::text, false); set role authenticated;'
\set as_t1 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''t1_id'')::text, false); set role authenticated;'
\set as_t2 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''t2_id'')::text, false); set role authenticated;'

-- ===== إنشاء الحسابات حسب الدور =====
:as_dean
select t.expect_error($$select public.create_account('admin3','secret123','مدير آخر','admin')$$, '%صلاحية%');
:as_radhead
select public.create_account('tch3', 'secret123', 'تدريسي جديد', 'teacher', :'ans') as t3_id \gset
select t.ok((select department_id from public.profiles where id = :'t3_id') = :'rad', 'head-created teacher forced into head dept');
select t.expect_error($$select public.create_account('h9','secret123','مقرر','head')$$, '%صلاحية%');
select t.expect_error(format($$select public.reset_password(%L,'newpass1')$$, :'t2_id'), '%صلاحية%');
select public.reset_password(:'t3_id', 'newpass1');
:as_t1
select t.expect_error($$select public.create_account('tch9','secret123','تدريسي','teacher')$$, '%صلاحية%');

-- ===== الطلبة =====
:as_radhead
select t.ok((public.add_students(:'y', :'rad', 2::smallint, 'morning',
  array['احمد كريم  جواد', 'زينب علي حسين', '', 'مريم سعد كاظم', 'احمد كريم جواد']) ->> 'added')::int = 3, 'add 3 students, skip blank+dup');
select t.ok((select array_agg(full_name order by seq) from public.students where department_id = :'rad')
            = array['احمد كريم جواد','زينب علي حسين','مريم سعد كاظم'], 'paste order kept & names normalised');
select t.ok((public.add_students(:'y', :'rad', 2::smallint, 'morning', array['علي كريم جواد']) ->> 'added')::int = 1, 'append');
select t.ok((select max(seq) from public.students where department_id = :'rad') = 4, 'seq continues');
:as_anshead
select t.expect_error(format($$select public.add_students(%L, %L, 2::smallint, 'morning', array['x y z'])$$, :'y', :'rad'), '%صلاحية%');
select t.ok((select count(*) from public.students where department_id = :'rad') = 0, 'ANS head cannot read RAD students');

-- ===== الجنس والرقم الجامعي (الإصدار 12) =====
:as_radhead
select t.ok(public.schema_version() = 24, 'schema version');
select id as st1 from public.students where department_id = :'rad' and seq = 1 \gset
select id as st2 from public.students where department_id = :'rad' and seq = 2 \gset
select t.ok(public.set_student_details(jsonb_build_array(
  jsonb_build_object('id', :'st1', 'gender', 'male', 'student_no', ' 20250001 '),
  jsonb_build_object('id', :'st2', 'gender', 'female'))) = 2, 'details saved in one call');
select t.ok((select (gender, student_no) = ('male', '20250001') from public.students where id = :'st1'), 'gender and trimmed number');
-- الحقل غير المرسل يبقى كما هو، وما لم يتغير لا يُعد تعديلاً
select t.ok(public.set_student_details(jsonb_build_array(
  jsonb_build_object('id', :'st1', 'gender', 'male'), jsonb_build_object('id', :'st2', 'student_no', '20250002'))) = 1, 'only real changes counted');
select t.ok((select student_no from public.students where id = :'st1') = '20250001', 'number kept when not sent');
select t.ok((select count(*) from public.audit_log where action = 'student.details') = 2, 'one audit entry per call');
select t.ok((select details -> 'changes' -> 0 -> 'old' ->> 'gender' is null and details -> 'changes' -> 0 -> 'new' ->> 'gender' is not null
             from public.audit_log where action = 'student.details' order by id limit 1), 'audit keeps old and new values');
select t.expect_error(format($$select public.set_student_details('[{"id":"%s","gender":"x"}]')$$, :'st1'), '%students_gender_check%');
-- التعديل المفرد للجنس يُسجَّل أيضاً
update public.students set gender = null where id = :'st2';
select t.ok((select count(*) from public.audit_log where action = 'student.update' and entity_id = :'st2') = 1, 'single gender change audited');
update public.students set gender = 'female' where id = :'st2';
:as_anshead
select t.expect_error(format($$select public.set_student_details('[{"id":"%s","gender":"male"}]')$$, :'st1'), '%صلاحية%');
:as_t1
select t.expect_error(format($$select public.set_student_details('[{"id":"%s","gender":"male"}]')$$, :'st1'), '%صلاحية%');
-- الأسماء تُحفظ بترميز موحّد (NFC): «أ» المركّبة من حرفين تساوي «أ» المفردة فلا يتكرر الطالب
:as_radhead
select t.ok((public.add_students(:'y', :'rad', 3::smallint, 'morning', array[U&'\0627\0654\062D\0645\062F \0639\0644\064A', U&'\0623\062D\0645\062F \0639\0644\064A']) ->> 'added')::int = 1, 'decomposed hamza is the same name');
select t.ok((select full_name from public.students where department_id = :'rad' and stage = 3) = U&'\0623\062D\0645\062F \0639\0644\064A', 'name stored as NFC');
delete from public.students where department_id = :'rad' and stage = 3;
-- تُعاد البيانات كما كانت لبقية الاختبارات (الربط بالرقم الجامعي في بوابة الطالب)
select t.ok(public.set_student_details(jsonb_build_array(
  jsonb_build_object('id', :'st1', 'gender', null, 'student_no', ''), jsonb_build_object('id', :'st2', 'gender', null, 'student_no', null))) = 2, 'details cleared');

-- ===== المواد =====
:as_radhead
insert into public.subjects (year_id, department_id, stage, shift, term, name, teacher_ids)
values (:'y', :'rad', 2, 'morning', 2, 'التشريح الشعاعي', array[:'t1_id']::uuid[]) returning id as s1 \gset
insert into public.subjects (year_id, department_id, stage, shift, term, name, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 2, 'morning', 2, 'اللغة العربية', 30, 0, 0) returning id as s2 \gset
select t.ok((select final_max from public.subjects where id = :'s2') = 70, 'theory-only final = 70');
select t.ok((select final_max from public.subjects where id = :'s1') = 35, 'practical subject final = 35');
select t.expect_error(format($$update public.subjects set status = 'approved' where id = %L$$, :'s1'), '%أزرار%');
:as_anshead
select t.expect_error(format($$insert into public.subjects (year_id, department_id, stage, shift, term, name) values (%L,%L,2,'morning',1,'x')$$, :'y', :'rad'), '%row-level security%');

-- ===== رؤية التدريسي =====
:as_t1
select t.ok((select count(*) from public.subjects) = 1, 't1 sees only assigned subject');
select t.ok((select count(*) from public.students) = 4, 't1 sees class students');
:as_t2
select t.ok((select count(*) from public.students) = 0, 't2 sees no RAD students');
select t.ok((select count(*) from public.subjects) = 0, 't2 sees no RAD subjects');

-- ===== إدخال الدرجات =====
:as_t1
select id as st1 from public.students where seq = 1 \gset
select id as st2 from public.students where seq = 2 \gset
-- التدريسي يُدخل السعي فقط: تُهمل درجات الامتحان النهائي في طلبه
select public.save_grades(:'s1', jsonb_build_array(
  jsonb_build_object('student_id', :'st1', 'cw_theory', 20, 'cw_practical', 12, 'final_practical', 20, 'final_theory', 30),
  jsonb_build_object('student_id', :'st2', 'cw_theory', 10, 'cw_practical', 5)));
select t.ok((select count(*) = 0 from public.grades), 'teacher cannot read the grades table (final exam hidden)');
select t.ok((select count(*) = 2 and bool_and(cw_theory is not null) from public.my_coursework_grades(array[:'s1']::uuid[])),
            'teacher reads the coursework of his subject');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":30}]')$$, :'s1', :'st1'), '%بين 0 و 25%');
select id as st4 from public.students where seq = 4 \gset
select t.expect_error(format($$insert into public.grades (subject_id, student_id, final_theory) values (%L, %L, 30)$$, :'s1', :'st4'), '%أعضاء اللجنة%');
select t.expect_error(format($$select public.set_subject_status(%L, 'submitted')$$, :'s1'), '%أعضاء اللجنة%');
reset role;
select t.ok((select cw_theory = 20 and cw_practical = 12 and final_practical is null and final_theory is null and cw_updated_at is not null
             from public.grades where subject_id = :'s1' and student_id = :'st1'), 'teacher final-exam marks are ignored');
:as_radhead
-- مقرر القسم (عضو اللجنة) يُدخل الامتحان النهائي، والحفظ لا يمس السعي الذي لم يُرسل
select public.save_grades(:'s1', jsonb_build_array(
  jsonb_build_object('student_id', :'st1', 'final_practical', 20, 'final_theory', 30),
  jsonb_build_object('student_id', :'st2', 'final_practical', 10, 'final_theory', 20)));
select t.ok((select public.grade_total(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'s1' and g.student_id = :'st1') = 82, 'total = 82 (teacher coursework + committee final)');
select t.ok((select cw_theory = 10 and cw_practical = 5 from public.grades where subject_id = :'s1' and student_id = :'st2'),
            'saving the final exam keeps the coursework');
select t.ok((select g.cw_updated_at < g.updated_at from public.grades g where subject_id = :'s1' and student_id = :'st2'),
            'coursework time is not touched by final-exam entry');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","final_theory":36}]')$$, :'s1', :'st1'), '%بين 0 و 35%');
:as_t1
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":10}]')$$, :'s2', :'st1'), '%صلاحية%');
select t.expect_error(format($$insert into public.audit_log (action) values ('x')$$), '%permission denied%');
select t.ok((select count(*) from public.audit_log) = 0, 'teacher cannot read audit');

:as_radhead
select public.save_grades(:'s2', jsonb_build_array(
  jsonb_build_object('student_id', :'st1', 'cw_theory', 25, 'final_theory', 60, 'cw_practical', 9, 'final_practical', 9),
  jsonb_build_object('student_id', :'st2', 'special', 'banned', 'cw_theory', 20)));
select t.ok((select cw_practical is null and final_practical is null from public.grades where subject_id = :'s2' and student_id = :'st1'),
            'unused components are nulled');
select t.ok((select n_complete = 2 and n_pass = 1 and n_special = 1 and n_students = 4 from public.subject_progress where subject_id = :'s2'),
            'progress view (theory-only)');
select t.ok((select n_complete = 2 and n_pass = 1 and n_fail = 1 from public.subject_progress where subject_id = :'s1'),
            'progress view (practical)');
select t.ok((select count(*) > 0 from public.audit_log where action = 'grade.create'), 'head sees dept audit');
select t.expect_error(format($$delete from public.subjects where id = %L$$, :'s1'), '%تحتوي على درجات%');
select t.expect_error(format($$delete from public.students where id = %L$$, :'st1'), '%لديه درجات%');
update public.students set status = 'withdrawn' where id = :'st2';
select t.ok((select n_students from public.subject_progress where subject_id = :'s1') = 3, 'withdrawn excluded');
update public.students set status = 'active' where id = :'st2';
-- الغياب والحرمان والتأجيل والملاحظة: يسجّلها التدريسي مع السعي أيضاً (ولا يُقبل منه الامتحان النهائي)
:as_t1
select public.save_grades(:'s1', format('[{"student_id":"%s","special":"banned","note":"غياب متكرر","final_theory":5}]', :'st4')::jsonb);
select t.ok((select special = 'banned' and note = 'غياب متكرر' from public.my_coursework_grades(array[:'s1']::uuid[]) where student_id = :'st4'),
            'teacher records a special case and a note with the coursework');
reset role;
select t.ok((select final_theory is null from public.grades where subject_id = :'s1' and student_id = :'st4'), 'still no final exam from the teacher');
:as_t1
select public.save_grades(:'s1', format('[{"student_id":"%s","special":null,"note":null}]', :'st4')::jsonb);

-- ===== قفل الإدخال =====
:as_t1
select t.expect_error($$select public.set_entry_open(false)$$, '%الإدارة العليا%');
:as_radhead
select t.expect_error($$select public.set_entry_open(false)$$, '%الإدارة العليا%');
:as_asst
select public.set_entry_open(false);
:as_t1
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":21}]')$$, :'s1', :'st1'), '%مغلق%');
:as_radhead
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":21}]')$$, :'s1', :'st1'), '%مغلق%');
:as_asst
select public.save_grades(:'s1', format('[{"student_id":"%s","cw_theory":21,"cw_practical":12,"final_practical":20,"final_theory":30}]', :'st1')::jsonb);
select public.set_entry_open(true);
select public.set_entry_open(false, :'rad');
:as_t1
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":21}]')$$, :'s1', :'st1'), '%لهذا القسم%');
:as_dean
select public.set_entry_open(true, :'rad');

-- ===== سير عمل السعي: يرفعه التدريسي فيُقفل، وتعتمده اللجنة، ولا يُعاد فتحه إلا بإذن مدير النظام =====
:as_radhead
select t.expect_error(format($$update public.subjects set cw_status = 'approved' where id = %L$$, :'s1'), '%أزرار%');
:as_t1
select public.set_cw_status(:'s1', 'submitted');
select t.ok((select cw_status = 'submitted' and cw_submitted_by = :'t1_id' and cw_submitted_at is not null from public.subjects where id = :'s1'),
            'coursework submitted to the committee');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":23}]')$$, :'s1', :'st1'), '%مرفوع%');
select t.expect_error(format($$select public.set_cw_status(%L, 'submitted')$$, :'s1'), '%حالته الحالية%');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","special":"absent"}]')$$, :'s1', :'st4'), '%مرفوع%');
select t.expect_error(format($$select public.set_cw_status(%L, 'approved')$$, :'s1'), '%اللجنة%');
select t.expect_error(format($$select public.set_cw_status(%L, 'returned', 'x')$$, :'s1'), '%مدير النظام%');
:as_radhead
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":23}]')$$, :'s1', :'st1'), '%مرفوع%');
:as_cmt
select t.expect_error(format($$select public.set_cw_status(%L, 'returned', 'x')$$, :'s1'), '%مدير النظام%');
:as_dean
select t.expect_error(format($$select public.set_cw_status(%L, 'returned', 'x')$$, :'s1'), '%مدير النظام%');
:as_admin
select t.expect_error(format($$select public.set_cw_status(%L, 'returned')$$, :'s1'), '%ملاحظة%');
select public.set_cw_status(:'s1', 'returned', 'يرجى مراجعة سعي الطالب الثاني');
:as_t1
select t.ok((select cw_status = 'returned' and cw_note like 'يرجى%' from public.subjects where id = :'s1'), 'coursework reopened with a note');
select public.save_grades(:'s1', format('[{"student_id":"%s","cw_theory":15,"cw_practical":10}]', :'st2')::jsonb);
select public.set_cw_status(:'s1', 'submitted');
:as_cmt
select public.set_cw_status(:'s1', 'approved');
select t.expect_error(format($$select public.set_cw_status(%L, 'approved')$$, :'s1'), '%مسبقاً%');
:as_t1
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":23}]')$$, :'s1', :'st1'), '%معتمد%');
reset role;
select t.ok((select count(*) filter (where action = 'subject.cw_submitted') = 2 and count(*) filter (where action = 'subject.cw_approved') = 1
                    and count(*) filter (where action = 'subject.cw_returned') = 1 from public.audit_log), 'coursework workflow audited');
select t.ok((select cw_status = 'approved' and n_cw_complete = 4 - 2 from public.subject_progress where subject_id = :'s1'),
            'progress shows the coursework status and completion');

-- ===== سير عمل القائمة النهائية: يرسلها مقرر القسم وتدققها اللجنة وتعتمدها =====
-- (اللجنة الامتحانية تُدخل الامتحان النهائي أيضاً بصلاحية معاون العميد، ولا تُدخل السعي)
:as_radhead
select public.save_grades(:'s1', format('[{"student_id":"%s","final_practical":15,"final_theory":20}]', :'st2')::jsonb);
select public.set_subject_status(:'s1', 'submitted');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","final_theory":21}]')$$, :'s1', :'st1'), '%مرسلة%');
select t.expect_error(format($$select public.set_subject_status(%L, 'approved')$$, :'s1'), '%اللجنة%');
:as_cmt
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":23}]')$$, :'s1', :'st1'), '%التدريسي%');
select public.save_grades(:'s1', format('[{"student_id":"%s","final_theory":21}]', :'st2')::jsonb);
reset role;
select t.ok((select final_theory = 21 and cw_theory = 15 from public.grades where subject_id = :'s1' and student_id = :'st2'),
            'committee enters the final exam (even on a submitted list) without touching the coursework');
:as_cmt
select t.expect_error(format($$select public.set_subject_status(%L, 'returned')$$, :'s1'), '%ملاحظة%');
select public.set_subject_status(:'s1', 'returned', 'يرجى مراجعة درجة الطالب الثاني');
:as_radhead
select t.ok((select status = 'returned' and status_note like 'يرجى%' from public.subjects where id = :'s1'), 'returned with note');
select public.save_grades(:'s1', format('[{"student_id":"%s","final_practical":15,"final_theory":21}]', :'st2')::jsonb);
select public.set_subject_status(:'s1', 'submitted');
:as_cmt
select public.set_subject_status(:'s1', 'approved');
select t.expect_error(format($$select public.set_subject_status(%L, 'returned', 'x')$$, :'s1'), '%الإدارة العليا%');
:as_radhead
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","final_theory":21}]')$$, :'s1', :'st1'), '%معتمدة%');
insert into public.subjects (year_id, department_id, stage, shift, term, name, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 2, 'morning', 2, 'مادة تدخلها اللجنة', 40, 0, 0) returning id as sc \gset
:as_asst
select public.set_entry_open(false);
:as_cmt
select public.save_grades(:'sc', format('[{"student_id":"%s","final_theory":50}]', :'st1')::jsonb);
select t.ok((select count(*) = 1 from public.grades where subject_id = :'sc' and final_theory = 50), 'committee enters the final exam even when entry is closed');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":20}]')$$, :'sc', :'st1'), '%التدريسي%');
select t.expect_error(format($$update public.grades set decision = 5 where subject_id = %L$$, :'sc'), '%صفحة «درجات القرار» فقط%');
select public.set_subject_status(:'sc', 'approved');
select t.ok((select status = 'approved' from public.subjects where id = :'sc'), 'committee approves a list it entered without a separate submission');
:as_asst
select public.set_entry_open(true);
:as_admin
delete from public.subjects where id = :'sc';
:as_dean
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":22,"cw_practical":12,"final_practical":20,"final_theory":30}]')$$, :'s1', :'st1'), '%سبب%');
select public.save_grades(:'s1', format('[{"student_id":"%s","cw_theory":22,"cw_practical":12,"final_practical":20,"final_theory":30}]', :'st1')::jsonb, 'تصحيح خطأ في الجمع');
select t.ok((select details ->> 'reason' = 'تصحيح خطأ في الجمع' and (details -> 'old' ->> 'cw_theory')::numeric = 21
             and (details -> 'new' ->> 'cw_theory')::numeric = 22
             from public.audit_log where action = 'grade.update' order by id desc limit 1), 'audit keeps old/new/reason');
select t.ok((select count(*) = 1 from public.audit_log where action = 'subject.approved' and entity_id = :'s1'), 'approval audited');

-- ===== تعديل توزيع الدرجات =====
:as_radhead
select t.expect_error(format($$update public.subjects set practical_max = 20 where id = %L$$, :'s1'), '%مرسلة أو معتمدة%');
select t.expect_error(format($$update public.subjects set coursework_max = 20, cw_practical_max = 0, practical_max = 0 where id = %L$$, :'s2'), '%لا يتوافق%');
update public.subjects set name = 'اللغة العربية (1)' where id = :'s2';

-- ===== نسخ المواد =====
select t.ok(public.copy_subjects(:'y', :'rad', 2::smallint, 'morning', 2::smallint, :'y', :'rad', 2::smallint, 'evening', 2::smallint) = 2, 'copy subjects to evening');
select t.ok((select count(*) = 2 and bool_and(status = 'draft') from public.subjects where shift = 'evening'), 'copied subjects are drafts');

-- ===== الدور الثاني (السعي ثابت) =====
:as_radhead
select id as st3 from public.students where department_id = :'rad' and seq = 3 \gset
select public.save_grades(:'s2', format('[{"student_id":"%s","cw_theory":10,"final_theory":20}]', :'st3')::jsonb);
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":10,"final_theory":20,"r2_final_theory":50}]')$$, :'s2', :'st3'), '%اعتماد نتائج الدور الأول%');
select t.expect_error(format($$select public.set_subject_status(%L, 'submitted', null, 2::smallint)$$, :'s2'), '%اعتماد نتائج الدور الأول%');
select public.set_subject_status(:'s2', 'submitted');
:as_cmt
select public.set_subject_status(:'s2', 'approved');
:as_radhead
select public.save_grades(:'s2', format('[{"student_id":"%s","cw_theory":10,"final_theory":20,"r2_final_theory":50}]', :'st3')::jsonb);
select t.ok((select public.grade_r2_total(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'s2' and g.student_id = :'st3') = 50, 'round-2 total = coursework + round-2 final − 10 (not below the pass mark)');
select public.save_grades(:'s2', format('[{"student_id":"%s","special":"banned","cw_theory":20,"r2_final_theory":40}]', :'st2')::jsonb);
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":25,"final_theory":60,"r2_final_theory":50}]')$$, :'s2', :'st1'), '%ناجح في الدور الأول%');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":10,"final_theory":20,"r2_final_theory":80}]')$$, :'s2', :'st3'), '%بين 0 و 70%');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":12,"final_theory":20,"r2_final_theory":50}]')$$, :'s2', :'st3'), '%معتمد%');
select t.ok((select cw_status = 'approved' from public.subjects where id = :'s2'), 'approving the final list approves its coursework');
select t.ok((select n_r2_needed = 2 and n_r2_done = 2 and r2_status = 'draft' from public.subject_progress where subject_id = :'s2'),
            'progress counts round-2 students');
select t.expect_error(format($$update public.subjects set r2_status = 'approved' where id = %L$$, :'s2'), '%أزرار%');
select public.set_subject_status(:'s2', 'submitted', null, 2::smallint);
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":10,"final_theory":20,"r2_final_theory":55}]')$$, :'s2', :'st3'), '%الدور الثاني مرسلة%');
:as_cmt
select public.set_subject_status(:'s2', 'approved', null, 2::smallint);
select t.ok((select status = 'approved' and r2_status = 'approved' from public.subjects where id = :'s2'), 'round 2 approved');
select t.ok((select count(*) = 1 from public.audit_log where action = 'subject.approved' and (details ->> 'round')::int = 2), 'round-2 approval audited');
:as_admin
update public.settings set second_round_deduction = 0 where id = 1;
select t.ok((select public.grade_r2_total(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'s2' and g.student_id = :'st3') = 60, 'round-2 total = fixed coursework + round-2 final');
update public.settings set second_round_cap = 55 where id = 1;
select t.ok((select public.grade_r2_total(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'s2' and g.student_id = :'st3') = 55, 'second-round cap applied');
update public.settings set second_round_cap = null, second_round_deduction = 10 where id = 1;
-- خصم 10 درجات من الناجح في الدور الثاني: 20 + 50 = 70 ← 60، ولا خصم على المؤجل بعذر
select t.ok((select public.grade_r2_total(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'s2' and g.student_id = :'st2') = 50, 'banned student: 20 + 40 = 60 − 10 = 50');

-- ===== الخطة الدراسية =====
select t.ok((select count(*) from public.curriculum c join public.departments d on d.id = c.department_id where d.code = 'CHT') = 56,
            'CHT study plan seeded (4 stages, 56 subjects)');
select t.ok((select count(*) from public.curriculum) = 218, 'study plans of 4 departments seeded (218 subjects)');
select t.ok((select sum(units) from public.curriculum c join public.departments d on d.id = c.department_id
             where d.code = 'ANS' and stage = 2 and term = 1) = 29, 'anesthesia stage 2 / term 1 = 29 units');
select t.ok((select sum(units) from public.curriculum c join public.departments d on d.id = c.department_id
             where d.code = 'CHT' and stage = 2 and term = 1) = 24, 'stage 2 / term 1 = 24 units');
:as_radhead
insert into public.curriculum (department_id, stage, term, name, units) values (:'rad', 2, 1, 'مادة من الخطة', 3);
select t.expect_error(format($$insert into public.curriculum (department_id, stage, term, name, units) values (%L, 1, 1, 'x', 1)$$, :'ans'), '%row-level security%');
:as_t1
select count(*) as cur_n from public.curriculum \gset
delete from public.curriculum;
select t.ok((select count(*) from public.curriculum) = :cur_n and :cur_n > 0, 'teachers read but cannot change the study plan');

-- ===== المواد التقويمية (الوزارية) =====
:as_radhead
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, teacher_ids, coursework_max, cw_practical_max, practical_max, ministerial, final_min)
values (:'y', :'rad', 2, 'morning', 2, 'مادة وزارية', 3, array[:'t1_id']::uuid[], 40, 0, 0, true, 30) returning id as sm \gset
select t.expect_error(format($$update public.subjects set final_min = 70 where id = %L$$, :'sm'), '%final_min%');
:as_t1
select public.save_grades(:'sm', format('[{"student_id":"%s","cw_theory":35},{"student_id":"%s","cw_theory":20}]', :'st1', :'st2')::jsonb);
:as_radhead
select public.save_grades(:'sm', format('[{"student_id":"%s","final_theory":29},{"student_id":"%s","final_theory":30}]', :'st1', :'st2')::jsonb);
reset role;
select t.ok((select public.grade_total(s, g) = 64 and public.grade_passed(s, g) = false
             from public.subjects s join public.grades g on g.subject_id = s.id where s.id = :'sm' and g.student_id = :'st1'),
            'ministerial: 35 + 29 = 64 but fails (final < 30/60)');
select t.ok((select public.grade_passed(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'sm' and g.student_id = :'st2'), 'ministerial: 20 + 30 = 50 passes');
select t.ok((select n_pass = 1 and n_fail = 1 and n_r2_needed >= 1 from public.subject_progress where subject_id = :'sm'),
            'progress counts the ministerial failure');
:as_t1
select public.set_cw_status(:'sm', 'submitted');
:as_radhead
select public.set_subject_status(:'sm', 'submitted');
:as_cmt
select public.set_subject_status(:'sm', 'approved');
:as_t1
-- الدور الثاني امتحان نهائي: لا يُدخله التدريسي
select public.save_grades(:'sm', format('[{"student_id":"%s","cw_theory":35,"r2_final_theory":31}]', :'st1')::jsonb);
reset role;
select t.ok((select r2_final_theory is null from public.grades where subject_id = :'sm' and student_id = :'st1'), 'teacher cannot enter second-round marks');
:as_radhead
select public.save_grades(:'sm', format('[{"student_id":"%s","r2_final_theory":31}]', :'st1')::jsonb);
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","r2_final_theory":40}]')$$, :'sm', :'st2'), '%ناجح في الدور الأول%');
reset role;
select t.ok((select public.grade_r2_total(s, g) = 56 and public.grade_r2_passed(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'sm' and g.student_id = :'st1'), 'ministerial failure may sit the second round (35 + 31 = 66 − 10)');

-- ===== حجب الدرجات عن التدريسي عند غلق الإدخال =====
:as_t1
select t.ok((select count(*) > 0 from public.my_coursework_grades(array[:'sm']::uuid[])), 'teacher sees coursework while entry is open');
:as_asst
select public.set_entry_open(false, :'rad');
:as_t1
select t.ok((select count(*) = 0 from public.my_coursework_grades(array[:'sm', :'s1']::uuid[])), 'teacher sees no grades after entry is closed');
select t.ok((select coalesce(sum(n_complete), 0) = 0 from public.subject_progress), 'teacher progress reveals no grades');
select t.expect_error(format($$select public.save_grades(%L, '[{"student_id":"%s","cw_theory":20}]')$$, :'sm', :'st2'), '%مغلق%');
:as_radhead
select t.ok((select count(*) > 0 from public.grades where subject_id = :'sm'), 'head still sees the grades');
:as_admin
update public.settings set hide_grades_when_closed = false where id = 1;
:as_t1
select t.ok((select count(*) > 0 from public.my_coursework_grades(array[:'sm']::uuid[])), 'hiding can be switched off in settings');
:as_admin
update public.settings set hide_grades_when_closed = true where id = 1;
:as_asst
select public.set_entry_open(true, :'rad');

-- ===== الإعلانات =====
:as_dean
insert into public.announcements (title, body, level) values ('إعلان عام', 'لكل المستخدمين', 'important') returning id as an1 \gset
insert into public.announcements (title, body, audience) values ('للمقررين فقط', '', 'heads');
:as_radhead
insert into public.announcements (title, body, department_id, audience) values ('إعلان قسم الأشعة', 'لتدريسيي القسم', :'rad', 'teachers') returning id as an2 \gset
select t.expect_error(format($$insert into public.announcements (title, department_id) values ('x', %L)$$, :'ans'), '%صلاحية%');
select t.expect_error($$insert into public.announcements (title) values ('للكلية')$$, '%صلاحية%');
select t.ok((select created_by_name from public.announcements where id = :'an2') = 'مقرر الأشعة', 'author name stamped');
:as_t1
select t.ok((select count(*) from public.announcements) = 2, 'teacher reads college + own department announcements');
select t.expect_error($$insert into public.announcements (title) values ('x')$$, '%صلاحية%');
update public.announcements set title = 'تلاعب' where id = :'an1';
select t.ok((select title from public.announcements where id = :'an1') = 'إعلان عام', 'teacher cannot edit announcements');
:as_t2
select t.ok((select count(*) from public.announcements) = 1, 'other department teacher does not see the RAD announcement');
:as_anshead
select t.ok((select count(*) from public.announcements) = 2, 'heads see the heads-only announcement');
:as_dean
update public.announcements set expires_at = now() - interval '1 day' where id = :'an2';
:as_t1
select t.ok((select count(*) from public.announcements) = 1, 'expired announcements disappear');
:as_radhead
delete from public.announcements where id = :'an2';
reset role;
select t.ok((select count(*) from public.audit_log where action like 'announcement.%') >= 4, 'announcements audited');

-- ===== التدريسي في أكثر من قسم =====
:as_anshead
select public.set_teacher_departments(:'t1_id', array[:'ans']::uuid[]);
select t.ok((select :'ans' = any (extra_department_ids) from public.profiles where id = :'t1_id'), 'head links a teacher from another department');
select t.expect_error(format($$select public.set_teacher_departments(%L, array[%L]::uuid[])$$, :'t2_id', :'rad'), '%صلاحية%');
select public.set_teacher_departments(:'t1_id', '{}');
select t.ok((select cardinality(extra_department_ids) = 0 from public.profiles where id = :'t1_id'), 'head unlinks the teacher');
insert into public.subjects (year_id, department_id, stage, shift, term, name, teacher_ids)
values (:'y', :'ans', 1, 'morning', 1, 'مادة مشتركة', array[:'t1_id']::uuid[]) returning id as sx \gset
select t.ok((select :'ans' = any (extra_department_ids) from public.profiles where id = :'t1_id'), 'assigning a subject links the teacher to its department');
insert into public.announcements (title, department_id, audience) values ('إعلان التخدير', :'ans', 'teachers');
:as_t1
select t.ok((select count(*) from public.announcements where title = 'إعلان التخدير') = 1, 'linked teacher receives the department announcements');
select t.ok((select count(*) from public.subjects where id = :'sx') = 1, 'teacher sees the subject in the other department');
select t.expect_error(format($$select public.set_teacher_departments(%L, '{}')$$, :'t1_id'), '%صلاحية%');
:as_admin
select public.set_teacher_departments(:'t1_id', array[:'ans', :'rad']::uuid[]);
select t.ok((select extra_department_ids = array[:'ans']::uuid[] from public.profiles where id = :'t1_id'), 'home department is never duplicated');
select t.ok((select count(*) >= 2 from public.audit_log where action = 'user.departments'), 'department links audited');

-- ===== التحقق من النتيجة برمز QR =====
:as_radhead
insert into public.subjects (year_id, department_id, stage, shift, term, name, teacher_ids, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 2, 'morning', 1, 'مادة غير معتمدة', array[:'t1_id']::uuid[], 30, 0, 0) returning id as su \gset
:as_t1
select public.save_grades(:'su', format('[{"student_id":"%s","cw_theory":25}]', :'st1')::jsonb);
:as_radhead
select public.save_grades(:'su', format('[{"student_id":"%s","final_theory":60}]', :'st1')::jsonb);
reset role;
select verify_code as vc from public.students where id = :'st1' \gset
select t.ok(length(:'vc') = 16, 'every student has a 16-character verification code');
set role anon;
select t.ok((public.verify_result(:'vc') -> 'student' ->> 'full_name') is not null, 'anyone can verify a result by its code');
select t.ok((select (x ->> 'total')::numeric = 64 and (x ->> 'passed')::boolean = false
             from jsonb_array_elements(public.verify_result(:'vc') -> 'subjects') x where x ->> 'name' = 'مادة وزارية'),
            'verification shows the approved (ministerial) result');
select t.ok((select x ->> 'total' is null and x ->> 'passed' is null and not (x ->> 'approved')::boolean
             from jsonb_array_elements(public.verify_result(:'vc') -> 'subjects') x where x ->> 'name' = 'مادة غير معتمدة'),
            'unapproved subjects reveal no grades');
select t.ok((select x ->> 'r2_total' is null from jsonb_array_elements(public.verify_result(:'vc') -> 'subjects') x
             where x ->> 'name' = 'مادة وزارية'), 'unapproved second round reveals nothing');
select t.ok(public.verify_result('0000000000000000') is null, 'unknown code returns nothing');
select t.ok(public.verify_result(lower(:'vc')) is not null, 'verification code is case-insensitive');
select t.expect_error($$select count(*) from public.students$$, '%permission denied%');
:as_radhead
update public.students set verify_code = 'AAAAAAAAAAAAAAAA' where id = :'st1';
reset role;
select t.ok((select verify_code from public.students where id = :'st1') = :'vc', 'verification code cannot be changed');

-- ===== بيانات النظام السابق المرحَّلة (أُزيلت أداة الترحيل وبقيت البيانات) =====
:as_admin
select t.expect_error($$select public.import_legacy_class('{}'::jsonb)$$, '%does not exist%');
-- محاكاة بيانات مرحَّلة كما أنشأتها أداة الترحيل سابقاً
reset role;
select set_config('request.jwt.claims', json_build_object('sub', :'admin_id')::text, false);
select set_config('app.legacy_import', 'on', false);
select set_config('app.status_rpc', 'on', false);
insert into public.academic_years (label) values ('2024-2025') returning id as ly \gset
insert into public.legacy_imports (year_id, department_id, stage, shift, checksum) values (:'ly', :'rad', 1, 'morning', 'x') returning id as lbatch \gset
insert into public.students (year_id, department_id, stage, shift, seq, full_name, student_no, gender, legacy_import_id)
values (:'ly', :'rad', 1, 'morning', 1, 'طالب أول تجريبي', '2501', 'female', :'lbatch'),
       (:'ly', :'rad', 1, 'morning', 2, 'طالب ثانٍ تجريبي', '2502', 'male', :'lbatch');
select id as ls1 from public.students where year_id = :'ly' and student_no = '2501' \gset
select id as ls2 from public.students where year_id = :'ly' and student_no = '2502' \gset
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max,
                             status, r2_status, legacy, r2_deduction, legacy_import_id)
values (:'ly', :'rad', 1, 'morning', 1, 'مادة علمية', 3, 40, 0, 0, 'approved', 'approved', true, 10, :'lbatch') returning id as lsa \gset
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max,
                             status, r2_status, legacy, r2_deduction, legacy_import_id)
values (:'ly', :'rad', 1, 'morning', 1, 'لغة عربية', 2, 30, 0, 0, 'approved', 'approved', true, 10, :'lbatch') returning id as lsb \gset
insert into public.grades (subject_id, student_id, cw_theory, final_theory, decision, special, r2_final_theory, r2_decision, final_override, legacy) values
  (:'lsa', :'ls1', 18, 27, 5, null, null, null, null, null),
  (:'lsa', :'ls2', 38, null, null, 'banned', 54, null, null, null),
  (:'lsb', :'ls1', 26, 65, null, null, null, null, 40, '{"fixed": "تسوية"}'),
  (:'lsb', :'ls2', 20, 10, null, null, 26, 4, null, null);
select set_config('app.legacy_import', '', false);
select set_config('app.status_rpc', '', false);
select t.ok((select final_max = 70 from public.subjects where id = :'lsb'), 'per-subject 30/70 distribution kept');
select t.ok((select public.grade_total(s, g) = 50 and public.grade_passed(s, g) from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'lsa' and g.student_id = :'ls1'), 'decision marks count towards the total (18 + 27 + 5 = 50)');
select t.ok((select public.grade_r2_total(s, g) = 82 from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'lsa' and g.student_id = :'ls2'), 'banned in round 1: 38 + 54 = 92 − 10 = 82');
select t.ok((select public.grade_r2_total(s, g) = 50 from public.subjects s join public.grades g on g.subject_id = s.id
             where s.id = :'lsb' and g.student_id = :'ls2'), 'round-2 decision: 20 + 26 + 4 = 50 stays 50');
-- حماية البيانات المرحَّلة
:as_radhead
select t.ok((select count(*) = 0 from public.legacy_imports), 'department heads cannot read the migration log');
select t.expect_error(format($$update public.grades set decision = 9 where subject_id = %L$$, :'lsa'), '%صفحة «درجات القرار» فقط%');
insert into public.subjects (year_id, department_id, stage, shift, term, name, legacy) values (:'ly', :'rad', 1, 'morning', 2, 'مادة جديدة', true) returning id as lnew \gset
select t.ok((select not legacy and legacy_import_id is null from public.subjects where id = :'lnew'), 'the legacy flag cannot be set from the application');
:as_admin
select t.ok((select count(*) = 1 from public.legacy_imports), 'the migration log is kept');
select verify_code as lcode from public.students where id = :'ls1' \gset
select t.ok((select (x ->> 'override')::numeric = 40 from jsonb_array_elements(public.verify_result(:'lcode') -> 'subjects') x where x ->> 'name' = 'لغة عربية'),
            'verification exposes the fixed final mark');
select verify_code as lcode2 from public.students where id = :'ls2' \gset
select t.ok((select (x ->> 'r2_by_decision')::boolean from jsonb_array_elements(public.verify_result(:'lcode2') -> 'subjects') x where x ->> 'name' = 'لغة عربية'),
            'verification flags passes by decision');
delete from public.academic_years where id = :'ly';

-- ===== بوابة الطالب =====
:as_t1
select t.expect_error(format($$select public.portal_overview(%L)$$, :'y'), '%صلاحية%');
select t.expect_error(format($$select public.portal_cards(%L, %L, 2::smallint, 'morning')$$, :'y', :'rad'), '%صلاحية%');
:as_anshead
select t.expect_error(format($$select public.portal_generate_accounts(%L, %L)$$, :'y', :'rad'), '%صلاحية%');
:as_radhead
select t.ok((public.portal_generate_accounts(:'y', :'rad', 2::smallint, 'morning') ->> 'created')::int
            = (select count(*) from public.students where department_id = :'rad' and status = 'active'), 'an account for every active student');
select t.ok((public.portal_generate_accounts(:'y', :'rad') ->> 'created')::int = 0, 'generating again creates nothing');
select t.ok((select bool_and(x ->> 'login_id' ~ '^[1-9]\d{6}$' and x ->> 'code' ~ '^\d{8}$')
             from jsonb_array_elements(public.portal_cards(:'y', :'rad', 2::smallint, 'morning')) x), 'cards: 7-digit login and 8-digit code');
select x ->> 'login_id' as plogin, x ->> 'code' as pcode
  from jsonb_array_elements(public.portal_cards(:'y', :'rad', 2::smallint, 'morning')) x where x ->> 'student_id' = :'st1' \gset
select t.ok((select (c ->> 'accounts')::int >= 3 from jsonb_array_elements(public.portal_overview(:'y') -> 'classes') c), 'head sees own department in the overview');
select t.expect_error(format($$select public.portal_publish(jsonb_build_object('year_id', %L, 'department_id', %L, 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'coursework', 'snapshots', '[]'::jsonb))$$, :'y', :'rad'),
                      '%مدير النظام أو العميد%');
select t.expect_error($$select count(*) from public.portal_accounts$$, '%permission denied%');
:as_admin
select t.expect_error(format($$select public.portal_publish(jsonb_build_object('year_id', %L, 'department_id', %L, 'stage', 2, 'shift', 'morning', 'term', 0, 'kind', 'coursework', 'snapshots', '[]'::jsonb))$$, :'y', :'rad'),
                      '%غير صالحة%');
select t.ok((select (c ->> 'cw_subjects')::int = 1 and (c ->> 'cw_approved')::int = 0 and c ? 'cw_changed_at'
             from jsonb_array_elements(public.portal_overview(:'y') -> 'changes') c
             where c ->> 'department_id' = :'rad' and (c ->> 'stage')::int = 2 and c ->> 'shift' = 'morning' and (c ->> 'term')::int = 1),
            'overview counts the approved coursework of each term');
select t.expect_error(format($$select public.portal_publish(jsonb_build_object('year_id', %L, 'department_id', %L, 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'coursework', 'snapshots', '[]'::jsonb))$$, :'y', :'rad'),
                      '%تعتمد اللجنة%');
select public.set_cw_status(:'su', 'approved');
-- نشر جزئي: مادة لم يُعتمد سعيها تُنشر بلا درجة («لم يُرصد بعد»)، ولا تُقبل درجتها في النشر
:as_radhead
insert into public.subjects (year_id, department_id, stage, shift, term, name, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 2, 'morning', 1, 'مادة لم يُعتمد سعيها', 40, 0, 0) returning id as spend \gset
:as_admin
select t.expect_error(format($$select public.portal_publish(jsonb_build_object('year_id', %L, 'department_id', %L, 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'coursework',
                      'snapshots', jsonb_build_array(jsonb_build_object('student_id', %L, 'data', jsonb_build_object('v', 1, 'subjects',
                        jsonb_build_array(jsonb_build_object('name', 'مادة لم يُعتمد سعيها', 'cw', 30, 'max', 40)))))))$$, :'y', :'rad', :'st1'), '%لم تعتمده%');
select t.expect_error(format($$select public.portal_publish(jsonb_build_object('year_id', %L, 'department_id', %L, 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'coursework',
                      'snapshots', jsonb_build_array(jsonb_build_object('student_id', gen_random_uuid(), 'data', '{}'::jsonb))))$$, :'y', :'rad'), '%ليس من هذا الصف%');
select t.ok((public.portal_publish(jsonb_build_object('year_id', :'y', 'department_id', :'rad', 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'coursework',
             'exam_url', 'https://exam.example/', 'snapshots', jsonb_build_array(jsonb_build_object('student_id', :'st1',
               'data', jsonb_build_object('v', 1, 'subjects', jsonb_build_array(jsonb_build_object('name', 'مادة', 'cw', 32, 'max', 40),
                 jsonb_build_object('name', 'مادة لم يُعتمد سعيها', 'cw', null, 'max', 40, 'pending', true))))))) ->> 'students')::int = 1,
            'coursework published once one subject is approved (the others without a mark)');
select t.ok((select count(*) = 1 from public.audit_log where action = 'portal.publish') and (select count(*) = 1 from public.audit_log where action = 'portal.accounts'),
            'portal actions audited');
insert into public.announcements (title, body, audience, department_id) values ('إعلان للطلبة', 'نص', 'students', null);
:as_t1
select t.ok((select count(*) = 0 from public.announcements where audience = 'students'), 'student announcements are not shown to teachers');

-- الطالب: يدخل دون حساب في نظام اللجنة
reset role;
set role anon;
select t.expect_error($$select count(*) from public.portal_snapshots$$, '%permission denied%');
select t.expect_error($$select count(*) from public.students$$, '%permission denied%');
select t.expect_error($$select public.portal_payload(gen_random_uuid())$$, '%permission denied%');
select t.ok((public.portal_login(:'plogin', '00000000') ->> 'code') = 'invalid', 'wrong code rejected');
select t.ok((public.portal_login('٠٠٠١', 'x') ->> 'ok')::boolean = false, 'unknown login rejected');
select public.portal_login(:'plogin', :'pcode') as plog \gset
select t.ok((:'plog'::jsonb ->> 'ok')::boolean, 'student logs in with the printed card');
select :'plog'::jsonb ->> 'token' as ptoken \gset
select t.ok((select r ->> 'full_name' = 'احمد كريم جواد' and r ->> 'department' is not null and jsonb_array_length(r -> 'items') = 1
                    and (r -> 'items' -> 0 -> 'data' -> 'subjects' -> 0 ->> 'cw')::int = 32
             from jsonb_array_elements(:'plog'::jsonb -> 'data' -> 'records') r), 'payload: own record with the published coursework only');
select t.ok(:'plog'::jsonb -> 'data' -> 'announcements' -> 0 ->> 'title' = 'إعلان للطلبة', 'payload carries student announcements');
select t.ok(:'plog'::jsonb -> 'data' ->> 'exam_url' = 'https://exam.example/', 'payload carries the verification base url');
select t.ok(position('cw_theory' in :'plog') = 0 and position('final_theory' in :'plog') = 0, 'no raw grade components reach the student');
select t.ok((public.portal_me(:'ptoken') ->> 'ok')::boolean and (public.portal_me('bad-token') ->> 'code') = 'session', 'session token required');
-- الأرقام العربية والفراغات مقبولة
select t.ok((public.portal_login(translate(:'plogin', '0123456789', '٠١٢٣٤٥٦٧٨٩'), substr(:'pcode', 1, 4) || ' ' || substr(:'pcode', 5)) ->> 'ok')::boolean,
            'arabic digits and spaces accepted');
-- تغيير الرمز
select t.ok((public.portal_change_code(:'ptoken', 'wrong', 'newcode1') ->> 'code') = 'invalid', 'current code required to change');
select t.ok((public.portal_change_code(:'ptoken', :'pcode', '123') ->> 'code') = 'weak', 'short codes rejected');
select t.ok((public.portal_change_code(:'ptoken', :'pcode', 'سري-2026') ->> 'ok')::boolean, 'student changes the code');
select t.ok((public.portal_login(:'plogin', :'pcode') ->> 'ok')::boolean = false and (public.portal_login(:'plogin', 'سري-2026') ->> 'ok')::boolean,
            'old code stops working, new code works');
-- الحد من التخمين
select public.portal_login(:'plogin', 'bad' || g) from generate_series(1, 5) g;
select t.ok((public.portal_login(:'plogin', 'سري-2026') ->> 'code') = 'locked', 'locked after repeated wrong codes');
reset role;
select t.ok((select initial_code is null and code_changed_at is not null from public.portal_accounts where login_id = :'plogin'), 'printed code erased after the change');
:as_radhead
select t.ok((select (x ->> 'code') is null and (x ->> 'changed')::boolean from jsonb_array_elements(public.portal_cards(:'y', :'rad', 2::smallint, 'morning')) x
             where x ->> 'student_id' = :'st1'), 'cards hide a code the student changed');
select public.portal_reset_code(:'st1') ->> 'code' as pcode2 \gset
reset role;
set role anon;
select t.ok((public.portal_me(:'ptoken') ->> 'code') = 'session', 'reset signs the student out');
select public.portal_login(:'plogin', :'pcode2') as plog2 \gset
select t.ok((:'plog2'::jsonb ->> 'ok')::boolean, 'reset clears the lock and gives a new code');
select :'plog2'::jsonb ->> 'token' as ptoken2 \gset
-- حجب نتيجة طالب مؤقتاً: تختفي النتيجة ورمز التحقق من البوابة وصفحة التحقق، ويبقى السعي
:as_admin
select t.ok((public.portal_publish(jsonb_build_object('year_id', :'y', 'department_id', :'rad', 'stage', 2, 'shift', 'morning', 'term', 1, 'kind', 'results',
             'snapshots', jsonb_build_array(jsonb_build_object('student_id', :'st1', 'data', jsonb_build_object('v', 1, 'status', 'pass'))))) ->> 'students')::int = 1,
            'results published');
select verify_code as vcode from public.students where id = :'st1' \gset
:as_radhead
select t.expect_error(format($$select public.set_result_withheld(%L, true, 'x')$$, :'st1'), '%الإدارة واللجنة%');
update public.students set result_withheld = true, withheld_reason = 'تجاوز' where id = :'st1';
select t.ok((select not result_withheld and withheld_reason is null from public.students where id = :'st1'), 'withholding cannot be set by a direct update');
:as_t1
select t.expect_error(format($$select public.set_result_withheld(%L, true, null)$$, :'st1'), '%الإدارة واللجنة%');
reset role;
set role anon;
select t.ok((select jsonb_array_length(r -> 'items') = 2 and r ->> 'verify_code' = :'vcode' and not (r ->> 'withheld')::boolean
             from jsonb_array_elements(public.portal_login(:'plogin', :'pcode2') -> 'data' -> 'records') r), 'before withholding: coursework + result + verify code');
select t.ok((select jsonb_array_length(public.verify_result(:'vcode') -> 'subjects') > 0 and not (public.verify_result(:'vcode') ->> 'withheld')::boolean), 'verify page shows the result');
:as_cmt
select public.set_result_withheld(:'st1', true, '  يرجى مراجعة اللجنة الامتحانية  ');
select t.ok((select result_withheld and withheld_reason = 'يرجى مراجعة اللجنة الامتحانية' and withheld_at is not null and withheld_by_name is not null
             from public.students where id = :'st1'), 'committee withholds a result with a note');
select t.ok((select w ->> 'student_id' = :'st1' and w ->> 'reason' is not null from jsonb_array_elements(public.portal_overview(:'y') -> 'withheld') w), 'overview lists withheld results');
:as_radhead
update public.students set notes = 'ملاحظة' where id = :'st1';
select t.ok((select result_withheld and notes = 'ملاحظة' from public.students where id = :'st1'), 'other edits keep the withholding');
reset role;
set role anon;
select t.ok((select jsonb_array_length(r -> 'items') = 1 and r -> 'items' -> 0 ->> 'kind' = 'coursework' and r ->> 'verify_code' is null
                    and (r ->> 'withheld')::boolean and r ->> 'withheld_note' = 'يرجى مراجعة اللجنة الامتحانية'
             from jsonb_array_elements(public.portal_me(:'ptoken2') -> 'data' -> 'records') r), 'withheld: result and verify code hidden, coursework stays');
select t.ok((select (v ->> 'withheld')::boolean and jsonb_array_length(v -> 'subjects') = 0 and v -> 'student' ->> 'full_name' is not null
             from public.verify_result(:'vcode') v), 'verify page reports a withheld result without grades');
:as_cmt
select public.set_result_withheld(:'st1', false);
select t.ok((select not result_withheld and withheld_reason is null and withheld_at is null from public.students where id = :'st1'), 'withholding lifted');
reset role;
set role anon;
select t.ok((select jsonb_array_length(r -> 'items') = 2 and r ->> 'verify_code' = :'vcode'
             from jsonb_array_elements(public.portal_me(:'ptoken2') -> 'data' -> 'records') r), 'result is back immediately after lifting');
reset role;
select t.ok((select count(*) = 1 from public.audit_log where action = 'student.withhold') and (select count(*) = 1 from public.audit_log where action = 'student.unwithhold'),
            'withholding audited');
-- طلبات إعادة النظر في الدرجة (الاعتراض)
set role anon;
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة', 'أرجو مراجعة درجة السعي') ->> 'code') = 'closed', 'appeals window closed by default');
:as_radhead
select t.expect_error($$select public.portal_set_appeals(true, 'x')$$, '%صلاحية%');
:as_cmt
select public.portal_set_appeals(true, '  آخر موعد يوم الخميس  ');
select t.ok((select (s ->> 'appeals_open')::boolean and s ->> 'appeals_note' = 'آخر موعد يوم الخميس' from (select public.portal_overview(:'y') -> 'settings' s) x),
            'committee opens the appeals window with a note');
reset role;
set role anon;
select t.ok((public.portal_appeal_create('bad-token', :'st1', 1::smallint, 'coursework', 'مادة', 'أرجو مراجعة درجة السعي') ->> 'code') = 'session', 'appeal needs a session');
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة أخرى', 'أرجو مراجعة درجة السعي') ->> 'code') = 'invalid', 'only a published subject');
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة لم يُعتمد سعيها', 'أرجو مراجعة درجة السعي') ->> 'code') = 'invalid',
            'no appeal on coursework that is not recorded yet');
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 2::smallint, 'coursework', 'مادة', 'أرجو مراجعة درجة السعي') ->> 'code') = 'invalid', 'only a published term');
select t.ok((public.portal_appeal_create(:'ptoken2', gen_random_uuid(), 1::smallint, 'coursework', 'مادة', 'أرجو مراجعة درجة السعي') ->> 'code') = 'invalid', 'only the student’s own record');
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة', 'قصير') ->> 'code') = 'weak', 'a clear reason is required');
select public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة', '  أرجو   مراجعة درجة السعي  ') as ap \gset
select t.ok((:'ap'::jsonb ->> 'ok')::boolean and (:'ap'::jsonb -> 'appeal' ->> 'status') = 'pending'
            and (:'ap'::jsonb -> 'appeal' ->> 'reason') = 'أرجو مراجعة درجة السعي', 'appeal submitted');
select (:'ap'::jsonb -> 'appeal' ->> 'id') as apid \gset
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة', 'مرة أخرى أرجو المراجعة') ->> 'code') = 'duplicate', 'one open appeal per subject');
select t.ok((select jsonb_array_length(d -> 'appeals') = 1 and (d ->> 'appeals_open')::boolean and d ->> 'appeals_note' = 'آخر موعد يوم الخميس'
             from (select public.portal_me(:'ptoken2') -> 'data' d) x), 'student sees his appeals and the window');
select t.expect_error($$select count(*) from public.grade_appeals$$, '%permission denied%');
:as_t1
select t.ok((select count(*) = 0 from public.grade_appeals), 'teachers do not see appeals');
select t.expect_error(format($$select public.appeal_respond(%L, 'accepted', 'x')$$, :'apid'), '%صلاحية%');
:as_radhead
select t.ok((select count(*) = 1 from public.grade_appeals), 'department head sees the appeals of his department');
select t.expect_error(format($$select public.appeal_respond(%L, 'accepted', 'x')$$, :'apid'), '%صلاحية%');
:as_cmt
select t.expect_error(format($$insert into public.grade_appeals (student_id, term, kind, subject_name, reason) values (%L, 1, 'coursework', 'مادة', 'سبب طويل بما يكفي')$$, :'st1'),
                      '%permission denied%');
select t.expect_error(format($$update public.grade_appeals set status = 'accepted' where id = %L$$, :'apid'), '%permission denied%');
select t.expect_error(format($$select public.appeal_respond(%L, 'rejected', '  ')$$, :'apid'), '%رد اللجنة%');
select public.appeal_respond(:'apid', 'reviewing');
select t.ok((select status = 'reviewing' and handled_at is null from public.grade_appeals where id = :'apid'), 'appeal under review');
select public.appeal_respond(:'apid', 'accepted', 'رُوجعت الدرجة وصُححت');
select t.ok((select status = 'accepted' and response = 'رُوجعت الدرجة وصُححت' and handled_at is not null and handled_by_name is not null
             from public.grade_appeals where id = :'apid'), 'committee answers the appeal');
reset role;
select t.ok((select count(*) = 2 from public.audit_log where action = 'appeal.respond') and (select count(*) = 1 from public.audit_log where action = 'portal.appeals'),
            'appeal answers and the window audited');
set role anon;
select t.ok((select a ->> 'status' = 'accepted' and a ->> 'response' = 'رُوجعت الدرجة وصُححت' and not (a ? 'handled_by_name')
             from jsonb_array_elements(public.portal_me(:'ptoken2') -> 'data' -> 'appeals') a), 'student sees the answer (without the staff name)');
select t.ok((public.portal_appeal_create(:'ptoken2', :'st1', 1::smallint, 'coursework', 'مادة', 'طلب ثانٍ بعد الرد على الأول') ->> 'ok')::boolean, 'a new appeal after the answer');
:as_cmt
select public.portal_set_appeals(false, null);
reset role;
-- سحب النشر وإيقاف البوابة
:as_admin
select public.portal_unpublish(:'y', :'rad', 2::smallint, 'morning', 1::smallint, 'results');
select public.portal_unpublish(:'y', :'rad', 2::smallint, 'morning', 1::smallint, 'coursework');
select t.ok(jsonb_array_length(public.portal_overview(:'y') -> 'publications') = 0, 'unpublished');
select public.portal_save_settings(false, 'https://portal.example/', null, 'رسالة');
reset role;
set role anon;
select t.ok((public.portal_login(:'plogin', :'pcode2') ->> 'code') = 'closed', 'portal can be closed temporarily');
:as_admin
select public.portal_save_settings(true, 'https://portal.example/', null, null);
select t.ok((select exam_url = 'https://exam.example/' and portal_url = 'https://portal.example/' from jsonb_to_record(public.portal_overview(:'y') -> 'settings') as x(exam_url text, portal_url text)),
            'settings kept');
-- سجلات الطالب في السنوات السابقة تُربط بحسابه ليرى كل مراحله (دون إنشاء حسابات في تلك السنوات)
insert into public.academic_years (label) values ('2025-2026') on conflict (label) do update set label = excluded.label returning id as y0 \gset
insert into public.academic_years (label) values ('2024-2025') returning id as y00 \gset
select public.add_students(:'y0', :'rad', 1::smallint, 'morning', array['أحمد كريم جواد']);   -- الاسم نفسه باختلاف الهمزة، مرحلة معقولة
select public.add_students(:'y00', :'rad', 4::smallint, 'morning', array['احمد كريم جواد']);  -- الاسم نفسه لكن مرحلة غير معقولة (شخص آخر)
select public.add_students(:'y00', :'ans', 1::smallint, 'morning', array['احمد جواد']);       -- اسم وقسم مختلفان والرقم الجامعي نفسه
update public.students set student_no = 'S-100' where year_id = :'y0' and department_id = :'rad';
update public.students set student_no = 'S-100' where year_id = :'y00' and department_id = :'ans';
:as_radhead
select t.expect_error($$select public.portal_link_history(null)$$, '%مدير النظام أو العميد%');
select t.expect_error(format($$select public.portal_link_history(%L)$$, :'ans'), '%صلاحية%');
reset role;
set role anon;
select t.expect_error($$select public.portal_link_records(null)$$, '%permission denied%');
:as_admin
select t.ok((public.portal_link_history(null) ->> 'linked')::int = 2, 'earlier years linked: by name (hamza variant), then by student number');
select t.ok((public.portal_link_history(null) ->> 'linked')::int = 0, 'linking again changes nothing');
reset role;
select t.ok((select count(*) = 3 from public.students where portal_account_id = (select portal_account_id from public.students where id = :'st1')),
            'three records on the same account');
select t.ok((select portal_account_id is null from public.students where year_id = :'y00' and department_id = :'rad'),
            'a namesake with an implausible stage is not linked');
select t.ok((select student_no = 'S-100' from public.portal_accounts where login_id = :'plogin'), 'the account learns the student number');
set role anon;
select t.ok((select jsonb_array_length(r) = 3 and r -> 0 ->> 'year' = '2026-2027' and r -> 1 ->> 'year' = '2025-2026' and r -> 2 ->> 'year' = '2024-2025'
             from (select public.portal_login(:'plogin', :'pcode2') -> 'data' -> 'records' as r) x), 'the student sees every stage, newest first');
-- الطالب نفسه في سنة لاحقة يحتفظ بحسابه (بالاسم في القسم نفسه)
:as_admin
insert into public.academic_years (label) values ('2027-2028') returning id as y2 \gset
select public.add_students(:'y2', :'rad', 3::smallint, 'morning', array['احمد كريم جواد', 'طالب جديد تماماً']);
select t.ok((select r ->> 'created' = '1' and r ->> 'linked' = '1' and r ->> 'history' = '0' from public.portal_generate_accounts(:'y2', :'rad') r), 'returning student keeps the same account');
reset role;
set role anon;
select t.ok((select jsonb_array_length(public.portal_login(:'plogin', :'pcode2') -> 'data' -> 'records') = 4), 'the student sees all four years');
-- حسابان للطالب نفسه (أُنشئ الثاني في السنة السابقة باسم مكتوب بشكل مختلف) يُدمجان ويبقى حساب السنة الأحدث
:as_admin
select public.add_students(:'y', :'rad', 2::smallint, 'morning', array['عبد الله سالم حمد', 'ساره محمود علي']);
select public.add_students(:'y0', :'rad', 1::smallint, 'morning', array['عبدالله سالم حمد', 'سارة محمود علي الدليمي']);
select public.portal_generate_accounts(:'y', :'rad', 2::smallint, 'morning');
-- طالب في المرحلة الرابعة: النظام فيه سنتان أسبق فقط لهذا القسم، فلا يُعدّ ناقصاً إذا ظهرت له السنتان
select public.add_students(:'y', :'rad', 4::smallint, 'morning', array['طالب رابع قديم']);
select public.add_students(:'y0', :'rad', 3::smallint, 'morning', array['طالب رابع قديم']);
select public.add_students(:'y00', :'rad', 2::smallint, 'morning', array['طالب رابع قديم']);
select t.ok((public.portal_generate_accounts(:'y', :'rad', 4::smallint, 'morning') ->> 'history')::int = 2, 'fourth-stage student gets both earlier years');
select id as old4 from public.students where year_id = :'y' and full_name = 'طالب رابع قديم' \gset
reset role;
insert into public.portal_accounts (login_id, code_hash) values ('8000001', 'x') returning id as dup_acc \gset
update public.students set portal_account_id = :'dup_acc' where year_id = :'y0' and full_name = 'عبدالله سالم حمد';
select id as abd from public.students where year_id = :'y' and full_name = 'عبد الله سالم حمد' \gset
select id as sara from public.students where year_id = :'y' and full_name = 'ساره محمود علي' \gset
select id as sara0 from public.students where year_id = :'y0' and full_name = 'سارة محمود علي الدليمي' \gset
:as_admin
select t.ok((public.portal_link_history(null) ->> 'linked')::int = 1, 'duplicate account of the same student is merged');
reset role;
select t.ok((select count(*) = 2 and count(distinct portal_account_id) = 1 from public.students where full_name in ('عبد الله سالم حمد', 'عبدالله سالم حمد'))
            and (select count(*) = 0 from public.portal_accounts where login_id = '8000001'),
            'both years are on the newest-year account and the duplicate is gone');
select t.ok((select portal_account_id is null from public.students where id = :'sara0'), 'a longer name is not linked automatically');
-- فحص الاكتمال: من ينقصه سجل سنة سابقة مع المرشحين، وما لم يُنشر
:as_t1
select t.expect_error(format($$select public.portal_history_report(%L)$$, :'y'), '%صلاحية%');
select t.expect_error(format($$select public.portal_link_pair(%L, %L)$$, :'sara', :'sara0'), '%صلاحية%');
:as_anshead
select t.expect_error(format($$select public.portal_link_pair(%L, %L)$$, :'sara', :'sara0'), '%صلاحية%');
:as_radhead
select public.portal_history_report(:'y') as rep \gset
select t.ok((select m -> 'candidates' -> 0 ->> 'student_id' = :'sara0' and not (m -> 'candidates' -> 0 ->> 'exact')::boolean and (m ->> 'have')::int = 0
             from jsonb_array_elements(:'rep'::jsonb -> 'missing') m where m ->> 'student_id' = :'sara'),
            'report: student missing an earlier year, with the similar record as a candidate');
select t.ok((select count(*) = 0 from jsonb_array_elements(:'rep'::jsonb -> 'missing') m where m ->> 'student_id' in (:'st1', :'abd', :'old4')),
            'report: students with all the earlier years the system holds are not listed');
select t.ok((select (m ->> 'expected')::int = 1 from jsonb_array_elements(:'rep'::jsonb -> 'missing') m where m ->> 'student_id' = :'sara'),
            'report: expected earlier years = stage - 1, capped by the years on record');
select t.ok((select count(*) >= 1 from jsonb_array_elements(:'rep'::jsonb -> 'unpublished') u where u ->> 'year' = '2025-2026' and (u ->> 'stage')::int = 1),
            'report: earlier-year classes whose results are not published');
select t.expect_error(format($$select public.portal_link_pair(%L, %L)$$, :'sara', :'abd'), '%السنة الدراسية نفسها%');
select t.ok((public.portal_link_pair(:'sara', :'sara0') ->> 'moved')::int = 1, 'head links the similar record after review');
select t.ok((select count(*) = 0 from jsonb_array_elements(public.portal_history_report(:'y') -> 'missing') m where m ->> 'student_id' = :'sara'),
            'report: no longer missing after the manual link');
reset role;
set role anon;
select t.expect_error(format($$select public.portal_history_report(%L)$$, :'y'), '%permission denied%');
:as_admin
delete from public.students where year_id = :'y' and full_name in ('عبد الله سالم حمد', 'ساره محمود علي', 'طالب رابع قديم');
delete from public.students where year_id = :'y0' and full_name in ('عبدالله سالم حمد', 'سارة محمود علي الدليمي', 'طالب رابع قديم');
-- إنشاء الحسابات في سنة يربط سجلات السنوات الأخرى للحسابات الجديدة أيضاً
:as_admin
select public.add_students(:'y0', :'rad', 2::smallint, 'morning', array['طالب جديد تماماً']);
reset role;
delete from public.portal_accounts where id = (select portal_account_id from public.students where year_id = :'y2' and full_name = 'طالب جديد تماماً');
:as_admin
select t.ok((select r ->> 'created' = '1' and r ->> 'history' = '1' from public.portal_generate_accounts(:'y2', :'rad') r), 'a new account picks up the earlier-year record');
delete from public.students where year_id = :'y0' and department_id = :'rad' and full_name in ('أحمد كريم جواد', 'طالب جديد تماماً');
delete from public.academic_years where id in (:'y2', :'y00');
delete from public.announcements where audience = 'students';

-- ===== كلمات المرور =====
:as_t1
select t.expect_error($$select public.change_my_password('wrong', 'abcdef12')$$, '%غير صحيحة%');
select public.change_my_password('secret123', 'abcdef12');
reset role;
select t.ok((select encrypted_password = extensions.crypt('abcdef12', encrypted_password) from auth.users where id = :'t1_id'), 'password changed');
select t.ok((select not must_change_password from public.profiles where id = :'t1_id'), 'must_change cleared');

-- ===== إدارة الحسابات =====
:as_admin
select t.expect_error(format($$select public.update_account(%L, 'مدير', null, 'admin', null, false)$$, :'admin_id'), '%صلاحية%');
:as_dean
select t.expect_error(format($$select public.update_account(%L, 'مدير', null, 'admin', null, false)$$, :'admin_id'), '%صلاحية%');
select public.update_account(:'t2_id', 'تدريسي التخدير', 'م.د', 'teacher', :'ans', false);
reset role;
select t.ok((select banned_until > now() + interval '50 years' from auth.users where id = :'t2_id'), 'deactivated user banned');
select t.ok((select encrypted_password like '$2a$10$%' from auth.users where id = :'t3_id'), 'bcrypt cost 10');
:as_t2
select t.ok(public.my_role() is null, 'inactive user has no role');
select t.ok((select count(*) from public.departments) = 0 and (select count(*) from public.settings) = 0, 'and reads nothing');
:as_dean
select public.delete_account(:'t1_id');
select t.ok((select teacher_ids = '{}' from public.subjects where id = :'s1'), 'deleted teacher removed from subject');
:as_asst
select t.expect_error(format($$select public.delete_account(%L)$$, :'t3_id'), '%مدير النظام والعميد%');

-- ===== حماية إضافية حتى لو مُنحت صلاحية التنفيذ خطأً (مثلاً بعد استعادة نسخة احتياطية) =====
reset role;
grant execute on function public._create_user(text, text, text, text, uuid, text) to authenticated;
grant execute on function public.write_audit(text, text, text, uuid, text, jsonb) to authenticated;
:as_anshead
select t.expect_error($$select public._create_user('intruder', 'secret123', 'مستخدم دخيل', 'admin', null, null)$$, '%صلاحية%');
select t.expect_error($$select public.write_audit('grade.update', 'grade', null, null, 'سجل مزيف', null)$$, '%permission denied%');
select public.create_account('ans05', 'secret123', 'تدريسي عبر الواجهة', 'teacher');
reset role;
revoke execute on function public._create_user(text, text, text, text, uuid, text) from authenticated;
revoke execute on function public.write_audit(text, text, text, uuid, text, jsonb) from authenticated;
select t.ok((select count(*) = 0 from auth.users where email = 'intruder@exam.local'), 'no intruder account');
select t.ok((select count(*) = 0 from public.audit_log where summary = 'سجل مزيف'), 'no forged audit entry');
select t.ok((select department_id from public.profiles where username = 'ans05') = :'ans', 'legit account via RPC still works');

-- ===== المستخدم المجهول =====
reset role;
set role anon;
select t.expect_error($$select count(*) from public.departments$$, '%permission denied%');
select t.expect_error($$select public.save_grades(gen_random_uuid(), '[]')$$, '%permission denied%');

-- ===== الإعدادات =====
:as_asst
update public.settings set pass_mark = 60 where id = 1;
select t.ok((select pass_mark from public.settings) = 50, 'assistant dean cannot change settings (silently filtered)');
:as_admin
update public.settings set rounding = 'ceil' where id = 1;
select t.ok((select count(*) >= 1 from public.audit_log where action = 'settings.update' and details -> 'new' ->> 'rounding' = 'ceil'), 'settings audited');
select t.ok((select count(*) >= 2 from public.audit_log where action in ('entry.close','entry.open')), 'lock audited');

-- ===== توزيع الدرجة ودرجات الدور الثاني (الإصدار 12) =====
:as_admin
insert into public.subjects (year_id, department_id, stage, shift, term, name, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 2, 'morning', 1, 'مادة دور ثان', 40, 0, 0) returning id as r2s \gset
reset role;
alter table public.grades disable trigger user;
insert into public.grades (subject_id, student_id, r2_final_theory) select :'r2s', id, 58 from public.students where department_id = :'rad' and seq = 1 limit 1;
alter table public.grades enable trigger user;
:as_admin
select t.expect_error(format($$update public.subjects set coursework_max = 50 where id = %L$$, :'r2s'), '%لا يتوافق مع درجات%');
update public.subjects set coursework_max = 41 where id = :'r2s';
-- خصم الدور الثاني جزء من توزيع الدرجة: لا يغيّره مقرر القسم في قائمة معتمدة
select set_config('app.status_rpc', 'on', false);
update public.subjects set status = 'approved' where id = :'r2s';
select set_config('app.status_rpc', '', false);
:as_radhead
select t.expect_error(format($$update public.subjects set r2_deduction = 0 where id = %L$$, :'r2s'), '%مرسلة أو معتمدة%');
:as_admin
delete from public.subjects where id = :'r2s';

-- ===== تغيير كلمة المرور يُنهي الجلسات الأخرى (الإصدار 12) =====
reset role;
insert into auth.sessions (id, user_id) values
  ('00000000-0000-0000-0000-0000000000a1', :'cmt_id'), ('00000000-0000-0000-0000-0000000000a2', :'cmt_id'), ('00000000-0000-0000-0000-0000000000b1', :'dean_id');
select set_config('request.jwt.claims', json_build_object('sub', :'cmt_id', 'session_id', '00000000-0000-0000-0000-0000000000a1')::text, false);
set role authenticated;
select public.change_my_password('secret123', 'secret456');
reset role;
select t.ok((select array_agg(id::text) from auth.sessions where user_id = :'cmt_id') = array['00000000-0000-0000-0000-0000000000a1'], 'own password change keeps this session only');
:as_admin
select public.reset_password(:'cmt_id', 'secret123');
reset role;
select t.ok((select count(*) from auth.sessions where user_id = :'cmt_id') = 0, 'reset by admin ends every session of the account');
select t.ok((select count(*) from auth.sessions where user_id = :'dean_id') = 1, 'other accounts keep their sessions');

-- ===== جبر الكسور (الإصدار 13): كل درجة عدد صحيح =====
reset role;
select t.ok((select array_agg(public.apply_rounding(x) order by x) from unnest(array[49.4, 49.5, 49.49, 50]) x) = array[49, 49, 50, 50]::numeric[], 'half a mark or more rounds up, less is dropped (whatever the old setting says)');

-- ===== المادة 8 من تعليمات 11 لسنة 2026 (الإصدار 14): الراسب في الدور الأول لا يدخل الدور الثاني =====
select id as y26 from public.academic_years where label = '2026-2027' \gset
select id as y25 from public.academic_years where label = '2025-2026' \gset
create or replace function t.class_of(p_year uuid, p_dept uuid, p_tag text) returns void language plpgsql as $$
declare v_s uuid; v_st uuid; i int; j int;
begin
  -- 6 مواد معتمدة في الدور الأول، و5 طلبة: 1 غائب بلا عذر، 2 لم يجتز 4، 3 لم يجتز 3، 4 مؤجل، 5 ناجح
  alter table public.subjects disable trigger user; alter table public.students disable trigger user; alter table public.grades disable trigger user;
  for j in 1..5 loop
    insert into public.students (year_id, department_id, stage, shift, seq, full_name, verify_code) values (p_year, p_dept, 3, 'evening', j, p_tag || ' طالب ' || j, p_tag || '00000000000' || j);
  end loop;
  for i in 1..6 loop
    insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, status, cw_status)
    values (p_year, p_dept, 3, 'evening', case when i <= 3 then 1 else 2 end, p_tag || ' مادة ' || i, 3, 40, 0, 0, 'approved', 'approved') returning id into v_s;
    insert into public.grades (subject_id, student_id, cw_theory, final_theory, special)
    select v_s, st.id, 20, case when (st.seq = 1 and i = 2) or (st.seq = 4 and i = 1) then null when (st.seq = 2 and i <= 4) or (st.seq = 3 and i <= 3) then 10 else 40 end,
           case when st.seq = 1 and i = 2 then 'absent' when st.seq = 4 and i = 1 then 'postponed' end
    from public.students st where st.year_id = p_year and st.department_id = p_dept and st.stage = 3 and st.shift = 'evening';
  end loop;
  alter table public.subjects enable trigger user; alter table public.students enable trigger user; alter table public.grades enable trigger user;
end $$;
select t.class_of(:'y26', :'rad', 'NEW');
select t.class_of(:'y25', :'rad', 'OLD');
\set bars 'select array_agg(coalesce(public.round1_barred(id), ''-'') order by seq) from public.students where stage = 3 and shift = ''evening'' and year_id = '
select t.ok((:bars :'y26') = array['absence', 'half', '-', '-', '-'], 'absent without excuse, or more than half failed: no second round');
select t.ok((:bars :'y25') = array['-', '-', '-', '-', '-'], 'earlier years are not affected');
:as_admin
-- الأعداد في المتابعة: المادة 1 لم يجتزها 2 و3 و4 (مؤجل)، والأول غائب في المادة 2 وحدها
select t.ok((select array_agg(p.n_r2_needed order by s.term, s.name) from public.subject_progress p join public.subjects s on s.id = p.subject_id where p.year_id = :'y26' and p.stage = 3 and p.shift = 'evening') = array[2, 1, 1, 0, 0, 0], 'second-round counts leave them out');
select t.ok((select array_agg(p.n_r2_needed order by s.term, s.name) from public.subject_progress p join public.subjects s on s.id = p.subject_id where p.year_id = :'y25' and p.stage = 3 and p.shift = 'evening') = array[3, 3, 2, 1, 0, 0], 'counts of earlier years unchanged');
select id as ns1 from public.subjects where name = 'NEW مادة 1' \gset
select id as ns2 from public.subjects where name = 'NEW مادة 2' \gset
select id as nst1 from public.students where full_name = 'NEW طالب 1' \gset
select id as nst2 from public.students where full_name = 'NEW طالب 2' \gset
select id as nst3 from public.students where full_name = 'NEW طالب 3' \gset
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L::text, 'r2_final_theory', 40)))$$, :'ns2', :'nst1'), '%بلا عذر%');
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L::text, 'r2_final_theory', 40)))$$, :'ns1', :'nst2'), '%أكثر من نصف%');
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L::text, 'r2_special', 'postponed')))$$, :'ns1', :'nst3'), '%لا يجوز تأجيل%');
select t.ok(public.save_grades(:'ns1', jsonb_build_array(jsonb_build_object('student_id', :'nst3', 'r2_final_theory', 40))) is not null, 'half or less may sit the second round');
-- الحكم من القوائم المعتمدة وحدها
reset role;
begin;
alter table public.subjects disable trigger user;
update public.subjects set status = 'submitted' where name in ('NEW مادة 2', 'NEW مادة 4');
select t.ok((:bars :'y26') = array['-', '-', '-', '-', '-'], 'unapproved lists do not bar anyone');
rollback;
-- الاستثناء الوزاري: للعميد ومدير النظام، لسنة بعينها، ويُسجَّل
:as_asst
select t.expect_error(format($$select public.set_year_exceptions(%L, true, true)$$, :'y26'), '%مدير النظام أو العميد%');
:as_admin
select t.expect_error(format($$select public.set_year_exceptions(%L, true, true)$$, :'y25'), '%2026-2027%');
-- لا يُعدَّل الجدول مباشرة (فلا يبقى الاستثناء بلا سجل)، وقائمة الراسبين لا تُقرأ إلا عبر الدوال وبحسب الصلاحية
select t.expect_error(format($$update public.academic_years set allow_r2_absent = true where id = %L$$, :'y26'), '%صفحة الإعدادات%');
select t.expect_error($$insert into public.academic_years (label, allow_r2_over_half) values ('2030-2031', true)$$, '%صفحة الإعدادات%');
select t.expect_error('select * from public.round1_bars', '%permission denied%');
select t.ok(cardinality(public.round1_barred_in(:'y26')) = 2 and cardinality(public.round1_barred_in(:'y25')) = 0, 'barred students of a year at once');
:as_radhead
select t.ok(cardinality(public.round1_barred_in(:'y26')) = 2 and public.round1_barred(:'nst2') = 'half', 'the head sees them for their own department');
:as_anshead
select t.ok(cardinality(public.round1_barred_in(:'y26')) = 0 and public.round1_barred(:'nst2') is null, 'but not for another department');
:as_t1
select t.ok(cardinality(public.round1_barred_in(:'y26')) = 0 and public.round1_barred(:'nst2') is null, 'and a deleted or disabled account never');
reset role; select set_config('request.jwt.claims', json_build_object('sub', :'t3_id')::text, false); set role authenticated;
select t.ok(public.my_role() = 'teacher' and cardinality(public.round1_barred_in(:'y26')) = 0 and public.round1_barred(:'nst2') is null, 'nor a teacher');
:as_admin
select public.set_year_exceptions(:'y26', true, true);
select t.ok((:bars :'y26') = array['-', '-', '-', '-', '-'], 'a ministerial exception opens the second round for that year');
select t.ok(public.save_grades(:'ns2', jsonb_build_array(jsonb_build_object('student_id', :'nst1', 'r2_final_theory', 40))) is not null, 'the absent student may then be entered');
select t.ok((select details -> 'new' ->> 'allow_r2_absent' = 'true' from public.audit_log where action = 'settings.year' order by id desc limit 1), 'exception audited');
select t.ok((public.verify_result((select verify_code from public.students where id = :'nst1')) -> 'year_exceptions' ->> 'allow_r2_absent')::boolean, 'verify page knows the exception');
select public.set_year_exceptions(:'y26', false, false);
reset role;
alter table public.subjects disable trigger user; alter table public.students disable trigger user;
delete from public.subjects where stage = 3 and shift = 'evening' and department_id = :'rad';
delete from public.students where stage = 3 and shift = 'evening' and department_id = :'rad';
alter table public.subjects enable trigger user; alter table public.students enable trigger user;

-- ===== امتحان المواد المحمل بها (الإصدار 13) =====
select id as y0 from public.academic_years where label = '2025-2026' \gset
alter table public.subjects disable trigger user;
alter table public.students disable trigger user;
alter table public.grades disable trigger user;
insert into public.students (year_id, department_id, stage, shift, seq, full_name, verify_code) values
  (:'y0', :'rad', 1, 'morning', 1, 'محمل بمادة', 'CARRIED000000001') returning id as cst \gset
insert into public.students (year_id, department_id, stage, shift, seq, full_name, verify_code) values
  (:'y0', :'rad', 1, 'morning', 2, 'ناجح تماماً', 'CARRIED000000002') returning id as cok \gset
-- المادة المرحّلة خصم دورها الثاني صفر، وامتحان التحميل يتبع الخصم العام
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, status, r2_status, cw_status, r2_deduction)
values (:'y0', :'rad', 1, 'morning', 1, 'مادة التحميل', 3, 40, 0, 0, 'approved', 'approved', 'approved', 0) returning id as csub \gset
insert into public.grades (subject_id, student_id, cw_theory, final_theory, r2_final_theory) values (:'csub', :'cst', 18, 15, 20), (:'csub', :'cok', 30, 40, null);
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, status, r2_status, cw_status)
values (:'y0', :'rad', 1, 'morning', 2, 'مادة ثانية', 2, 40, 0, 0, 'approved', 'approved', 'approved') returning id as csub2 \gset
insert into public.grades (subject_id, student_id, cw_theory, final_theory) values (:'csub2', :'cst', 30, 40), (:'csub2', :'cok', 30, 40);
alter table public.subjects enable trigger user;
alter table public.students enable trigger user;
alter table public.grades enable trigger user;
update public.settings set second_round_deduction = 10, second_round_cap = null where id = 1;
\set save 'public.save_carried_grade(:''csub'', :''cst'', :''y'','

:as_radhead
select t.ok((:save '{"cw_theory": 29.5, "final_theory": 14.4}')).approved_round = 0, 'head enters a carried exam of the department');
select t.ok((select (cw_theory, final_theory, approved_round) = (30::numeric, 14::numeric, 0::smallint) from public.carried_grades where student_id = :'cst'), 'fractions rounded, not approved yet');
select t.ok((select x -> 'carried' = 'null'::jsonb from jsonb_array_elements(public.verify_result('CARRIED000000001') -> 'subjects') x where x ->> 'name' = 'مادة التحميل'), 'an unapproved carried grade changes nothing');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{}', true)$$, :'csub', :'cst', :'y'), '%اللجنة الامتحانية%');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 61}')$$, :'csub', :'cst', :'y'), '%بين 0 و 60%');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"r2_final_theory": 40}')$$, :'csub', :'cst', :'y'), '%الدور الأول%');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cok', :'y'), '%مجتاز%');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cst', :'y0'), '%لاحقة%');
-- الراسب في ثلاث مواد، ومن لم تكتمل نتيجته، ليسا محملين
reset role;
alter table public.subjects disable trigger user;
update public.subjects set status = 'submitted' where id = :'csub2';
:as_radhead
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cst', :'y'), '%ناجحاً بالتحميل%');
reset role;
update public.subjects set status = 'approved' where id = :'csub2';
update public.settings set max_failed_subjects = 0 where id = 1;
:as_radhead
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cst', :'y'), '%ناجحاً بالتحميل%');
reset role;
update public.settings set max_failed_subjects = 2 where id = 1;
alter table public.subjects enable trigger user;
:as_radhead
select t.expect_error($$insert into public.carried_grades (subject_id, student_id, exam_year_id) select subject_id, student_id, exam_year_id from public.carried_grades$$, '%permission denied%');
:as_anshead
select t.ok((select count(*) from public.carried_grades) = 0, 'other department heads do not see them');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cst', :'y'), '%صلاحية%');
:as_t1
select t.ok((select count(*) from public.carried_grades) = 0, 'teachers do not see them');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"final_theory": 40}')$$, :'csub', :'cst', :'y'), '%صلاحية%');

-- اللجنة تعتمد الدور الأول (44: غير مجتاز)، ثم يُدخل الدور الثاني ويُعتمد
:as_cmt
select t.ok(public.approve_carried_grades(jsonb_build_array(jsonb_build_object('subject_id', :'csub', 'student_id', :'cst', 'exam_year_id', :'y'))) = 1, 'committee approves in bulk');
select t.ok((select (x -> 'carried' ->> 'total')::numeric = 44 and not (x -> 'carried' ->> 'passed')::boolean and x -> 'carried' ->> 'year' = '2026-2027' and (x ->> 'r2_total')::numeric = 38
             from jsonb_array_elements(public.verify_result('CARRIED000000001') -> 'subjects') x where x ->> 'name' = 'مادة التحميل'), 'verify page shows the new grade and keeps the old one');
:as_radhead
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"cw_theory": 40}')$$, :'csub', :'cst', :'y'), '%معتمدة%');
select t.ok((:save '{"r2_final_theory": 35}')).approved_round = 1, 'head enters the second round');
select t.ok((select x -> 'carried' -> 'r2_total' = 'null'::jsonb from jsonb_array_elements(public.verify_result('CARRIED000000001') -> 'subjects') x where x ->> 'name' = 'مادة التحميل'), 'second round hidden until approved');
:as_cmt
select t.ok((:save '{}', true)).approved_round = 2, 'committee approves the second round');
-- 30 + 35 = 65، ناقص خصم الدور الثاني العام = 55
select t.ok((select (x -> 'carried' ->> 'r2_total')::numeric = 55 and (x -> 'carried' ->> 'r2_passed')::boolean from jsonb_array_elements(public.verify_result('CARRIED000000001') -> 'subjects') x where x ->> 'name' = 'مادة التحميل'), 'second round with the general deduction');
select t.expect_error(format($$select public.save_carried_grade(%L, %L, %L, '{"r2_final_theory": 50}')$$, :'csub', :'cst', :'y'), '%ألغِ الاعتماد%');
select t.expect_error(format($$select public.reopen_carried_grade(%L, %L, %L, '  ')$$, :'csub', :'cst', :'y'), '%سبب%');
select public.reopen_carried_grade(:'csub', :'cst', :'y', 'خطأ في الإدخال');
select t.ok((select approved_round = 1 from public.carried_grades where student_id = :'cst'), 'reopening goes back one round');
:as_radhead
select t.expect_error(format($$select public.reopen_carried_grade(%L, %L, %L, 'سبب')$$, :'csub', :'cst', :'y'), '%اللجنة الامتحانية%');
select t.expect_error(format($$select public.delete_carried_grade(%L, %L, %L)$$, :'csub', :'cst', :'y'), '%معتمد%');
reset role;
select t.ok((select array_agg(action order by id) from public.audit_log where action like 'carried.%')
            = array['carried.save','carried.approve','carried.save','carried.approve','carried.reopen'], 'every step audited');
select t.ok((select details ->> 'reason' = 'خطأ في الإدخال' from public.audit_log where action = 'carried.reopen'), 'reason kept');
-- إلغاء الدور الأول يمحو درجة الدور الثاني غير المعتمدة، والمعتمد المجتاز لا يُعتمد ثانية
:as_cmt
select public.reopen_carried_grade(:'csub', :'cst', :'y', 'تصحيح الدور الأول');
select t.ok((select approved_round = 0 and r2_final_theory is null and final_theory = 14 from public.carried_grades where student_id = :'cst'), 'reopening the first round clears the pending second round');
select t.ok((:save '{"final_theory": 40}', true)).approved_round = 1, 'corrected and approved');
select t.expect_error(format($$select public.approve_carried_grades(jsonb_build_array(jsonb_build_object('subject_id', %L::uuid, 'student_id', %L::uuid, 'exam_year_id', %L::uuid)))$$, :'csub', :'cst', :'y'), '%معتمدة مسبقاً%');
reset role;
-- السجل الأصلي لم يُمس
select t.ok((select (cw_theory, final_theory, r2_final_theory) = (18::numeric, 15::numeric, 20::numeric) from public.grades where subject_id = :'csub' and student_id = :'cst'), 'the original grade is untouched');
:as_admin
update public.settings set second_round_deduction = 0 where id = 1;
delete from public.subjects where id in (:'csub', :'csub2');
select t.ok((select count(*) from public.carried_grades) = 0, 'deleting the subject removes its carried exams');

-- ===== درجات القرار (الإصدار 15، CLAUDE.md القسم 3-ج) =====
reset role;
alter table public.subjects disable trigger user; alter table public.students disable trigger user; alter table public.grades disable trigger user;
insert into public.students (year_id, department_id, stage, shift, seq, full_name, verify_code, status)
select :'y', :'rad', 3, 'evening', x.n, 'قرار طالب ' || x.n, 'DECISION0000000' || x.n, x.st from (values (1, 'active'), (2, 'active'), (3, 'active'), (4, 'withdrawn')) x(n, st);
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, ministerial, final_min, status, cw_status, r2_status)
select :'y', :'rad', 3, 'evening', x.term, x.name, 2, 40, 0, 0, x.fm is not null, x.fm, x.st, 'approved', x.r2
from (values (1, 'ق أ', null::numeric, 'approved', 'draft'), (1, 'ق ب', null, 'approved', 'draft'), (2, 'ق ج', null, 'approved', 'draft'),
             (2, 'ق وزارية', 30, 'approved', 'draft'), (2, 'ق ثانٍ', null, 'approved', 'approved'), (2, 'ق مرسلة', null, 'submitted', 'draft')) x(term, name, fm, st, r2);
create function t.sub(p_name text) returns uuid language sql stable security definer as $$ select id from public.subjects where name = p_name $$;
create function t.std(p_n int) returns uuid language sql stable security definer as $$ select id from public.students where full_name = 'قرار طالب ' || p_n $$;
-- درجة واحدة لكل سطر: المادة، والطالب، والدرجة قبل القرار، وما يُضاف
create function t.items(variadic p text[]) returns jsonb language sql stable security definer as $$
  select jsonb_agg(jsonb_build_object('subject_id', t.sub(split_part(x, '|', 1)), 'student_id', t.std(split_part(x, '|', 2)::int), 'before', split_part(x, '|', 3)::numeric, 'marks', split_part(x, '|', 4)::numeric)) from unnest(p) x $$;
create function t.mark(p_name text, p_n int) returns public.grades language sql stable security definer as $$ select g from public.grades g where subject_id = t.sub(p_name) and student_id = t.std(p_n) $$;
grant execute on all functions in schema t to authenticated, anon;
insert into public.grades (subject_id, student_id, cw_theory, final_theory, special, r2_final_theory)
select t.sub(x.s), t.std(x.n), x.cw, x.ex, x.sp, x.r2 from (values
  ('ق أ', 1, 20, 27, null, null), ('ق ب', 1, 20, 28, null, null), ('ق ج', 1, 18, 30, null, null), ('ق وزارية', 1, 30, 40, null, null), ('ق ثانٍ', 1, 30, 40, null, null), ('ق مرسلة', 1, 20, 28, null, null),
  ('ق أ', 2, 20, null, 'absent', null), ('ق ب', 2, 20, 24, null, null), ('ق ج', 2, 20, 29, null, null), ('ق وزارية', 2, 20, 29, null, null),
  ('ق أ', 3, 20, 22, null, null), ('ق ب', 3, 20, 40, null, null), ('ق وزارية', 3, 18, 30, null, null), ('ق ثانٍ', 3, 20, 20, null, 28),
  ('ق أ', 4, 20, 28, null, null)) x(s, n, cw, ex, sp, r2);
alter table public.subjects enable trigger user; alter table public.students enable trigger user; alter table public.grades enable trigger user;

-- الإعداد للجنة والإدارة وحدهما
:as_radhead
select t.expect_error(format($$select public.save_decision(null, %L, '{"marks": 10, "round": 1}')$$, :'y'), '%اللجنة الامتحانية%');
:as_t1
select t.expect_error(format($$select public.save_decision(null, %L, '{"marks": 10, "round": 1}')$$, :'y'), '%اللجنة الامتحانية%');
:as_cmt
select t.expect_error(format($$select public.save_decision(null, %L, '{"marks": 0, "round": 1}')$$, :'y'), '%بين 1 و50%');
select t.expect_error(format($$select public.save_decision(null, %L, '{"marks": 10}')$$, :'y'), '%الدور%');
select public.save_decision(null, :'y', '{"marks": 10, "round": 1, "notes": "  "}') as dq \gset
select t.ok((select (basis, scope, only_change, stages, notes, created_by_name) is not distinct from ('student', 'all', false, null::smallint[], null::text, 'عضو اللجنة') from public.mark_decisions where id = :'dq'), 'decision defaults');
\set propose 'public.propose_decision_grants(:''dq'', '
-- T46: 47 و48 و48 ← 3 + 2 + 2 = 7 من 10؛ وT51: المقترح لا أثر له
select t.ok(:propose t.items('ق أ|1|47|3', 'ق ب|1|48|2', 'ق ج|1|48|2')) = 3, 'three subjects proposed');
select t.ok((t.mark('ق أ', 1)).decision is null and (select not public.grade_passed(s, t.mark('ق أ', 1)) from public.subjects s where s.id = t.sub('ق أ')), 'a proposal changes no grade');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ب|1|48|3'))$$, :'dq'), '%50 بالضبط%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ب|1|47|3'))$$, :'dq'), '%تغيّرت الدرجة من 47 إلى 48%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق أ|2|48|2'))$$, :'dq'), '%غائب%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق وزارية|2|49|1'))$$, :'dq'), '%الامتحان التقويمي 29 أقل من 30%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ثانٍ|2|48|2'))$$, :'dq'), '%درجة غير مُدخلة%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق مرسلة|1|48|2'))$$, :'dq'), '%القائمة غير معتمدة%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق أ|4|48|2'))$$, :'dq'), '%غير مستمر%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ب|3|60|0'))$$, :'dq'), '%مجتازة%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ثانٍ|3|48|2'))$$, :'dq'), '%أدى فيها الدور الثاني%');
select t.ok((select count(*) from public.decision_grants) = 3, 'a rejected list leaves nothing behind');
-- إعادة الاقتراح للمادة نفسها تحل محل السابقة
select t.ok(:propose t.items('ق ب|1|48|2')) = 1 and (select count(*) from public.decision_grants) = 3, 'proposing again replaces');
-- الشروط تُقفل بعد التسجيل، والكتاب يُعدَّل
select t.expect_error(format($$select public.save_decision(%L, null, '{"marks": 5}')$$, :'dq'), '%فلا تتغير شروطه%');
select t.expect_error(format($$select public.approve_decision_grants(%L, t.items('ق أ|1|47|3'))$$, :'dq'), '%مدير النظام والعميد%');
:as_dean
select t.expect_error(format($$select public.approve_decision_grants(%L, t.items('ق أ|1|47|3'))$$, :'dq'), '%عدد الكتاب وتاريخه%');
select public.save_decision(:'dq', null, '{"letter_no": " و/1234 ", "letter_date": "2027-06-30", "authority": "وزارة التعليم العالي والبحث العلمي"}');
select t.expect_error(format($$select public.approve_decision_grants(%L, t.items('ق ج|2|49|1'))$$, :'dq'), '%ليست في قائمة المصادقة%');
select t.ok(public.approve_decision_grants(:'dq', t.items('ق أ|1|47|3', 'ق ب|1|48|2', 'ق ج|1|48|2')) = 3, 'dean approves');
select t.ok((select string_agg(concat_ws('/', trim_scale(public.grade_total(s, g)), trim_scale(g.decision), public.grade_passed(s, g)::text), ' ' order by s.name) from public.subjects s join public.grades g on g.subject_id = s.id where g.student_id = t.std(1) and s.name in ('ق أ', 'ق ب', 'ق ج'))
            = '50/3/true 50/2/true 50/2/true', 'T46: each subject becomes exactly 50');
select t.ok((select sum(marks) = 7 and bool_and(approved_at is not null and approved_by_name = 'العميد' and after = 50) from public.decision_grants), '7 of 10 used and documented');
select t.ok((select (x ->> 'by_decision')::boolean and (x ->> 'total')::numeric = 50 from jsonb_array_elements(public.verify_result('DECISION00000001') -> 'subjects') x where x ->> 'name' = 'ق أ'), 'verify page shows a pass by decision');
select t.ok((select (details ->> 'marks')::int = 7 and (details ->> 'students')::int = 1 and details -> 'items' -> 0 ->> 'before' = '47' from public.audit_log where action = 'decision.approve' order by id desc limit 1), 'approval audited with each grade before the decision');
select t.ok((select details ->> 'reason' like '%و/1234%' and (details -> 'new' ->> 'decision')::numeric = 3 from public.audit_log where action = 'grade.update' and summary like 'ق أ — %' order by id desc limit 1), 'each grade change carries the letter number');
-- T56: لا تُعدَّل درجة مادة لها قرار، ولا درجات القرار من خارج دوالها، ولا يُحذف الكتاب
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L::text, 'final_theory', 30)), 'تصحيح')$$, t.sub('ق أ'), t.std(1)), '%درجة قرار معتمدة%');
select t.expect_error(format($$update public.grades set decision = null where subject_id = %L$$, t.sub('ق أ')), '%صفحة «درجات القرار» فقط%');
select t.expect_error(format($$delete from public.grades where subject_id = %L and student_id = %L$$, t.sub('ق أ'), t.std(1)), '%درجة قرار معتمدة%');
select t.ok(public.save_grades(t.sub('ق أ'), jsonb_build_array(jsonb_build_object('student_id', t.std(1)::text, 'note', 'ملاحظة')), 'ملاحظة') is not null, 'a note may still be written');
select t.expect_error(format($$select public.save_decision(%L, null, '{"letter_no": ""}')$$, :'dq'), '%فلا يُحذف عدد الكتاب%');
select t.expect_error(format($$select public.delete_decision(%L)$$, :'dq'), '%درجات معتمدة%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق أ|1|47|3'))$$, :'dq'), '%لها درجة قرار%');
select t.expect_error('insert into public.decision_grants select * from public.decision_grants', '%permission denied%');
select t.expect_error(format($$select public.decision_left(d, %L) from public.mark_decisions d$$, t.std(1)), '%permission denied%');
-- الاطلاع: مقرر القسم لقسمه، والتدريسي لا شيء
:as_radhead
select t.ok((select count(*) from public.decision_grants) = 3 and (select count(*) from public.mark_decisions) = 1, 'the head sees the grants of the department');
:as_anshead
select t.ok((select count(*) from public.decision_grants) = 0, 'but not of another department');
reset role; select set_config('request.jwt.claims', json_build_object('sub', :'t3_id')::text, false); set role authenticated;
select t.ok((select count(*) from public.decision_grants) = 0 and (select count(*) from public.mark_decisions) = 0, 'teachers see nothing');
-- الإلغاء: بسبب، وتعود الدرجة كما كانت
:as_cmt
select t.expect_error(format($$select public.revoke_decision_grants(%L, t.items('ق ج|1|48|2'), 'سبب')$$, :'dq'), '%مدير النظام والعميد%');
:as_admin
select t.expect_error(format($$select public.revoke_decision_grants(%L, t.items('ق ج|1|48|2'), ' ')$$, :'dq'), '%سبب%');
select t.ok(public.revoke_decision_grants(:'dq', t.items('ق ج|1|48|2'), 'خطأ في الكتاب') = 1, 'revoked');
select t.ok((t.mark('ق ج', 1)).decision is null and (select count(*) from public.decision_grants) = 2, 'the grade is back to 48');
select t.ok((select details ->> 'reason' = 'خطأ في الكتاب' from public.audit_log where action = 'decision.revoke' order by id desc limit 1), 'with its reason');
-- المقترح الذي تغيّرت درجته بعد إعداده لا يُعتمد
select t.ok(:propose t.items('ق ج|2|49|1')) = 1, 'proposed at 49');
select public.save_grades(t.sub('ق ج'), jsonb_build_array(jsonb_build_object('student_id', t.std(2)::text, 'final_theory', 28)), 'تصحيح');
select t.expect_error(format($$select public.approve_decision_grants(%L, t.items('ق ج|2|49|1'))$$, :'dq'), '%تغيّرت الدرجة من 49 إلى 48%');
select t.ok(public.remove_decision_grants(:'dq', t.items('ق ج|2|49|1', 'ق أ|1|47|3')) = 1, 'only what is not approved is removed');

-- T50: 5 ثم 5
select public.save_decision(null, :'y', '{"marks": 5, "round": 1, "letter_no": "1", "letter_date": "2027-06-01"}') as d5 \gset
select public.save_decision(null, :'y', '{"marks": 5, "round": 1, "letter_no": "2", "letter_date": "2027-06-20"}') as d6 \gset
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق أ|3|42|8'))$$, :'d5'), '%تحتاج 8 والمتاح 5%');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق أ|3|42|8'))$$, :'d6'), '%تحتاج 8 والمتاح 5%');
select t.expect_error(format($$select public.save_decision(%L, null, jsonb_build_object('adds_to', %L::uuid))$$, :'d5', :'d5'), '%مع نفسه%');
select public.save_decision(:'d6', null, jsonb_build_object('adds_to', :'d5'));
select t.expect_error(format($$select public.save_decision(%L, null, jsonb_build_object('adds_to', %L::uuid))$$, :'d5', :'d6'), '%مع نفسه%');
select t.expect_error(format($$select public.save_decision(null, %L, jsonb_build_object('marks', 5, 'round', 1, 'adds_to', %L::uuid))$$, :'y', :'d5'), '%مجموع مع قرار آخر%');
select t.expect_error(format($$select public.save_decision(%L, null, '{"round": 2}')$$, :'d5'), '%فلا يتغير دوره أو طريقة احتسابه%');
select t.expect_error(format($$select public.save_decision(%L, null, '{"basis": "subject"}')$$, :'d5'), '%فلا يتغير دوره أو طريقة احتسابه%');
select t.expect_error(format($$select public.save_decision(null, %L, jsonb_build_object('marks', 5, 'round', 2, 'adds_to', %L::uuid))$$, :'y', :'d6'), '%في السنة والدور نفسيهما%');
select t.ok(public.propose_decision_grants(:'d6', t.items('ق أ|3|42|8')) = 1, 'T50: joined, 8 of 10');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق وزارية|3|48|2', 'ق أ|3|42|8'))$$, :'d5'), '%');
select t.ok(public.propose_decision_grants(:'d5', t.items('ق وزارية|3|48|2')) = 1, 'the ministerial subject with 30 in the exam takes the last two of the ten');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ب|1|48|2'))$$, :'d5'), '%لها درجة قرار مسجلة%');
select t.expect_error(format($$select public.delete_decision(%L)$$, :'d5'), '%يُجمع مع هذا القرار%');
select t.expect_error(format($$select public.save_decision(%L, null, '{"marks": 4}')$$, :'d5'), '%فلا تتغير شروطه%');
select t.ok(public.approve_decision_grants(:'d6', t.items('ق أ|3|42|8')) = 1, 'approved with the earlier decision counted in');
select t.ok((t.mark('ق أ', 3)).decision = 8, '8 marks written to the grade');
-- T52: الدور الثاني، وT54: لكل مادة
select public.save_decision(null, :'y', '{"marks": 5, "round": 2, "basis": "subject", "letter_no": "3", "letter_date": "2027-09-25"}') as d2 \gset
select t.ok(public.propose_decision_grants(:'d2', t.items('ق ثانٍ|3|48|2')) = 1 and public.approve_decision_grants(:'d2', t.items('ق ثانٍ|3|48|2')) = 1, 'round two');
select t.ok((select public.grade_r2_total(s, g) = 50 and public.grade_r2_passed(s, g) and g.decision is null and g.r2_decision = 2 from public.subjects s, lateral (select (t.mark('ق ثانٍ', 3)).*) g where s.id = t.sub('ق ثانٍ')), 'T52: 48 + 2 = 50 without deduction');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ثانٍ|2|48|2'))$$, :'d2'), '%راسب في الدور الأول ولا دور ثانياً له%');
-- مراحل ومواد بعينها
select public.save_decision(null, :'y', '{"marks": 5, "round": 1, "stages": [4, 4, 2]}') as d4 \gset
select t.ok((select stages = array[2, 4]::smallint[] from public.mark_decisions where id = :'d4'), 'stages tidied');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ج|2|48|2'))$$, :'d4'), '%المرحلة غير مشمولة%');
select public.save_decision(:'d4', null, '{"stages": null, "scope": "ministerial"}');
select t.expect_error(format($$select public.propose_decision_grants(%L, t.items('ق ج|2|48|2'))$$, :'d4'), '%خارج المواد المشمولة%');
select public.delete_decision(:'d4');
select t.ok((select count(*) from public.mark_decisions where id = :'d4') = 0 and (select count(*) = 1 from public.audit_log where action = 'decision.delete'), 'an unused decision is deleted');
reset role;
drop function t.items(text[]), t.mark(text, int), t.sub(text), t.std(int);

-- ===== الإصدار 16: ما كان ممنوعاً في الواجهة وحدها صار ممنوعاً هنا، ولو أُرسل الطلب مباشرة =====
:as_admin
select public.create_account('tchv', 'secret123', 'تدريسي الحماية', 'teacher', :'rad') as tv_id \gset
select public.create_account('tchw', 'secret123', 'تدريسي قسم آخر', 'teacher', :'ans') as tw_id \gset
\set as_tv 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''tv_id'')::text, false); set role authenticated;'
\set as_tw 'reset role; select set_config(''request.jwt.claims'', json_build_object(''sub'', :''tw_id'')::text, false); set role authenticated;'
:as_radhead
select public.add_students(:'y', :'rad', 4::smallint, 'morning', array['حماية أول', 'حماية ثان', 'حماية ثالث', 'حماية رابع']);
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, teacher_ids, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 4, 'morning', 1, 'حماية معتمدة', 3, array[:'tv_id']::uuid[], 40, 0, 0) returning id as pa \gset
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, teacher_ids, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 4, 'morning', 1, 'حماية ثانية', 2, array[:'tv_id']::uuid[], 40, 0, 0) returning id as pb \gset
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, teacher_ids, coursework_max, cw_practical_max, practical_max)
values (:'y', :'rad', 4, 'morning', 2, 'حماية مفتوحة', 1, array[:'tv_id']::uuid[], 40, 0, 0) returning id as pc \gset
select id as p1 from public.students where full_name = 'حماية أول' \gset
select id as p2 from public.students where full_name = 'حماية ثان' \gset
select id as p3 from public.students where full_name = 'حماية ثالث' \gset
select id as p4 from public.students where full_name = 'حماية رابع' \gset
:as_admin
select public.save_grades(x, format('[{"student_id":"%s","cw_theory":36,"final_theory":49},{"student_id":"%s","cw_theory":20,"final_theory":25},{"student_id":"%s","cw_theory":30,"final_theory":40}]', :'p1', :'p2', :'p3')::jsonb)
from unnest(array[:'pa', :'pb', :'pc']::uuid[]) x;
select public.set_subject_status(x, 'approved') from unnest(array[:'pa', :'pb']::uuid[]) x;

-- سجل الدرجة لطالب ومادة بعينهما: لا يُنقل، ولو من عضو اللجنة أو مدير النظام
:as_radhead
select t.expect_error(format($$update public.grades set student_id = %L where subject_id = %L and student_id = %L$$, :'p4', :'pa', :'p1'), '%لا يُنقل%');
select t.expect_error(format($$update public.grades set subject_id = %L where subject_id = %L and student_id = %L$$, :'pc', :'pa', :'p2'), '%لا يُنقل%');
:as_cmt
select t.expect_error(format($$update public.grades set student_id = %L where subject_id = %L and student_id = %L$$, :'p4', :'pa', :'p1'), '%لا يُنقل%');
:as_admin
select t.expect_error(format($$update public.grades set student_id = %L where subject_id = %L and student_id = %L$$, :'p4', :'pa', :'p1'), '%لا يُنقل%');

-- الفصل والوحدات ونوع المادة تغيّر نتيجة معتمدة: للإدارة وحدها بعد الإرسال، ويبقى الاسم والتدريسيون لمقرر القسم
:as_radhead
select t.expect_error(format('update public.subjects set units = 9 where id = %L', :'pa'), '%قائمة مرسلة أو معتمدة%');
select t.expect_error(format('update public.subjects set term = 2 where id = %L', :'pa'), '%قائمة مرسلة أو معتمدة%');
select t.expect_error(format('update public.subjects set ministerial = true where id = %L', :'pa'), '%قائمة مرسلة أو معتمدة%');
update public.subjects set name = 'حماية مُعتمدة', teacher_ids = array[:'tv_id', :'t3_id']::uuid[] where id = :'pa';
select t.ok((select name = 'حماية مُعتمدة' from public.subjects where id = :'pa'), 'the head may still correct the name and the teachers');
update public.subjects set units = 2, term = 1 where id = :'pc';
update public.subjects set term = 2 where id = :'pc';
select t.ok((select units = 2 from public.subjects where id = :'pc'), 'and everything in a list not sent yet');
:as_admin
update public.subjects set units = 4 where id = :'pa';
select t.ok((select units = 4 from public.subjects where id = :'pa'), 'the administration may change the units of an approved list (logged)');

-- حساب البوابة يُربط من صفحة «بوابة الطلبة» وحدها
select public.portal_generate_accounts(:'y', :'rad', 4::smallint, 'morning');
select portal_account_id as pacc from public.students where id = :'p2' \gset
:as_radhead
select t.expect_error(format('update public.students set portal_account_id = %L where id = %L', :'pacc', :'p1'), '%بوابة الطلبة%');
select t.expect_error(format('update public.students set portal_account_id = null where id = %L', :'p1'), '%بوابة الطلبة%');
select t.expect_error(format($$insert into public.students (year_id, department_id, stage, shift, seq, full_name, portal_account_id) values (%L, %L, 4, 'morning', 9, 'دخيل', %L)$$, :'y', :'rad', :'pacc'), '%بوابة الطلبة%');
update public.students set notes = 'ملاحظة' where id = :'p1';
select t.ok((public.portal_reset_code(:'p1') ->> 'code') is not null, 'the portal page still works for the head');

-- مقرر يدرّس في قسم آخر: مادة واحدة لطالبين، رُصدت درجات أحدهما
:as_admin
select public.add_students(:'y', :'ans', 4::smallint, 'evening', array['خارجي أول', 'خارجي ثان']);
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, teacher_ids, coursework_max, cw_practical_max, practical_max)
values (:'y', :'ans', 4, 'evening', 1, 'مادة خارج القسم', 2, array[:'radhead_id']::uuid[], 40, 0, 0) returning id as px \gset
select public.save_grades(:'px', format('[{"student_id":"%s","cw_theory":30,"final_theory":40}]', (select id from public.students where full_name = 'خارجي أول'))::jsonb);
:as_radhead
select t.ok((select n_students = 2 and n_complete = 1 and n_cw_complete = 1 from public.subject_progress where subject_id = :'px'), 'a head who teaches in another department sees the progress of that subject');

-- التدريسي: طلبة صفوفه بلا رمز التحقق ولا بيانات البوابة والحجب
update public.subjects set teacher_ids = teacher_ids || :'tv_id'::uuid where id = (select id from public.subjects where year_id = :'y' and department_id = :'rad' and stage = 2 and shift = 'morning' order by id limit 1);
:as_tv
select t.ok((select count(*) = 4 and bool_and(full_name like 'حماية%') from public.my_class_students(:'y', :'rad', 4::smallint, 'morning')), 'a teacher gets the students of the class');
select t.ok((select count(*) > 4 from public.my_class_students(:'y')), 'or of all classes of the year');
select t.ok(not exists (select 1 from public.my_class_students(:'y') x where to_jsonb(x) ?| array['verify_code', 'portal_account_id', 'withheld_reason', 'result_withheld', 'notes']), 'without codes or notes');
select t.ok((select count(*) = 4 from public.students where stage = 4), 'older versions of the app still read the table during the grace period');
select t.ok((select bool_and(n_students = 4 and n_complete = 0) and count(*) = 3 from public.subject_progress where stage = 4), 'the counts of the class show in the subject list');
:as_tw
select t.ok((select count(*) = 0 from public.my_class_students(:'y', :'rad', 4::smallint, 'morning')), 'not of a class taught by others');
reset role;
update public.settings set strict_from = now() where id = 1;
:as_tv
select t.ok((select count(*) = 0 from public.students), 'after the grace period a teacher reads no student record directly');
select t.ok((select count(*) = 4 from public.my_class_students(:'y', :'rad', 4::smallint, 'morning')), 'only the class list');
select t.ok((select count(*) from public.subjects where stage = 4) = 3, 'and still the subjects taught');
select t.ok((select bool_and(n_students = 4 and n_complete = 0) and count(*) = 3 from public.subject_progress where stage = 4), 'with the number of students, and no marks');
:as_radhead
select t.ok((select count(*) = 4 and bool_and(verify_code is not null) from public.students where stage = 4), 'the head of the department still does');
select t.ok((select bool_and(n_students = 4) and count(*) = 3 from public.subject_progress where department_id = :'rad' and stage = 4), 'and counts each student once');
select t.ok((select count(*) = 2 from public.my_class_students(:'y', :'ans', 4::smallint, 'evening')) and (select count(*) = 0 from public.students where department_id = :'ans'), 'in another department only the class list');
select t.ok((select n_students = 2 and n_complete = 1 and n_cw_complete = 1 from public.subject_progress where subject_id = :'px'), 'and the same progress as before');
:as_cmt
select t.ok((select count(*) = 4 from public.students where stage = 4 and department_id = :'rad'), 'and the committee');

-- حساب معطّل ما زالت جلسته صالحة، ومن سجّل نفسه بلا حساب في النظام: لا يقرآن شيئاً ولا يكتبان في السجل
:as_radhead
select public.create_account('tch16', 'secret123', 'تدريسي معطّل', 'teacher', :'rad') as t16 \gset
update public.subjects set teacher_ids = teacher_ids || :'t16'::uuid where id = :'pc';
select public.update_account(:'t16', 'تدريسي معطّل', null, 'teacher', :'rad', false);
reset role; select set_config('request.jwt.claims', json_build_object('sub', :'t16')::text, false); set role authenticated;
select t.ok((select count(*) from public.my_coursework_grades(array[:'pc']::uuid[])) = 0 and (select count(*) from public.my_class_students(:'y')) = 0 and (select count(*) from public.subjects) = 0, 'a disabled teacher reads nothing');
select t.ok((select count(*) from public.profiles) = 1, 'except the own record, which says it is disabled');
reset role;
insert into auth.users (id, email, aud, role) values ('00000000-0000-4000-8000-000000000016', 'x@y.z', 'authenticated', 'authenticated');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-000000000016"}', false); set role authenticated;
select t.ok((select count(*) from public.profiles) + (select count(*) from public.settings) + (select count(*) from public.departments) + (select count(*) from public.academic_years) + (select count(*) from public.curriculum) = 0, 'someone without an account reads nothing');
select public.log_client_event('auth.login', 'مزيف');
reset role;
select t.ok((select count(*) = 0 from public.audit_log where summary = 'مزيف'), 'and writes nothing to the log');
:as_tv
select public.log_client_event('report.print', repeat('س', 5000), jsonb_build_object('x', repeat('س', 20000)));
reset role;
select t.ok((select length(summary) = 500 and details is null from public.audit_log where action = 'report.print' order by id desc limit 1), 'long texts are cut');

-- صفحة التحقق: التقديرات دون الدرجات
select verify_code as pv1 from public.students where id = :'p1' \gset
set role anon;
select public.verified_result(:'pv1') as pvj \gset
select t.ok((select x ->> 'label' = 'جيد جداً' and (x ->> 'passed')::boolean from jsonb_array_elements(:'pvj'::jsonb -> 'subjects') x where x ->> 'name' = 'حماية مُعتمدة'), 'labels are sent');
select t.ok(:'pvj' !~ '"(total|r2_total|override)"' and :'pvj' !~ '\m85\M', 'and no mark is');
select t.ok(:'pvj'::jsonb -> 'averages' ->> '1' = 'جيد جداً' and :'pvj'::jsonb -> 'averages' ->> '0' = 'جيد جداً', 'the overall label comes with it');
select t.ok((select x ->> 'label' is null and not (x ->> 'approved')::boolean from jsonb_array_elements(:'pvj'::jsonb -> 'subjects') x where x ->> 'name' = 'حماية مفتوحة'), 'nothing of a list not approved');
select t.expect_error(format('select public.verify_result(%L)', :'pv1'), '%أعد تحميل%');
select t.ok(public.verified_result('0000000000000000') is null, 'unknown code');

-- رموز بوابة الطالب: لا يُقبل رمز سهل التخمين، ولا يُملأ الجدول بمحاولات وهمية
reset role;
select initial_code as pc1, login_id as pl1 from public.portal_accounts a join public.students s on s.portal_account_id = a.id where s.id = :'p1' \gset
set role anon;
select public.portal_login(:'pl1', :'pc1') ->> 'token' as ptok \gset
select t.ok((select bool_and(public.portal_change_code(:'ptok', :'pc1', c) ->> 'code' = 'weak') from unnest(array['123456', '000000', '654321', '121212', '123123', '٩٨٧٦٥٤٣٢', :'pl1']) c), 'weak codes are refused');
select t.ok((public.portal_change_code(:'ptok', :'pc1', '740582') ->> 'ok')::boolean, 'an ordinary one is accepted');
select count(public.portal_login((3000000 + g)::text, 'xxxxxxxx')) from generate_series(1, 700) g, lateral (select set_config('request.headers', json_build_object('x-forwarded-for', '10.0.' || g / 250 || '.' || g % 250)::text, true)) h;
select t.ok((public.portal_login(:'pl1', '740582') ->> 'ok')::boolean, 'a real student still signs in meanwhile');
reset role;
select t.ok((select count(*) <= 500 from public.portal_attempts), 'attempts on unknown numbers do not fill the table');
delete from public.portal_attempts;

-- نتيجة منشورة تُعدّ قديمة متى تغيّر ما يؤثر فيها، ولو لم تتغير درجة
create function t.stale(p_year uuid) returns boolean language sql security definer as $$
  select (c ->> 'changed_at')::timestamptz > (p ->> 'published_at')::timestamptz
  from jsonb_array_elements(public.portal_overview(p_year) -> 'changes') c, jsonb_array_elements(public.portal_overview(p_year) -> 'publications') p
  where c ->> 'stage' = '4' and c ->> 'shift' = 'morning' and c ->> 'term' = '1' and p ->> 'stage' = '4' and p ->> 'kind' = 'results' $$;
create function t.publish(p_year uuid, p_dept uuid, p_student uuid) returns void language sql as $$
  select public.portal_publish(jsonb_build_object('year_id', p_year, 'department_id', p_dept, 'stage', 4, 'shift', 'morning', 'term', 1, 'kind', 'results', 'snapshots', jsonb_build_array(jsonb_build_object('student_id', p_student, 'data', '{"v": 1}'::jsonb))));
  select pg_sleep(0.01) $$;
:as_admin
select t.publish(:'y', :'rad', :'p1'); select t.ok(not t.stale(:'y'), 'fresh after publishing');
update public.subjects set teacher_ids = array[:'tv_id']::uuid[] where id = :'pa'; select t.ok(not t.stale(:'y'), 'assigning a teacher changes no result');
update public.subjects set units = 3 where id = :'pa'; select t.ok(t.stale(:'y'), 'units do');
select t.publish(:'y', :'rad', :'p1'); update public.subjects set name = 'حماية معتمدة' where id = :'pa'; select t.ok(t.stale(:'y'), 'so does the name');
select t.publish(:'y', :'rad', :'p1'); update public.subjects set term = 2 where id = :'pb'; select t.ok(t.stale(:'y'), 'and a subject that moved out of the term'); update public.subjects set term = 1 where id = :'pb';
select t.publish(:'y', :'rad', :'p1'); update public.students set status = 'withdrawn' where id = :'p4'; select t.ok(t.stale(:'y'), 'and a student who withdrew');
select t.publish(:'y', :'rad', :'p1'); update public.students set notes = 'x' where id = :'p4'; select t.ok(not t.stale(:'y'), 'not a note');
select t.publish(:'y', :'rad', :'p1'); select public.set_year_exceptions(:'y', true, false); select t.ok(t.stale(:'y'), 'and a ministerial exception');
select public.set_year_exceptions(:'y', false, false);
select t.publish(:'y', :'rad', :'p1'); update public.settings set idle_minutes = 45; select t.ok(not t.stale(:'y'), 'not the idle time');
update public.settings set second_round_deduction = 5; select t.ok(t.stale(:'y'), 'but the second round deduction'); update public.settings set second_round_deduction = 10, idle_minutes = 60;
-- من حقل فارغ إلى قيمة وبالعكس: السجل لا يخزّن الحقل الفارغ، ويبقى التغيّر معروفاً
select t.publish(:'y', :'rad', :'p1'); update public.settings set second_round_cap = 70; select t.ok(t.stale(:'y'), 'a cap set for the first time');
select t.publish(:'y', :'rad', :'p1'); update public.settings set second_round_cap = null; select t.ok(t.stale(:'y'), 'and removed again');
select t.publish(:'y', :'rad', :'p1'); update public.subjects set r2_deduction = 5 where id = :'pa'; select t.ok(t.stale(:'y'), 'the same for a subject');
select t.publish(:'y', :'rad', :'p1'); update public.subjects set r2_deduction = null where id = :'pa'; select t.ok(t.stale(:'y'), 'both ways');
reset role;
drop function t.stale(uuid), t.publish(uuid, uuid, uuid);

-- حذف سنة أو قسم من صلاحية مدير النظام والعميد (كما في الواجهة)، ويُسجَّل
insert into public.academic_years (label) values ('2031-2032') returning id as y31 \gset
:as_asst
delete from public.academic_years where id = :'y31'; delete from public.departments where id = :'ans';
:as_admin
select t.ok((select count(*) = 1 from public.academic_years where id = :'y31') and (select count(*) = 1 from public.departments where id = :'ans'), 'the assistant dean deletes neither');
delete from public.academic_years where id = :'y31';
select t.ok((select array_agg(action order by id) = array['year.create', 'year.delete'] from public.audit_log where entity = 'academic_year' and summary like '%2031-2032%'), 'adding and deleting a year are logged');

-- مدير نظام نسي كلمة مروره: من محرر SQL وحده
select t.expect_error($$select public.recover_admin('admin', 'newsecret1')$$, '%permission denied%');
reset role; select set_config('request.jwt.claims', '', false);
select public.recover_admin('admin', 'newsecret1');
select t.ok((select encrypted_password = extensions.crypt('newsecret1', encrypted_password) and banned_until is null from auth.users where email = 'admin@exam.local'), 'the password is set');
select t.ok((select active and must_change_password from public.profiles where username = 'admin'), 'and must be changed at the next sign-in');
select t.expect_error($$select public.recover_admin('radhead', 'newsecret1')$$, '%مدير نظام%');
select t.expect_error($$select public.recover_admin('admin', 'short')$$, '%8 أحرف%');
select t.ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated') and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), 'no table can be truncated from the app');

-- ===== ترحيل الطلبة إلى السنة الجديدة (الإصدار 17، CLAUDE.md القسم 3-د) =====
reset role;
insert into public.academic_years (label) values ('2027-2028'), ('2028-2029') on conflict (label) do nothing;
select id as y27 from public.academic_years where label = '2027-2028' \gset
select id as y28 from public.academic_years where label = '2028-2029' \gset
-- صف من 6 مواد معتمدة في الدورين، والسعي 20. لكل طالب نص بدرجات مواده: «امتحان الأول>امتحان الثاني»، وx غير مُدخلة
create function t.promo_class(p_year uuid, p_dept uuid, p_stage int, p_tag text, p_students jsonb) returns void language plpgsql as $$
declare v_subs uuid[]; v_id uuid; e record; j int; a text; b text;
begin
  alter table public.subjects disable trigger user; alter table public.students disable trigger user; alter table public.grades disable trigger user;
  for j in 1..6 loop
    insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, status, cw_status, r2_status)
    values (p_year, p_dept, p_stage, 'evening', case when j <= 3 then 1 else 2 end, p_tag || ' مادة ' || j, 2, 40, 0, 0, 'approved', 'approved', 'approved') returning id into v_id;
    v_subs := v_subs || v_id;
  end loop;
  for e in select x.i, x.v from jsonb_array_elements(p_students) with ordinality as x(v, i) loop
    insert into public.students (year_id, department_id, stage, shift, seq, full_name, verify_code, status, gender, student_no, notes)
    values (p_year, p_dept, p_stage, 'evening', e.i, e.v ->> 0, upper(substr(md5(p_tag || e.i), 1, 16)), coalesce(e.v ->> 2, 'active'), 'female', e.v ->> 3, 'ملاحظة قديمة') returning id into v_id;
    for j in 1..6 loop
      a := split_part(split_part(e.v ->> 1, ' ', j), '>', 1); b := split_part(split_part(e.v ->> 1, ' ', j), '>', 2);
      insert into public.grades (subject_id, student_id, cw_theory, final_theory, special, r2_final_theory, r2_special)
      values (v_subs[j], v_id, 20, case when a ~ '^\d+$' then a::numeric end, case when a ~ '^[a-w]' then a end,
              case when b ~ '^\d+$' then b::numeric end, case when b ~ '^[a-w]' then b end);
    end loop;
  end loop;
  alter table public.subjects enable trigger user; alter table public.students enable trigger user; alter table public.grades enable trigger user;
end $$;
delete from public.subjects where year_id = :'y' and department_id = :'rad' and stage = 2 and shift = 'evening'; -- مادتان بلا طلبة من اختبار نسخ المواد
select t.promo_class(:'y', :'rad', 1, 'رحيل1', '[
  ["رحيل ناجح", "40 40 40 40 40 40", "active", " 9001 "], ["رحيل محمل", "10>10 10>10 40 40 40 40"], ["رحيل راسب", "10>10 10>10 10>10 40 40 40", "active", "9003"],
  ["رحيل غائب", "absent 40 40 40 40 40"], ["رحيل نصف", "10 10 10 10 40 40"], ["رحيل مكمل", "10 40 40 40 40 40"], ["رحيل ناقص", "x 40 40 40 40 40"],
  ["رحيل ثانٍ", "10>40 40 40 40 40 40"], ["رحيل مؤجل", "x x x x x x", "postponed"], ["رحيل منسحب", "x x x x x x", "withdrawn"]]');
select t.promo_class(:'y', :'rad', 2, 'رحيل2', '[["رحيل يعيد", "10>10 10>10 10>10 40 40 40"], ["رحيل توأم", "40 40 40 40 40 40"], ["رحيل اسم مكرر", "10>10 10>10 10>10 40 40 40"]]');
select t.promo_class(:'y', :'rad', 4, 'رحيل4', '[["رحيل خريج", "40 40 40 40 40 40"], ["رحيل رابع", "10>10 40 40 40 40 40"]]');
\set outcomes 'select array_agg(o.outcome order by s.seq) from public.annual_outcomes('
select t.ok((:outcomes :'y', :'rad', 1::smallint, 'evening') o join public.students s on s.id = o.student_id) = array['pass', 'carry', 'fail', 'fail', 'fail', 'open', 'open', 'pass'],
  'T58-T61: passed, carried, failed, absent, over half, awaiting round 2, incomplete, passed in round 2; the postponed and the withdrawn have no yearly result');
select t.ok((:outcomes :'y', :'rad', 4::smallint, 'evening') o join public.students s on s.id = o.student_id) = array['pass', 'fail'], 'T29, T60: no carry in the fourth stage');
begin; alter table public.subjects disable trigger user;
update public.subjects set status = 'submitted' where name = 'رحيل1 مادة 6';
select t.ok((:outcomes :'y', :'rad', 1::smallint, 'evening') o join public.students s on s.id = o.student_id) = array_fill('open'::text, array[8]), 'T61: one list not approved, nothing is settled');
rollback;
begin; alter table public.subjects disable trigger user;
update public.subjects set term = 1 where name like 'رحيل1 مادة%';
select t.ok((:outcomes :'y', :'rad', 1::smallint, 'evening') o join public.students s on s.id = o.student_id) = array_fill('open'::text, array[8]), 'T16: one term only is not a year');
rollback;

create function t.pr(p_name text, p_result text, p_move text, p_reason text default null) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('id', s.id, 'result', p_result, 'move', p_move, 'reason', p_reason) from public.students s join public.academic_years y on y.id = s.year_id
  where s.full_name = p_name and y.label = '2026-2027' $$;
create function t.promote(p_from uuid, p_to uuid, variadic p_rows jsonb[]) returns int language sql as $$
  select public.promote_students(p_from, p_to, to_jsonb(p_rows), (select coalesce(array_agg(id), '{}') from public.students where year_id = p_to)) $$;
create function t.moved(p_year uuid) returns text[] language sql stable security definer as $$
  select array_agg(s.full_name || ' ' || s.stage || '/' || s.seq order by s.stage, s.seq) from public.students s where s.year_id = p_year and s.shift = 'evening' and s.full_name like 'رحيل%' $$;
grant execute on all functions in schema t to authenticated;
\set ok1 't.pr(''رحيل ناجح'', ''pass'', ''next'')'

-- الصلاحية: صلاحية إضافة الطلبة للقسم
:as_tv
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل ناجح', 'pass', 'next')$$), '%صلاحية%');
:as_cmt
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل ناجح', 'pass', 'next')$$), '%صلاحية%');
:as_anshead
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل ناجح', 'pass', 'next')$$), '%صلاحية%');
select t.expect_error(format($$select * from public.annual_outcomes(%L, %L, 1::smallint, 'evening')$$, :'y', :'rad'), '%permission denied%');
:as_radhead
-- إلى السنة التالية مباشرة، ولطلبة السنة المنتهية وحدهم، ومرة لكل طالب
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y28', :'ok1'), '%التالية مباشرة%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y27', :'y', :'ok1'), '%التالية مباشرة%');
select t.expect_error(format('select t.promote(%L, %L, %s, %s)', :'y', :'y27', :'ok1', :'ok1'), '%القائمة لا تطابق%');
select t.expect_error(format($$select t.promote(%L, %L, '{"id": "%s", "result": "pass", "move": "next"}')$$, :'y', :'y27', gen_random_uuid()), '%القائمة لا تطابق%');
select t.expect_error(format($$select public.promote_students(%L, %L, '[]', '{}')$$, :'y', :'y27'), '%لم يُختر%');
-- T67: نتيجة تخالف ما راجعه المستخدم ترفض الترحيل كله
select t.expect_error(format('select t.promote(%L, %L, %s, %s)', :'y', :'y27', :'ok1', $$t.pr('رحيل راسب', 'carry', 'next')$$), '%نتائج تغيّرت%رحيل راسب%');
select t.expect_error(format('select t.promote(%L, %L, %s, %s)', :'y', :'y27', :'ok1', $$t.pr('رحيل مكمل', 'pass', 'next')$$), '%نتائج تغيّرت%رحيل مكمل%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل مؤجل', 'fail', 'stay')$$), '%نتائج تغيّرت%');
-- T59-T62: وجهة لا تجيزها نتيجته
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل راسب', 'fail', 'next', 'سبب')$$), '%لا تجيز%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل مكمل', 'open', 'stay', 'سبب')$$), '%لا تجيز%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل منسحب', 'withdrawn', 'stay', 'سبب')$$), '%لا تجيز%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل مؤجل', 'postponed', 'next', 'سبب')$$), '%لا تجيز%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل خريج', 'pass', 'next')$$), '%لا تجيز%');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل ناجح', 'pass', 'stay')$$), '%لا تجيز%');
select t.ok(t.moved(:'y27') is null, 'nobody was added by any refused attempt');

-- الترحيل: الناجح والمحمل إلى الثانية بترتيبهما، ثم من يعيدها؛ والاسم والجنس والرقم وحدها
select t.ok(t.promote(:'y', :'y27', t.pr('رحيل يعيد', 'fail', 'stay'), t.pr('رحيل ثانٍ', 'pass', 'next'), t.pr('رحيل ناجح', 'pass', 'next'), t.pr('رحيل محمل', 'carry', 'next'),
  t.pr('رحيل غائب', 'fail', 'stay'), t.pr('رحيل مؤجل', 'postponed', 'stay', 'مؤجل في 2026-2027'), t.pr('رحيل رابع', 'fail', 'stay')) = 7, 'seven promoted');
select t.ok(t.moved(:'y27') = array['رحيل غائب 1/1', 'رحيل مؤجل 1/2', 'رحيل ناجح 2/1', 'رحيل محمل 2/2', 'رحيل ثانٍ 2/3', 'رحيل يعيد 2/4', 'رحيل رابع 4/1'], 'T58, T59: each in the right stage and order');
select t.ok((select (n.gender, n.student_no, n.notes, n.status) is not distinct from ('female', '9001', null::text, 'active') and n.promoted_from = o.id and n.verify_code <> o.verify_code
             from public.students n join public.students o on o.full_name = n.full_name and o.year_id = :'y' where n.year_id = :'y27' and n.full_name = 'رحيل ناجح'), 'name, gender and number only, with a link to the earlier record');
select t.ok((select count(*) = 1 from public.students where year_id = :'y' and full_name = 'رحيل ناجح' and notes = 'ملاحظة قديمة'), 'the earlier record is untouched');
select t.ok((select array_agg((details ->> 'stage') || ':' || jsonb_array_length(details -> 'students') order by id) = array['1:5', '2:1', '4:1'] from public.audit_log where action = 'student.promote'), 'one audit entry per class');
select t.ok((select details -> 'students' -> 4 = '{"name": "رحيل مؤجل", "result": "postponed", "move": "stay", "reason": "مؤجل في 2026-2027"}' from public.audit_log where action = 'student.promote' order by id limit 1), 'with each result, move and reason');

-- T63: لا يُضاف مرتين: بالترحيل نفسه، أو بالرقم الجامعي، أو من أُضيف بعد فتح الصفحة
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', :'ok1'), '%من قبل%رحيل ناجح%');
select public.add_students(:'y27', :'rad', 3::smallint, 'morning', array['رحيل برقم آخر']);
select t.ok(public.set_student_details(jsonb_build_array(jsonb_build_object('id', (select id from public.students where full_name = 'رحيل برقم آخر'), 'student_no', '9003'))) = 1, 'same number, another name');
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل راسب', 'fail', 'stay')$$), '%من قبل%رحيل راسب%');
select t.expect_error(format($$select public.promote_students(%L, %L, jsonb_build_array(t.pr('رحيل نصف', 'fail', 'stay')), '{}')$$, :'y', :'y27'), '%بعد فتح هذه الصفحة%');
-- اسمان متطابقان تماماً في الصف الجديد نفسه
select public.add_students(:'y27', :'rad', 2::smallint, 'evening', array['رحيل اسم مكرر']);
select t.expect_error(format('select t.promote(%L, %L, %s)', :'y', :'y27', $$t.pr('رحيل اسم مكرر', 'fail', 'stay')$$), '%ميّز الاسم%');
delete from public.students where year_id = :'y27' and full_name in ('رحيل اسم مكرر', 'رحيل برقم آخر');

-- الرابط بالسجل السابق لا يُكتب مباشرة
select t.expect_error(format('update public.students set promoted_from = null where year_id = %L and full_name = %L', :'y27', 'رحيل ناجح'), '%ترحيل الطلبة%');
select t.expect_error(format($$insert into public.students (year_id, department_id, stage, shift, seq, full_name, promoted_from) values (%L, %L, 2, 'evening', 9, 'دخيل', %L)$$, :'y27', :'rad', (select id from public.students where year_id = :'y' and full_name = 'رحيل راسب')), '%ترحيل الطلبة%');
update public.students set full_name = 'رحيل ناجح سعيد' where year_id = :'y27' and full_name = 'رحيل ناجح';

-- البوابة: حساب واحد للسجلين ولو صُحّح الاسم في السنة الجديدة، أو تكرر في القسم
:as_admin
select t.promote(:'y', :'y27', t.pr('رحيل توأم', 'pass', 'next'));
select public.add_students(:'y27', :'rad', 3::smallint, 'morning', array['رحيل توأم']);
select public.portal_generate_accounts(:'y', :'rad', 1::smallint, 'evening'), public.portal_generate_accounts(:'y', :'rad', 2::smallint, 'evening');
select t.ok((select count(*) = 2 and bool_and(n.portal_account_id is not null and n.portal_account_id = o.portal_account_id) from public.students n join public.students o on o.id = n.promoted_from
             where n.year_id = :'y27' and n.full_name in ('رحيل ناجح سعيد', 'رحيل توأم')), 'a promoted record joins the same portal account');
select t.ok((select portal_account_id is null from public.students where year_id = :'y27' and full_name = 'رحيل توأم' and shift = 'morning'), 'and the namesake does not');

-- T68: التراجع عن ترحيل صف، ما لم تُدخل درجة لأحد طلبته في السنة الجديدة
:as_anshead
select t.expect_error(format($$select public.undo_promotion(%L, %L, 1::smallint, 'evening')$$, :'y', :'rad'), '%صلاحية%');
:as_radhead
select t.expect_error(format($$select public.undo_promotion(%L, %L, 3::smallint, 'evening')$$, :'y', :'rad'), '%لم يُرحَّل%');
select t.ok(public.undo_promotion(:'y', :'rad', 4::smallint, 'evening') = 1, 'the fourth stage is undone');
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y27', :'rad', 2, 'evening', 1, 'رحيل جديدة', 2, 40, 0, 0) returning id as pn \gset
:as_admin
select public.save_grades(:'pn', jsonb_build_array(jsonb_build_object('student_id', (select id from public.students where year_id = :'y27' and full_name = 'رحيل محمل'), 'cw_theory', 30)));
select t.expect_error(format($$select public.undo_promotion(%L, %L, 1::smallint, 'evening')$$, :'y', :'rad'), '%درجات%رحيل محمل%');
select t.ok(cardinality(t.moved(:'y27')) = 7, 'nobody was removed');
select public.save_grades(:'pn', jsonb_build_array(jsonb_build_object('student_id', (select id from public.students where year_id = :'y27' and full_name = 'رحيل محمل'), 'cw_theory', null)));
:as_radhead
select t.ok(public.undo_promotion(:'y', :'rad', 1::smallint, 'evening') = 5, 'the first stage is undone');
select t.ok(t.moved(:'y27') = array['رحيل يعيد 2/4', 'رحيل توأم 3/1'], 'the other classes stay');
select t.ok((select count(*) = 2 and bool_or(details -> 'students' -> 2 ->> 'name' = 'رحيل ناجح سعيد') and (select count(*) = 0 from public.audit_log where action = 'student.delete' and summary = 'رحيل ناجح سعيد')
             from public.audit_log where action = 'student.promote_undo'), 'logged once per class, with the names');
select t.ok(t.promote(:'y', :'y27', t.pr('رحيل ناجح', 'pass', 'next')) = 1, 'and may be promoted again');
-- حذف السنة المنتهية لا يحذف سجلات السنة الجديدة
:as_dean
begin;
delete from public.academic_years where id = :'y';
select t.ok((select count(*) = 3 and bool_and(promoted_from is null) from public.students where year_id = :'y27' and full_name like 'رحيل%' and shift = 'evening'), 'deleting the earlier year keeps the new records');
rollback;
reset role;
drop function t.pr(text, text, text, text), t.promote(uuid, uuid, jsonb[]), t.moved(uuid);

-- ===== المواد المستوفاة للراسب المعيد (الإصدار 18، CLAUDE.md القسم 3-هـ) =====
-- المرحلة الثالثة في 2026-2027، 6 مواد: «أول» رسب في ثلاث واجتاز الخامسة في الدور الثاني (65 وبعد الخصم 55)، و«ثانٍ» راسب بالغياب، و«قرار» اجتاز الرابعة بقرار
alter table public.subjects disable trigger user; alter table public.students disable trigger user; alter table public.grades disable trigger user;
delete from public.subjects where year_id = :'y' and department_id = :'rad' and stage = 3 and shift = 'evening'; -- صف اختبار درجات القرار
delete from public.students where year_id = :'y' and department_id = :'rad' and stage = 3 and shift = 'evening';
alter table public.subjects enable trigger user; alter table public.students enable trigger user; alter table public.grades enable trigger user;
select t.promo_class(:'y', :'rad', 3, 'إعادة', '[
  ["معيد أول", "10>10 10>10 10>10 40 10>45 40", "active", "8001"], ["معيد ثانٍ", "absent 40 40 40 40 40"], ["معيد ناجح", "40 40 40 40 40 40"],
  ["معيد قرار", "10>10 10>10 10>10 28 40 40"], ["معيد محمل", "10>10 40 40 40 40 40"]]');
alter table public.grades disable trigger user;
update public.grades set decision = 2 where student_id = (select id from public.students where full_name = 'معيد قرار') and subject_id = (select id from public.subjects where name = 'إعادة مادة 4');
alter table public.grades enable trigger user;
-- وصفهم الجديد: المواد نفسها، والسادسة باسم آخر، وسابعة مستحدثة
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max, teacher_ids)
select :'y27', :'rad', 3, 'evening', case when j <= 3 then 1 else 2 end, case j when 6 then 'إعادة السادسة' when 7 then 'إعادة مستحدثة' else 'إعادة مادة ' || j end, 2, 40, 0, 0, array[:'tv_id']::uuid[] from generate_series(1, 7) j;
select public.add_students(:'y27', :'rad', 3::smallint, 'evening', array['معيد أول', 'معيد ثانٍ', 'معيد ناجح', 'معيد قرار', 'معيد محمل', 'معيد جديد']) from (select set_config('request.jwt.claims', json_build_object('sub', :'admin_id')::text, false)) x;
create function t.st(p_name text, p_year uuid) returns uuid language sql stable security definer as $$ select id from public.students where full_name = p_name and year_id = p_year and shift = 'evening' $$;
create function t.sj(p_name text, p_year uuid) returns uuid language sql stable security definer as $$ select id from public.subjects where name = p_name and year_id = p_year $$;
create function t.keep(p_name text, p_mark numeric, p_subject text, p_from text default null, p_old text default null) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('student_id', t.st(p_name, n.id), 'from_id', t.st(coalesce(p_old, p_name), o.id), 'subject_id', t.sj('إعادة ' || p_subject, n.id),
                            'from_subject_id', t.sj('إعادة ' || coalesce(p_from, p_subject), o.id), 'mark', p_mark)
  from public.academic_years n, public.academic_years o where n.label = '2027-2028' and o.label = '2026-2027' $$;
create function t.kept(p_name text, p_subject text) returns public.grades language sql stable security definer as $$
  select g from public.grades g join public.academic_years y on y.label = '2027-2028' where g.student_id = t.st(p_name, y.id) and g.subject_id = t.sj('إعادة ' || p_subject, y.id) $$;
grant execute on all functions in schema t to authenticated;
\set k4 't.keep(''معيد أول'', 60, ''مادة 4'')'

-- T74: من ينتظر التثبيت: الراسبون المسجلون في مرحلتهم، لا الناجح ولا المحمل ولا الجديد
:as_radhead
select t.ok((select array_agg(full_name order by full_name) from public.repeater_alerts(:'y27')) = array['رحيل يعيد', 'معيد أول', 'معيد ثانٍ', 'معيد قرار'], 'T74: repeaters waiting for their passed subjects');
:as_anshead
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27')), 'not of another department');
-- الصلاحية: الإدارة واللجنة، ومقرر القسم لقسمه
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', :'k4'), '%صلاحية%');
:as_tv
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', :'k4'), '%صلاحية%');
select t.expect_error(format($$select * from public.kept_rows(jsonb_build_array(%s))$$, :'k4'), '%permission denied%');
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27')), 'a teacher gets no alerts');
:as_radhead
-- لا تُكتب مباشرة
select t.expect_error(format($$insert into public.grades (subject_id, student_id, final_override, kept_year) values (%L, %L, 60, '2026-2027')$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%ترحيل الطلبة%');
-- T76: مادة رسب فيها، أو درجة غير درجتها، أو طالب ليس راسباً، أو سجل غيره، أو مادة من غير صفه، أو مكررة، أو مقابلة لمادتين
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s, %s))', :'k4', $$t.keep('معيد أول', 30, 'مادة 1')$$), '%معيد أول (لم يجتز «إعادة مادة 1» في 2026-2027)%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', $$t.keep('معيد أول', 65, 'مادة 5')$$), '%الآن 55، وكانت 65%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', $$t.keep('معيد ناجح', 60, 'مادة 4')$$), '%ليس راسباً%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', $$t.keep('معيد محمل', 60, 'مادة 4')$$), '%ليس راسباً%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', $$t.keep('معيد جديد', 60, 'مادة 4', null, 'معيد أول')$$), '%ليسا للطالب نفسه%');
select t.expect_error(format($$select public.keep_passed_subjects(jsonb_build_array(%s || jsonb_build_object('subject_id', %L)))$$, :'k4', :'pn'), '%ليست من مواد صفه الجديد%');
select t.expect_error(format($$select public.keep_passed_subjects(jsonb_build_array(%s || jsonb_build_object('from_subject_id', %L)))$$, :'k4', t.sj('رحيل1 مادة 4', :'y')), '%ليست من مواد صفه في 2026-2027%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s, %s))', :'k4', :'k4'), '%مكررة%');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s, %s))', :'k4', $$t.keep('معيد أول', 60, 'السادسة', 'مادة 4')$$), '%مقابلة لمادة أخرى%');
select t.expect_error(format($$select public.keep_passed_subjects(jsonb_build_array(%s || jsonb_build_object('from_id', %L, 'student_id', %L)))$$, :'k4', t.st('معيد أول', :'y27'), t.st('معيد أول', :'y')), '%');
select t.expect_error($$select public.keep_passed_subjects('[]')$$, '%لا مواد%');
select t.ok((select count(*) = 0 from public.grades where kept_year is not null), 'nothing was kept by any refused attempt');

-- ما أُدخل له قبل التثبيت يُمسح وتبقى قيمته في السجل؛ T69 وT73 وT75: الدرجة النهائية بعد الدور الثاني، والمادة التي تغيّر اسمها بمقابلها
:as_tv
select public.save_grades(t.sj('إعادة مادة 4', :'y27'), jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y27'), 'cw_theory', 23), jsonb_build_object('student_id', t.st('معيد جديد', :'y27'), 'cw_theory', 31)));
:as_radhead
select t.ok(public.keep_passed_subjects(jsonb_build_array(:k4, t.keep('معيد أول', 55, 'مادة 5'), t.keep('معيد أول', 60, 'السادسة', 'مادة 6'))) = 3, 'three subjects kept');
select t.ok((select ((g).final_override, (g).kept_year, (g).kept_subject_id, (g).kept_student_id) = (60, '2026-2027', t.sj('إعادة مادة 4', :'y'), t.st('معيد أول', :'y')) and (g).cw_theory is null from t.kept('معيد أول', 'مادة 4') g), 'with the mark, its year and origin, and nothing from this year');
select t.ok((t.kept('معيد أول', 'مادة 5')).final_override = 55 and (t.kept('معيد أول', 'السادسة')).kept_subject_id = t.sj('إعادة مادة 6', :'y'), 'the final mark after round 2, and the subject the user matched');
select t.ok((select summary = 'معيد أول — عدد المواد: 3' and details -> 'subjects' -> 1 = '{"name": "إعادة مادة 4", "mark": 60, "year": "2026-2027", "entered": {"cw_theory": 23}}'
             and details -> 'subjects' -> 0 ->> 'from' = 'إعادة مادة 6' from public.audit_log where action = 'student.keep' order by id desc limit 1), 'logged with what had been entered');
select t.ok((select details -> 'new' ->> 'kept_year' = '2026-2027' and (details -> 'old' ->> 'cw_theory')::numeric = 23 and details ->> 'reason' like '%مستوفاة%' from public.audit_log
             where action = 'grade.update' and details ->> 'student_id' = t.st('معيد أول', :'y27')::text order by id desc limit 1), 'and the grade itself, old and new');
select t.ok((select array_agg(full_name order by full_name) from public.repeater_alerts(:'y27')) = array['رحيل يعيد', 'معيد ثانٍ', 'معيد قرار'], 'he no longer waits');

-- T77: لا تُدخل له درجة فيها، من أي دور؛ والملاحظة وحدها تُكتب
select t.expect_error(format($$update public.grades set final_override = 90 where subject_id = %L and student_id = %L$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%مستوفٍ لهذه المادة من 2026-2027%');
select t.expect_error(format($$update public.grades set kept_year = null, final_override = null where subject_id = %L and student_id = %L$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%ترحيل الطلبة%');
:as_tv
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L, 'cw_theory', 20)))$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%معيد أول مستوفٍ%');
select t.ok((select count(*) = 1 and bool_and(cw_theory is null) from public.my_coursework_grades(array[t.sj('إعادة مادة 4', :'y27')]) where kept_year = '2026-2027'), 'the teacher knows who is satisfied, without the mark');
-- T78: خارج طلبة المادة في متابعة الإنجاز، للتدريسي وللإدارة (في الصف 7: الستة، و«رحيل توأم» من اختبار الترحيل)
select t.ok((select (n_students, n_kept) = (6, 1) from public.subject_progress where subject_id = t.sj('إعادة مادة 4', :'y27')), 'T78: he is not one of the subject''s students');
:as_admin
select t.expect_error(format($$select public.save_grades(%L, jsonb_build_array(jsonb_build_object('student_id', %L, 'special', 'absent')))$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%مستوفٍ%');
select t.expect_error(format($$delete from public.grades where subject_id = %L and student_id = %L$$, t.sj('إعادة مادة 4', :'y27'), t.st('معيد أول', :'y27')), '%مستوفٍ%');
select public.save_grades(t.sj('إعادة مادة 4', :'y27'), jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y27'), 'note', 'ملاحظة')));
select t.ok((select (n_students, n_kept, n_cw_complete) = (6, 1, 1) from public.subject_progress where subject_id = t.sj('إعادة مادة 4', :'y27')), 'nor for the administration');
select t.ok((select (n_students, n_kept) = (7, 0) from public.subject_progress where subject_id = t.sj('إعادة مادة 1', :'y27')), 'but he is in a subject he repeats');
-- السرعة: دالة المواد المستوفاة مرة لكل مادة، لا مرة لكل طالب وعمود (من الإصدار 18 إلى 23 كانت تبطئ كل صفحات المتابعة عشر مرات)
begin;
reset role; set local track_functions = 'all';
:as_admin
select count(*) as n_subjects, sum(n_students + n_kept + n_cw_complete) as x from public.subject_progress \gset
reset role;
select t.ok(pg_stat_get_xact_function_calls('public.kept_students(uuid)'::regprocedure) = :n_subjects, 'kept_students runs once per subject, not once per student');
commit;
-- وما يطلبه كل طالب عند فتح تطبيقه يُخطَّط مرة لكل اتصال لا مع كل فتح: إشعار النتيجة يفتحه عند المئات في الدقيقة نفسها
select t.ok((select count(*) = 3 from pg_proc p join pg_language l on l.oid = p.prolang where p.pronamespace = 'public'::regnamespace and p.proname in ('portal_payload', 'portal_announcements', 'portal_carried') and l.lanname = 'plpgsql'), 'the student payload is planned once per connection');
-- لا يُنقل من صفه ولا تُنقل مادته ما دامت مثبتة
select t.expect_error(format($$update public.students set shift = 'morning' where id = %L$$, t.st('معيد أول', :'y27')), '%مستوفاة%');
select t.expect_error(format($$update public.subjects set stage = 4 where id = %L$$, t.sj('إعادة السادسة', :'y27')), '%صف آخر%');

-- قائمة مرسلة أو معتمدة: للجنة والإدارة وحدهما. والغائب مستوفٍ لما اجتازه، والمجتازة بقرار بدرجة 50
reset role; alter table public.subjects disable trigger user;
update public.subjects set cw_status = 'submitted' where id = t.sj('إعادة مادة 4', :'y27');
alter table public.subjects enable trigger user;
:as_radhead
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', $$t.keep('معيد ثانٍ', 60, 'مادة 4')$$), '%مرسلة أو معتمدة%');
select t.expect_error(format($$select public.release_kept_subjects(jsonb_build_array(jsonb_build_object('student_id', %L, 'subject_id', %L)), 'خطأ')$$, t.st('معيد أول', :'y27'), t.sj('إعادة مادة 4', :'y27')), '%مرسلة أو معتمدة%');
:as_cmt
select t.ok(public.keep_passed_subjects(jsonb_build_array(t.keep('معيد ثانٍ', 60, 'مادة 4'), t.keep('معيد ثانٍ', 60, 'مادة 2'), t.keep('معيد قرار', 50, 'مادة 4'))) = 3, 'T73: the absent keeps what he passed, and a mark reached by decision');

-- T70 وT72: نتيجته من كل مواد صفه (المستوفاة مجتازة). رسب ثانية فتبقى المادة من سنة اجتيازها
reset role; alter table public.subjects disable trigger user; alter table public.grades disable trigger user;
update public.subjects set status = 'approved', cw_status = 'approved', r2_status = 'approved' where year_id = :'y27' and stage = 3 and shift = 'evening';
delete from public.subjects where name = 'إعادة مستحدثة';
insert into public.grades (subject_id, student_id, cw_theory, final_theory, r2_final_theory)
select t.sj('إعادة مادة ' || j, :'y27'), t.st('معيد أول', :'y27'), 20, 40, null from generate_series(1, 3) j;
select t.ok((select outcome from public.annual_outcomes(:'y27', :'rad', 3::smallint, 'evening') where student_id = t.st('معيد أول', :'y27')) = 'pass', 'T70: he passes the year');
update public.grades set final_theory = 10, r2_final_theory = 10 where student_id = t.st('معيد أول', :'y27') and kept_year is null;
select t.ok((select outcome from public.annual_outcomes(:'y27', :'rad', 3::smallint, 'evening') where student_id = t.st('معيد أول', :'y27')) = 'fail', 'T72: or fails it again');
select t.ok((select (reason is null) from public.round1_bars where student_id = t.st('معيد أول', :'y27')), 'T79: three of six is not more than half, though he repeats only three');
alter table public.subjects enable trigger user; alter table public.grades enable trigger user;
select t.ok((select jsonb_agg(x ->> 'kept' order by x ->> 'name') = '["2026-2027", null, null, null, "2026-2027", "2026-2027"]'
             and bool_and(x ->> 'kept' is null or (x -> 'fixed' ->> 'passed')::boolean) from jsonb_array_elements(public.verified_result((select verify_code from public.students where id = t.st('معيد أول', :'y27'))) -> 'subjects') x), 'the verification page says so');
:as_admin
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y28', :'rad', 3, 'evening', 2, 'إعادة مادة 4', 2, 40, 0, 0);
select public.add_students(:'y28', :'rad', 3::smallint, 'evening', array['معيد أول']);
select t.ok(public.keep_passed_subjects(jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y28'), 'from_id', t.st('معيد أول', :'y27'), 'subject_id', t.sj('إعادة مادة 4', :'y28'), 'from_subject_id', t.sj('إعادة مادة 4', :'y27'), 'mark', 60))) = 1, 'kept again');
select t.ok((select (kept_year, kept_subject_id, kept_student_id) = ('2026-2027', t.sj('إعادة مادة 4', :'y'), t.st('معيد أول', :'y')) from public.grades where student_id = t.st('معيد أول', :'y28')), 'from the year he passed it');

-- تغيّر أصل الدرجة بعد التثبيت: يظهر، ثم تُحدَّث بالمراجعة نفسها
select public.save_grades(t.sj('إعادة مادة 4', :'y'), jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y'), 'final_theory', 45)), 'تصحيح جمع');
select t.ok((select (waiting, stale) = (false, 1) from public.repeater_alerts(:'y27') where full_name = 'معيد أول'), 'a corrected origin shows');
select t.expect_error(format('select public.keep_passed_subjects(jsonb_build_array(%s))', :'k4'), '%الآن 65، وكانت 60%');
select t.ok(public.keep_passed_subjects(jsonb_build_array(t.keep('معيد أول', 65, 'مادة 4'))) = 1, 'and is kept again');
select t.ok((t.kept('معيد أول', 'مادة 4')).final_override = 65, 'with the corrected mark');
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27') where full_name = 'معيد أول'), 'nothing left to do for him');

-- إلغاء التثبيت بسبب: تعود المادة فارغة ليؤديها
select t.expect_error(format($$select public.release_kept_subjects(jsonb_build_array(jsonb_build_object('student_id', %L, 'subject_id', %L)), ' ')$$, t.st('معيد أول', :'y27'), t.sj('إعادة مادة 4', :'y27')), '%سبب%');
select t.expect_error(format($$select public.release_kept_subjects(jsonb_build_array(jsonb_build_object('student_id', %L, 'subject_id', %L)), 'خطأ')$$, t.st('معيد أول', :'y27'), t.sj('إعادة مادة 1', :'y27')), '%ليست مثبتة%');
select t.ok(public.release_kept_subjects(jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y27'), 'subject_id', t.sj('إعادة مادة 4', :'y27')), jsonb_build_object('student_id', t.st('معيد أول', :'y27'), 'subject_id', t.sj('إعادة مادة 5', :'y27'))), 'عليه أن يعيدهما') = 2, 'two released');
select t.ok((select (g).final_override is null and (g).kept_year is null and (g).kept_subject_id = t.sj('إعادة مادة 4', :'y') and (g).note = 'ملاحظة' from t.kept('معيد أول', 'مادة 4') g), 'nothing remains but the note, and that it was released');
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27') where full_name = 'معيد أول'), 'what was released on purpose is not waiting');
select t.ok((select summary = 'معيد أول — عدد المواد: 2' and details ->> 'reason' = 'عليه أن يعيدهما' and jsonb_array_length(details -> 'subjects') = 2 from public.audit_log where action = 'student.release' order by id desc limit 1), 'logged with the reason');
select t.ok(public.keep_passed_subjects(jsonb_build_array(t.keep('معيد أول', 65, 'مادة 1', 'مادة 4'))) = 1, 'its origin is free for another subject');
select t.ok(public.release_kept_subjects(jsonb_build_array(jsonb_build_object('student_id', t.st('معيد أول', :'y27'), 'subject_id', t.sj('إعادة مادة 1', :'y27'))), 'مقابل خاطئ') = 1, 'released too');

-- التراجع عن الترحيل لا تمنعه المستوفاة: ليست درجة أُدخلت. وحذف السنة السابقة يُبقي الدرجة وسنتها
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y27', :'rad', 2, 'evening', 2, 'رحيل2 مادة 4', 2, 40, 0, 0);
select t.ok(public.keep_passed_subjects(jsonb_build_array(jsonb_build_object('student_id', t.st('رحيل يعيد', :'y27'), 'from_id', t.st('رحيل يعيد', :'y'), 'subject_id', t.sj('رحيل2 مادة 4', :'y27'), 'from_subject_id', t.sj('رحيل2 مادة 4', :'y'), 'mark', 60))) = 1, 'the promoted repeater keeps his');
-- مادة أُضيفت إلى صفه بعد التثبيت (كمواد الفصل الثاني) تعيد التنبيه إن كان قد اجتازها؛ وما رسب فيه لا يعيده، ولا مادة لا مقابل لها
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27') where full_name = 'رحيل يعيد'), 'he no longer waits either');
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y27', :'rad', 2, 'evening', 1, 'رحيل2 مادة 1', 2, 40, 0, 0);
select t.ok(not exists (select 1 from public.repeater_alerts(:'y27') where full_name = 'رحيل يعيد'), 'a subject he failed changes nothing');
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y27', :'rad', 2, 'evening', 2, 'رحيل2 (مادة ٥)', 2, 40, 0, 0);
select t.ok((select waiting from public.repeater_alerts(:'y27') where full_name = 'رحيل يعيد'), 'a passed one added later does, however its name is typed');
begin;
select t.ok(public.undo_promotion(:'y', :'rad', 2::smallint, 'evening') = 2, 'and his promotion can still be undone');
rollback;
begin;
delete from public.academic_years where id = :'y';
select t.ok((select count(*) = 1 and bool_and(final_override = 60 and kept_subject_id is null and kept_student_id is null) from public.grades where kept_year = '2026-2027' and subject_id = t.sj('رحيل2 مادة 4', :'y27')), 'deleting the earlier year keeps the mark and its year');
rollback;

-- ===== العائد من تأجيل الفصل الثاني (الإصدار 19، CLAUDE.md القسم 3-و) =====
-- المرحلة الثالثة في التخدير: «عائد أول» اجتاز الفصل الأول (الثانية في الدور الثاني: 65 وبعد الخصم 55)، و«باقٍ» بقيت عليه مادة منه،
-- و«بدرجة» أُدخلت له درجة ناجحة في الفصل الثاني، و«مبكر» أجّل السنة كلها، و«مستوفٍ» معيد له مادة مستوفاة من كل فصل ثم أُجّلت دراسته
reset role;
delete from public.subjects where year_id in (:'y', :'y27') and department_id = :'ans' and stage = 3 and shift = 'evening';
delete from public.students where year_id in (:'y', :'y27') and department_id = :'ans' and stage = 3 and shift = 'evening';
select t.promo_class(:'y', :'ans', 3, 'تأجيل', '[
  ["عائد أول", "40 10>45 40 x x x", "postponed"], ["عائد باق", "40 10 40 x x x", "postponed"], ["عائد بدرجة", "40 40 40 40 x x", "postponed"],
  ["عائد مبكر", "x x x x x x", "postponed"], ["عائد مستوف", "40 10 40 x x x", "postponed"], ["عائد ناجح", "40 40 40 40 40 40"]]');
create function t.pin(p_name text, p_subject text, p_mark numeric) returns void language sql security definer as $$
  update public.grades g set cw_theory = null, final_theory = null, r2_final_theory = null, special = null, final_override = p_mark, kept_year = '2025-2026'
  from public.students st join public.academic_years y on y.id = st.year_id where st.full_name = p_name and y.label = '2026-2027' and g.student_id = st.id and g.subject_id = t.sj(p_subject, y.id) $$;
alter table public.grades disable trigger user;
select t.pin('عائد مستوف', 'تأجيل مادة 1', 71), t.pin('عائد مستوف', 'تأجيل مادة 5', 72);
alter table public.grades enable trigger user;
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max)
select :'y27', :'ans', 3, 'evening', case when j <= 3 then 1 else 2 end, 'تأجيل مادة ' || j, 2, 40, 0, 0 from generate_series(1, 6) j;
create function t.back(p_name text, p_subject int, p_mark numeric) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('student_id', t.st(p_name, n.id), 'from_id', t.st(p_name, o.id), 'subject_id', t.sj('تأجيل مادة ' || p_subject, n.id), 'from_subject_id', t.sj('تأجيل مادة ' || p_subject, o.id), 'mark', p_mark)
  from public.academic_years n, public.academic_years o where n.label = '2027-2028' and o.label = '2026-2027' $$;
grant execute on all functions in schema t to authenticated;
:as_admin
select public.add_students(:'y27', :'ans', 3::smallint, 'evening', array['عائد أول', 'عائد باق', 'عائد بدرجة', 'عائد مبكر', 'عائد مستوف', 'عائد ناجح']);
:as_anshead
select t.expect_error(format('select public.first_term_passed(%L)', t.st('عائد أول', :'y')), '%permission denied%');
select t.ok((select array_agg(full_name order by full_name) from public.repeater_alerts(:'y27') where waiting) = array['عائد أول', 'عائد بدرجة', 'عائد مستوف'], 'T81, T83, T85: who returned with something to keep');
-- T83: بقيت عليه مادة من الفصل الأول، فلا تبقى له ما اجتازه منه
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد باق', 1, 60)))$$, '%مؤجل في 2026-2027 ولم يجتز كل مواد الفصل الأول%');
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد مستوف', 3, 60)))$$, '%ولم يجتز كل مواد الفصل الأول%');
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد مبكر', 1, 60)))$$, '%ولم يجتز كل مواد الفصل الأول%');
-- T84: لا يُنقل شيء من الفصل الثاني، ولو بلغ درجة النجاح
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد بدرجة', 1, 60), t.back('عائد بدرجة', 4, 60)))$$, '%فلا تبقى له درجة «تأجيل مادة 4» من الفصل الثاني%');
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد ناجح', 1, 60)))$$, '%ليس راسباً%');
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد أول', 2, 65)))$$, '%الآن 55، وكانت 65%');
select t.ok(not exists (select 1 from public.grades g join public.subjects s on s.id = g.subject_id where s.year_id = :'y27' and s.name like 'تأجيل%'), 'nothing was kept by any refused attempt');
-- T81: مواد الفصل الأول بدرجاتها النهائية؛ وT85: المعيد يبقى له ما كان مستوفياً له من الفصلين
select t.ok(public.keep_passed_subjects(jsonb_build_array(t.back('عائد أول', 1, 60), t.back('عائد أول', 2, 55), t.back('عائد أول', 3, 60), t.back('عائد مستوف', 1, 71), t.back('عائد مستوف', 5, 72))) = 5, 'T81, T85: kept');
select t.ok((select array_agg(s.name || ' ' || trim_scale(g.final_override) || ' ' || g.kept_year order by s.name) from public.grades g join public.subjects s on s.id = g.subject_id where g.student_id = t.st('عائد أول', :'y27'))
  = array['تأجيل مادة 1 60 2026-2027', 'تأجيل مادة 2 55 2026-2027', 'تأجيل مادة 3 60 2026-2027'], 'the first term, with its final marks and year');
select t.ok((select array_agg(g.kept_year order by s.name) from public.grades g join public.subjects s on s.id = g.subject_id where g.student_id = t.st('عائد مستوف', :'y27')) = array['2025-2026', '2025-2026'], 'from the year he passed them');
select t.ok((select array_agg(full_name order by full_name) from public.repeater_alerts(:'y27')) = array['عائد بدرجة'], 'the two no longer wait');
-- T82: نتيجته من مواد الفصلين معاً
reset role; alter table public.subjects disable trigger user; alter table public.grades disable trigger user;
update public.subjects set status = 'approved', cw_status = 'approved', r2_status = 'approved' where year_id = :'y27' and department_id = :'ans' and stage = 3 and shift = 'evening';
insert into public.grades (subject_id, student_id, cw_theory, final_theory) select t.sj('تأجيل مادة ' || j, :'y27'), t.st('عائد أول', :'y27'), 20, 40 from generate_series(4, 6) j;
\set back_outcome 'select outcome from public.annual_outcomes(:''y27'', :''ans'', 3::smallint, ''evening'') where student_id = t.st(''عائد أول'', :''y27'')'
select t.ok((:back_outcome) = 'pass', 'T82: passes with the first term he kept');
update public.grades set final_theory = 10, r2_final_theory = 10 where student_id = t.st('عائد أول', :'y27') and subject_id in (t.sj('تأجيل مادة 4', :'y27'), t.sj('تأجيل مادة 5', :'y27'));
select t.ok((:back_outcome) = 'carry', 'T82: carries two');
update public.grades set final_theory = 10, r2_final_theory = 10 where student_id = t.st('عائد أول', :'y27') and subject_id = t.sj('تأجيل مادة 6', :'y27');
select t.ok((:back_outcome) = 'fail', 'T82: fails with three');
alter table public.subjects enable trigger user; alter table public.grades enable trigger user;
-- صُحّحت درجة من الفصل الأول فلم يعد مجتازاً له كله: كل ما ثُبّت له يحتاج إلى مراجعة
:as_admin
select public.save_grades(t.sj('تأجيل مادة 1', :'y'), jsonb_build_array(jsonb_build_object('student_id', t.st('عائد أول', :'y'), 'final_theory', 5)), 'تصحيح جمع');
select t.ok((select (waiting, stale) = (false, 3) from public.repeater_alerts(:'y27') where full_name = 'عائد أول'), 'a corrected first term puts all of them in question');
select t.expect_error($$select public.keep_passed_subjects(jsonb_build_array(t.back('عائد أول', 3, 60)))$$, '%ولم يجتز كل مواد الفصل الأول%');
reset role;
drop function t.pin(text, text, numeric), t.back(text, int, numeric);

reset role;
drop function t.st(text, uuid), t.sj(text, uuid), t.keep(text, numeric, text, text, text), t.kept(text, text);
:as_admin
delete from public.academic_years where id in (:'y27', :'y28');
reset role;
drop function t.promo_class(uuid, uuid, int, text, jsonb);

-- ===== إعلانات بوابة الطالب (الإصدار 21): النوع، ومن يصله، وجدول الامتحانات، والموعد، والاطلاع، والتعديل =====
reset role;
delete from public.announcements;
select current_year_id as cur from public.settings \gset
update public.settings set current_year_id = :'y';
-- الطالب سعد في المرحلة الثالثة/الأشعة هذا العام، وكان في الثانية قبله بالحساب نفسه؛ وهند في الثالثة/التخدير؛ وليث في الثانية/الأشعة مسائي
insert into public.students (year_id, department_id, stage, shift, seq, full_name, student_no) values
  (:'y', :'rad', 3, 'morning', 901, 'سعد كريم الجدول', 'ANN-1'), (:'y', :'ans', 3, 'morning', 902, 'هند علي الجدول', 'ANN-2'),
  (:'y', :'rad', 2, 'evening', 903, 'ليث حسن الجدول', 'ANN-3'), (:'y', :'rad', 3, 'evening', 904, 'طالب بلا حساب', 'ANN-4'),
  (:'y0', :'rad', 2, 'morning', 905, 'سعد كريم الجدول', 'ANN-1');
-- رنا آخر سجل لها في السنة السابقة: لم تُسجَّل هذه السنة
insert into public.students (year_id, department_id, stage, shift, seq, full_name, student_no) values (:'y0', :'rad', 3, 'morning', 906, 'رنا سالم الجدول', 'ANN-5');
:as_admin
select public.portal_generate_accounts(:'y', :'rad', 3::smallint, 'morning'), public.portal_generate_accounts(:'y', :'ans', 3::smallint, 'morning'), public.portal_generate_accounts(:'y', :'rad', 2::smallint, 'evening');
select x ->> 'login_id' as l1, x ->> 'code' as c1 from jsonb_array_elements(public.portal_cards(:'y', :'rad', 3::smallint, 'morning')) x where x ->> 'full_name' = 'سعد كريم الجدول' \gset
select x ->> 'login_id' as l2, x ->> 'code' as c2 from jsonb_array_elements(public.portal_cards(:'y', :'ans', 3::smallint, 'morning')) x where x ->> 'full_name' = 'هند علي الجدول' \gset
select public.portal_generate_accounts(:'y0', :'rad', 3::smallint, 'morning');
select x ->> 'login_id' as l4, x ->> 'code' as c4 from jsonb_array_elements(public.portal_cards(:'y0', :'rad', 3::smallint, 'morning')) x where x ->> 'full_name' = 'رنا سالم الجدول' \gset
select x ->> 'login_id' as l3, x ->> 'code' as c3 from jsonb_array_elements(public.portal_cards(:'y', :'rad', 2::smallint, 'evening')) x where x ->> 'full_name' = 'ليث حسن الجدول' \gset
reset role;
select t.ok((select count(distinct portal_account_id) = 1 and count(*) = 2 from public.students where full_name = 'سعد كريم الجدول'), 'both years on one account');
set role anon;
select public.portal_login(:'l1', :'c1') ->> 'token' as k1, public.portal_login(:'l2', :'c2') ->> 'token' as k2, public.portal_login(:'l3', :'c3') ->> 'token' as k3, public.portal_login(:'l4', :'c4') ->> 'token' as k4 \gset
reset role;
create function t.anns(p_token text) returns jsonb language sql security definer as $$ select public.portal_me(p_token) -> 'data' -> 'announcements' $$;
create function t.titles(p_token text) returns text language sql security definer as $$ select coalesce(string_agg(x ->> 'title', '|' order by x ->> 'title'), '') from jsonb_array_elements(t.anns(p_token)) x $$;
create function t.ann(p_token text, p_title text) returns jsonb language sql security definer as $$ select x from jsonb_array_elements(t.anns(p_token)) x where x ->> 'title' = p_title $$;
grant execute on all functions in schema t to authenticated, anon;

-- من يصله: المرحلة من سجله الحالي لا من سنة سابقة، والدراسة، والقسم
:as_admin
insert into public.announcements (title, audience) values ('للجميع', 'students');
insert into public.announcements (title, audience, stages) values ('للثالثة', 'students', '{3}'), ('للثانية', 'students', '{2}'), ('للثانية والثالثة', 'students', '{3,2,2}'), ('بلا مراحل', 'students', '{}');
insert into public.announcements (title, audience, shift, department_id) values ('لمسائي الأشعة', 'students', 'evening', :'rad');
select t.ok(t.titles(:'k1') = 'بلا مراحل|للثالثة|للثانية والثالثة|للجميع', 'third stage: by the current record, not by last year');
select t.ok(t.titles(:'k3') = 'بلا مراحل|للثانية|للثانية والثالثة|للجميع|لمسائي الأشعة', 'second stage, evening');
-- من لم تُسجَّل في السنة الحالية: الإعلان العام وحده، لا إعلان مرحلتها السابقة
select t.ok(t.titles(:'k4') = 'بلا مراحل|للجميع', 'not registered this year: general announcements only');
select t.ok((select stages = '{2,3}' from public.announcements where title = 'للثانية والثالثة') and (select stages is null from public.announcements where title = 'بلا مراحل'), 'stages are stored once and in order');
select t.expect_error($$insert into public.announcements (title, audience, stages) values ('x', 'students', '{0}')$$, '%المرحلة%');
select t.ok(t.ann(:'k1', 'للجميع') @> '{"kind": "general", "revision": 1, "seen": false}' and t.ann(:'k1', 'للجميع') -> 'schedule' = 'null', 'a general announcement');

-- جدول الامتحانات: يصل إلى القسم الذي له فيه امتحان، وبامتحانات قسمه وحده
insert into public.announcements (title, body, audience, kind, stages, schedule) values ('جدول الامتحانات', 'الحضور قبل الموعد', 'students', 'exams', '{1}', jsonb_build_array(
  jsonb_build_object('d', '2027-01-04', 't', '11:00', 'shift', 'evening', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 2, 'name', 'فيزياء'))),
  jsonb_build_object('d', '2027-01-02', 't', '09:00', 'shift', null, 'rows', jsonb_build_array(
    jsonb_build_object('dept', :'rad', 'stage', 3, 'name', '  علم   الأمراض ', 'place', ' قاعة 2 '), jsonb_build_object('dept', :'ans', 'stage', 3, 'name', 'باطنية'), jsonb_build_object('dept', :'ans', 'stage', 2, 'name', '  '))))) returning id as ex \gset
select t.ok((select stages is null and jsonb_array_length(schedule) = 2 and schedule -> 0 ->> 'd' = '2027-01-02' and jsonb_array_length(schedule -> 0 -> 'rows') = 2 from public.announcements where id = :'ex'), 'stored in order, without empty rows');
select t.ok(t.ann(:'k1', 'جدول الامتحانات') -> 'schedule' = '[{"d": "2027-01-02", "t": "09:00", "rows": [{"name": "علم الأمراض", "place": "قاعة 2", "stage": 3}]}, {"d": "2027-01-04", "t": "11:00", "rows": [{"name": "فيزياء", "stage": 2}], "shift": "evening"}]', 'the exams of the own department, every stage');
select t.ok(t.ann(:'k2', 'جدول الامتحانات') -> 'schedule' = '[{"d": "2027-01-02", "t": "09:00", "rows": [{"name": "باطنية", "stage": 3}]}]', 'and nothing of another department');
select t.ok(t.ann(:'k4', 'جدول الامتحانات') is null, 'nor to a student who is not registered this year');
-- السنة الحالية في الإعدادات غير محددة، أو أقدم من سجلات الطلبة: لا يُحجب الجدول عن أحد
update public.settings set current_year_id = null; select t.ok(t.ann(:'k4', 'جدول الامتحانات') is not null and t.ann(:'k1', 'جدول الامتحانات') is not null, 'no current year: nobody misses the exams');
update public.settings set current_year_id = :'y0'; select t.ok(t.ann(:'k1', 'جدول الامتحانات') is not null, 'nor when the setting is behind the students');
update public.settings set current_year_id = :'y';
-- يوم أُجّل إلى إشعار آخر: يبقى في الجدول بعلامته
update public.announcements set schedule = jsonb_set(schedule, '{0,off}', 'true') where id = :'ex';
select t.ok(t.ann(:'k2', 'جدول الامتحانات') -> 'schedule' = '[{"d": "2027-01-02", "t": "09:00", "off": true, "rows": [{"name": "باطنية", "stage": 3}]}]', 'a postponed day keeps its exams');
select t.ok((select details -> 'new' ->> 'schedule' like '%باطنية%مؤجل إلى إشعار آخر%' and details -> 'old' ->> 'schedule' not like '%مؤجل%' from public.audit_log where action = 'announcement.update' and entity_id = :'ex' order by id desc limit 1), 'and the log says so');
update public.announcements set schedule = jsonb_build_array(schedule -> 1) where id = :'ex';
select t.ok(t.ann(:'k2', 'جدول الامتحانات') is null and t.ann(:'k1', 'جدول الامتحانات') is not null, 'a department without an exam does not receive it');
-- ما لا يُقبل
create function pg_temp.sched(p text) returns text language sql as $$ select format('insert into public.announcements (title, audience, kind, schedule) values (%L, %L, %L, %L)', 'x', 'students', 'exams', p) $$;
select t.expect_error(pg_temp.sched('[]'), '%امتحاناً واحداً%'), t.expect_error(pg_temp.sched('{"d": 1}'), '%امتحاناً واحداً%'), t.expect_error(pg_temp.sched('[{"d": "2027-01-02", "rows": []}]'), '%امتحاناً واحداً%');
select t.expect_error(pg_temp.sched(format('[{"d": "2027-02-30", "rows": [{"dept": "%s", "stage": 1, "name": "x"}]}]', :'rad')), '%تاريخ غير صالح%'), t.expect_error(pg_temp.sched(format('[{"d": "2/1/2027", "rows": [{"dept": "%s", "stage": 1, "name": "x"}]}]', :'rad')), '%تاريخ غير صالح%');
select t.expect_error(pg_temp.sched(format('[{"d": "2027-01-02", "t": "25:00", "rows": [{"dept": "%s", "stage": 1, "name": "x"}]}]', :'rad')), '%وقت غير صالح%'), t.expect_error(pg_temp.sched(format('[{"d": "2027-01-02", "rows": [{"dept": "%s", "stage": 9, "name": "x"}]}]', :'rad')), '%مرحلة%');
select t.expect_error(pg_temp.sched('[{"d": "2027-01-02", "rows": [{"dept": "00000000-0000-0000-0000-000000000000", "stage": 1, "name": "x"}]}]'), '%قسم%'), t.expect_error(pg_temp.sched('[{"d": "2027-01-02", "rows": [{"stage": 1, "name": "x"}]}]'), '%قسم%');
select t.expect_error($$insert into public.announcements (title, audience, kind) values ('x', 'students', 'event')$$, '%تاريخ الموعد%');
select t.expect_error($$insert into public.announcements (title, audience, link_url) values ('x', 'students', 'javascript:alert(1)')$$, '%https%');
:as_radhead
select t.expect_error(format($$insert into public.announcements (title, audience, kind, department_id, schedule) values ('x', 'students', 'exams', %1$L, jsonb_build_array(jsonb_build_object('d', '2027-01-02', 'rows', jsonb_build_array(jsonb_build_object('dept', %2$L, 'stage', 1, 'name', 'x')))))$$, :'rad', :'ans'), '%لقسم آخر%');
insert into public.announcements (title, audience, kind, department_id, schedule) values ('جدول المقرر', 'students', 'exams', :'rad', jsonb_build_array(jsonb_build_object('d', '2027-01-05', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 3, 'name', 'مادة'))))) returning id as exh \gset
select t.ok(t.ann(:'k1', 'جدول المقرر') is not null and t.ann(:'k2', 'جدول المقرر') is null, 'a head publishes the exams of the own department');

-- موعد: تاريخ واحد للجميع، ورابط
:as_admin
insert into public.announcements (title, audience, kind, schedule, link_url, link_label) values ('محاضرة', 'students', 'event', '[{"d": "2027-01-10", "t": "10:00", "place": "القاعة الكبرى", "rows": [1], "x": 1}]', ' https://example.com/a ', ' التسجيل ');
select t.ok(t.ann(:'k2', 'محاضرة') @> '{"kind": "event", "schedule": [{"d": "2027-01-10", "t": "10:00", "place": "القاعة الكبرى"}], "link_url": "https://example.com/a", "link_label": "التسجيل"}'
            and not (t.ann(:'k2', 'محاضرة') -> 'schedule' -> 0) ? 'rows', 'an event has one date for everyone, and a link');
update public.announcements set kind = 'general', link_url = '' where title = 'محاضرة';
select t.ok((select schedule is null and link_url is null and link_label is null from public.announcements where title = 'محاضرة'), 'a general announcement keeps no date');

-- النشر في وقت محدد: لا يصل قبله إلى الطالب ولا إلى التدريسي، وتاريخه عند الطالب وقت نشره
insert into public.announcements (title, audience, publish_at) values ('مجدول', 'students', now() + interval '1 day'), ('مجدول للموظفين', 'all', now() + interval '1 day');
select t.ok(t.ann(:'k1', 'مجدول') is null and (select count(*) = 2 from public.announcements where title like 'مجدول%'), 'scheduled: only the administration sees it');
:as_t1
select t.ok((select count(*) = 0 from public.announcements where title like 'مجدول%'), 'not the staff');
reset role;
alter table public.announcements disable trigger announcements_guard;
update public.announcements set publish_at = now() - interval '1 hour', created_at = now() - interval '2 days' where title like 'مجدول%';
alter table public.announcements enable trigger announcements_guard;
select t.ok((t.ann(:'k1', 'مجدول') ->> 'created_at')::timestamptz > now() - interval '2 hours', 'its date is when it was published');
:as_t1
select t.ok((select count(*) = 1 from public.announcements where title like 'مجدول%'), 'and it reaches the staff on time');

-- الاطلاع: لمن يصله وحده، ومرة لكل طالب، والتعديل المنبَّه إليه يعيده جديداً
reset role;
select id as ag from public.announcements where title = 'للجميع' \gset
select count(*)::int as radn from public.portal_current_students where department_id = :'rad' and current \gset
select id as a2 from public.announcements where title = 'للثانية' \gset
set role anon;
select t.ok(public.portal_announcements_seen('bad', jsonb_build_object(:'ag', 1)) ->> 'code' = 'session', 'a session is required');
select t.ok((public.portal_announcements_seen(:'k1', jsonb_build_object(:'ag', 1, :'a2', 1, 'not-a-uuid', 1, :'ex', 9)) ->> 'ok')::boolean and (public.portal_announcements_seen(:'k1', jsonb_build_object(:'ag', 1)) ->> 'ok')::boolean
            and (public.portal_announcements_seen(:'k1', '[]') ->> 'ok')::boolean, 'recorded');
select t.expect_error($$select count(*) from public.announcement_views$$, '%permission denied%'), t.expect_error($$select public.portal_announcements(gen_random_uuid())$$, '%permission denied%');
reset role;
select t.ok((select count(*) = 2 from public.announcement_views) and not exists (select 1 from public.announcement_views where announcement_id = :'a2'), 'once, and only what reaches the student');
select t.ok((t.ann(:'k1', 'للجميع') ->> 'seen')::boolean and not (t.ann(:'k2', 'للجميع') ->> 'seen')::boolean, 'seen is personal');
:as_admin
select t.expect_error($$select count(*) from public.announcement_views$$, '%permission denied%');
select t.ok((select accounts = (select count(distinct portal_account_id) from public.students) and seen = 1 from public.announcement_reach() where id = :'ag'), 'how many it reaches, and how many saw it');
select t.ok((select accounts = :'radn' and seen = 1 from public.announcement_reach() where id = :'ex'), 'the exam table reaches the classes of its department');
update public.announcements set title = 'للجميع بعد التعديل' where id = :'ag';
select t.ok((select revision = 1 and revised_at is null from public.announcements where id = :'ag') and (t.ann(:'k1', 'للجميع بعد التعديل') ->> 'seen')::boolean, 'a small edit alerts nobody');
update public.announcements set body = 'تغيّر الموعد', revision = 7 where id = :'ag';
select t.ok((select revision = 2 and revised_at is not null from public.announcements where id = :'ag') and not (t.ann(:'k1', 'للجميع بعد التعديل') ->> 'seen')::boolean and (select seen = 0 from public.announcement_reach() where id = :'ag'), 'an alerted edit is new again');
update public.announcements set revision = 1 where id = :'ag';
select t.ok((select revision = 2 from public.announcements where id = :'ag'), 'and never goes back');
set role anon;
select public.portal_announcements_seen(:'k1', jsonb_build_object(:'ag', 1));
select t.ok(not (t.ann(:'k1', 'للجميع بعد التعديل') ->> 'seen')::boolean, 'the older text that was read is not the new one');
select public.portal_announcements_seen(:'k1', jsonb_build_object(:'ag', 2));
select t.ok((t.ann(:'k1', 'للجميع بعد التعديل') ->> 'seen')::boolean, 'until it is opened');

-- من يستعمل هذه الأعداد: من ينشر، والمقرر لقسمه
reset role;
select (select count(*) from public.portal_current_students where department_id = :'rad' and current) as hasn,
       (select count(*) from public.portal_current_students where department_id = :'rad' and not current) as past,
       (select count(*) from public.students where department_id = :'rad' and year_id = :'y' and status = 'active' and portal_account_id is null) as non \gset
:as_radhead
select t.ok((select count(*) = 1 and bool_and(id = :'exh') from public.announcement_reach()), 'a head counts the own announcements');
select t.ok((select bool_and(department_id = :'rad') and sum(accounts) = :'hasn' and sum(former) = :'past' and :'past' >= 1 and sum(missing) = :'non' and :'non' >= 1 from public.announcement_audience()), 'and the students of the department, with and without an account');
:as_admin
select t.ok((select sum(accounts) + sum(former) = (select count(distinct portal_account_id) from public.students) from public.announcement_audience()), 'every account in one class');
:as_t1
select t.ok((select count(*) = 0 from public.announcement_audience()) and (select count(*) = 0 from public.announcement_reach()), 'a teacher sees no counts');

-- نسخة الموقع الأقدم: تعدّل العنوان والنص وحدهما، فلا يضيع الجدول. والسجل يذكر ما تغيّر
:as_admin
update public.announcements set title = 'جدول معدل', body = '', level = 'important', department_id = null, audience = 'students', pinned = true, expires_at = null where id = :'ex';
select t.ok((select kind = 'exams' and jsonb_array_length(schedule) = 1 from public.announcements where id = :'ex'), 'an edit without the new fields keeps them');
update public.announcements set schedule = jsonb_set(schedule, '{0,d}', '"2027-01-06"') where id = :'ex';
select t.ok((select details -> 'old' ->> 'schedule' like '2027-01-04 11:00%فيزياء%' and details -> 'new' ->> 'schedule' like '2027-01-06 11:00%فيزياء%' and not (details -> 'new') ? 'title'
             from public.audit_log where action = 'announcement.update' and entity_id = :'ex' order by id desc limit 1), 'the log says which exam moved');

-- ===== إشعارات الهاتف (الإصدار 22): الموافقة، والتجربة على رقم واحد، ومن يصله، والطابور، والإبلاغ =====
reset role;
grant usage on schema t to service_role; grant execute on all functions in schema t to service_role;
delete from public.announcements;
create function pg_temp.sub(n text) returns jsonb language sql as $$ select jsonb_build_object('endpoint', 'https://fcm.googleapis.com/fcm/send/' || n, 'p256dh', repeat('A', 87), 'auth', repeat('B', 22)) $$;
grant execute on function pg_temp.sub(text) to anon, authenticated;
set role anon;
-- قبل ربط الوظيفة: لا مفتاح للطالب، ولا يُقبل اشتراك، ولا يُستهلك إعلان
select t.ok(public.portal_me(:'k1') -> 'data' -> 'push_key' = 'null' and public.portal_push_save(:'k1', pg_temp.sub('one')) ->> 'code' = 'closed', 'nothing is offered before the setup');
select t.expect_error($$select private_key from public.push_config$$, '%permission denied%'), t.expect_error($$select public.push_claim(1)$$, '%permission denied%'), t.expect_error($$select public.push_setup('a','b','c','d',1)$$, '%permission denied%'), t.expect_error($$select public.push_tick()$$, '%permission denied%'), t.expect_error($$select public.push_call()$$, '%permission denied%'), t.expect_error($$select count(*) from public.push_devices$$, '%permission denied%');
:as_admin
select t.expect_error($$select private_key from public.push_config$$, '%permission denied%'), t.expect_error($$select public.push_claim(1)$$, '%permission denied%'), t.expect_error($$select public.push_setup('a','b','c','d',1)$$, '%permission denied%'), t.expect_error($$select public.push_tick()$$, '%permission denied%'), t.expect_error($$select public.push_call()$$, '%permission denied%'), t.expect_error($$select endpoint from public.push_ready_devices$$, '%permission denied%');
insert into public.announcements (title, audience) values ('قديم بلا إشعار', 'students');
insert into public.announcements (title, audience, push) values ('قبل الربط', 'students', true) returning id as p0 \gset
select t.ok(public.push_overview() @> '{"ready": false, "opened": false, "students": 0}', 'not ready');
reset role; select public.push_enqueue(); select t.ok((select count(*) = 0 from public.push_sends), 'not consumed before the setup');
-- بلا pg_cron وpg_net: يُربط ويُقال إن المجدول لا يصل وحده
set role service_role; select public.push_setup('PUB', 'PRIV', 'https://x/functions/v1/push', 'eyJold', 1); reset role;
:as_admin
select t.ok(public.push_overview() @> '{"ready": true, "scheduled": false, "reached": false, "version": 1}', 'connected without the extensions');
reset role; create schema net; create table net.calls (id bigserial, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.calls (url, body, headers) values (url, body, headers) returning id $$;
create schema cron; create table cron.job (jobname text primary key, schedule text, command text, active boolean not null default true); create table cron.job_run_details (end_time timestamptz);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values (n, s, c) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command; select 1::bigint $$;
set role service_role; select public.push_setup('PUB2', 'PRIV2', 'https://y/functions/v1/push', 'sb_publishable_x', 2); reset role;
select t.ok((select public_key = 'PUB' and private_key = 'PRIV' and url like 'https://y%' and auth = 'sb_publishable_x' and version = 2 from public.push_config), 'the keys never change');
-- الربط يجرّب الطريق من قاعدة البيانات إلى الوظيفة: المفتاح الجديد في apikey وحده، والقديم فيهما
select t.ok((select count(*) = 1 and bool_and(url = 'https://y/functions/v1/push' and body = '{"action": "tick"}' and headers = '{"Content-Type": "application/json", "apikey": "sb_publishable_x"}') from net.calls), 'a new key is not sent as a bearer token');
update public.push_config set auth = 'eyJold'; select public.push_call(); select t.ok((select headers = '{"Content-Type": "application/json", "apikey": "eyJold", "Authorization": "Bearer eyJold"}' from net.calls order by id desc limit 1), 'a legacy key is');
update public.push_config set auth = 'sb_publishable_x'; truncate net.calls;
:as_admin
select t.ok(public.push_overview() @> '{"scheduled": true, "reached": false, "checking": true, "version": 2}', 'waiting for the function to answer');
reset role; update public.push_config set setup_at = now() - interval '1 minute';
:as_admin
select t.ok(public.push_overview() @> '{"reached": false, "checking": false}', 'it never answered');
set role service_role; select public.push_claim(1, false, 2); reset role; select t.ok((select reached_at is null from public.push_config), 'a request from the site says nothing about the database');
set role service_role; select public.push_claim(1, true, 3); reset role;
:as_admin
select t.ok(public.push_overview() @> '{"reached": true, "version": 3}', 'the function was reached from the database');
reset role;
delete from public.announcements where id = :'p0';
-- التجربة: رقم دخول واحد
:as_radhead
select t.expect_error($$select public.push_save(true, null)$$, '%صلاحية%'), t.expect_error($$select public.push_test()$$, '%صلاحية%'); select t.ok(public.push_overview() ? 'ready', 'a head sees whether it is ready');
:as_t1
select t.expect_error($$select public.push_overview()$$, '%صلاحية%');
:as_admin
select t.expect_error($$select public.push_save(false, '1')$$, '%لا حساب%'); select public.push_save(false, :'l1');
set role anon;
select t.ok(public.portal_me(:'k1') -> 'data' ->> 'push_key' = 'PUB' and public.portal_me(:'k2') -> 'data' -> 'push_key' = 'null', 'only the test student is offered');
select t.ok(public.portal_push_save(:'k1', pg_temp.sub('one')) ->> 'ok' = 'true' and public.portal_push_save(:'k2', pg_temp.sub('two')) ->> 'code' = 'closed' and public.portal_push_save('x', pg_temp.sub('x')) ->> 'code' = 'session', 'and only that phone is accepted');
select t.ok(bool_and(public.portal_push_save(:'k1', pg_temp.sub('one') || x) ->> 'code' = 'invalid'), 'an address outside the push services is refused')
  from unnest(array['{"endpoint": "https://evil.example/a"}', '{"endpoint": "http://fcm.googleapis.com/a"}', '{"endpoint": "https://fcm.googleapis.com.evil.example/a"}', '{"endpoint": "https://fcm.googleapis.com@evil.example/a"}', '{"endpoint": null}', '{"auth": "x"}', '{"p256dh": "x"}']::jsonb[]) x;
:as_admin
select t.ok(public.push_test() = 1 and public.push_overview() @> '{"ready": true, "students": 1, "test_phones": 1}', 'a test goes to the test phone');
set role service_role; select public.push_claim(10) as c \gset
select t.ok(jsonb_array_length((:'c')::jsonb -> 'items') = 1 and (:'c')::jsonb -> 'items' -> 0 -> 'a' = 'null' and (:'c')::jsonb -> 'keys' = '{"public": "PUB", "private": "PRIV"}', 'the test item');
select t.ok(jsonb_array_length(public.push_claim(10) -> 'items') = 0, 'claimed once');
select public.push_report(jsonb_build_array(jsonb_build_object('id', (:'c')::jsonb -> 'items' -> 0 -> 'id', 'r', 'ok')));
reset role; select t.ok((select count(*) = 0 from public.push_queue), 'done');
-- مفتوحة للجميع: كل طالب ما يخصه، والجدول لمن له امتحان قادم
:as_admin
select public.push_save(true, :'l1');
set role anon; select public.portal_push_save(:'k2', pg_temp.sub('two')), public.portal_push_save(:'k3', pg_temp.sub('three'));
reset role; select to_char((now() at time zone 'Asia/Baghdad')::date + 3, 'YYYY-MM-DD') as soon, to_char((now() at time zone 'Asia/Baghdad')::date - 1, 'YYYY-MM-DD') as gone \gset
:as_admin
insert into public.announcements (title, audience, kind, push, schedule) values ('جدول', 'students', 'exams', true, jsonb_build_array(
  jsonb_build_object('d', :'gone', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 2, 'name', 'مضى'), jsonb_build_object('dept', :'rad', 'stage', 3, 'name', 'مضى'))),
  jsonb_build_object('d', :'soon', 't', '09:00', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 3, 'name', 'علم الأمراض', 'place', 'قاعة 1'), jsonb_build_object('dept', :'ans', 'stage', 3, 'name', 'باطنية'))))) returning id as px \gset
set role service_role; select public.push_claim(10) -> 'items' as c \gset
select t.ok(not (public.push_claim(1) ->> 'more')::boolean, 'nothing left');
select t.ok((select string_agg(x ->> 'endpoint' || (x -> 'a' -> 'exams')::text, '|' order by x ->> 'endpoint') from jsonb_array_elements((:'c')::jsonb) x)
  = 'https://fcm.googleapis.com/fcm/send/one[{"d": "' || :'soon' || '", "t": "09:00", "name": "علم الأمراض", "place": "قاعة 1"}]|https://fcm.googleapis.com/fcm/send/two[{"d": "' || :'soon' || '", "t": "09:00", "name": "باطنية"}]', 'the own coming exams; nothing to a class without one');
-- واحد وصل، وواحد أُلغي اشتراكه فيُحذف هاتفه
select public.push_report((select jsonb_agg(jsonb_build_object('id', x -> 'id', 'r', case when x ->> 'endpoint' like '%one' then 'ok' else 'gone' end)) from jsonb_array_elements((:'c')::jsonb) x));
reset role; select t.ok((select sent = 1 and failed = 1 from public.push_sends where announcement_id = :'px') and (select count(*) = 2 from public.push_devices) and (select count(*) = 0 from public.push_queue), 'counted, and the dead phone removed');
:as_admin
select t.ok((select phones = 1 from public.announcement_reach() where id = :'px'), 'the publisher sees the phones');
-- تعديل بلا تنبيه لا يُرسل، وبتنبيه يُرسل مرة، ومن قرأ النسخة قبل الإرسال لا يُشعر بها
update public.announcements set body = 'x' where id = :'px'; reset role; select t.ok((select count(*) = 0 from public.push_pending()), 'a small edit sends nothing');
:as_admin
update public.announcements set revision = 2 where id = :'px';
set role service_role; select public.push_claim(10) -> 'items' as c \gset
select t.ok(jsonb_array_length((:'c')::jsonb) = 1 and jsonb_array_length(public.push_claim(10) -> 'items') = 0, 'an alerted edit is sent once');
-- فشل مؤقت: يُعاد بعد ثلاث دقائق، ثلاث مرات على الأكثر
select public.push_report(jsonb_build_array(jsonb_build_object('id', (:'c')::jsonb -> 0 -> 'id', 'r', 'retry')));
reset role; update public.push_queue set claimed_at = now() - interval '4 minutes'; select t.ok(jsonb_array_length(public.push_claim(10) -> 'items') = 1, 'second try');
update public.push_queue set claimed_at = now() - interval '4 minutes'; select t.ok(jsonb_array_length(public.push_claim(10) -> 'items') = 1, 'third try');
select public.push_report((select jsonb_agg(jsonb_build_object('id', id, 'r', 'retry')) from public.push_queue));
select t.ok((select count(*) = 0 from public.push_queue) and (select sent = 0 and failed = 1 from public.push_sends where announcement_id = :'px'), 'then it gives up');
-- المجدول ينتظر وقته، والمهمة الدورية توقظ الوظيفة عند الحاجة وحدها
:as_admin
insert into public.announcements (title, audience, push, publish_at) values ('لاحقاً', 'students', true, now() + interval '1 hour') returning id as pl \gset
insert into public.announcements (title, audience, push) values ('للموظفين', 'teachers', true);
reset role; insert into cron.job_run_details values (now() - interval '2 days'), (now());
select public.push_tick(); select t.ok((select count(*) = 1 from cron.job_run_details), 'the log of the job does not grow'); select t.ok((select count(*) = 0 from net.calls), 'nothing to do, no request');
update public.announcements set publish_at = now() - interval '1 second' where id = :'pl';
set role service_role; select public.push_tick(); reset role; select t.ok((select count(*) = 1 and min(headers ->> 'apikey') = 'sb_publishable_x' from net.calls), 'its time came');
-- دفعة أصغر من الطابور: يبقى ما بعدها
set role service_role; select t.ok((public.push_claim(1) ->> 'more')::boolean, 'more is waiting'); select t.ok(not (public.push_claim(5) ->> 'more')::boolean, 'and nothing after it'); reset role;
-- الخروج وإيقاف الإشعارات وإيقاف البوابة: لا يُرسل شيء
set role anon; select public.portal_logout(:'k3'); reset role; select t.ok((select count(*) = 1 from public.push_devices), 'signing out removes the phone');
update public.portal_accounts set disabled = true where login_id = :'l1'; select t.ok((select count(*) = 0 from public.push_ready_devices), 'a disabled account receives nothing'); update public.portal_accounts set disabled = false where login_id = :'l1';
:as_admin
select public.push_save(false, null); reset role; select t.ok((select count(*) = 0 from public.push_ready_devices) and jsonb_array_length(public.push_claim(10) -> 'items') = 0, 'closed: nobody receives');
set role anon; select public.portal_push_remove(:'k1'); reset role; select t.ok((select count(*) = 0 from public.push_devices), 'the student turned it off');
drop schema net cascade; drop schema cron cascade;

-- ===== إشعار النشر ورد اللجنة، وامتحان المادة المحملة (الإصدار 23) =====
reset role;
delete from public.announcements;
select id as sy from public.students where student_no = 'ANN-1' and year_id = :'y' \gset
select id as s0 from public.students where student_no = 'ANN-1' and year_id = :'y0' \gset
select id as sh from public.students where student_no = 'ANN-2' and year_id = :'y' \gset
select label as yl from public.academic_years where id = :'y' \gset
:as_admin
select public.push_save(true, null);
set role anon;
select public.portal_push_save(:'k1', pg_temp.sub('one')), public.portal_push_save(:'k2', pg_temp.sub('two'));
reset role;
create function pg_temp.pub(p_year text, p_dept text, p_stage int, p_term int, p_kind text, p_student text, p_data text, p_notify boolean default true) returns jsonb language sql as $$
  select public.portal_publish(jsonb_strip_nulls(jsonb_build_object('year_id', p_year, 'department_id', p_dept, 'stage', p_stage, 'shift', 'morning', 'term', p_term, 'kind', p_kind, 'notify', p_notify))
    || jsonb_build_object('snapshots', jsonb_build_array(jsonb_build_object('student_id', p_student, 'data', p_data::jsonb)))) $$;
-- ما ينتظر الإرسال سطراً لكل هاتف: «الهاتف | العنوان | النص»، ثم يُفرَّغ
create function t.queued() returns text language plpgsql security definer as $$ declare v text; begin
  select string_agg(split_part(d.endpoint, '/', 6) || ' | ' || (q.msg ->> 'title') || ' | ' || (q.msg ->> 'body'), e'\n' order by d.endpoint, q.id) into v from public.push_queue q join public.push_devices d on d.id = q.device_id;
  delete from public.push_queue; return coalesce(v, ''); end $$;
create function t.pub_at(p_student text, p_term int, p_kind text) returns timestamptz language sql security definer as $$ select published_at from public.portal_snapshots where student_id = p_student::uuid and term = p_term and kind = p_kind $$;
grant execute on all functions in schema t to authenticated, anon, service_role; grant execute on all functions in schema pg_temp to authenticated;
\set cw '{"v":1,"subjects":[{"name":"الفسلجة","units":2,"cw":30.5,"max":40},{"name":"الكيمياء","units":2,"cw":null,"max":40,"pending":true}]}'
\set cw_same '{"v":1,"subjects":[{"name":"الفسلجه","units":3,"cw":30.5,"max":40},{"name":"الكيمياء","units":2,"cw":null,"max":40}]}'
\set cw_all '{"v":1,"subjects":[{"name":"الفسلجة","units":2,"cw":30.5,"max":40},{"name":"الكيمياء","units":2,"cw":25,"max":40}]}'
\set cw_fix '{"v":1,"subjects":[{"name":"الفسلجة","units":2,"cw":31,"max":40},{"name":"الكيمياء","units":2,"cw":25,"max":40}]}'
\set cw_two '{"v":1,"subjects":[{"name":"الفسلجة","units":2,"cw":30,"max":40},{"name":"الكيمياء","units":2,"cw":25,"max":40},{"name":"الحاسوب","units":2,"cw":null,"max":40,"pending":true}]}'
\set cw_none '{"v":1,"subjects":[{"name":"الفسلجة","units":2,"cw":null,"max":40},{"name":"الكيمياء","units":2,"cw":null,"max":40,"pending":true}]}'
:as_radhead
select t.expect_error($$select public.push_message(gen_random_uuid(), 'x', 'x', 'x')$$, '%permission denied%'), t.expect_error($$select public.portal_carried(gen_random_uuid())$$, '%permission denied%'), t.expect_error($$select public.snapshot_news('results', null, '{}')$$, '%permission denied%');
-- سعي مادة: يصل إلى من ظهرت له درجتها، باسم المادة وبلا الدرجة
:as_admin
select t.ok(pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw') = '{"students": 1, "notified": 1}', 'the publisher learns how many phones');
select t.ok(t.queued() = 'one | نُشر سعي مادة الفسلجة | سعي الفصل الأول، المرحلة الثالثة.', 'the subject that was published, without its mark');
select t.pub_at(:'sy', 1, 'coursework') as at1 \gset
-- النشر نفسه مرة أخرى، أو باختلاف همزة في الاسم: لا إشعار، ولا يعود «جديداً» في التطبيق
select t.ok(pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw') ->> 'notified' = '0' and pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw_same') ->> 'notified' = '0' and t.queued() = '' and t.pub_at(:'sy', 1, 'coursework') = :'at1', 'nothing new, nothing sent, and not new again');
select t.ok((select data -> 'subjects' -> 0 ->> 'units' = '3' from jsonb_path_query(public.portal_me(:'k1'), '$.data.records[*].items[*] ? (@.kind == "coursework")') x(data0), lateral (select data0 -> 'data' as data) q), 'though the student gets the latest copy');
select pg_sleep(0.01);
select pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw_all');
select t.ok(t.queued() = 'one | نُشر سعي مادة الكيمياء | سعي الفصل الأول، المرحلة الثالثة. رُصدت كل المواد.' and t.pub_at(:'sy', 1, 'coursework') > :'at1', 'only the new subject, and it is new in the app');
select pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw_fix');
select t.ok(t.queued() = 'one | تحديث سعي مادة الفسلجة | سعي الفصل الأول، المرحلة الثالثة.', 'a corrected mark');
select pg_temp.pub(:'y', :'rad', 3, 2, 'coursework', :'sy', :'cw_two');
select t.ok(t.queued() = 'one | نُشر سعي الفصل الثاني | المرحلة الثالثة: الفسلجة، الكيمياء.', 'several at once in one message');
select pg_temp.pub(:'y', :'rad', 3, 2, 'coursework', :'sy', :'cw_none');
select t.ok(t.queued() = '', 'no mark, no message');
select pg_temp.pub(:'y', :'rad', 3, 2, 'coursework', :'sy', :'cw_fix');
select t.ok(t.queued() = 'one | نُشر سعي الفصل الثاني | المرحلة الثالثة: رُصدت كل المواد.', 'everything at once');
-- الموقع السابق لا يطلب الإشعار، ومن ألغى الخيار كذلك
select t.ok(pg_temp.pub(:'y', :'rad', 3, 2, 'coursework', :'sy', :'cw_two', null) = '{"students": 1}' and pg_temp.pub(:'y', :'rad', 3, 2, 'coursework', :'sy', :'cw_all', false) = '{"students": 1}' and t.queued() = '', 'only when asked');
-- النتيجة: جاهزة للعرض، بلا الحالة
\set r1 '{"v":1,"scope":1,"sections":[{"term":1,"label":"جيد","units":4,"rows":[{"name":"الفسلجة","units":2,"label":"جيد","note":"ناجح","tone":"ok"},{"name":"الكيمياء","units":2,"label":"ضعيف","note":"راسب","tone":"fail"}]}],"overallLabel":"جيد","units":4,"status":"fail","statusText":"راسب","failedTitle":"","failed":["الكيمياء"],"round":"الأول","rank":null}'
select pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', :'r1');
select t.ok(t.queued() = 'one | نتيجة الفصل الأول جاهزة للعرض | المرحلة الثالثة، ' || :'yl' || '.', 'ready, and nothing about passing or failing');
select t.pub_at(:'sy', 1, 'results') as at2 \gset
select t.ok(pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', (:'r1'::jsonb || '{"rank": 3, "units": 5}')::text) ->> 'notified' = '0' and t.queued() = '' and t.pub_at(:'sy', 1, 'results') = :'at2', 'a new rank is not a new result');
select pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', jsonb_set(:'r1'::jsonb, '{sections,0,rows,1,label}', '"مقبول"')::text);
select t.ok(t.queued() = 'one | تحديث على نتيجة الفصل الأول | المرحلة الثالثة، ' || :'yl' || '.', 'a changed one says so');
select pg_temp.pub(:'y', :'rad', 3, 0, 'results', :'sy', :'r1');
select t.ok(t.queued() = 'one | النتيجة السنوية جاهزة للعرض | المرحلة الثالثة، ' || :'yl' || '.', 'the annual result');
select public.portal_unpublish(:'y', :'rad', 3::smallint, 'morning', 0::smallint, 'results');
-- نُشرت نتيجة الفصل والسنوية معاً: إشعار واحد بالسنوية، بأي ترتيب. والفصلان وحدهما: لكل فصل إشعاره
select pg_temp.pub(:'y', :'rad', 3, 2, 'results', :'sy', :'r1'), pg_temp.pub(:'y', :'rad', 3, 0, 'results', :'sy', :'r1');
select t.ok(t.queued() = 'one | النتيجة السنوية جاهزة للعرض | المرحلة الثالثة، ' || :'yl' || '.', 'published together: one message, for the year');
select public.portal_unpublish(:'y', :'rad', 3::smallint, 'morning', x::smallint, 'results') from generate_series(0, 2) x;
select pg_temp.pub(:'y', :'rad', 3, 0, 'results', :'sy', :'r1'), pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', :'r1');
select t.ok(t.queued() = 'one | النتيجة السنوية جاهزة للعرض | المرحلة الثالثة، ' || :'yl' || '.', 'in any order');
select public.portal_unpublish(:'y', :'rad', 3::smallint, 'morning', x::smallint, 'results') from generate_series(0, 1) x;
select pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', :'r1'), pg_temp.pub(:'y', :'rad', 3, 2, 'results', :'sy', :'r1');
select t.ok(t.queued() ~ '^one . نتيجة الفصل الأول جاهزة للعرض .*\none . نتيجة الفصل الثاني جاهزة للعرض ', 'the two terms are two results');
select public.portal_unpublish(:'y', :'rad', 3::smallint, 'morning', 2::smallint, 'results');
-- المحجوبة: لا إشعار حتى يُرفع الحجب
select public.set_result_withheld(:'sy', true, 'راجع اللجنة');
select t.ok(pg_temp.pub(:'y', :'rad', 3, 2, 'results', :'sy', :'r1') ->> 'notified' = '0' and t.queued() = '', 'a withheld result is not announced');
select public.set_result_withheld(:'sy', false);
select t.ok(t.queued() = 'one | نتيجة الفصل الثاني جاهزة للعرض | المرحلة الثالثة، ' || :'yl' || '.', 'until it is released');
select public.set_result_withheld(:'sy', false), public.set_result_withheld(:'sh', true, 'x'), public.set_result_withheld(:'sh', false);
select t.ok(t.queued() = '', 'released twice, or with nothing published: no message');
-- رد اللجنة على طلب إعادة النظر: وصل رد، بلا القبول أو الرفض
select public.portal_set_appeals(true);
set role anon;
select public.portal_appeal_create(:'k1', :'sy', 1::smallint, 'coursework', 'الفسلجة', 'سبب طويل يكفي للاختبار') -> 'appeal' ->> 'id' as ap \gset
:as_admin
select public.appeal_respond(:'ap', 'reviewing');
select t.ok(t.queued() = 'one | طلب إعادة النظر قيد المراجعة | مادة الفسلجة، سعي الفصل الأول.', 'under review');
select public.appeal_respond(:'ap', 'reviewing', 'ملاحظة'); select t.ok(t.queued() = '', 'the same status again says nothing');
select public.appeal_respond(:'ap', 'rejected', 'الدرجة صحيحة');
select t.ok(t.queued() = 'one | وصل رد اللجنة على طلب إعادة النظر | مادة الفسلجة، سعي الفصل الأول.', 'answered, without the answer itself');
select public.appeal_respond(:'ap', 'pending'); select t.ok(t.queued() = '', 'reopened: nothing to read');
-- كما تتسلمه الوظيفة المنشورة: بشكل إعلان، ومعه ما يفتحه التطبيق
select pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', jsonb_set(:'cw_fix'::jsonb, '{subjects,1,cw}', 'null')::text);
set role service_role; select public.push_claim(10) -> 'items' as c \gset
select t.ok(jsonb_array_length((:'c')::jsonb) = 0, 'marks that were taken back are not news');
:as_admin
select pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw_all'); select pg_temp.pub(:'y', :'rad', 3, 1, 'results', :'sy', jsonb_set(:'r1'::jsonb, '{sections,0,rows,1,label}', '"متوسط"')::text); select public.appeal_respond(:'ap', 'reviewing');
set role service_role; select public.push_claim(10) -> 'items' as c \gset
select t.ok((select string_agg(x -> 'a' ->> 'id', ' ' order by x ->> 'id') ~ ('^coursework-1-[0-9a-f]{8}-' || :'sy' || ' results-1-' || :'sy' || ' appeals-' || :'ap' || '$')
  and bool_and(x -> 'a' @> '{"kind": "general", "level": "info", "revision": 1}') and bool_and(x ->> 'endpoint' like '%/one') from jsonb_array_elements((:'c')::jsonb) x), 'each opens its own page');
select public.push_report((select jsonb_agg(jsonb_build_object('id', x -> 'id', 'r', 'ok')) from jsonb_array_elements((:'c')::jsonb) x));
reset role; select t.ok((select count(*) = 0 from public.push_queue), 'done');
-- ما مضى عليه يوم لا يُرسل
:as_admin
select pg_temp.pub(:'y', :'rad', 3, 1, 'coursework', :'sy', :'cw_fix');
reset role; update public.push_queue set at = now() - interval '25 hours'; select t.ok(jsonb_array_length(public.push_claim(10) -> 'items') = 0, 'late news is not sent'); select t.ok((select count(*) = 0 from public.push_queue), 'and is dropped');
-- المادة المحملة: من نتيجته السنوية المنشورة في سنة سابقة وحدها
\set a0 '{"v":1,"scope":0,"sections":[{"term":1,"rows":[{"name":"فيزياء الاشعة","label":"ضعيف","note":"محملة","tone":"carry"},{"name":"حاسوب","label":"جيد","note":"ناجح","tone":"ok"}]},{"term":2,"rows":[{"name":"جرائم حزب البعث","label":"ضعيف","note":"محملة","tone":"carry"}]}],"status":"pass_carry","statusText":"ناجح بالتحميل","failed":["فيزياء الاشعة","جرائم حزب البعث"]}'
create function t.carried(p_token text) returns jsonb language sql security definer as $$ select public.portal_me(p_token) -> 'data' -> 'carried' $$;
create function t.flagged(p_token text, p_title text) returns text language sql security definer as $$ select coalesce(string_agg((x ->> 'name') || ' = ' || (x ->> 'carried'), '|'), '') from jsonb_path_query(t.ann(p_token, p_title), '$.schedule[*].rows[*] ? (exists (@.carried))') x $$;
grant execute on all functions in schema t to authenticated, anon, service_role;
select t.ok(t.carried(:'k1') = '[]', 'nothing is said before the result is published');
:as_admin
select pg_temp.pub(:'y0', :'rad', 2, 0, 'results', :'s0', :'a0', false), pg_temp.pub(:'y', :'rad', 3, 0, 'results', :'sy', :'a0', false);
select t.ok(t.carried(:'k1') = '[{"name": "فيزياء الاشعة", "term": 1, "stage": 2, "year": "2025-2026"}, {"name": "جرائم حزب البعث", "term": 2, "stage": 2, "year": "2025-2026"}]', 'what he carries from an earlier year; what he carries from this one is for the next');
select t.ok(t.carried(:'k2') = '[]', 'and nobody else');
reset role; update public.students set department_id = :'ans' where id = :'s0'; select t.ok(t.carried(:'k1') = '[]', 'from another department: not assumed'); update public.students set department_id = :'rad' where id = :'s0';
-- في الجدول: سطر مرحلتها الذي يذكرها باسمها، ومع مادة أخرى أو «(نظري + عملي)»؛ ولا يُخمَّن اسم قريب ولا مرحلة أخرى
reset role; select to_char((now() at time zone 'Asia/Baghdad')::date + 3, 'YYYY-MM-DD') as d3, to_char((now() at time zone 'Asia/Baghdad')::date + 4, 'YYYY-MM-DD') as d4, to_char((now() at time zone 'Asia/Baghdad')::date + 5, 'YYYY-MM-DD') as d5 \gset
:as_admin
insert into public.announcements (title, audience, kind, push, schedule) values ('جدول المحملين', 'students', 'exams', true, jsonb_build_array(
  jsonb_build_object('d', :'d3', 't', '09:00', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 2, 'name', 'فيزياء الأشعة (نظري + عملي)'), jsonb_build_object('dept', :'rad', 'stage', 1, 'name', 'جرائم حزب البعث'))),
  jsonb_build_object('d', :'d4', 't', '09:00', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 2, 'name', 'اللغة العربية + جرائم حزب البعث'), jsonb_build_object('dept', :'ans', 'stage', 3, 'name', 'باطنية'))),
  jsonb_build_object('d', :'d5', 't', '09:00', 'rows', jsonb_build_array(jsonb_build_object('dept', :'rad', 'stage', 3, 'name', 'علم الأمراض'), jsonb_build_object('dept', :'rad', 'stage', 2, 'name', 'فيزياء الأشعة المتقدمة'))))) returning id as pc \gset
select t.ok(t.flagged(:'k1', 'جدول المحملين') = 'فيزياء الأشعة (نظري + عملي) = ["فيزياء الاشعة"]|اللغة العربية + جرائم حزب البعث = ["جرائم حزب البعث"]' and t.flagged(:'k2', 'جدول المحملين') = '', 'the exams of the carried subjects, by name and stage');
set role service_role; select public.push_claim(10) -> 'items' as c \gset
select t.ok((select string_agg(e ->> 'name', '|') from jsonb_array_elements((:'c')::jsonb) x, jsonb_array_elements(x -> 'a' -> 'exams') e where x ->> 'endpoint' like '%/one') = 'فيزياء الأشعة (نظري + عملي) (محملة)|اللغة العربية + جرائم حزب البعث (محملة)|علم الأمراض', 'his next exam is the carried one, and the message says so');
select t.ok((select string_agg(e ->> 'name', '|') from jsonb_array_elements((:'c')::jsonb) x, jsonb_array_elements(x -> 'a' -> 'exams') e where x ->> 'endpoint' like '%/two') = 'باطنية', 'others as before');
-- لا امتحان في صفه، وله امتحان مادة محملة: يصله. والمؤجلة دراسته لا يصله جدول
reset role; delete from public.push_queue;
:as_admin
update public.announcements set revision = 2, schedule = jsonb_build_array(schedule -> 0) where id = :'pc';
reset role; select public.push_enqueue(); select t.ok((select count(*) = 1 from public.push_queue), 'a carried exam alone is enough'); delete from public.push_queue;
update public.students set status = 'postponed' where id = :'sy';
:as_admin
update public.announcements set revision = 3 where id = :'pc';
reset role; select public.push_enqueue(); select t.ok((select count(*) = 0 from public.push_queue) and t.carried(:'k1') = '[]', 'no exams for a postponed student'); update public.students set status = 'active' where id = :'sy';
-- حُجبت نتيجته السابقة، أو اجتازها ونُشر ذلك: لا تُذكر
:as_admin
select public.set_result_withheld(:'s0', true, 'x'); select t.ok(t.carried(:'k1') = '[]' and t.flagged(:'k1', 'جدول المحملين') = '', 'a withheld result is not revealed this way'); select public.set_result_withheld(:'s0', false);
select t.ok(jsonb_array_length(t.carried(:'k1')) = 2, 'back');
select pg_temp.pub(:'y0', :'rad', 2, 0, 'results', :'s0', jsonb_set(:'a0'::jsonb, '{status}', '"pass"')::text, false);
select t.ok(t.carried(:'k1') = '[]' and t.flagged(:'k1', 'جدول المحملين') = '', 'passed: gone');
reset role;
delete from public.push_queue; delete from public.push_devices; update public.push_config set opened = false where id = 1; update public.portal_settings set appeals_open = false where id = 1;
delete from public.portal_publications where (year_id, stage) in ((:'y', 3), (:'y0', 2)) and department_id = :'rad';
drop function t.queued(), t.pub_at(text, int, text), t.carried(text), t.flagged(text, text);

reset role;
drop function t.anns(text), t.titles(text), t.ann(text, text);
update public.settings set current_year_id = nullif(:'cur', '')::uuid;
delete from public.announcements;
delete from public.portal_accounts where login_id in (:'l1', :'l2', :'l3', :'l4');
delete from public.students where student_no like 'ANN-%';

-- ===== تخفيف سجل العمليات (الإصدار 20): تفاصيله بلا حقول فارغة، ولا تنقص منها معلومة =====
reset role;
select t.ok(exists (select 1 from public.audit_log where details is not null) and not exists (select 1 from public.audit_log where details is distinct from jsonb_strip_nulls(details)), 'no operation of all the above stores an empty field');
insert into public.subjects (year_id, department_id, stage, shift, term, name, units, coursework_max, cw_practical_max, practical_max) values (:'y', :'rad', 1, 'evening', 2, 'مادة السجل', 2, 40, 0, 0) returning id as lg \gset
select array_agg(x.id) as lst from (select id from public.students where year_id = :'y' and department_id = :'rad' and stage = 1 and shift = 'evening' and status = 'active' order by seq limit 3) x \gset
:as_admin
select public.save_grades(:'lg', (select jsonb_agg(jsonb_build_object('student_id', i, 'cw_theory', 20 + n)) from unnest(:'lst'::uuid[]) with ordinality u(i, n)));
select public.save_grades(:'lg', jsonb_build_array(jsonb_build_object('student_id', (:'lst'::uuid[])[1], 'cw_theory', null), jsonb_build_object('student_id', (:'lst'::uuid[])[2], 'final_theory', 0)));
select t.ok((select details = jsonb_build_object('subject_id', :'lg', 'student_id', (:'lst'::uuid[])[1], 'old', '{"cw_theory": 21}'::jsonb, 'new', '{}'::jsonb) from public.audit_log
             where action = 'grade.update' and entity_id = :'lg' and details ->> 'student_id' = (:'lst'::uuid[])[1]::text), 'a mark that was cleared: what it was, and that nothing is left');
select t.ok((select details -> 'old' = '{"cw_theory": 22}' and details -> 'new' = '{"cw_theory": 22, "final_theory": 0}' from public.audit_log
             where action = 'grade.update' and entity_id = :'lg' and details ->> 'student_id' = (:'lst'::uuid[])[2]::text), 'zero is a mark, not an empty field');
-- كل درجة تُعاد من السجل كما هي: آخر ما سُجّل لها يساوي المخزون (الاستعلام الذي يفحص به مدير النظام الدرجات)
select t.ok((with last as (
    select distinct on (details ->> 'subject_id', details ->> 'student_id') details ->> 'subject_id' as s, details ->> 'student_id' as t, details -> 'new' as n
    from public.audit_log where entity = 'grade' and details ? 'student_id' order by 1, 2, id desc)
  select count(*) = 3 and bool_and(n is not null and not exists (
      select 1 from unnest(array['cw_theory','cw_practical','final_practical','final_theory','special','r2_final_practical','r2_final_theory','r2_special']) k
      where nullif(to_jsonb(g) -> k, 'null') is distinct from nullif(n -> k, 'null')))
  from public.grades g left join last on s = g.subject_id::text and last.t = g.student_id::text where g.subject_id = :'lg'), 'every mark can be read back from the log');
-- عمليات سُجلت قبل التخفيف تبقى كما هي: لا يمسّها تشغيل المخطط
reset role;
delete from public.subjects where id = :'lg';

-- ===== حذف السنة (تسلسلي) =====
:as_dean
delete from public.academic_years where id = :'y';
select t.ok((select count(*) from public.grades) = 0, 'year delete cascades');

reset role;
\o
select 'ALL TESTS PASSED' as result;

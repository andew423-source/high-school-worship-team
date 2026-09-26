// Isolated PostgreSQL regression checks; never connects to Supabase.
// PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node scripts/test-student-activity-db.mjs
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`create role authenticated; create role anon; create role service_role;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''test.uid'',true),'''')::uuid';
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid,bucket_id text);`);
  for (const file of readdirSync("supabase/migrations").filter(file => file.endsWith(".sql")).sort()) {
    // PGlite includes gen_random_uuid but not the optional pgcrypto extension.
    await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8").replace("create extension if not exists pgcrypto;", ""));
  }
  console.log("PASS: all migrations apply in isolated PostgreSQL");
  const uid = "00000000-0000-4000-8000-000000000001";
  await db.exec(`insert into auth.users(id,email) values ('${uid}','admin@example.test');
    update public.profiles set role='ADMIN',status='ACTIVE' where id='${uid}';
    select set_config('test.uid','${uid}',false);`);
  const one = async (sql, args = []) => (await db.query(sql,args)).rows[0];
  const term = await one("insert into terms(name,start_date,end_date) values('Test','2026-09-01','2026-12-31') returning id");
  const meeting = await one("insert into meetings(term_id,sequence,meeting_date,is_cancelled) values($1,1,'2026-09-26',true) returning id", [term.id]);
  const plan = await one("select id from stage_plans where meeting_id=$1",[meeting.id]);
  const student = await one("insert into students(name,internal_code) values('Synthetic student','test-1') returning id");
  const roster = await one("insert into term_students(term_id,student_id,grade,gender,service_department,team,is_student_leader) values($1,$2,1,'FEMALE','FIRST','SINGER',true) returning id,updated_at::text as revision",[term.id,student.id]);
  const staff = await one("insert into staff(name) values('Synthetic leader') returning id");
  const service1 = "00000000-0000-4000-8000-000000000101", service2 = "00000000-0000-4000-8000-000000000102";
  const services = [{id:service1,department:"FIRST",singerTarget:1,choirTarget:0},{id:service2,department:"SECOND",singerTarget:0,choirTarget:0}];
  const assignments = [{serviceId:service1,personType:"STUDENT",personId:roster.id,role:"SINGER",side:"LEFT",positionOrder:0,reason:"test",isManual:false}];
    // Stable service identifiers are scoped to snapshots; new IDs for every call.
  async function save(config, leaderType="STAFF", leaderId=staff.id, includeAssignment=true) {
    const rows = services.map(service => ({...service,id:crypto.randomUUID()}));
    return one("select * from save_stage_snapshot($1,'AUTO_DRAFT',$2,$3,$4::jsonb,$5::jsonb,'[]','[]',$6::jsonb,'[]',null,null)", [plan.id,leaderType,leaderId,JSON.stringify(config),JSON.stringify(rows),JSON.stringify(includeAssignment ? assignments.map(item=>({...item,serviceId:rows[0].id})) : [])]);
  }
  await assert.rejects(()=>save({}), /ineligible_student_assignment/);
  const draft = await save({includeStudentsWhenCancelled:true});
  const confirmed = await one("select * from confirm_stage_version($1,$2,'[]')",[draft.id,draft.revision]);
  const leaderDraft = await save({includeStudentsWhenCancelled:true},"STUDENT",roster.id,false);
  await one("select * from confirm_stage_version($1,$2,'[]')",[leaderDraft.id,leaderDraft.revision]);
  assert.equal((await one("select count(*)::int as n from attendance")).n,0);
  console.log("PASS: cancelled opt-in supports student/leader; default rejects; no attendance fabricated");
  const staleDraft = await save({includeStudentsWhenCancelled:true});
  await one("select * from set_term_student_active($1,false,$2)",[roster.id,roster.revision]);
  await assert.rejects(()=>save({includeStudentsWhenCancelled:true}), /ineligible_student_assignment/);
  await assert.rejects(()=>one("select * from confirm_stage_version($1,$2,'[]')",[staleDraft.id,staleDraft.revision]), /ineligible_student_assignment/);
  assert.equal((await one("select count(*)::int as n from stage_versions where id=$1",[confirmed.id])).n,1);
  await assert.rejects(()=>one("insert into attendance(meeting_id,term_student_id,status,updated_by) values($1,$2,'PRESENT',$3)",[meeting.id,roster.id,uid]), /inactive_student_attendance_read_only/);
  await assert.rejects(()=>one("select * from set_term_student_active($1,true,$2)",[roster.id,roster.revision]), /revision_conflict/);
  const latest = await one("select updated_at::text as revision from term_students where id=$1",[roster.id]);
  await one("select * from set_term_student_active($1,true,$2)",[roster.id,latest.revision]);
  await save({includeStudentsWhenCancelled:true});
  await db.exec("update meetings set is_cancelled=false");
  await assert.rejects(()=>save({includeStudentsWhenCancelled:true}), /ineligible_student_assignment/);
  await one("insert into attendance(meeting_id,term_student_id,status,updated_by) values($1,$2,'PRESENT',$3)",[meeting.id,roster.id,uid]);
  await save({});
  const activeRevision = await one("select updated_at::text as revision from term_students where id=$1",[roster.id]);
  await one("select * from set_term_student_active($1,false,$2)",[roster.id,activeRevision.revision]);
  assert.equal((await one("select count(*)::int as n from attendance")).n,1);
  await assert.rejects(()=>one("delete from attendance where term_student_id=$1",[roster.id]), /inactive_student_attendance_read_only/);
  const unrelated = await one("insert into students(name) values('Unreferenced student') returning id");
  const unrelatedRoster = await one("insert into term_students(term_id,student_id,grade,gender,service_department,team,active) values($1,$2,1,'FEMALE','FIRST','SINGER',true) returning id",[term.id,unrelated.id]);
  const otherMeeting = await one("insert into meetings(term_id,sequence,meeting_date) values($1,2,'2026-10-03') returning id",[term.id]);
  await db.exec("set role authenticated");
  await assert.rejects(()=>one("update attendance set term_student_id=$1 where term_student_id=$2 returning id",[unrelatedRoster.id,roster.id]), /attendance_identity_immutable/);
  await assert.rejects(()=>one("update attendance set meeting_id=$1 where term_student_id=$2 returning id",[otherMeeting.id,roster.id]), /attendance_identity_immutable/);
  await assert.rejects(()=>one("update attendance set status='ABSENT' where term_student_id=$1 returning id",[roster.id]), /inactive_student_attendance_read_only/);
  await db.exec("reset role");
  console.log("PASS: authenticated attendance writes cannot transfer inactive records or alter their status");
  const inactiveRevision = await one("select updated_at::text as revision from term_students where id=$1",[roster.id]);
  await one("select * from set_term_student_active($1,true,$2)",[roster.id,inactiveRevision.revision]);
  await db.exec("update meetings set is_cancelled=true; update term_students set team='SESSION'");
  await assert.rejects(()=>save({includeStudentsWhenCancelled:true}), /ineligible_student_assignment/);
  console.log("PASS: normal weeks still require attendance; inactive attendance history is immutable; session excluded");
  console.log("PASS: deactivation blocks drafts, confirmation and attendance; history/revision/reactivation preserved");
  await db.exec(`update profiles set role='GROUP_STAFF',staff_id='${staff.id}' where id='${uid}'`);
  await assert.rejects(()=>one("select * from set_term_student_active($1,false,$2)",[roster.id,latest.revision]), /forbidden/);
  console.log("PASS: staff cannot change student activity");
  await db.exec("update terms set status='ACTIVE'; update term_students set active=false; set role authenticated");
  assert.equal((await one("select count(*)::int as n from students")).n,0);
  const names = (await db.query("select * from get_stage_student_names($1)",[plan.id])).rows;
  assert.deepEqual(names, [{ term_student_id: roster.id, name: "Synthetic student" }]);
  const emptyPlan = await one("select id from stage_plans where meeting_id=$1",[otherMeeting.id]);
  assert.equal((await db.query("select * from get_stage_student_names($1)",[emptyPlan.id])).rows.length,0);
  await assert.rejects(()=>one("select * from set_term_student_active($1,true,$2)",[roster.id,latest.revision]), /forbidden/);
  await db.exec("reset role");
  const foreignTerm = await one("insert into terms(name,start_date,end_date) values('Private term','2027-01-01','2027-06-30') returning id");
  const foreignMeeting = await one("insert into meetings(term_id,sequence,meeting_date) values($1,1,'2027-01-02') returning id",[foreignTerm.id]);
  const foreignPlan = await one("select id from stage_plans where meeting_id=$1",[foreignMeeting.id]);
  await db.exec("set role authenticated");
  await assert.rejects(()=>one("select * from get_stage_student_names($1)",[foreignPlan.id]), /forbidden/);
  await db.exec("reset role; update profiles set status='PENDING'; set role authenticated");
  await assert.rejects(()=>one("select * from get_stage_student_names($1)",[plan.id]), /forbidden/);
  console.log("PASS: staff can resolve historical names only for referenced people in accessible plans; pending and inaccessible plans denied");
} finally { await db.close(); }

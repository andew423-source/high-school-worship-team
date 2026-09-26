-- History is never deleted or automatically rewritten by an activity change.
begin;

create or replace function public.set_term_student_active(p_id uuid, p_active boolean, p_expected_revision timestamptz)
returns public.term_students language plpgsql security definer set search_path = '' as $$
declare target public.term_students%rowtype;
begin
  if not public.is_active_admin() then raise exception 'forbidden'; end if;
  select * into target from public.term_students where id = p_id for update;
  if not found then raise exception 'student_not_found'; end if;
  if p_expected_revision is null or target.updated_at <> p_expected_revision then raise exception 'revision_conflict'; end if;
  if p_active is null then raise exception 'invalid_active'; end if;
  insert into public.audit_events(actor_user_id, action, entity_type, entity_id, before_json, after_json)
  values(auth.uid(), 'STUDENT_ACTIVITY_CHANGED', 'term_student', p_id,
    jsonb_build_object('active', target.active), jsonb_build_object('active', p_active));
  update public.term_students set active = p_active where id = p_id returning * into target;
  return target;
end;
$$;
revoke all on function public.set_term_student_active(uuid, boolean, timestamptz) from public;
grant execute on function public.set_term_student_active(uuid, boolean, timestamptz) to authenticated;

-- Also protect direct attendance writes and serialize with status changes.
create or replace function public.guard_active_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_term_student_id uuid; current_active boolean;
begin
  v_term_student_id := case when TG_OP = 'DELETE' then OLD.term_student_id else NEW.term_student_id end;
  select active into current_active from public.term_students where id = v_term_student_id for share;
  if current_active is distinct from true then raise exception 'inactive_student_attendance_read_only'; end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;
create trigger attendance_active_guard before insert or update or delete on public.attendance
for each row execute function public.guard_active_attendance();

-- Confirmation must recheck live eligibility, not just copy an old snapshot.
create or replace function public.guard_stage_confirmation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare plan public.stage_plans%rowtype; cancelled boolean; late_allowed boolean; include_students boolean;
begin
  if NEW.kind <> 'CONFIRMED' then return NEW; end if;
  select * into plan from public.stage_plans where id = NEW.plan_id;
  select m.is_cancelled, t.late_counts_as_present into cancelled, late_allowed
    from public.meetings m join public.terms t on t.id = m.term_id where m.id = plan.meeting_id;
  include_students := coalesce((NEW.config_snapshot->>'includeStudentsWhenCancelled')::boolean, false)
    and not coalesce((NEW.config_snapshot->>'staffOnly')::boolean, false);
  perform 1 from public.term_students ts where ts.term_id = plan.term_id order by ts.id for share;
  if exists (
    select 1 from (
      select a.term_student_id as id from public.stage_assignments a
        join public.stage_services s on s.id = a.service_id
        where s.version_id = NEW.source_version_id and a.person_type = 'STUDENT'
      union select NEW.leader_term_student_id where NEW.leader_type = 'STUDENT'
    ) people left join public.term_students ts on ts.id = people.id
    where ts.id is null or ts.term_id <> plan.term_id or not ts.active or ts.team <> 'SINGER'
      or coalesce((NEW.config_snapshot->>'staffOnly')::boolean, false)
      or (cancelled and not include_students)
      or (not cancelled and not exists(select 1 from public.attendance a where a.meeting_id = plan.meeting_id and a.term_student_id = ts.id and (a.status = 'PRESENT' or (late_allowed and a.status = 'LATE'))))
  ) then raise exception 'ineligible_student_assignment'; end if;
  if NEW.leader_type = 'STUDENT' and not exists(select 1 from public.term_students where id = NEW.leader_term_student_id and is_student_leader)
    then raise exception 'invalid_student_leader'; end if;
  return NEW;
end;
$$;
create trigger stage_confirmation_eligibility before insert on public.stage_versions
for each row execute function public.guard_stage_confirmation();

-- Preserve the established snapshot validation/atomic copying and prior fixes.
do $$
declare definition text; original text;
begin
  select pg_get_functiondef('public.save_stage_snapshot(uuid,public.stage_version_kind,public.stage_person_type,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,uuid,integer)'::regprocedure) into definition;
  original := definition;
  definition := replace(definition,
    'join public.meetings m on m.id = target_plan.meeting_id and not m.is_cancelled',
    'join public.meetings m on m.id = target_plan.meeting_id');
  definition := replace(definition,
    'join public.attendance a on a.meeting_id = m.id and a.term_student_id = ts.id',
    'left join public.attendance a on a.meeting_id = m.id and a.term_student_id = ts.id');
  definition := replace(definition,
    'and (a.status = ''PRESENT'' or (t.late_counts_as_present and a.status = ''LATE''))',
    'and ((m.is_cancelled and coalesce((p_config->>''includeStudentsWhenCancelled'')::boolean,false) and ts.team = ''SINGER'') or (not m.is_cancelled and (a.status = ''PRESENT'' or (t.late_counts_as_present and a.status = ''LATE''))))');
  definition := replace(definition,
    '  if p_source_version_id is not null then',
    '  perform 1 from public.term_students ts where ts.term_id = target_plan.term_id order by ts.id for share;
  if coalesce((p_config->>''staffOnly'')::boolean,false) and coalesce((p_config->>''includeStudentsWhenCancelled'')::boolean,false) then raise exception ''invalid_stage_mode''; end if;
  if p_source_version_id is not null then
    if exists(select 1 from public.stage_versions v where v.id = p_source_version_id and (
      coalesce((v.config_snapshot->>''staffOnly'')::boolean,false) <> coalesce((p_config->>''staffOnly'')::boolean,false) or
      coalesce((v.config_snapshot->>''includeStudentsWhenCancelled'')::boolean,false) <> coalesce((p_config->>''includeStudentsWhenCancelled'')::boolean,false)
    )) then raise exception ''regeneration_required''; end if;');
  if definition = original or position('invalid_stage_mode' in definition) = 0 then raise exception 'snapshot_patch_failed'; end if;
  execute definition;
end;
$$;
notify pgrst, 'reload schema';
commit;

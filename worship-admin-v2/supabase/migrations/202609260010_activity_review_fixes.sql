begin;

-- Historical stage names are needed even when students RLS hides inactive rows.
-- Return names only, scoped to a plan the caller can already read and people
-- referenced by that plan's snapshots. Do not broaden students-table access.
create or replace function public.get_stage_student_names(p_plan_id uuid)
returns table(term_student_id uuid, name text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_use_stage_plan(p_plan_id) then raise exception 'forbidden'; end if;
  return query
  select ts.id, s.name
  from public.term_students ts
  join public.students s on s.id = ts.student_id
  join public.stage_plans p on p.term_id = ts.term_id and p.id = p_plan_id
  where exists (
    select 1 from public.stage_versions v where v.plan_id = p.id and (
      v.leader_term_student_id = ts.id
      or exists(select 1 from public.stage_candidates c where c.version_id = v.id and c.term_student_id = ts.id)
      or exists(select 1 from public.stage_overrides o where o.version_id = v.id and o.term_student_id = ts.id)
      or exists(select 1 from public.stage_services svc join public.stage_assignments a on a.service_id = svc.id
        where svc.version_id = v.id and a.term_student_id = ts.id)
    )
  );
end;
$$;
revoke all on function public.get_stage_student_names(uuid) from public;
grant execute on function public.get_stage_student_names(uuid) to authenticated;

create or replace function public.guard_active_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_term_student_id uuid; current_active boolean;
begin
  if TG_OP = 'UPDATE' then
    if NEW.term_student_id is distinct from OLD.term_student_id
      or NEW.meeting_id is distinct from OLD.meeting_id then
      raise exception 'attendance_identity_immutable';
    end if;
  end if;
  -- UPDATE/DELETE must validate the existing owner of the record.
  v_term_student_id := case when TG_OP = 'INSERT' then NEW.term_student_id else OLD.term_student_id end;
  select ts.active into current_active from public.term_students ts where ts.id = v_term_student_id for share;
  if current_active is distinct from true then raise exception 'inactive_student_attendance_read_only'; end if;
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;

notify pgrst, 'reload schema';
commit;

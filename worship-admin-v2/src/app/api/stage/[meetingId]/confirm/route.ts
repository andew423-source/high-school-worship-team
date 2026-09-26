import { eligibleStageStudentIds } from "@/domain/stage-eligibility";
import { z } from "zod";
import { apiError, dataResponse, getOperationalApiContext } from "@/lib/api";

const schema = z.object({ versionId: z.uuid(), expectedRevision: z.number().int().positive(), force: z.boolean().default(false) });
export async function POST(request: Request, { params }: { params: Promise<{ meetingId: string }> }) {
  const context = await getOperationalApiContext(); if (context.error) return context.error;
  const { meetingId } = await params; const parsed = schema.safeParse(await request.json().catch(() => null)); if (!parsed.success) return apiError("확정 요청을 확인해주세요.");
  const { data: plan } = await context.supabase.from("stage_plans").select("id,term_id").eq("meeting_id", meetingId).maybeSingle();
  const { data: source } = plan ? await context.supabase.from("stage_versions").select("id,plan_id,warnings,config_snapshot,leader_type,leader_term_student_id").eq("id", parsed.data.versionId).eq("plan_id", plan.id).maybeSingle() : { data: null };
  if (!source) return apiError("등단표를 찾을 수 없습니다.", 404);
  const [{ data: students }, { data: attendance }, { data: meeting }, { data: term }, { data: services }] = await Promise.all([
    context.supabase.from("term_students").select("id,active,team,is_student_leader").eq("term_id", plan!.term_id),
    context.supabase.rpc("get_stage_attendance", { p_plan_id: plan!.id }),
    context.supabase.from("meetings").select("is_cancelled").eq("id", meetingId).single(),
    context.supabase.from("terms").select("late_counts_as_present").eq("id", plan!.term_id).single(),
    context.supabase.from("stage_services").select("id").eq("version_id", source.id),
  ]);
  if (!students || !attendance || !meeting || !term || !services) return apiError("현재 등단 자격을 확인하지 못했습니다. 다시 시도해주세요.", 503);
  const eligible = eligibleStageStudentIds({ students, attendance, cancelled: meeting.is_cancelled, lateCountsAsPresent: term.late_counts_as_present, staffOnly: source.config_snapshot?.staffOnly === true, includeStudentsWhenCancelled: source.config_snapshot?.includeStudentsWhenCancelled === true });
  const { data: assignments, error: assignmentError } = await context.supabase.from("stage_assignments").select("term_student_id").in("service_id", services.map(item => item.id)).eq("person_type", "STUDENT");
  if (assignmentError) return apiError("배정 정보를 확인하지 못했습니다.", 503);
  if ((assignments ?? []).some(item => !eligible.has(item.term_student_id)) || (source.leader_type === "STUDENT" && (!eligible.has(source.leader_term_student_id) || !students.some(item => item.id === source.leader_term_student_id && item.is_student_leader)))) return apiError("학생 상태 또는 출결이 변경되었습니다. 해당 학생을 제외하고 다시 저장 및 확정해주세요.", 409, "ineligible_student");
  const warnings = Array.isArray(source.warnings) ? source.warnings as string[] : [];
  if (warnings.length && !parsed.data.force) return Response.json({ error: { code: "confirmation_required", message: "경고가 있는 등단표입니다." }, warnings, revision: parsed.data.expectedRevision }, { status: 409 });
  const { data, error } = await context.supabase.rpc("confirm_stage_version", { p_version_id: source.id, p_expected_revision: parsed.data.expectedRevision, p_ignored_warnings: parsed.data.force ? warnings : [] });
  if (error?.message.includes("ineligible_student") || error?.message.includes("invalid_student_leader")) return apiError("학생 상태 또는 출결이 변경되었습니다. 비활성·미출석 학생을 제외하고 다시 저장 및 확정해주세요.", 409, "ineligible_student");
  if (error) return apiError(error.message.includes("revision_conflict") ? "다른 스탭이 먼저 변경했습니다. 최신 버전을 확인해주세요." : "등단표를 확정하지 못했습니다.", error.message.includes("revision_conflict") ? 409 : 500, error.code);
  return dataResponse(data, { warnings, revision: data.revision, status: 201 });
}

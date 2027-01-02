import { rosterGrade } from "@/domain/grade";
import { apiError, dataResponse, getOperationalApiContext } from "@/lib/api";
import { attendanceGroupSelection } from "@/domain/attendance-groups";

export async function GET(request: Request, { params }: { params: Promise<{ termId: string }> }) {
  const context = await getOperationalApiContext(); if (context.error) return context.error;
  const { termId } = await params;
  const showInactive = context.profile.role === "ADMIN" && new URL(request.url).searchParams.get("inactive") === "true";
  const requestedGroupId = new URL(request.url).searchParams.get("groupId");
  const { data: version, error: versionError } = await context.supabase.from("grouping_versions").select("id,version_no").eq("term_id", termId).eq("kind", "CONFIRMED").order("version_no", { ascending: false }).limit(1).maybeSingle();
  if (versionError) return apiError("확정본 조회에 실패했습니다. 잠시 후 다시 시도해주세요.", 500);
  if (!version) return dataResponse({ groups: [], meetings: [], students: [], attendance: [] }, { warnings: ["확정된 조 편성이 없습니다."] });
  const [{ data: allGroups }, { data: staffLinks }] = await Promise.all([
    context.supabase.from("groups").select("id,name,sort_order").eq("version_id", version.id).order("sort_order"),
    context.supabase.from("group_staff_members").select("group_id,staff_id,staff(name)").eq("version_id", version.id),
  ]);
  if (!allGroups || !staffLinks) return apiError("확정본의 조와 담당 스탭을 불러오지 못했습니다.", 500);
  const selection = attendanceGroupSelection(allGroups ?? [], staffLinks ?? [], context.profile.role === "GROUP_STAFF" ? context.profile.staff_id : null, requestedGroupId);
  const groups = selection.groups.map((group) => ({ ...group, staffNames: (staffLinks ?? []).filter((link) => link.group_id === group.id).map((link) => { const staff = Array.isArray(link.staff) ? link.staff[0] : link.staff; return staff?.name; }).filter(Boolean) }));
  const groupId = selection.selectedGroupId;
  if (!groupId) return dataResponse({ groups, meetings: [], students: [], attendance: [] }, { warnings: ["확정된 조 편성에 표시할 조가 없습니다."] });
  const { data: memberRows } = await context.supabase.from("group_student_members").select("term_student_id").eq("version_id", version.id).eq("group_id", groupId);
  const { data: inactiveRoster } = showInactive ? await context.supabase.from("term_students").select("id").eq("term_id", termId).eq("active", false) : { data: [] };
  if (!memberRows || !inactiveRoster) return apiError("조 배정 명단 조회에 실패했습니다.", 500);
  const studentIds = showInactive ? (inactiveRoster ?? []).map(item => item.id) : (memberRows ?? []).map((item) => item.term_student_id);
  const [{ data: meetings }, { data: roster }, { data: attendance }] = await Promise.all([
    context.supabase.from("meetings").select("id,sequence,meeting_date,title,is_cancelled").eq("term_id", termId).order("meeting_date"),
    studentIds.length ? context.supabase.from("term_students").select("id,grade,note,active,students(name)").in("id", studentIds).eq("active", !showInactive) : Promise.resolve({ data: [] }),
    studentIds.length ? context.supabase.from("attendance").select("id,meeting_id,term_student_id,status,updated_at").in("term_student_id", studentIds) : Promise.resolve({ data: [] }),
  ]);
  if (!meetings || !roster || !attendance) return apiError("출결 자료 조회에 실패했습니다.", 500);
  const students = (roster ?? []).flatMap((item) => { const student = Array.isArray(item.students) ? item.students[0] : item.students; return student ? [{ id: item.id, name: student.name, grade: rosterGrade(item) }] : []; }).sort((a, b) => a.grade - b.grade || a.name.localeCompare(b.name, "ko"));
  return dataResponse({ canViewInactive: context.profile.role === "ADMIN", readOnly: showInactive, groups, selectedGroupId: groupId, meetings: meetings ?? [], students, attendance: attendance ?? [] }, { revision: version.version_no });
}

import { z } from "zod";
import { apiError, dataResponse, getAdminApiContext } from "@/lib/api";

const schema = z.object({ active: z.boolean(), expectedRevision: z.string().datetime({ offset: true }) });
export async function PATCH(request: Request, { params }: { params: Promise<{ termStudentId: string }> }) {
  const context = await getAdminApiContext(); if (context.error) return context.error;
  const { termStudentId } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(termStudentId).success || !parsed.success) return apiError("학생 상태와 수정 시각을 확인해주세요.");
  const { data, error } = await context.supabase.rpc("set_term_student_active", { p_id: termStudentId, p_active: parsed.data.active, p_expected_revision: parsed.data.expectedRevision });
  if (error) return apiError(error.message.includes("revision_conflict") ? "다른 관리자가 먼저 변경했습니다. 새로고침 후 다시 시도해주세요." : "학생 상태를 변경하지 못했습니다. DB 마이그레이션 적용 여부를 확인해주세요.", 409, error.code);
  return dataResponse(data, { revision: data.updated_at });
}

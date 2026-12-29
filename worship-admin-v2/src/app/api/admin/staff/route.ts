import { z } from "zod";
import { staffImportSchema } from "@/domain/imports";
import { apiError, dataResponse, getAdminApiContext } from "@/lib/api";

const schema = z.object({ staff: staffImportSchema });

export async function POST(request: Request) {
  const context = await getAdminApiContext();
  if (context.error) return context.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(parsed.error.issues[0]?.message ?? "스탭 정보를 확인해주세요.");

  const { data, error } = await context.supabase.rpc("import_staff", { p_rows: [parsed.data.staff] });
  if (error) return apiError(error.code === "23505" ? "같은 이메일의 스탭이 이미 있습니다." : "스탭을 등록하지 못했습니다.", 400, error.code);
  return dataResponse({ importedCount: data }, { status: 201 });
}

const statusSchema = z.object({ id: z.uuid(), active: z.boolean() });

export async function PATCH(request: Request) {
  const context = await getAdminApiContext();
  if (context.error) return context.error;
  const parsed = statusSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("스탭과 상태를 확인해주세요.");
  const { id, active } = parsed.data;
  const { data, error } = await context.supabase.from("staff")
    .update({ active }).eq("id", id).eq("active", !active).select("id, active").maybeSingle();
  if (error) return apiError("스탭 상태를 변경하지 못했습니다.", 400, error.code);
  if (!data) return apiError("명단이 변경되었습니다. 새로고침해주세요.", 409);
  return dataResponse(data);
}

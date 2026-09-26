import { spawnSync } from "node:child_process";
import { writeFileSync, renameSync } from "node:fs";

if (!process.env.SUPABASE_PROJECT_ID) throw new Error("SUPABASE_PROJECT_ID가 필요합니다. 기존 타입 파일은 변경하지 않았습니다.");
const result = spawnSync("supabase", ["gen", "types", "typescript", "--project-id", process.env.SUPABASE_PROJECT_ID, "--schema", "public"], { encoding: "utf8" });
if (result.error || result.status !== 0 || !result.stdout.includes("export type Database")) {
  console.error(result.error?.message ?? result.stderr ?? "타입 생성 실패");
  process.exit(1);
}
writeFileSync("src/types/database.ts.tmp", result.stdout);
renameSync("src/types/database.ts.tmp", "src/types/database.ts");

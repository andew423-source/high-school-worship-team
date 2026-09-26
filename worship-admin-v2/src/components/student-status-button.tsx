"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function StudentStatusButton({ id, active, revision, onChanged }: { id: string; active: boolean; revision: string; onChanged?: (studentId: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function change() {
    if (!window.confirm(active ? "이번 학기에서 비활성화할까요? 과거 기록은 보존되고 출결 입력·새 등단 후보에서 제외됩니다. 기존 등단표는 직접 수정하고 다시 확정해주세요." : "이번 학기 학생을 다시 활성화할까요? 기존 등단표는 자동 변경되지 않습니다.")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/admin/students/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: !active, expectedRevision: revision }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "상태 변경 실패");
      if (onChanged) onChanged(id);
      else router.refresh();
    } catch (error) { setError(error instanceof Error ? error.message : "상태 변경 실패"); }
    finally { setBusy(false); }
  }
  return <><button type="button" className="button button-small button-secondary" disabled={busy} onClick={change}>{busy ? "저장 중" : active ? "비활성화" : "다시 활성화"}</button>{error ? <small role="alert">{error}</small> : null}</>;
}

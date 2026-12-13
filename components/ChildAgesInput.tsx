"use client";

import { CloseIcon } from "@/components/icons";
import { MAX_CHILDREN } from "@/lib/profile";
import { secondaryBtn, select } from "@/lib/ui";

import { childAgeLabel, childAgeOptions, type ChildDraft } from "@/lib/childAges";
// 값 변환은 모바일 앱과 공유 (lib/childAges) — 기존 import 경로 그대로 쓰도록 다시 내보낸다
export { fromMonths, toMonths, type ChildDraft } from "@/lib/childAges";

/** 아이 연령만 받는다 (이름·생년월일·사진은 받지 않는다). 여러 명 가능 */
export default function ChildAgesInput({ value, onChange }: { value: ChildDraft[]; onChange: (v: ChildDraft[]) => void }) {
  const set = (i: number, patch: Partial<ChildDraft>) =>
    onChange(value.map((c, j) => (j === i ? { ...c, ...patch, ...(patch.unit ? { value: 0 } : {}) } : c)));

  return (
    <div className="space-y-2">
      {value.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-12 shrink-0 text-sm text-stone-600">{i + 1}번째</span>
          <select aria-label="단위" className={select} value={c.unit} onChange={(e) => set(i, { unit: e.target.value as ChildDraft["unit"] })}>
            <option value="months">개월</option>
            <option value="years">만 나이</option>
          </select>
          <select aria-label="연령" className={`${select} flex-1`} value={c.value} onChange={(e) => set(i, { value: Number(e.target.value) })}>
            {childAgeOptions(c.unit).map((n) => (
              <option key={n} value={n}>
                {childAgeLabel(c.unit, n)}
              </option>
            ))}
          </select>
          {value.length > 1 && (
            <button type="button" aria-label="삭제" className="rounded-full p-2 text-stone-400 hover:bg-stone-100" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      {value.length < MAX_CHILDREN && (
        <button type="button" className={`${secondaryBtn} w-full`} onClick={() => onChange([...value, { unit: "years", value: 0 }])}>
          + 아이 추가
        </button>
      )}
    </div>
  );
}

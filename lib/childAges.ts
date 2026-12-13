// 아이 연령 입력 값 (개월/만 나이) ↔ 개월 수. 웹(ChildAgesInput)·모바일 앱 공용. 순수 값.
import { MAX_CHILD_MONTHS } from "./profile";

export interface ChildDraft {
  unit: "months" | "years";
  value: number;
}

export const toMonths = (c: ChildDraft) => (c.unit === "months" ? c.value : c.value * 12);
export const fromMonths = (m: number): ChildDraft => (m < 24 ? { unit: "months", value: m } : { unit: "years", value: Math.floor(m / 12) });

/** 단위별 고를 수 있는 값: 개월 0~23, 만 나이 0~8 */
export const childAgeOptions = (unit: ChildDraft["unit"]) =>
  unit === "months" ? Array.from({ length: 24 }, (_, m) => m) : Array.from({ length: Math.floor(MAX_CHILD_MONTHS / 12) + 1 }, (_, y) => y);
export const childAgeLabel = (unit: ChildDraft["unit"], n: number) => (unit === "months" ? `${n}개월` : `만 ${n}세`);

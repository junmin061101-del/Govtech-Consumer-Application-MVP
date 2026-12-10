// 화면 공통 스타일 조각과 API 호출. 모든 화면이 이 조각을 같이 써서 카드·칩·버튼 모양을 맞춘다.
import { authFetch } from "./firebase";

// 색은 CareOS 팔레트 그대로: emerald 는 메인 CTA·진행률·핵심 숫자·완료 배지에만, 선택된 칩·카테고리는 stone-900(잉크) + 흰 글씨.

/** 화면 바탕(Surface) 위에 띄우는 카드: 테두리 없이 흰 바탕 + 아주 옅은 그림자 */
export const card = "rounded-[20px] bg-white shadow-card";
/** 카드 안에 한 단계 낮춘 상자 (답변·서류·트랙 등) */
export const inset = "rounded-[14px] bg-stone-100";
/** 카드 하나 안에 줄로 나눈 목록 (교환가자 card-list) */
export const cardList = "overflow-hidden rounded-[20px] bg-white px-4 shadow-card";
/** 섹션 머리말: 13px 굵은 회색 + 오른쪽 보조 정보 */
export const sectLabel = "flex items-baseline justify-between px-1 pb-2.5 pt-5 text-[13px] font-bold text-stone-500";

/** 필터·카테고리 칩. 선택 = 잉크(stone-900), 작은 변형은 sm */
export const chip = (on: boolean, size: "md" | "sm" = "md") =>
  `inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full font-semibold transition active:scale-[0.97] ${
    size === "sm" ? "h-8 px-3 text-[13px]" : "h-[38px] px-4 text-[14px]"
  } ${on ? "border border-stone-900 bg-stone-900 text-white" : "border border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:text-stone-900"}`;

/** 메인 CTA (화면당 하나) */
export const primaryBtn =
  "flex h-[54px] w-full items-center justify-center whitespace-nowrap rounded-[16px] bg-emerald-600 px-5 text-[16px] font-bold text-white transition hover:bg-emerald-700 active:scale-[0.985] disabled:opacity-40 disabled:active:scale-100";
/** 보조 버튼 */
export const secondaryBtn =
  "inline-flex h-[46px] items-center justify-center whitespace-nowrap rounded-[14px] bg-stone-100 px-4 text-[15px] font-semibold text-stone-900 transition hover:bg-stone-200 active:scale-[0.985] disabled:opacity-40";
/** 입력칸 */
export const input =
  "h-[50px] w-full rounded-[14px] border border-stone-200 bg-white px-4 text-[15px] outline-none transition placeholder:text-stone-400 focus:border-emerald-600 focus:ring-3 focus:ring-emerald-50";
export const select =
  "h-[46px] rounded-[14px] border border-stone-200 bg-white px-3 text-[15px] outline-none transition focus:border-emerald-600 focus:ring-3 focus:ring-emerald-50";
/** 배지 (완료·검증 = emerald, 그 밖 = stone) */
export const badge = (tone: "ok" | "warn" | "plain" = "plain") =>
  `inline-flex h-[22px] items-center whitespace-nowrap rounded-[6px] px-2 text-[11px] font-bold ${
    tone === "ok" ? "bg-emerald-50 text-emerald-700" : tone === "warn" ? "bg-amber-50 text-amber-700" : "bg-stone-100 text-stone-600"
  }`;

/** 06:00 ~ 24:00, 30분 단위 */
export const TIMES = Array.from({ length: 37 }, (_, i) => {
  const min = 6 * 60 + i * 30;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
});

/** /api 호출. 로그인했으면 ID 토큰·App Check 토큰을 붙인다 */
export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await authFetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? "잠시 후 다시 시도해 주세요"), { status: r.status, code: typeof j.code === "string" ? j.code : undefined });
  return j as T;
}

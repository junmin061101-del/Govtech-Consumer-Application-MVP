// 앱 버전 안내 (서버 /api/config 의 app 값 · 모바일 앱 공용, 순수 값).
// min 보다 낮으면 '업데이트가 필요해요'(필수), latest 보다 낮으면 '새 버전이 있어요'(선택). 값이 없으면 안내하지 않는다.

export interface AppVersionConfig {
  min: string | null;
  latest: string | null;
}

/** "1.2.10" 비교: a<b 음수, 같으면 0, a>b 양수 (숫자 아닌 조각은 0) */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export const isVersion = (v: unknown): v is string => typeof v === "string" && /^\d+(\.\d+){0,3}$/.test(v);

export function updateNotice(current: string, cfg: AppVersionConfig | null | undefined): "required" | "available" | null {
  if (!cfg || !isVersion(current)) return null;
  if (isVersion(cfg.min) && compareVersions(current, cfg.min) < 0) return "required";
  if (isVersion(cfg.latest) && compareVersions(current, cfg.latest) < 0) return "available";
  return null;
}

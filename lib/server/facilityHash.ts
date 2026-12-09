// 시설 문서 해시 (수집일·geohash 처럼 매번 같거나 파생되는 값 제외) → 바뀐 시설만 쓴다
import { createHash } from "node:crypto";
import type { Facility } from "@/lib/types";

/** 저장 전 해시 (수집일 등 매번 바뀌는 값 제외) → 바뀐 시설만 쓴다 */
export const facilityHash = (f: Facility) => {
  const { collectedAt: _c, hash: _h, ...rest } = f as Facility & { collectedAt?: string; hash?: string };
  void _c;
  void _h;
  return createHash("sha1").update(stable(rest)).digest("hex").slice(0, 16);
};

/** 키 순서와 무관한 JSON (중첩 포함) */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

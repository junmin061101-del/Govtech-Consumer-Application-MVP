// 지역 목록 (시·도 → 시·군·구 → 행정동) — 웹 lib/regions 와 같은 /api/regions, 앱 실행 중 한 번만 받는다.
import { useEffect, useState } from "react";
import { regions as R } from "../shared";
import { API_BASE } from "./config";

let cache: Promise<R.RegionsPayload> | null = null;

export function loadRegions(): Promise<R.RegionsPayload> {
  if (!cache) {
    cache = fetch(`${API_BASE}/api/regions?v=${R.REGIONS_VERSION}`).then(async (r) => {
      if (!r.ok) {
        cache = null;
        throw new Error("지역 정보를 불러오지 못했어요");
      }
      return (await r.json()) as R.RegionsPayload;
    });
  }
  return cache;
}

export function useRegions() {
  const [regions, setRegions] = useState<R.RegionsPayload | null>(null);
  useEffect(() => {
    loadRegions()
      .then(setRegions)
      .catch(() => setRegions(null));
  }, []);
  return regions;
}

// 지역 목록 (시·도 → 시·군·구 → 행정동) — 웹 lib/regions 와 같은 /api/regions, 앱 실행 중 한 번만 받는다.
// 받지 못하면(오프라인 등) 늘어나는 간격으로 다시 시도하고, 화면에는 연결 안내를 보여 준다.
import { useCallback, useEffect, useState } from "react";
import { apiCore as AC, regions as R } from "../shared";
import { API_BASE } from "./config";

let cache: Promise<R.RegionsPayload> | null = null;

export function loadRegions(): Promise<R.RegionsPayload> {
  if (!cache) {
    cache = fetch(`${API_BASE}/api/regions?v=${R.REGIONS_VERSION}`)
      .catch((e) => {
        throw AC.isNetworkError(e) ? new Error(AC.OFFLINE_MESSAGE) : e;
      })
      .then(async (r) => {
        if (!r.ok) throw new Error("지역 정보를 불러오지 못했어요");
        return (await r.json()) as R.RegionsPayload;
      });
    cache.catch(() => (cache = null));
  }
  return cache;
}

/** 지역 목록 + 실패 안내·다시 시도 (자동으로도 3초·6초·…최대 30초 간격으로 다시 시도) */
export function useRegionsLoad() {
  const [regions, setRegions] = useState<R.RegionsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    loadRegions()
      .then((r) => {
        if (!live) return;
        setRegions(r);
        setError(null);
      })
      .catch((e: Error) => {
        if (!live) return;
        setError(e.message);
        t = setTimeout(() => setAttempt((n) => n + 1), Math.min(30_000, 3_000 * 2 ** Math.min(attempt, 4)));
      });
    return () => {
      live = false;
      if (t) clearTimeout(t);
    };
  }, [attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { regions, error, retry };
}

export function useRegions() {
  return useRegionsLoad().regions;
}

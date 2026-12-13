// 현재 위치 (지도·AI 상담 공용) — 웹 components/useCurrentLocation 과 같은 규칙.
// 좌표 → 행정동 변환은 서버(/api/regions/locate), 좌표는 저장하지 않는다. '현재 위치 사용'을 켜 두면 다음 실행에도 자동으로 켠다.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useCallback, useEffect, useState } from "react";
import { regions as R } from "../shared";
import { api } from "./api";
import { loadRegions } from "./regions";

const PREF_KEY = "careos:useLocation";

export interface Here {
  emdCode: string;
  /** 예: "동작구 노량진1동" */
  label: string;
  lat: number;
  lng: number;
}

export async function locateOnce(): Promise<Here> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") throw new Error("위치 권한이 필요해요. 휴대폰 설정에서 CareOS 위치 접근을 허용해 주세요");
  // 웹(timeout 10초·5분 안 위치 재사용)과 같게: 최근 위치 → 보통 정확도(10초) → GPS(15초). 네트워크 위치가 없는 곳에서도 끝없이 기다리지 않는다
  const within = <V,>(p: Promise<V>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  const tryGet = (fn: () => Promise<Location.LocationObject | null>, ms: number) => within(fn(), ms).catch(() => null);
  const pos =
    (await tryGet(() => Location.getLastKnownPositionAsync({ maxAge: 300_000 }), 3_000)) ??
    (await tryGet(() => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 10_000)) ??
    (await tryGet(() => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), 15_000));
  if (!pos) throw new Error("현재 위치를 확인하지 못했어요. 위치 서비스가 켜져 있는지 확인해 주세요");
  const { latitude: lat, longitude: lng } = pos.coords;
  try {
    const r = await api<{ emdCode: string }>(`/api/regions/locate?lat=${lat}&lng=${lng}`);
    return { emdCode: r.emdCode, label: R.dongLabel(await loadRegions(), r.emdCode), lat, lng };
  } catch {
    throw new Error("현재 위치의 동네를 찾지 못했어요. 지도를 옮겨 찾아 주세요");
  }
}

export function useCurrentLocation() {
  const [here, setHere] = useState<Here | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(PREF_KEY)
      .then(async (v) => {
        if (v !== "1") return;
        setBusy(true);
        const h = await locateOnce().catch(() => null);
        if (live && h) setHere(h);
      })
      .finally(() => {
        if (!live) return;
        setBusy(false);
        setSettled(true);
      });
    return () => {
      live = false;
    };
  }, []);

  /** 위치를 다시 확인하고 설정을 켠다. 성공하면 위치를 돌려준다 */
  const enable = useCallback(async (): Promise<Here | null> => {
    setBusy(true);
    setError(null);
    try {
      const h = await locateOnce();
      setHere(h);
      await AsyncStorage.setItem(PREF_KEY, "1");
      return h;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(() => {
    setHere(null);
    void AsyncStorage.removeItem(PREF_KEY);
  }, []);

  return { here, busy, error, settled, enable, disable };
}

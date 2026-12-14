// 앱 버전·업데이트 안내 — 서버 /api/config 의 app(min·latest)과 이 앱 버전(app.json version)을 비교한다 (lib/appVersion).
import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { appVersion as AV } from "../shared";
import { API_BASE } from "./config";

export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";

export function useAppUpdate() {
  const [notice, setNotice] = useState<"required" | "available" | null>(null);
  useEffect(() => {
    fetch(`${API_BASE}/api/config`)
      .then((r) => r.json())
      .then((j: { app?: AV.AppVersionConfig }) => setNotice(AV.updateNotice(APP_VERSION, j.app)))
      .catch(() => {}); // 확인 못 하면 안내하지 않는다
  }, []);
  return notice;
}

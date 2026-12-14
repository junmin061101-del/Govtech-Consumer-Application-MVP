import { isVersion } from "@/lib/appVersion";
import { flags, json } from "@/lib/server/http";

/** 공개 설정: 기능 플래그 + 앱 버전 안내 (APP_MIN_VERSION·APP_LATEST_VERSION, 없으면 안내 안 함) */
export async function GET() {
  const v = (s: string | undefined) => (isVersion(s?.trim()) ? s!.trim() : null);
  return json({ flags: await flags(), app: { min: v(process.env.APP_MIN_VERSION), latest: v(process.env.APP_LATEST_VERSION) } });
}

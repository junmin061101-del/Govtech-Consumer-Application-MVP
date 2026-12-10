// M1 합성 환경 Agent Browser 대상 (실제 기관 사이트 아님)
import { Platform } from "react-native";

/** 합성 사이트 서버 주소 (Android 에뮬레이터는 PC 의 localhost 를 10.0.2.2 로 본다) */
export const SYNTHETIC_BASE = process.env.EXPO_PUBLIC_SYNTHETIC_BASE ?? (Platform.OS === "android" ? "http://10.0.2.2:4310" : "http://localhost:4310");
export const AGENT_SITES = {
  isarang: { name: "아이사랑(합성)", start: "?menuno=175&fx=auth.html", target: "가상 해님 어린이집" },
  bokjiro: { name: "복지로(합성)", start: "?fx=auth.html", target: "가상 양육 지원" },
  gov24: { name: "정부24(합성)", start: "?fx=auth.html", target: "가상 아동 지원" },
} as const;

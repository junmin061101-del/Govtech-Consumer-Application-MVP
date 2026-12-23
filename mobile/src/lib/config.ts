// 앱 설정 (빌드 때 EXPO_PUBLIC_* 로 넣는다). 비밀값 없음 — Firebase 웹 설정은 공개 값이다.
// 개발: Firebase 에뮬레이터(demo-careos) + Functions 에뮬레이터. Android 에뮬레이터에서 PC 는 10.0.2.2.
import { Platform } from "react-native";

const host = Platform.OS === "android" ? "10.0.2.2" : "localhost";
// 반드시 process.env.EXPO_PUBLIC_X 로 바로 읽는다. 변수에 담아(const env = process.env) 읽으면 배포용 빌드에서 값이 들어가지 않아
// 휴대폰 앱이 운영 서버가 아니라 개발용 주소에 붙는다 (scripts/android-phone-build.sh 가 검사)

export const USE_EMULATORS = (process.env.EXPO_PUBLIC_USE_EMULATORS ?? "true") === "true";
export const PROJECT_ID = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? "demo-careos";

/** 서버 주소: 운영은 Hosting(/api 가 Functions 로), 개발은 Functions 에뮬레이터 */
export const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? (USE_EMULATORS ? `http://${host}:5001/${PROJECT_ID}/asia-northeast3/api` : "https://careos-dev-1103174.web.app");
export const AUTH_EMULATOR = process.env.EXPO_PUBLIC_AUTH_EMULATOR ?? `http://${host}:9099`;
export const FIRESTORE_EMULATOR = { host, port: 8080 };

export const FIREBASE_CONFIG = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? "demo-api-key",
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? `${PROJECT_ID}.firebaseapp.com`,
  projectId: PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? "demo-app",
};

/** 웹 서비스 주소 (약관·처리방침 열기, 메일 링크를 누른 뒤 돌아올 곳 — Firebase 승인 도메인) */
export const WEB_ORIGIN = process.env.EXPO_PUBLIC_WEB_ORIGIN ?? "https://careos-dev-1103174.web.app";

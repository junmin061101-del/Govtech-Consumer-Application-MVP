// Firebase 인증 (웹과 같은 프로젝트·같은 이메일 계정). 로그인 상태는 기기 저장소에 남아 앱을 다시 열어도 유지된다.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApp, getApps, initializeApp } from "firebase/app";
import * as FirebaseAuth from "firebase/auth";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { AUTH_EMULATOR, FIREBASE_CONFIG, USE_EMULATORS } from "./config";

// React Native 용 지속 저장 함수는 'react-native' 조건으로 번들될 때만 있다 (타입 선언에는 없음)
const getReactNativePersistence = (FirebaseAuth as unknown as { getReactNativePersistence: (s: unknown) => FirebaseAuth.Persistence }).getReactNativePersistence;

let auth: Auth | null = null;

export function firebaseAuth(): Auth {
  if (auth) return auth;
  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  try {
    auth = FirebaseAuth.initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    auth = getAuth(app); // 이미 초기화됨 (빠른 새로 고침)
  }
  if (USE_EMULATORS) connectAuthEmulator(auth, AUTH_EMULATOR, { disableWarnings: true });
  return auth;
}

/** 서버 요청용 fetch: 로그인했으면 ID 토큰을 붙인다 (웹 authFetch 와 같은 규칙) */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const user = firebaseAuth().currentUser;
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  return fetch(url, { ...init, headers });
}

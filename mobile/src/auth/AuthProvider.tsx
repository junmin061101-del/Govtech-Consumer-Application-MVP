// 로그인 상태·회원 프로필·기능 플래그 (웹 components/AuthProvider 와 같은 규칙: /api/me, 가입 가드 lib/guard).
import { onIdTokenChanged, signOut as fbSignOut } from "firebase/auth";
import { router, usePathname } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { flags as F, guard, type profile as P } from "../shared";
import { api } from "../lib/api";
import { writeMessages } from "../lib/agentStore";
import { firebaseAuth } from "../lib/firebase";
import { disablePushOnDevice } from "../lib/push";
import { writeOnceAnswers } from "../lib/onceAnswers";

export interface AppUser {
  uid: string;
  nickname: string;
  isAdmin: boolean;
  onboarded: boolean;
}
type Flags = F.Flags;
interface AuthState {
  user: AppUser | null;
  profile: P.ProfileView | null;
  flags: Flags;
  loading: boolean;
  refresh: (force?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
}
const ALL_ON = Object.fromEntries(F.FLAG_NAMES.map((n) => [n, true])) as Flags;
const Ctx = createContext<AuthState | null>(null);

/** 앱에만 있는 화면 중 로그인 없이 여는 것 (개발 빌드의 개발 메뉴·합성 시험 화면) */
const APP_PUBLIC = __DEV__ ? ["/dev", "/agent-browser", "/spike"] : [];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [profile, setProfile] = useState<P.ProfileView | null>(null);
  const [flags, setFlags] = useState<Flags>(ALL_ON);
  const [loading, setLoading] = useState(true);
  const path = usePathname();

  const load = useCallback(async () => {
    try {
      const j = await api<{ user: AppUser | null; profile: P.ProfileView | null; flags: Flags }>("/api/me");
      setUser(j.user);
      setProfile(j.profile);
      setFlags(j.flags);
    } catch {
      setUser(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // ID 토큰이 바뀔 때(로그인·로그아웃·갱신)마다 서버에서 프로필을 다시 받는다
  useEffect(() => onIdTokenChanged(firebaseAuth(), () => void load()), [load]);

  // 회원가입 필수 가드 (웹과 같은 규칙)
  const target = loading || APP_PUBLIC.some((p) => path.startsWith(p)) ? null : guard.guardRedirect(path, { signedIn: Boolean(user), onboarded: Boolean(user?.onboarded) });
  useEffect(() => {
    if (target) router.replace(target.split("?")[0] as never);
  }, [target]);

  const refresh = useCallback(
    async (force = false) => {
      if (force) await firebaseAuth().currentUser?.getIdToken(true);
      await load();
    },
    [load],
  );
  const signOut = useCallback(async () => {
    // 이 기기 메모리에만 있던 대화·1회성 답도 같이 지운다
    writeMessages([]);
    writeOnceAnswers({});
    // 이 기기 푸시 토큰을 서버에서 지운다 (로그인 토큰이 살아 있을 때)
    await disablePushOnDevice().catch(() => {});
    await fbSignOut(firebaseAuth());
  }, []);

  const value = useMemo(() => ({ user, profile, flags, loading, refresh, signOut }), [user, profile, flags, loading, refresh, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider 밖에서 useAuth 를 불렀어요");
  return v;
}

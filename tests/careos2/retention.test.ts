// 개인정보 보존·삭제 검증 (P6): 저장소 컬렉션 전수 목록 + 탈퇴 뒤 모든 컬렉션에서 이 회원의 흔적을 찾는다.
// - 목록(INVENTORY)에 없는 컬렉션이 코드에 생기면 실패한다 → 새 저장소가 보존·삭제 검토 없이 들어오지 못하게.
// - 탈퇴 시나리오는 실제 라우트·함수로 데이터를 만든 뒤, 남은 문서(ID 포함)에 uid·가명 키·연락처가 없는지 본다.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { GenerateContentResponse } from "@google/genai";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as agentRoute from "@/server/api/agent/route";
import * as alerts from "@/server/api/alerts/route";
import * as benefitsRoute from "@/server/api/benefits/route";
import * as benefitProfile from "@/server/api/me/benefit-profile/route";
import * as devLogin from "@/server/api/auth/dev/route";
import * as events from "@/server/api/events/route";
import * as me from "@/server/api/me/route";
import * as phoneSend from "@/server/api/phone/send/route";
import * as phoneVerify from "@/server/api/phone/verify/route";
import * as signupRoute from "@/server/api/signup/route";
import { runContract } from "@/lib/server/agentContracts";
import { createComment, createPost, reportPost, toggleLike } from "@/lib/server/community";
import { setGenerateForTests } from "@/lib/server/gemini";
import { notify } from "@/lib/server/notify";
import { store } from "@/lib/server/store";
import { createTask } from "@/lib/server/tasks";
import { signup } from "@/lib/server/users";
import { fresh, NORYANGJIN, req } from "../helpers";

type Policy =
  | "DELETE_ON_WITHDRAW" // 탈퇴 즉시 삭제 (회원 문서·소유 문서)
  | "UNLINK_ON_WITHDRAW" // 남기되 회원과 끊음 (가명 키 솔트 폐기·회원 키 삭제)
  | "TTL" // 저장소 TTL 정책으로 자동 삭제 (운영에 정책 있음)
  | "ANONYMOUS" // 회원 식별 정보 없음 (통계·집계)
  | "PUBLIC" // 공개 데이터 (시설·정책·지역)
  | "OFFICIAL" // 구청 담당자 데이터 (시민 회원 아님)
  | "LEGACY"; // 쓰는 코드 없음 (탈퇴 시 지우기만)

/** 저장소 컬렉션 전수 목록과 보존·삭제 정책 (운영 TTL 정책은 2026-12-10 gcloud 로 확인) */
export const INVENTORY: Record<string, { policy: Policy[]; personal: string; note?: string }> = {
  users: { policy: ["DELETE_ON_WITHDRAW"], personal: "닉네임·아이 개월 수·관심 동·동의 기록·프로필 사진" },
  user_contacts: { policy: ["DELETE_ON_WITHDRAW"], personal: "인증된 휴대폰 번호" },
  nicknames: { policy: ["DELETE_ON_WITHDRAW"], personal: "닉네임 → uid" },
  phone_verifications: { policy: ["DELETE_ON_WITHDRAW"], personal: "휴대폰 번호·인증번호 해시", note: "인증 완료 시 삭제. 미완료분은 5분 뒤 무효, purge_at(1일) 필드 → 운영 TTL 정책 추가 필요" },
  pkey_salts: { policy: ["DELETE_ON_WITHDRAW"], personal: "가명 키 솔트 (폐기 = 통계 연결 해제)" },
  benefit_profiles: { policy: ["DELETE_ON_WITHDRAW"], personal: "소득 구간·가구 상황·임신 여부 (KMS 봉투 암호문)" },
  vault_keys: { policy: ["DELETE_ON_WITHDRAW"], personal: "회원별 데이터 키 (파기 = 백업 암호문도 못 풂)" },
  push_tokens: { policy: ["DELETE_ON_WITHDRAW"], personal: "앱 푸시 기기 토큰 (로그아웃 시 그 기기 것 삭제)" },
  push_prefs: { policy: ["DELETE_ON_WITHDRAW"], personal: "앱 푸시 수신 설정" },
  vacancy_alerts: { policy: ["DELETE_ON_WITHDRAW"], personal: "알림 조건", note: "90일 뒤 '종료' 상태로 바뀌고 문서는 탈퇴 때까지 남음" },
  alert_deliveries: { policy: ["DELETE_ON_WITHDRAW"], personal: "알림 발송 기록" },
  notifications: { policy: ["DELETE_ON_WITHDRAW"], personal: "알림함", note: "기간 제한 없음 (탈퇴 때까지)" },
  community_posts: { policy: ["DELETE_ON_WITHDRAW", "UNLINK_ON_WITHDRAW"], personal: "작성 글 · 남의 글의 공감·신고자 목록" },
  community_comments: { policy: ["DELETE_ON_WITHDRAW", "UNLINK_ON_WITHDRAW"], personal: "작성 댓글 · 신고자 목록" },
  reviews: { policy: ["DELETE_ON_WITHDRAW"], personal: "시설 리뷰 (브라우저가 직접 씀)" },
  agent_tasks: { policy: ["DELETE_ON_WITHDRAW"], personal: "신청 대상·상태·승인 번호 (값 원문 없음)", note: "기간 제한 없음 (탈퇴 때까지)" },
  agent_contract_audit: { policy: ["DELETE_ON_WITHDRAW", "TTL"], personal: "계약 이름·작업 ID (입력 값 없음)", note: "TTL 90일" },
  agentLogs: { policy: ["DELETE_ON_WITHDRAW", "TTL"], personal: "동의한 회원의 가린 대화 (가명 키)", note: "TTL 90일, 동의 철회·탈퇴 즉시 삭제" },
  ai_calls: { policy: ["UNLINK_ON_WITHDRAW", "TTL"], personal: "AI 호출 비용 기록 (회원 해시 키)", note: "TTL 90일, 탈퇴 시 회원 키 삭제" },
  ai_budget: { policy: ["DELETE_ON_WITHDRAW", "TTL"], personal: "회원별 하루 사용량 (회원 해시 키) · 전역 예산", note: "회원별 문서 TTL 3일, 탈퇴 즉시 삭제" },
  ai_requests: { policy: ["DELETE_ON_WITHDRAW", "TTL"], personal: "중복 요청 방지 (회원 해시 키)", note: "TTL 1일" },
  rate_limits: { policy: ["TTL"], personal: "요청 수 (uid·IP 는 해시)", note: "TTL 최대 2일" },
  auth_codes: { policy: ["TTL"], personal: "아이디 찾기 인증번호", note: "TTL" },
  apply_summaries: { policy: ["LEGACY", "DELETE_ON_WITHDRAW"], personal: "(쓰는 코드 없음)" },
  demand_events: { policy: ["UNLINK_ON_WITHDRAW", "ANONYMOUS"], personal: "가명 키·행정동·시간대 (솔트 폐기로 연결 해제)" },
  demand_event_dedup: { policy: ["ANONYMOUS"], personal: "이벤트 묶음 해시", note: "24시간만 쓰임, purge_at(2일) 필드 → 운영 TTL 정책 추가 필요" },
  agentInsights: { policy: ["ANONYMOUS"], personal: "상담 익명 기록 (행정동·주제)" },
  agentSummaries: { policy: ["ANONYMOUS"], personal: "구별 익명 집계·요약" },
  facilities: { policy: ["PUBLIC"], personal: "" },
  facility_manifests: { policy: ["PUBLIC"], personal: "" },
  services: { policy: ["PUBLIC"], personal: "" },
  services_index: { policy: ["PUBLIC"], personal: "" },
  knowledge_chunks: { policy: ["PUBLIC"], personal: "" },
  knowledge_meta: { policy: ["PUBLIC"], personal: "" },
  geocodes: { policy: ["PUBLIC"], personal: "주소 → 좌표 캐시 (공공 시설 주소)" },
  bokjiro_cache: { policy: ["PUBLIC"], personal: "" },
  bokjiro_quota: { policy: ["PUBLIC"], personal: "" },
  sync_runs: { policy: ["PUBLIC"], personal: "" },
  decisions: { policy: ["OFFICIAL"], personal: "구청 담당자 메모" },
  waitlists: { policy: ["OFFICIAL"], personal: "구청 입소 대기 집계" },
};

const ROOT = path.resolve(__dirname, "../..");
function sourceCollections(): Set<string> {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!["node_modules", ".next", "out"].includes(e.name) && p !== path.join(ROOT, "functions", "lib")) walk(p);
      } else if (/\.tsx?$/.test(e.name) && !/\.test\.|\.spec\./.test(e.name)) {
        const t = fs.readFileSync(p, "utf8");
        // 컬렉션 이름 상수 · 저장소 호출의 이름 문자열 · 브라우저 Firestore 직접 접근
        for (const m of t.matchAll(/\b(?:[A-Z_]+)\s*=\s*"([a-z]+(?:_[a-z]+)+|agent[A-Z][a-zA-Z]+)"/g)) found.add(m[1]);
        for (const m of t.matchAll(/(?:store\(\)|\b(?:s|tx|st)\b)\.(?:get|set|list|delete|increment|setMany|update)(?:<[^>]*>)?\(\s*"([a-zA-Z_]+)"/g)) found.add(m[1]);
        for (const m of t.matchAll(/\b(?:collection|doc)\(\s*db\(\)\s*,\s*"([a-zA-Z_]+)"/g)) found.add(m[1]);
      }
    }
  };
  for (const d of ["lib", "server", "b2g", "agent", "eligibility", "functions/src", "components", "app"]) if (fs.existsSync(path.join(ROOT, d))) walk(path.join(ROOT, d));
  for (const m of fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8").matchAll(/match \/([a-zA-Z_]+)\/\{/g)) if (m[1] !== "databases") found.add(m[1]);
  return found;
}

describe("저장소 컬렉션 전수 목록", () => {
  it("코드·규칙에 나오는 컬렉션은 모두 보존·삭제 정책이 정해져 있다", () => {
    const src = sourceCollections();
    // 컬렉션 이름처럼 생긴 상수 중 컬렉션이 아닌 것 (확인한 것만)
    const NOT_COLLECTION = new Set<string>([]);
    const missing = [...src].filter((c) => !(c in INVENTORY) && !NOT_COLLECTION.has(c));
    expect(missing, `정책 없는 컬렉션: ${missing.join(", ")}`).toEqual([]);
  });

  it("TTL 로 지운다고 적은 컬렉션은 저장할 때 Timestamp(Date) 만료 필드를 넣는다", () => {
    const ttlField: Record<string, RegExp> = {
      agent_contract_audit: /expires_at:\s*new Date/,
      agentLogs: /expiresAt:\s*new Date/,
      ai_calls: /expires_at:\s*new Date/,
      ai_requests: /expires_at:\s*new Date/,
      rate_limits: /expires_at:\s*new Date/,
      auth_codes: /expires_at:\s*new Date/,
    };
    const all = ["lib/server/agentContracts.ts", "lib/server/agentLog.ts", "lib/server/aiGateway.ts", "lib/server/http.ts", "lib/server/account.ts"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
    for (const [col, re] of Object.entries(ttlField)) {
      expect(INVENTORY[col].policy, col).toContain("TTL");
      expect(re.test(all), col).toBe(true);
    }
  });
});

const reply = (parts: unknown[]) => ({ candidates: [{ content: { role: "model", parts } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } }) as unknown as GenerateContentResponse;
const DONG = "1159051000";

describe("탈퇴: 모든 컬렉션에서 이 회원의 흔적이 사라진다", () => {
  beforeAll(() => {
    process.env.CAREOS_VAULT_KEY = btoa(String.fromCharCode(...globalThis.crypto.getRandomValues(new Uint8Array(32))));
  });
  afterAll(() => {
    delete process.env.CAREOS_VAULT_KEY;
    setGenerateForTests(null);
  });
  beforeEach(fresh);

  it("가입 → 알림·통계·혜택 정보·게시판·리뷰·신청 작업·AI 상담(로그 동의) → 탈퇴 → 전수 검사", async () => {
    // 가입 (휴대폰 인증 + 알림·AI 대화 수집 동의)
    const { token } = await (await devLogin.POST(req("/api/auth/dev", { json: { name: "ret" } }))).json();
    const uid = "dev:ret";
    const sent = await (await phoneSend.POST(req("/api/phone/send", { token, json: { phone: "010-2222-3333" } }))).json();
    expect((await phoneVerify.POST(req("/api/phone/verify", { token, json: { code: sent.devCode } }))).status).toBe(200);
    expect(
      (
        await signupRoute.POST(
          req("/api/signup", { token, json: { consents: { terms: true, privacy: true, age14: true, notify: true, aiLog: true }, children: [{ months: 26 }], interestDongs: [DONG], usePhone: true } }),
        )
      ).status,
    ).toBe(200);
    await phoneSend.POST(req("/api/phone/send", { token, json: { phone: "010-2222-3333" } })); // 인증 안 한 채 남은 인증번호 요청
    await signup("other", { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });

    // 통계·알림
    await events.POST(req("/api/events", { token, json: { event_type: "search_no_result", center: NORYANGJIN, day: "weekday", start: "19:00", end: "22:00", age: 2, meta: { walk_min: 10 } } }));
    expect((await alerts.POST(req("/api/alerts", { token, json: { target: { type: "condition", emdCode: DONG, day: "weekday", start: "19:00", end: "22:00", age: 2, kinds: [] } } }))).status).toBe(201);
    await notify(uid, "system", { title: "가상 알림", body: "가상 내용" });
    // 혜택 선택 정보 (암호문) + 혜택 조회 (요청 제한 기록)
    expect((await benefitProfile.PUT(req("/api/me/benefit-profile", { token, method: "PUT", json: { income: "MEDIAN_76_100", household: ["DUAL_INCOME"], pregnant: false } }))).status).toBe(200);
    await benefitsRoute.GET(req("/api/benefits", { token }));
    // 게시판: 내 글·댓글, 남의 글에 공감·신고
    const mine = (await createPost(uid, { emd_code: DONG, category: "free", title: "가상 글", body: "가상 본문" } as never)) as { post?: { id: string }; id?: string };
    const others = (await createPost("other", { emd_code: DONG, category: "free", title: "남의 글", body: "남의 본문" } as never)) as { post?: { id: string }; id?: string };
    const otherId = (others.post?.id ?? others.id)!;
    await createComment(uid, otherId, { body: "가상 댓글" });
    await toggleLike(uid, otherId);
    await reportPost(uid, otherId);
    expect(mine).toBeTruthy();
    // 리뷰 (브라우저가 직접 쓰는 컬렉션 흉내)
    await store().set("reviews", `F1_${uid}`, { uid, facilityId: "F1", rating: 5, text: "가상 리뷰" });
    // 신청 작업 + 계약 감사
    await store().set("services", "GOV24_V1", { name: "가상 양육 지원", source: "GOV24", target: "가상 대상", criteria: "", content: "", howToApply: "", citation: { sourceUrl: "https://www.gov.kr/x", lastModYmd: "20261201" }, onlineUrl: null, regionCodes: [] });
    const task = await createTask(uid, "benefit", "GOV24_V1");
    await runContract(uid, "track_application", { taskId: task.id });
    // AI 상담 1턴 (가짜 모델) → 호출 비용·하루 사용량·중복 요청·익명 기록·동의한 대화 로그
    setGenerateForTests(async () => reply([{ text: "가상 답변이에요." }]));
    const chat = await agentRoute.POST(req("/api/agent", { token, json: { contents: [{ role: "user", parts: [{ text: "동작구 어린이집 알려줘. 내 번호는 010-2222-3333" }] }], turnId: "turn-retention-1", requestId: "req-retention-1" } }));
    expect(chat.status).toBe(200);

    const uidKey = createHash("sha256").update(`ai:${uid}`).digest("hex").slice(0, 20);
    const traces = [uid, uidKey, "2222-3333", "22223333", "가상 리뷰", "가상 댓글", "가상 본문"];
    const dump = async () => Object.fromEntries(await Promise.all(Object.keys(INVENTORY).map(async (c) => [c, JSON.stringify(await store().list(c))] as const)));
    // 탈퇴 전에는 흔적이 실제로 있다 (검사가 헛돌지 않는지 확인)
    const before = await dump();
    for (const c of ["users", "user_contacts", "pkey_salts", "benefit_profiles", "vault_keys", "vacancy_alerts", "notifications", "community_posts", "community_comments", "reviews", "agent_tasks", "agent_contract_audit", "ai_calls", "ai_budget", "ai_requests", "agentLogs", "demand_events", "rate_limits"])
      expect(before[c].length, c).toBeGreaterThan(2);
    expect(before.ai_calls).toContain(uidKey);
    expect(before.phone_verifications).toContain(uid);
    // 요청 제한 기록에는 uid 원문이 없다 (해시)
    expect(before.rate_limits).not.toContain(uid);

    // 탈퇴
    expect((await me.DELETE(req("/api/me", { token, method: "DELETE" }))).status).toBe(200);

    const after = await dump();
    for (const [col, text] of Object.entries(after)) for (const t of traces) expect(text.includes(t), `${col} 에 '${t}' 가 남음`).toBe(false);
    // 지운 것과 남긴 것
    for (const c of ["users", "user_contacts", "phone_verifications", "pkey_salts", "benefit_profiles", "vault_keys", "vacancy_alerts", "alert_deliveries", "notifications", "reviews", "agent_tasks", "agent_contract_audit", "agentLogs", "ai_requests"])
      expect(JSON.parse(after[c]).filter((d: Record<string, unknown>) => d.uid === uid || d.owner === uid).length, c).toBe(0);
    expect(JSON.parse(after.ai_calls).length).toBeGreaterThan(0); // 비용 기록은 남되
    expect(JSON.parse(after.ai_calls).every((c: { user: string | null }) => c.user === null)).toBe(true); // 회원과 끊김
    // 통계는 남되 솔트 폐기로 연결 불가: 탈퇴 전 가명 키가 남은 이벤트에 있지만, 지금 같은 uid 로 만든 가명 키와 다르다
    const evs = JSON.parse(after.demand_events) as { pkey: string }[];
    expect(evs.length).toBeGreaterThan(0);
    const { pkeyFor } = await import("@/lib/server/events");
    const now = await pkeyFor(uid);
    expect(evs.every((e) => e.pkey !== now)).toBe(true);
    expect(JSON.parse(after.agentInsights).length).toBe(1); // 익명 기록
    // 남의 글은 남고 내 공감·신고 흔적만 빠진다
    const other = JSON.parse(after.community_posts).find((p: { id: string }) => p.id === otherId);
    expect(other).toBeTruthy();
  });
});

// CareOS 2.0 §5.3 WebView ↔ Agent 브리지 메시지. 주민번호 뒷자리·인증서 비밀번호·계좌 비밀번호는 싣지 않는다
// (그 값은 WebView 안의 입력 이벤트로만 처리 — 부모가 직접 친다).
import { z } from "zod";

export const FillField = z.object({ selector: z.string().min(1).max(200), value: z.string().max(500) }).strict();

export const BridgeMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("FILL_FIELDS"), fields: z.array(FillField).max(80) }).strict(), // Agent → WebView
  z.object({ type: z.literal("SHOW_AUTH_SHEET"), provider: z.enum(["kakao", "pass", "cert"]) }).strict(), // WebView → Agent
  z.object({ type: z.literal("AUTH_DONE"), ok: z.boolean() }).strict(), // WebView → Agent
  z
    .object({
      type: z.literal("SHOW_SUBMIT_CONFIRM"), // Agent → App (요약은 저장하지 않는다)
      summary: z.object({ serviceName: z.string(), applicant: z.string(), child: z.string(), account: z.string().optional(), docs: z.array(z.string()) }).strict(),
      docs: z.array(z.string()),
    })
    .strict(),
  z.object({ type: z.literal("SESSION_DESTROYED"), at: z.string() }).strict(), // WebView → Agent
]);
export type BridgeMessage = z.infer<typeof BridgeMessage>;

/** 브리지에 실으면 안 되는 칸 (선택자 이름으로 판단) */
const SECRET_FIELD = /(passw|pwd|\bpw\b|비밀번호|암호|핀번호|\bpin\b|인증서|cert.?pass|주민.*뒤|주민등록번호\s*뒷|jumin.?back|rrn.?(2|back)|계좌.*비밀|otp)/i;
/** 실으면 안 되는 값 (주민번호 뒷자리 7자리·전체 13자리) */
const SECRET_VALUE = /^\s*[1-8]\d{6}\s*$|\d{6}\s*-\s*[1-8]\d{6}/;

export class BridgeViolation extends Error {
  constructor(reason: string) {
    super(`브리지 차단: ${reason}`);
    this.name = "BridgeViolation";
  }
}

/** 보내기 전에 검사: 형식(zod .strict()) + 비밀 칸·값 차단 */
export function validateOutgoing(msg: unknown): BridgeMessage {
  const m = BridgeMessage.parse(msg);
  if (m.type === "FILL_FIELDS") {
    for (const f of m.fields) {
      if (SECRET_FIELD.test(f.selector)) throw new BridgeViolation(`비밀 칸(${f.selector})은 부모가 직접 입력해요`);
      if (SECRET_VALUE.test(f.value)) throw new BridgeViolation("주민등록번호 형식 값은 실을 수 없어요");
    }
  }
  if (m.type === "SHOW_SUBMIT_CONFIRM" && m.summary.account && /\d{5,}/.test(m.summary.account.replace(/[^\d•]/g, ""))) {
    // 계좌는 끝 4자리만 보이게 가려서 보낸다
    throw new BridgeViolation("계좌번호는 끝 4자리만 보여 주세요");
  }
  return m;
}

/** 계좌·전화 등 요약 표시용 가림 (끝 4자리만) */
export const maskTail = (v: string) => v.replace(/\d(?=(?:\D*\d){4})/g, "•");

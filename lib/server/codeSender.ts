// 인증번호 발송 통로 (이메일·문자). 사업자는 아직 정하지 않았다.
// - 에뮬레이터·테스트: 실제로 보내지 않고, 마스킹한 수신처만 서버 로그에 남긴다 (인증번호는 응답 devCode 로만 돌려준다).
// - 운영: 사업자가 연결되기 전까지 ready() 가 false → 계정 존재 여부와 무관하게 503 을 낸다 (가입 여부 노출 방지).
// TODO(질문): 이메일(예: SendGrid·SES·Firebase Extensions 메일)·문자(알림톡·SMS 대행) 사업자 결정 후 setCodeSender 로 꽂는다.
import { isLocal } from "./env";

export type Channel = "email" | "sms";

export interface CodeSender {
  /** 이 통로로 실제 발송이 가능한지 */
  ready(channel: Channel): boolean;
  send(channel: Channel, to: string, code: string): Promise<void>;
}

const mask = (channel: Channel, to: string) =>
  channel === "email" ? to.replace(/^(.).*(@.*)$/, "$1***$2") : `${to.slice(0, 3)}****${to.slice(-4)}`;

const devSender: CodeSender = {
  ready: () => isLocal(),
  async send(channel, to) {
    // 인증번호 자체는 로그에 남기지 않는다
    console.info(`[careos code] ${channel} → ${mask(channel, to)}`);
  },
};

let sender: CodeSender = devSender;

export const codeSender = () => sender;

/** 사업자 연결·테스트용. null 이면 기본(에뮬레이터 전용) 으로 되돌린다 */
export function setCodeSender(s: CodeSender | null) {
  sender = s ?? devSender;
}

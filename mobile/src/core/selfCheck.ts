// 공유 보안 코어(웹·서버와 같은 TypeScript 파일)가 이 기기에서 그대로 도는지 확인한다.
// crypto/vault 는 WebCrypto(globalThis.crypto.subtle)를 쓰므로 _layout.tsx 에서 react-native-quick-crypto 를 먼저 설치한다.
import { aadFor, decryptField, encryptField, importKey } from "@careos/crypto/vault";
import { createVault, localKeyWrapper, memoryDekStore } from "@careos/crypto/vault/envelope";
import { scrubPII } from "@careos/security/piiScrubber";
import { BridgeViolation, validateOutgoing } from "@careos/bridge/protocol";
import { AgentBrowserHost } from "@careos/agent-host";
import { agentPageBundle } from "../agent/injected.generated";

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

async function run(name: string, fn: () => Promise<string> | string): Promise<Check> {
  try {
    return { name, ok: true, detail: await fn() };
  } catch (e) {
    return { name, ok: false, detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

export async function selfCheck(): Promise<Check[]> {
  return Promise.all([
    run("볼트 AES-256-GCM (WebCrypto)", async () => {
      const key = await importKey(globalThis.crypto.getRandomValues(new Uint8Array(32)));
      const aad = aadFor("profile", "name", "local");
      const f = await encryptField("홍길동", key, aad);
      const back = await decryptField(f, key, aad);
      if (back !== "홍길동") throw new Error("복호화 값 불일치");
      // 다른 AAD 로는 풀리지 않아야 한다
      const swapped = await decryptField(f, key, aadFor("profile", "phone", "local")).then(() => "풀림", () => "거부");
      if (swapped !== "거부") throw new Error("AAD 검사가 동작하지 않음");
      return `IV ${f.iv.length}자 · 태그 분리 · AAD 교차 거부`;
    }),
    run("볼트 봉투 암호화 (기기 KEK → DEK)", async () => {
      const kek = await importKey(globalThis.crypto.getRandomValues(new Uint8Array(32)));
      const v = createVault({ wrapper: localKeyWrapper(kek, "device"), store: memoryDekStore() });
      const k = await v.keyFor("device:profile");
      const f = await encryptField({ addr: "서울 동작구" }, k, aadFor("profile", "address", "local"));
      return `감싼 DEK 저장 · 암호문 ${f.ct.length}자`;
    }),
    run("PII 스크러버 (LLM 전송 전)", () => {
      const { text } = scrubPII("저는 김민지이고 010-1234-5678, 서울특별시 동작구 상도로 1 에 살아요", { userName: "김민지" });
      if (/010-1234|김민지|상도로/.test(text)) throw new Error(`가려지지 않음: ${text}`);
      return text;
    }),
    run("브리지 프로토콜 (비밀 칸 차단)", () => {
      validateOutgoing({ type: "FILL_FIELDS", fields: [{ selector: "#childName", value: "민준" }] });
      try {
        validateOutgoing({ type: "FILL_FIELDS", fields: [{ selector: "#password", value: "x" }] });
      } catch (e) {
        if (e instanceof BridgeViolation) return "일반 칸 통과 · 비밀번호 칸 거부";
      }
      throw new Error("비밀번호 칸이 통과됨");
    }),
    run("Agent Browser 실행기 (승인·무효·주입 묶음)", async () => {
      const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
      const host = new AgentBrowserHost({ subtle: globalThis.crypto.subtle, random });
      await host.setFamily({ applicantName: "가상보호자", childName: "가상아동" });
      const id = await host.approve(["applicantName"]);
      if (!id) throw new Error("승인 실패");
      const r = await host.setFamily({ applicantName: "다른이름", childName: "가상아동" });
      if (!r.invalidated) throw new Error("값이 바뀌었는데 승인이 남음");
      const js = agentPageBundle("isarang");
      if (!js.includes("__careosAgent")) throw new Error("주입 묶음 없음");
      return `승인 HMAC · 값 변경 시 무효 · 주입 묶음 ${Math.round(js.length / 1024)}KB`;
    }),
  ]);
}

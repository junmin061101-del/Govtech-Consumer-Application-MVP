// Cloud KMS KEK (서버 전용). REST v1 encrypt/decrypt — 추가 의존성 없이 fetch 로 부른다.
// 키 리소스: projects/<p>/locations/asia-northeast3/keyRings/careos-vault/cryptoKeys/dek-kek
// 권한: 함수 실행 서비스 계정에 그 키 하나만 roles/cloudkms.cryptoKeyEncrypterDecrypter (프로젝트 전체 아님)
// 인증: Cloud Functions/Run 메타데이터 서버의 액세스 토큰 (키 파일 없음)
import { KEY_BYTES, VaultError } from "./index";
import type { KeyWrapper } from "./envelope";

export const KMS_KEY_RE = /^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+$/;
const METADATA_TOKEN = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";

export type TokenSource = () => Promise<string>;

/** 메타데이터 서버 토큰 (만료 1분 전까지 재사용) */
export function metadataToken(f: typeof fetch = fetch): TokenSource {
  let cached: { token: string; until: number } | null = null;
  return async () => {
    if (cached && cached.until > Date.now()) return cached.token;
    const res = await f(METADATA_TOKEN, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new VaultError(`KMS 토큰을 받지 못했어요 (${res.status})`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
    return j.access_token;
  };
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

export function kmsKeyWrapper(opts: { keyName: string; token?: TokenSource; fetch?: typeof fetch }): KeyWrapper {
  if (!KMS_KEY_RE.test(opts.keyName)) throw new VaultError("KMS 키 이름 형식이 올바르지 않아요 (projects/…/cryptoKeys/…)");
  const f = opts.fetch ?? fetch;
  const token = opts.token ?? metadataToken(f);
  const call = async (op: "encrypt" | "decrypt", body: Record<string, string>) => {
    const res = await f(`https://cloudkms.googleapis.com/v1/${opts.keyName}:${op}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    // 응답 본문(키 이름 등)을 오류 메시지에 싣지 않는다
    if (!res.ok) throw new VaultError(`KMS ${op} 실패 (${res.status})`);
    return (await res.json()) as Record<string, string>;
  };
  return {
    id: opts.keyName,
    async wrap(dek, aad) {
      const j = await call("encrypt", { plaintext: b64(dek), additionalAuthenticatedData: b64(new TextEncoder().encode(aad)) });
      return j.ciphertext;
    },
    async unwrap(wrapped, aad) {
      const j = await call("decrypt", { ciphertext: wrapped, additionalAuthenticatedData: b64(new TextEncoder().encode(aad)) });
      const raw = new Uint8Array(Buffer.from(j.plaintext, "base64"));
      if (raw.length !== KEY_BYTES) throw new VaultError("KMS 가 돌려준 DEK 길이가 올바르지 않아요");
      return raw;
    },
  };
}

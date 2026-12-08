// 서버 볼트 조립: CAREOS_KMS_KEY(운영, Cloud KMS) → CAREOS_VAULT_KEY(에뮬레이터·로컬 전용 AES 키) 순.
// 감싼 DEK 는 Firestore vault_keys/<범위> 에만 남는다. 탈퇴 시 shred() 로 지운다.
import { createVault, localKeyWrapper, type DekStore, type Vault, type WrappedDek } from "@/crypto/vault/envelope";
import { kmsKeyWrapper } from "@/crypto/vault/kms";
import { loadMasterKey, VaultError } from "@/crypto/vault";
import { isLocal } from "./env";
import { store } from "./store";

export const VAULT_KEYS = "vault_keys";

export function firestoreDekStore(): DekStore {
  const id = (scope: string) => scope.replace(/\//g, ":");
  return {
    async get(scope) {
      return (await store().get<WrappedDek & Record<string, unknown>>(VAULT_KEYS, id(scope))) ?? null;
    },
    async set(scope, v) {
      await store().set(VAULT_KEYS, id(scope), v as unknown as Record<string, unknown>);
    },
    async delete(scope) {
      await store().delete(VAULT_KEYS, id(scope));
    },
  };
}

let vault: Promise<Vault> | null = null;

export function serverVault(env: Record<string, string | undefined> = process.env): Promise<Vault> {
  vault ??= (async () => {
    const kms = env.CAREOS_KMS_KEY?.trim();
    if (kms) return createVault({ wrapper: kmsKeyWrapper({ keyName: kms }), store: firestoreDekStore() });
    // 로컬 키는 에뮬레이터에서만 (운영에서 KMS 없이 도는 것을 막는다)
    if (!isLocal()) throw new VaultError("CAREOS_KMS_KEY 가 없어요 (운영은 Cloud KMS 필수)");
    return createVault({ wrapper: localKeyWrapper(await loadMasterKey(env), "local"), store: firestoreDekStore() });
  })();
  vault.catch(() => (vault = null));
  return vault;
}

/** 사용자 범위 이름 */
export const userScope = (uid: string) => `users:${uid}`;

/**
 * 매일 점검: 실제 KEK(운영은 Cloud KMS)로 시스템 전용 DEK 를 풀고, 가상 문자열을 암·복호화해 본다.
 * 부모·아동 개인정보는 쓰지 않는다. 처음엔 DEK 를 만들며 KMS encrypt, 이후 실행부터는 KMS decrypt 를 거친다.
 */
export async function vaultHealth(): Promise<{ ok: boolean; kek: "kms" | "local"; aadSwapRejected: boolean }> {
  const { aadFor, decryptField, encryptField } = await import("@/crypto/vault");
  const v = await serverVault();
  const key = await v.keyFor("system:healthcheck");
  const sample = "가상-점검-데이터";
  const field = await encryptField(sample, key, aadFor("system", "healthcheck", "daily"));
  const back = await decryptField(field, key, aadFor("system", "healthcheck", "daily"));
  const aadSwapRejected = await decryptField(field, key, aadFor("system", "healthcheck", "other")).then(
    () => false,
    () => true,
  );
  return { ok: back === sample && aadSwapRejected, kek: process.env.CAREOS_KMS_KEY?.trim() ? "kms" : "local", aadSwapRejected };
}

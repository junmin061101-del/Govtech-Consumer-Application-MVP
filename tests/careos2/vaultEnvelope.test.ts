import { describe, expect, it } from "vitest";
import { aadFor, decryptField, encryptField, importKey, VaultError } from "@/crypto/vault";
import { createVault, localKeyWrapper, memoryDekStore, type KeyWrapper } from "@/crypto/vault/envelope";
import { kmsKeyWrapper } from "@/crypto/vault/kms";

const kek = async () => importKey(globalThis.crypto.getRandomValues(new Uint8Array(32)));

/** Cloud KMS REST 흉내: 키 버전마다 다른 로컬 키, AAD 가 다르면 400 */
function fakeKms() {
  const calls: { op: string; auth: string | null; body: Record<string, string> }[] = [];
  const keys = new Map<string, Uint8Array>();
  let version = 1;
  const f = (async (url: string, init: RequestInit) => {
    const op = url.endsWith(":encrypt") ? "encrypt" : "decrypt";
    const body = JSON.parse(String(init.body));
    calls.push({ op, auth: new Headers(init.headers).get("authorization"), body });
    if (op === "encrypt") {
      // 암호문 = 버전|aad|평문 (테스트용)
      return Response.json({ name: `k/cryptoKeyVersions/${version}`, ciphertext: btoa(`${version}|${body.additionalAuthenticatedData}|${body.plaintext}`) });
    }
    const [, aad, plain] = atob(body.ciphertext).split("|");
    if (aad !== body.additionalAuthenticatedData) return new Response("{}", { status: 400 });
    return Response.json({ plaintext: plain });
  }) as unknown as typeof fetch;
  return { f, calls, keys, rotate: () => version++ };
}

const KEY = "projects/careos-dev-1103174/locations/asia-northeast3/keyRings/careos-vault/cryptoKeys/dek-kek";

describe("볼트 봉투 암호화 (KMS KEK → 사용자별 DEK → 컬럼)", () => {
  it("사용자마다 DEK 하나, 원시 DEK 는 저장하지 않고 감싼 형태만 남는다", async () => {
    const store = memoryDekStore();
    const v = createVault({ wrapper: localKeyWrapper(await kek()), store });
    const [a1, a2] = await Promise.all([v.keyFor("users:a"), v.keyFor("users:a")]);
    expect(a1).toBe(a2); // 동시에 불러도 DEK 는 하나
    const b = await v.keyFor("users:b");
    expect(store.docs.size).toBe(2);
    const field = await encryptField("홍길동", a1, aadFor("users", "name", "a"));
    expect(await decryptField(field, a1, aadFor("users", "name", "a"))).toBe("홍길동");
    await expect(decryptField(field, b, aadFor("users", "name", "a"))).rejects.toThrow(VaultError); // 다른 사용자 키로는 안 풀림
    expect(JSON.stringify([...store.docs.values()])).not.toMatch(/"raw"/);
  });

  it("감싼 DEK 를 다른 사용자 문서로 옮기면 AAD 가 달라 풀리지 않는다", async () => {
    const store = memoryDekStore();
    const w = localKeyWrapper(await kek());
    await createVault({ wrapper: w, store }).keyFor("users:a");
    store.docs.set("users:b", store.docs.get("users:a")!);
    await expect(createVault({ wrapper: w, store }).keyFor("users:b")).rejects.toThrow(VaultError);
  });

  it("새 프로세스(캐시 없음)도 같은 DEK 를 풀어 기존 암호문을 읽는다 · shred 후엔 못 읽는다", async () => {
    const store = memoryDekStore();
    const w = localKeyWrapper(await kek());
    const k1 = await createVault({ wrapper: w, store }).keyFor("users:a");
    const field = await encryptField({ addr: "서울" }, k1, aadFor("users", "address", "a"));
    const v2 = createVault({ wrapper: w, store });
    expect(await decryptField(field, await v2.keyFor("users:a"), aadFor("users", "address", "a"))).toEqual({ addr: "서울" });
    await v2.shred("users:a");
    const fresh = await createVault({ wrapper: w, store }).keyFor("users:a"); // 새 DEK 가 생긴다
    await expect(decryptField(field, fresh, aadFor("users", "address", "a"))).rejects.toThrow(VaultError);
  });

  it("KEK 교체(rewrap): 데이터 암호문은 그대로, 감싼 DEK 만 새 KEK 로", async () => {
    const store = memoryDekStore();
    const oldW = localKeyWrapper(await kek(), "old");
    const k = await createVault({ wrapper: oldW, store }).keyFor("users:a");
    const field = await encryptField("010-1234-5678", k, aadFor("users", "phone", "a"));
    const newW = localKeyWrapper(await kek(), "new");
    const v = createVault({ wrapper: newW, store });
    expect(await v.rewrap("users:a", oldW)).toBe(true);
    expect(store.docs.get("users:a")).toMatchObject({ kek: "new", rewrappedAt: expect.any(String) });
    expect(await decryptField(field, await v.keyFor("users:a"), aadFor("users", "phone", "a"))).toBe("010-1234-5678");
  });

  it("Cloud KMS REST: encrypt/decrypt 에 AAD·토큰을 싣고, 키 회전 뒤에도 옛 암호문이 풀린다", async () => {
    const kms = fakeKms();
    const w: KeyWrapper = kmsKeyWrapper({ keyName: KEY, token: async () => "tok", fetch: kms.f });
    const store = memoryDekStore();
    const k = await createVault({ wrapper: w, store }).keyFor("users:a");
    const field = await encryptField("홍길동", k, aadFor("users", "name", "a"));
    kms.rotate();
    const k2 = await createVault({ wrapper: w, store }).keyFor("users:a");
    expect(await decryptField(field, k2, aadFor("users", "name", "a"))).toBe("홍길동");
    expect(kms.calls.map((c) => c.op)).toEqual(["encrypt", "decrypt"]);
    expect(kms.calls.every((c) => c.auth === "Bearer tok" && c.body.additionalAuthenticatedData === btoa("dek.users:a"))).toBe(true);
    expect(() => kmsKeyWrapper({ keyName: "not-a-key" })).toThrow(VaultError);
    // AAD 가 다르면 KMS 가 거절 → VaultError
    store.docs.set("users:b", store.docs.get("users:a")!);
    await expect(createVault({ wrapper: w, store }).keyFor("users:b")).rejects.toThrow(/KMS decrypt 실패 \(400\)/);
  });
});

describe("볼트 매일 점검 (가상 데이터)", () => {
  it("로컬 KEK 로 시스템 DEK 를 만들고 가상 문자열 왕복 · AAD 교차 거부", async () => {
    const { fresh } = await import("../helpers");
    fresh();
    process.env.CAREOS_VAULT_KEY = btoa(String.fromCharCode(...globalThis.crypto.getRandomValues(new Uint8Array(32))));
    const { vaultHealth } = await import("@/lib/server/vault");
    expect(await vaultHealth()).toEqual({ ok: true, kek: "local", aadSwapRejected: true });
    delete process.env.CAREOS_VAULT_KEY;
  });
});

import { describe, expect, it } from "vitest";
import { aadFor, decryptField, encryptField, encryptRecord, importKey, loadMasterKey, VaultError, withDecrypted, zeroize } from "@/crypto/vault";

const rawKey = () => globalThis.crypto.getRandomValues(new Uint8Array(32));

describe("crypto/vault (AES-256-GCM 컬럼 암호화)", () => {
  it("암복호 왕복 (문자열·객체·배열)", async () => {
    const key = await importKey(rawKey());
    const aad = aadFor("profiles", "name", "u1");
    for (const v of ["김하늘", { birth: "2023-04-01", order: 2 }, ["DUAL_INCOME", "MULTI_CHILD"]]) {
      const f = await encryptField(v, key, aad);
      expect(await decryptField(f, key, aad)).toEqual(v);
      expect(JSON.stringify(f)).not.toContain("김하늘");
    }
  });

  it("IV 는 12바이트·필드마다 랜덤(재사용 없음), 태그 16바이트를 암호문과 분리 저장", async () => {
    const key = await importKey(rawKey());
    const aad = aadFor("profiles", "phone", "u1");
    const ivs = new Set<string>();
    for (let i = 0; i < 500; i++) {
      const f = await encryptField("010-1234-5678", key, aad);
      ivs.add(f.iv);
      expect(atob(f.iv)).toHaveLength(12);
      expect(atob(f.tag)).toHaveLength(16);
    }
    expect(ivs.size).toBe(500);
  });

  it("AAD 불일치(다른 레코드·컬럼으로 스왑)·태그 변조·다른 키는 복호화 실패", async () => {
    const key = await importKey(rawKey());
    const f = await encryptField("서울 동작구", key, aadFor("profiles", "address", "u1"));
    await expect(decryptField(f, key, aadFor("profiles", "address", "u2"))).rejects.toThrow(VaultError);
    await expect(decryptField(f, key, aadFor("profiles", "name", "u1"))).rejects.toThrow(VaultError);
    const tampered = { ...f, tag: btoa("x".repeat(16)) };
    await expect(decryptField(tampered, key, aadFor("profiles", "address", "u1"))).rejects.toThrow(VaultError);
    await expect(decryptField(f, await importKey(rawKey()), aadFor("profiles", "address", "u1"))).rejects.toThrow(VaultError);
  });

  it("zeroize 후 메모리 0, 키를 가져오면 원시 키 바이트도 지운다", async () => {
    const buf = new Uint8Array([1, 2, 3, 4]);
    zeroize(buf);
    expect([...buf]).toEqual([0, 0, 0, 0]);
    const raw = rawKey();
    await importKey(raw);
    expect(raw.every((b) => b === 0)).toBe(true);
    // 복호화 콜백에는 값만 빌려주고, 끝나면 버퍼를 지운다
    const key = await importKey(rawKey());
    const aad = aadFor("profiles", "incomeBracket", "u1");
    const f = await encryptField("JA0202", key, aad);
    expect(await withDecrypted(f, key, aad, (v) => v.length)).toBe(6);
  });

  it("키는 환경변수에서만, 32바이트가 아니면 거부. AAD 에 점·공백 금지. 대상 컬럼만 암호화", async () => {
    await expect(loadMasterKey({})).rejects.toThrow("CAREOS_VAULT_KEY");
    await expect(importKey(new Uint8Array(16))).rejects.toThrow("32바이트");
    const b64 = btoa(String.fromCharCode(...rawKey()));
    const key = await loadMasterKey({ CAREOS_VAULT_KEY: b64 });
    expect(() => aadFor("profiles", "na.me", "u1")).toThrow(VaultError);
    const rec = await encryptRecord("profiles", "u1", { regionCode: "11590", name: "김하늘", incomeBracket: "JA0202" }, key);
    expect(rec.regionCode).toBe("11590");
    expect(typeof rec.name).toBe("object");
    expect(await decryptField(rec.name as never, key, aadFor("profiles", "name", "u1"))).toBe("김하늘");
  });
});

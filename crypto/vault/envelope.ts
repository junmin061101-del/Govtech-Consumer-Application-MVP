// CareOS 2.0 볼트 키 계층 — 봉투 암호화 (Cloud KMS 기준).
//
//   KEK (Cloud KMS, asia-northeast3, HSM/소프트웨어 보호, 90일 자동 회전)  ← 키 바이트가 KMS 밖으로 나오지 않는다
//    └─ DEK (범위별 AES-256 키: 사용자 1명 = 1개)  ← KMS 로 감싼(wrapped) 형태로만 DB 에 저장
//        └─ 컬럼 암호문 (index.ts: AES-256-GCM, AAD = 테이블.컬럼.레코드ID)
//
// · DEK 를 감쌀 때도 AAD(`dek.<범위>`)를 건다 → 다른 사용자 문서로 옮긴 감싼 키는 풀리지 않는다.
// · KEK 회전: KMS 가 새 버전으로 encrypt 하고, 옛 버전 암호문도 decrypt 된다 → 데이터 재암호화가 필요 없다.
//   필요하면 rewrap() 으로 감싼 DEK 만 새 KEK 버전으로 다시 감싼다 (데이터는 그대로).
// · 탈퇴·삭제 = 그 사용자의 DEK 문서를 지운다 (crypto-shredding: 백업에 남은 암호문도 못 푼다).
// · 이 파일은 WebCrypto 만 쓴다 → 서버(Node 22)·웹·RN(quick-crypto 폴리필) 공통. KMS 호출부는 kms.ts(서버 전용).
import { importKey, KEY_BYTES, VaultError, zeroize } from "./index";

/** KEK 추상화: KMS(운영) / 로컬 AES 키(에뮬레이터·테스트) */
export interface KeyWrapper {
  /** 감싼 키에 남길 KEK 식별자 (KMS 키 리소스 이름 등) */
  readonly id: string;
  wrap(dek: Uint8Array, aad: string): Promise<string>;
  unwrap(wrapped: string, aad: string): Promise<Uint8Array>;
}

/** DB 에 남는 것은 이것뿐 (원시 DEK 는 절대 저장하지 않는다) */
export interface WrappedDek {
  v: 1;
  kek: string;
  wdek: string;
  createdAt: string;
  rewrappedAt?: string;
}

/** 감싼 DEK 저장소 (Firestore 컬렉션 vault_keys 등) */
export interface DekStore {
  get(scope: string): Promise<WrappedDek | null>;
  set(scope: string, v: WrappedDek): Promise<void>;
  delete(scope: string): Promise<void>;
}

const b64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const enc = new TextEncoder();

export const dekAad = (scope: string) => {
  if (!scope || /\s/.test(scope)) throw new VaultError("DEK 범위에 빈 값·공백을 쓸 수 없어요");
  return `dek.${scope}`;
};

/** 로컬 KEK (에뮬레이터·테스트·RN 기기 내 보관용). 운영 서버에서는 KmsKeyWrapper 를 쓴다 */
export function localKeyWrapper(kek: CryptoKey, id = "local"): KeyWrapper {
  return {
    id,
    async wrap(dek, aad) {
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, kek, dek as BufferSource));
      return `${b64(iv)}.${b64(ct)}`;
    },
    async unwrap(wrapped, aad) {
      const [iv, ct] = wrapped.split(".");
      if (!iv || !ct) throw new VaultError("감싼 키 형식이 올바르지 않아요");
      try {
        return new Uint8Array(await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(aad) }, kek, unb64(ct)));
      } catch {
        throw new VaultError("DEK 풀기 실패 (KEK·AAD 불일치)");
      }
    },
  };
}

export interface Vault {
  /** 범위(예: users/<uid> → "users:<uid>")의 데이터 키. 없으면 만든다. 프로세스 안에서 잠깐(ttl) 캐시 */
  keyFor(scope: string): Promise<CryptoKey>;
  /** 감싼 DEK 를 현재 KEK(새 버전·새 키)로 다시 감싼다. 데이터 암호문은 건드리지 않는다 */
  rewrap(scope: string, from?: KeyWrapper): Promise<boolean>;
  /** crypto-shredding: DEK 를 지워 그 범위의 암호문을 영구히 못 풀게 한다 */
  shred(scope: string): Promise<void>;
}

export function createVault(opts: { wrapper: KeyWrapper; store: DekStore; ttlMs?: number; now?: () => number }): Vault {
  const ttl = opts.ttlMs ?? 5 * 60_000;
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { key: CryptoKey; until: number }>();
  const inflight = new Map<string, Promise<CryptoKey>>();

  async function load(scope: string): Promise<CryptoKey> {
    const aad = dekAad(scope);
    const stored = await opts.store.get(scope);
    if (stored) {
      if (stored.v !== 1) throw new VaultError("지원하지 않는 감싼 키 형식이에요");
      return importKey(await opts.wrapper.unwrap(stored.wdek, aad)); // importKey 가 원시 바이트를 0 으로 지운다
    }
    const raw = globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES));
    try {
      const wdek = await opts.wrapper.wrap(raw, aad);
      await opts.store.set(scope, { v: 1, kek: opts.wrapper.id, wdek, createdAt: new Date(now()).toISOString() });
      return await importKey(raw);
    } finally {
      zeroize(raw);
    }
  }

  return {
    async keyFor(scope) {
      const hit = cache.get(scope);
      if (hit && hit.until > now()) return hit.key;
      // 같은 범위를 동시에 처음 부르면 DEK 가 두 개 생기지 않게 한 번만 만든다
      let p = inflight.get(scope);
      if (!p) {
        p = load(scope).finally(() => inflight.delete(scope));
        inflight.set(scope, p);
      }
      const key = await p;
      cache.set(scope, { key, until: now() + ttl });
      return key;
    },
    async rewrap(scope, from = opts.wrapper) {
      const stored = await opts.store.get(scope);
      if (!stored) return false;
      const aad = dekAad(scope);
      const raw = await from.unwrap(stored.wdek, aad);
      try {
        const wdek = await opts.wrapper.wrap(raw, aad);
        await opts.store.set(scope, { ...stored, kek: opts.wrapper.id, wdek, rewrappedAt: new Date(now()).toISOString() });
        return true;
      } finally {
        zeroize(raw);
      }
    },
    async shred(scope) {
      cache.delete(scope);
      await opts.store.delete(scope);
    },
  };
}

export function memoryDekStore(): DekStore & { docs: Map<string, WrappedDek> } {
  const docs = new Map<string, WrappedDek>();
  return {
    docs,
    async get(s) {
      return docs.get(s) ?? null;
    },
    async set(s, v) {
      docs.set(s, v);
    },
    async delete(s) {
      docs.delete(s);
    },
  };
}

// CareOS 2.0 §6.2 컬럼 암호화 — AES-256-GCM, 필드별 IV 12바이트 랜덤, AuthTag 16바이트 분리 저장, AAD = 테이블.컬럼.레코드ID.
// WebCrypto(globalThis.crypto.subtle)만 써서 부모 기기(브라우저·WebView)와 서버(Node 22) 어디서나 같은 코드로 돈다.
// 마스터 키는 코드·DB 에 두지 않는다 (KMS 또는 환경변수 CAREOS_VAULT_KEY, base64 32바이트).

/** 저장 형식. 암호문과 태그를 따로 둔다 */
export interface EncryptedField<T> {
  v: 1;
  alg: "AES-256-GCM";
  iv: string; // base64, 12바이트
  ct: string; // base64, 암호문(태그 제외)
  tag: string; // base64, 16바이트
  /** 타입 표식 (런타임 값 없음) */
  readonly __t?: T;
}

export const IV_BYTES = 12;
export const TAG_BYTES = 16;
export const KEY_BYTES = 32;

/** §6.2 암호화 대상 컬럼 */
export const ENCRYPTED_COLUMNS = ["name", "childBirthDate", "address", "incomeBracket", "phone", "household"] as const;
export type EncryptedColumn = (typeof ENCRYPTED_COLUMNS)[number];

export class VaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultError";
  }
}

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new VaultError("WebCrypto 를 쓸 수 없는 환경이에요");
  return s;
};
const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

/** AAD: 테이블.컬럼.레코드ID — 다른 레코드·컬럼으로 옮긴(스왑한) 암호문은 복호화되지 않는다 */
export function aadFor(table: string, column: string, recordId: string): string {
  for (const [k, v] of Object.entries({ table, column, recordId })) {
    if (!v || /[.\s]/.test(v)) throw new VaultError(`AAD 의 ${k} 에 빈 값·점·공백을 쓸 수 없어요`);
  }
  return `${table}.${column}.${recordId}`;
}

/** 원시 키(32바이트) → AES-GCM 키. 가져온 뒤 원시 바이트는 파기한다 */
export async function importKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== KEY_BYTES) throw new VaultError("마스터 키는 32바이트(AES-256)여야 해요");
  try {
    return await subtle().importKey("raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  } finally {
    zeroize(raw);
  }
}

/** 환경변수(base64)에서 마스터 키를 읽는다. 코드·DB 에 키를 두지 않는다 */
export async function loadMasterKey(env: Record<string, string | undefined> = process.env, name = "CAREOS_VAULT_KEY"): Promise<CryptoKey> {
  const b64 = env[name]?.trim();
  if (!b64) throw new VaultError(`${name} 가 없어요 (KMS 또는 비밀 관리자에서 주입)`);
  return importKey(fromB64(b64));
}

export async function encryptField<T>(value: T, key: CryptoKey, aad: string): Promise<EncryptedField<T>> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = enc.encode(JSON.stringify(value));
  try {
    const out = new Uint8Array(
      await subtle().encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad), tagLength: TAG_BYTES * 8 }, key, plain),
    );
    // WebCrypto 는 암호문 뒤에 태그를 붙여 준다 → 분리해 저장
    return { v: 1, alg: "AES-256-GCM", iv: toB64(iv), ct: toB64(out.subarray(0, out.length - TAG_BYTES)), tag: toB64(out.subarray(out.length - TAG_BYTES)) };
  } finally {
    zeroize(plain);
  }
}

/** 복호화한 평문 바이트를 fn 에 빌려주고, 끝나면 바로 0 으로 지운다 */
export async function withDecrypted<T, R>(field: EncryptedField<T>, key: CryptoKey, aad: string, fn: (value: T) => R | Promise<R>): Promise<R> {
  if (field?.v !== 1 || field.alg !== "AES-256-GCM") throw new VaultError("지원하지 않는 암호문 형식이에요");
  const iv = fromB64(field.iv);
  const tag = fromB64(field.tag);
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new VaultError("IV·태그 길이가 올바르지 않아요");
  const ct = fromB64(field.ct);
  const joined = new Uint8Array(ct.length + TAG_BYTES);
  joined.set(ct);
  joined.set(tag, ct.length);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad), tagLength: TAG_BYTES * 8 }, key, joined));
  } catch {
    // AAD 불일치·태그 변조·다른 키 → 실패해야 한다
    throw new VaultError("복호화 실패 (키·AAD·태그 불일치)");
  } finally {
    zeroize(joined);
  }
  try {
    return await fn(JSON.parse(dec.decode(plain)) as T);
  } finally {
    zeroize(plain);
  }
}

export async function decryptField<T>(field: EncryptedField<T>, key: CryptoKey, aad: string): Promise<T> {
  return withDecrypted(field, key, aad, (v) => v);
}

/** 민감 바이트를 0 으로 덮는다 (Buffer 도 Uint8Array 다) */
export function zeroize(buf: Uint8Array | null | undefined): void {
  buf?.fill(0);
}

/** 레코드의 암호화 대상 컬럼만 암호화한다 (나머지는 그대로) */
export async function encryptRecord<R extends Record<string, unknown>>(
  table: string,
  recordId: string,
  record: R,
  key: CryptoKey,
  columns: readonly string[] = ENCRYPTED_COLUMNS,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { ...record };
  for (const c of columns) {
    if (record[c] !== undefined) out[c] = await encryptField(record[c], key, aadFor(table, c, recordId));
  }
  return out;
}

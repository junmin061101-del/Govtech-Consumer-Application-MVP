// ZIP 안의 파일 하나 읽기 (저장·deflate 만). 원본 데이터 zip 을 그대로 배포해 실행 중에 연다.
import { inflateRawSync } from "node:zlib";

export function zipEntries(buf: Buffer): { name: string; method: number; size: number; offset: number; compressed: number }[] {
  // End of Central Directory (뒤에서부터 찾는다)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ZIP 형식이 아니에요");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("ZIP 목록이 깨졌어요");
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    out.push({ name: buf.toString("utf8", p + 46, p + 46 + nameLen), method, size, offset, compressed });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export function readZipEntry(buf: Buffer, name: string): Buffer {
  const e = zipEntries(buf).find((x) => x.name === name);
  if (!e) throw new Error(`ZIP 에 ${name} 이 없어요`);
  const h = e.offset;
  if (buf.readUInt32LE(h) !== 0x04034b50) throw new Error("ZIP 항목 머리가 깨졌어요");
  const start = h + 30 + buf.readUInt16LE(h + 26) + buf.readUInt16LE(h + 28);
  const data = buf.subarray(start, start + e.compressed);
  const out = e.method === 0 ? Buffer.from(data) : e.method === 8 ? inflateRawSync(data) : null;
  if (!out) throw new Error(`지원하지 않는 압축 방식 ${e.method}`);
  if (out.length !== e.size) throw new Error("ZIP 항목 크기가 맞지 않아요");
  return out;
}

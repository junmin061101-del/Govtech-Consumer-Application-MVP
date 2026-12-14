// 사진·PDF 첨부 — 웹 lib/capture 와 같은 규칙: 사진은 긴 변 1600px 이하 JPEG, base64 70만 자 이하가 되도록 화질을 낮춘다.
// PDF 는 1MB 이하·'%PDF-' 로 시작하는 파일만. 답을 만들 때만 Gemini 로 보내고 CareOS 서버에 저장하지 않는다(대화 기록은 앱 메모리).
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

export const MAX_B64 = 700_000;
export const MAX_PDF_BYTES = 1_000_000;

export interface Shot {
  mimeType: "image/jpeg" | "application/pdf";
  data: string;
  /** 사진 미리보기 (PDF 는 없음) */
  preview?: string;
  name?: string;
}

async function fromImage(uri: string, w: number, h: number): Promise<Shot> {
  const scale = Math.min(1, 1600 / Math.max(w || 1600, h || 1600));
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const ctx = ImageManipulator.manipulate(uri);
    if (scale < 1) ctx.resize({ width: Math.round(w * scale) });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: q, base64: true });
    if (out.base64 && out.base64.length <= MAX_B64) return { mimeType: "image/jpeg", data: out.base64, preview: `data:image/jpeg;base64,${out.base64}` };
  }
  throw new Error("이미지가 너무 커요. 화면 일부만 찍어 주세요");
}

/** 카메라로 찍기 또는 사진 고르기. 취소하면 null */
export async function pickPhoto(from: "camera" | "library"): Promise<Shot | null> {
  const perm = from === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error(from === "camera" ? "카메라 권한이 필요해요. 휴대폰 설정에서 허용해 주세요" : "사진 접근 권한이 필요해요. 휴대폰 설정에서 허용해 주세요");
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, exif: false };
  const r = from === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return fromImage(a.uri, a.width, a.height);
}

/** PDF 고르기 (1MB 이하). 취소하면 null */
export async function pickPdf(): Promise<Shot | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  if ((a.size ?? 0) > MAX_PDF_BYTES) throw new Error("PDF 는 1MB 이하만 올릴 수 있어요. 필요한 쪽만 저장해 올려 주세요");
  const data = await new File(a.uri).base64();
  // '%PDF-' 의 base64 는 'JVBERi0'
  if (!data.startsWith("JVBERi0")) throw new Error("JPG·PNG·WEBP 사진이나 PDF 문서(1MB 이하)만 올릴 수 있어요");
  return { mimeType: "application/pdf", data, name: a.name.slice(0, 60) };
}

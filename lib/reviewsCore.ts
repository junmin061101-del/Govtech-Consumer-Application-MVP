// 시설 리뷰 공통 규칙 (웹 lib/reviews·모바일 앱 공용, 순수 값). Firestore 읽기·쓰기는 각자의 SDK 인스턴스로.
// 규칙은 firestore.rules 의 reviews 와 같아야 한다 (태그 목록·글자 수·문서 ID).

export const REVIEW_TAGS = [
  { id: "kind", label: "선생님이 친절해요" },
  { id: "clean", label: "시설이 깨끗해요" },
  { id: "food", label: "급식·간식이 좋아요" },
  { id: "program", label: "프로그램이 다양해요" },
  { id: "flex", label: "시간 조정이 잘 돼요" },
  { id: "access", label: "오가기 편해요" },
] as const;

export const MAX_TEXT = 500;

export interface Review {
  id: string;
  facilityId: string;
  uid: string;
  nickname: string;
  rating: number;
  text: string;
  tags: string[];
  updatedAt: Date | null;
}

/** 시설당 1인 1리뷰. 문서 ID 로 보장하고 Firestore 규칙이 같은 조건을 검사한다. */
export const reviewId = (facilityId: string, uid: string) => `${facilityId}_${uid}`;

/** 카카오 닉네임이 실명일 수 있어 첫 글자만 보여준다. */
export function maskNickname(nickname: string): string {
  const chars = [...nickname.trim()];
  if (chars.length <= 1) return chars[0] ?? "익명";
  return chars[0] + "*".repeat(Math.min(chars.length - 1, 3));
}

export function summarize(reviews: Pick<Review, "rating">[]) {
  const count = reviews.length;
  const avg = count === 0 ? 0 : reviews.reduce((sum, r) => sum + r.rating, 0) / count;
  return { count, avg };
}

/** Firestore 문서 값 → 화면 값 (updatedAt 은 Timestamp 처럼 toDate() 가 있으면 날짜로) */
export function toReview(id: string, v: Record<string, unknown>): Review {
  const ts = v.updatedAt as { toDate?: () => Date } | null | undefined;
  return {
    id,
    facilityId: String(v.facilityId ?? ""),
    uid: String(v.uid ?? ""),
    nickname: String(v.nickname ?? ""),
    rating: Number(v.rating ?? 0),
    text: (v.text as string) ?? "",
    tags: (v.tags as string[]) ?? [],
    updatedAt: ts?.toDate?.() ?? null,
  };
}

/** 최신순 (방금 쓴 글은 서버 시각이 아직 없어 맨 위) */
export const sortReviews = (list: Review[]) =>
  [...list].sort((a, b) => (b.updatedAt?.getTime() ?? Date.now()) - (a.updatedAt?.getTime() ?? Date.now()));

/** 저장할 문서 값 (updatedAt 은 각 SDK 의 serverTimestamp 로 채운다) */
export function reviewDoc(input: { facilityId: string; uid: string; nickname: string; rating: number; text: string; tags: string[] }) {
  return {
    facilityId: input.facilityId,
    uid: input.uid,
    nickname: input.nickname,
    rating: input.rating,
    text: input.text.trim().slice(0, MAX_TEXT),
    tags: input.tags,
  };
}

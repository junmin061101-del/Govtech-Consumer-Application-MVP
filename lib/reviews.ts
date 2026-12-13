import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { db } from "./firebase";
import { reviewDoc, reviewId, sortReviews, toReview, type Review } from "./reviewsCore";

// 공통 규칙(태그·글자 수·닉네임 가리기·요약)은 모바일 앱과 공유 (lib/reviewsCore)
export { MAX_TEXT, maskNickname, REVIEW_TAGS, reviewId, summarize, type Review } from "./reviewsCore";

export function subscribeReviews(facilityId: string, onData: (reviews: Review[]) => void, onError: (e: Error) => void) {
  // where 하나만 쓰면 복합 색인 없이 동작한다. 정렬은 클라이언트에서 한다.
  const q = query(collection(db(), "reviews"), where("facilityId", "==", facilityId));
  return onSnapshot(q, (snap) => onData(sortReviews(snap.docs.map((d) => toReview(d.id, d.data())))), onError);
}

export function saveReview(input: { facilityId: string; uid: string; nickname: string; rating: number; text: string; tags: string[] }) {
  return setDoc(doc(db(), "reviews", reviewId(input.facilityId, input.uid)), { ...reviewDoc(input), updatedAt: serverTimestamp() });
}

export const deleteReview = (facilityId: string, uid: string) => deleteDoc(doc(db(), "reviews", reviewId(facilityId, uid)));

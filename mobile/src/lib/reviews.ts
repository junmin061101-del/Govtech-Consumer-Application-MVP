// 시설 리뷰 읽기·쓰기 — 웹 lib/reviews 와 같은 Firestore 컬렉션·규칙(firestore.rules), 공통 규칙은 lib/reviewsCore.
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { reviewsCore as RC } from "../shared";
import { db } from "./firebase";

export function subscribeReviews(facilityId: string, onData: (reviews: RC.Review[]) => void, onError: (e: Error) => void) {
  const q = query(collection(db(), "reviews"), where("facilityId", "==", facilityId));
  return onSnapshot(q, (snap) => onData(RC.sortReviews(snap.docs.map((d) => RC.toReview(d.id, d.data())))), onError);
}

export function saveReview(input: { facilityId: string; uid: string; nickname: string; rating: number; text: string; tags: string[] }) {
  return setDoc(doc(db(), "reviews", RC.reviewId(input.facilityId, input.uid)), { ...RC.reviewDoc(input), updatedAt: serverTimestamp() });
}

export const deleteReview = (facilityId: string, uid: string) => deleteDoc(doc(db(), "reviews", RC.reviewId(facilityId, uid)));

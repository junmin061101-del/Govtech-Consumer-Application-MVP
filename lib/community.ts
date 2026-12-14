// 동네 게시판 카테고리 (클라이언트·서버 공용)
export const CATEGORIES = [
  { id: "vacancy", label: "빈자리·대기 정보" },
  { id: "need_care", label: "이 시간에 맡길 곳 찾아요" },
  { id: "question", label: "질문" },
  { id: "free", label: "자유" },
] as const;
export type Category = (typeof CATEGORIES)[number]["id"];

// --- 화면 공통 (웹 app/community · 모바일 앱) ---

/** 목록의 글 하나 (서버 응답) */
export interface PostView {
  id: string;
  nickname: string;
  category: Category;
  title: string;
  body: string;
  need: { day: "weekday" | "sat" | "sun"; start: string; end: string; age: number | null } | null;
  status: "published" | "pending" | "hidden";
  created_at: string;
  mine: boolean;
  reported: boolean;
  like_count: number;
  liked: boolean;
  comment_count: number;
}

/** 댓글 하나 (답글은 replies) */
export interface CommentView {
  id: string;
  parent_id: string | null;
  nickname: string;
  body: string;
  status: "published" | "pending" | "hidden" | "deleted";
  created_at: string;
  mine: boolean;
  reported: boolean;
  by_author: boolean;
  replies: CommentView[];
}

export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? c;
/** 닉네임 첫 글자 ("반짝이는 토끼 116" → "토") */
export const nickInitial = (nick: string) => nick.split(" ")[1]?.[0] ?? nick.slice(0, 1);
/** "방금", "3분 전", "2시간 전", "11월 11일" */
export function timeAgo(iso: string, now = Date.now()) {
  const m = Math.floor((now - Date.parse(iso)) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
/** 공개된 댓글·답글 수 */
export const publishedCount = (list: CommentView[]) =>
  list.reduce((n, c) => n + (c.status === "published" ? 1 : 0) + c.replies.filter((x) => x.status === "published").length, 0);

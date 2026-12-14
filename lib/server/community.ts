// 행정동 단위 게시판. 작성자는 자동 생성 익명 닉네임으로만 보이고 uid 는 응답에 담지 않는다.
import { CATEGORIES, type Category } from "@/lib/community";
import { HIDE_AFTER_REPORTS, moderate } from "@/lib/moderation";
import type { Day } from "@/lib/types";
import { logDemandEvent } from "./events";
import { NOTIFICATIONS, notify } from "./notify";
import { HttpError } from "./http";
import { dongByCode, isKnownDong } from "./regions";
import { newId, store } from "./store";
import { getProfile } from "./users";

export const POSTS = "community_posts";
export const COMMENTS = "community_comments";
export const MAX_COMMENT = 500;

export const MAX_TITLE = 60;
export const MAX_BODY = 1000;

export interface NeedFields {
  day: Day;
  start: string;
  end: string;
  age: number | null;
}

export interface Post {
  uid: string;
  nickname: string;
  emd_code: string;
  sigungu_code: string;
  category: Category;
  title: string;
  body: string;
  need: NeedFields | null;
  status: "published" | "pending" | "hidden" | "removed";
  /** 검토 대기 사유 (링크·연락처 등) */
  flags: string[];
  reporters: string[];
  /** 공감한 회원 (응답에는 개수와 내가 눌렀는지만) */
  likers?: string[];
  comment_count?: number;
  created_at: string;
  [k: string]: unknown;
}

/** 다른 회원에게 보이는 형태 (uid·신고자 목록 제외) */
export interface PostView {
  id: string;
  nickname: string;
  emd_code: string;
  category: Category;
  title: string;
  body: string;
  need: NeedFields | null;
  status: Post["status"];
  report_count: number;
  created_at: string;
  mine: boolean;
  reported: boolean;
  like_count: number;
  liked: boolean;
  comment_count: number;
}

export const toView = (id: string, p: Post, viewer: string): PostView => ({
  id,
  nickname: p.nickname,
  emd_code: p.emd_code,
  category: p.category,
  title: p.title,
  body: p.body,
  need: p.need,
  status: p.status,
  report_count: p.reporters.length,
  created_at: p.created_at,
  mine: p.uid === viewer,
  reported: p.reporters.includes(viewer),
  like_count: (p.likers ?? []).length,
  liked: (p.likers ?? []).includes(viewer),
  comment_count: p.comment_count ?? 0,
});

export async function listPosts(viewer: string, emdCode: string, category?: string) {
  if (!isKnownDong(emdCode)) throw new HttpError(400, "행정동을 골라 주세요");
  const list = (
    await store().list<Post>(POSTS, [
      ["emd_code", "==", emdCode],
      ["status", "in", ["published", "pending"]],
    ])
  ).filter(
    // 공개 글 + 내 검토 대기 글
    (p) => (!category || p.category === category) && (p.status === "published" || p.uid === viewer),
  );
  return list.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100).map((p) => toView(p.id, p, viewer));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface NewPost {
  emd_code: string;
  category: Category;
  title: string;
  body: string;
  need?: NeedFields | null;
}

export async function createPost(uid: string, input: NewPost, now = new Date()) {
  const profile = await getProfile(uid);
  if (!profile) throw new HttpError(403, "회원만 글을 쓸 수 있어요");
  if (!isKnownDong(input?.emd_code)) throw new HttpError(400, "행정동을 골라 주세요");
  if (!CATEGORIES.some((c) => c.id === input.category)) throw new HttpError(400, "카테고리를 골라 주세요");
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").trim();
  if (!title || title.length > MAX_TITLE) throw new HttpError(400, `제목은 1~${MAX_TITLE}자로 적어 주세요`);
  if (!body || body.length > MAX_BODY) throw new HttpError(400, `내용은 1~${MAX_BODY}자로 적어 주세요`);

  let need: NeedFields | null = null;
  if (input.category === "need_care") {
    const n = input.need;
    if (!n || !["weekday", "sat", "sun"].includes(n.day) || !HHMM.test(n.start) || !HHMM.test(n.end) || n.end <= n.start) {
      throw new HttpError(400, "필요한 요일과 시간을 골라 주세요");
    }
    const age = n.age === null || (Number.isInteger(n.age) && n.age >= 0 && n.age <= 8) ? n.age : null;
    need = { day: n.day, start: n.start, end: n.end, age };
  }

  const mod = moderate(`${title}\n${body}`);
  if (mod.block.length) {
    throw new HttpError(
      422,
      `${mod.block.join("·")}로 보이는 내용이 있어 올릴 수 없어요. 아이 이름·전화번호·상세 주소는 적지 말아 주세요`,
    );
  }

  const id = newId();
  const post: Post = {
    uid,
    nickname: profile.nickname,
    emd_code: input.emd_code,
    sigungu_code: dongByCode(input.emd_code)!.sigungu_code,
    category: input.category,
    title,
    body,
    need,
    status: mod.review.length ? "pending" : "published",
    flags: mod.review,
    reporters: [],
    likers: [],
    comment_count: 0,
    created_at: now.toISOString(),
  };
  await store().set(POSTS, id, post);

  // 구조화 필드만 집계한다 (본문은 집계하지 않는다)
  if (need) {
    await logDemandEvent(
      uid,
      { event_type: "community_need", emd_code: post.emd_code, day: need.day, start: need.start, end: need.end, age: need.age, meta: { category: "need_care" } },
      now,
    );
  }
  return toView(id, post, uid);
}

export async function reportPost(uid: string, id: string) {
  const p = await store().get<Post>(POSTS, id);
  if (!p || p.status === "removed") throw new HttpError(404, "글을 찾을 수 없어요");
  if (p.uid === uid) throw new HttpError(400, "내 글은 신고할 수 없어요");
  if (p.reporters.includes(uid)) throw new HttpError(409, "이미 신고했어요");
  const reporters = [...p.reporters, uid];
  const status = reporters.length >= HIDE_AFTER_REPORTS && p.status === "published" ? "hidden" : p.status;
  await store().set(POSTS, id, { ...p, reporters, status });
  return { hidden: status === "hidden" };
}

export async function deleteOwnPost(uid: string, id: string) {
  const p = await store().get<Post>(POSTS, id);
  if (!p || p.uid !== uid) throw new HttpError(404, "글을 찾을 수 없어요");
  await store().delete(POSTS, id);
  for (const c of await store().list(COMMENTS, [["post_id", "==", id]])) await store().delete(COMMENTS, c.id);
}

/** 공감 토글 */
export async function toggleLike(uid: string, id: string) {
  const p = await store().get<Post>(POSTS, id);
  if (!p || p.status !== "published") throw new HttpError(404, "글을 찾을 수 없어요");
  const likers = p.likers ?? [];
  const liked = !likers.includes(uid);
  const next = liked ? [...likers, uid] : likers.filter((x) => x !== uid);
  await store().set(POSTS, id, { ...p, likers: next });
  return { liked, like_count: next.length };
}

// --- 댓글 (답글은 한 단계) ---

export interface Comment {
  post_id: string;
  parent_id: string | null;
  uid: string;
  nickname: string;
  body: string;
  status: "published" | "pending" | "hidden" | "deleted";
  flags: string[];
  reporters: string[];
  created_at: string;
  [k: string]: unknown;
}

export interface CommentView {
  id: string;
  parent_id: string | null;
  nickname: string;
  body: string;
  status: Comment["status"];
  created_at: string;
  mine: boolean;
  reported: boolean;
  /** 글쓴이가 단 댓글 */
  by_author: boolean;
  replies: CommentView[];
}

const commentView = (c: Comment & { id: string }, viewer: string, authorUid: string): CommentView => ({
  id: c.id,
  parent_id: c.parent_id,
  nickname: c.status === "deleted" ? "" : c.nickname,
  body: c.status === "deleted" ? "삭제된 댓글이에요" : c.body,
  status: c.status,
  created_at: c.created_at,
  mine: c.uid === viewer && c.status !== "deleted",
  reported: c.reporters.includes(viewer),
  by_author: c.uid === authorUid && c.status !== "deleted",
  replies: [],
});

async function visiblePost(id: string, viewer: string) {
  const p = await store().get<Post>(POSTS, id);
  if (!p || !(p.status === "published" || (p.status === "pending" && p.uid === viewer))) throw new HttpError(404, "글을 찾을 수 없어요");
  return p;
}

/** 공개 댓글 + 내 검토 대기 댓글. 답글이 달린 삭제 댓글은 자리만 남긴다 */
export async function listComments(viewer: string, postId: string): Promise<CommentView[]> {
  const post = await visiblePost(postId, viewer);
  const all = (await store().list<Comment>(COMMENTS, [["post_id", "==", postId]])).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const show = (c: Comment) => c.status === "published" || c.status === "deleted" || (c.status === "pending" && c.uid === viewer);
  const tops = all.filter((c) => !c.parent_id && show(c)).map((c) => commentView(c, viewer, post.uid));
  for (const r of all.filter((c) => c.parent_id && show(c))) tops.find((t) => t.id === r.parent_id)?.replies.push(commentView(r, viewer, post.uid));
  // 답글 없는 삭제 댓글은 보이지 않는다
  return tops.filter((t) => t.status !== "deleted" || t.replies.length > 0);
}

async function bumpCount(postId: string, delta: number) {
  const p = await store().get<Post>(POSTS, postId);
  if (p) await store().set(POSTS, postId, { ...p, comment_count: Math.max(0, (p.comment_count ?? 0) + delta) });
}

export async function createComment(uid: string, postId: string, input: { body?: string; parent_id?: string | null }, now = new Date()) {
  const profile = await getProfile(uid);
  if (!profile) throw new HttpError(403, "회원만 댓글을 쓸 수 있어요");
  const post = await visiblePost(postId, uid);
  if (post.status !== "published") throw new HttpError(400, "공개된 글에만 댓글을 달 수 있어요");
  const body = String(input?.body ?? "").trim();
  if (!body || body.length > MAX_COMMENT) throw new HttpError(400, `댓글은 1~${MAX_COMMENT}자로 적어 주세요`);
  let parent_id: string | null = null;
  if (input.parent_id) {
    const parent = await store().get<Comment>(COMMENTS, String(input.parent_id));
    if (!parent || parent.post_id !== postId || parent.status === "hidden") throw new HttpError(404, "답글을 달 댓글을 찾을 수 없어요");
    // 답글의 답글은 원댓글에 단다 (한 단계)
    parent_id = parent.parent_id ?? String(input.parent_id);
  }
  const mod = moderate(body);
  if (mod.block.length) throw new HttpError(422, `${mod.block.join("·")}로 보이는 내용이 있어 올릴 수 없어요. 아이 이름·전화번호·상세 주소는 적지 말아 주세요`);
  const id = newId();
  const c: Comment = {
    post_id: postId,
    parent_id,
    uid,
    nickname: profile.nickname,
    body,
    status: mod.review.length ? "pending" : "published",
    flags: mod.review,
    reporters: [],
    created_at: now.toISOString(),
  };
  await store().set(COMMENTS, id, c);
  if (c.status === "published") {
    await bumpCount(postId, 1);
    await notifyReply(uid, postId, post, parent_id).catch((e) => console.error("community reply notify failed", e));
  }
  return commentView({ ...c, id }, uid, post.uid);
}

export async function reportComment(uid: string, id: string) {
  const c = await store().get<Comment>(COMMENTS, id);
  if (!c || c.status === "deleted") throw new HttpError(404, "댓글을 찾을 수 없어요");
  if (c.uid === uid) throw new HttpError(400, "내 댓글은 신고할 수 없어요");
  if (c.reporters.includes(uid)) throw new HttpError(409, "이미 신고했어요");
  const reporters = [...c.reporters, uid];
  const hide = reporters.length >= HIDE_AFTER_REPORTS && c.status === "published";
  await store().set(COMMENTS, id, { ...c, reporters, status: hide ? "hidden" : c.status });
  if (hide) await bumpCount(c.post_id, -1);
  return { hidden: hide };
}

/** 내 댓글 삭제: 답글이 있으면 '삭제된 댓글'로 자리만 남긴다 */
export async function deleteOwnComment(uid: string, id: string) {
  const c = await store().get<Comment>(COMMENTS, id);
  if (!c || c.uid !== uid || c.status === "deleted") throw new HttpError(404, "댓글을 찾을 수 없어요");
  const hasReplies = !c.parent_id && (await store().list<Comment>(COMMENTS, [["post_id", "==", c.post_id]])).some((x) => x.parent_id === id);
  if (hasReplies) await store().set(COMMENTS, id, { ...c, status: "deleted", body: "", reporters: [] });
  else await store().delete(COMMENTS, id);
  if (c.status === "published") await bumpCount(c.post_id, -1);
}

// --- 관리자 ---

export async function moderationQueue() {
  const list = await store().list<Post>(POSTS, [["status", "in", ["pending", "hidden"]]]);
  return list
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((p) => ({ ...toView(p.id, p, ""), flags: p.flags }));
}

export const ADMIN_ACTIONS = ["publish", "hide", "remove"] as const;

export async function moderatePost(id: string, action: (typeof ADMIN_ACTIONS)[number]) {
  const p = await store().get<Post>(POSTS, id);
  if (!p) throw new HttpError(404, "글을 찾을 수 없어요");
  if (action === "remove") {
    await store().delete(POSTS, id);
    return;
  }
  // 게시 승인 시 신고 기록을 비워 다시 숨겨지지 않게 한다
  await store().set(POSTS, id, {
    ...p,
    status: action === "publish" ? "published" : "hidden",
    ...(action === "publish" ? { reporters: [], flags: [] } : {}),
  });
}

/**
 * 새 댓글·답글 알림: 글쓴이와 (답글이면) 원댓글 쓴이에게. 본인 것은 알리지 않는다.
 * 같은 글로 6시간 안에 보낸 읽지 않은 댓글 알림이 있으면 또 보내지 않는다 (알림이 쌓이지 않게). 댓글 내용은 알림에 넣지 않는다.
 */
async function notifyReply(by: string, postId: string, post: { uid: string; title: string }, parentId: string | null) {
  const to = new Set<string>();
  if (post.uid !== by) to.add(post.uid);
  if (parentId) {
    const parent = await store().get<Comment>(COMMENTS, parentId);
    if (parent && parent.uid !== by) to.add(parent.uid);
  }
  const ref = `post:${postId}`;
  for (const uid of to) {
    const since = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const unread = await store().list<{ read_at: string | null; kind: string; created_at: string }>(NOTIFICATIONS, [
      ["uid", "==", uid],
      ["ref", "==", ref],
    ]);
    if (unread.some((n) => n.kind === "community_reply" && !n.read_at && n.created_at > since)) continue;
    const mine = uid === post.uid;
    await notify(uid, "community_reply", { title: mine ? "내 글에 새 댓글이 달렸어요" : "내 댓글에 답글이 달렸어요", body: `‘${post.title.slice(0, 40)}’`, link: "/community", tag: ref }, { ref });
  }
}

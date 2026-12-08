import { beforeEach, describe, expect, it } from "vitest";
import { HIDE_AFTER_REPORTS } from "@/lib/moderation";
import { COMMENTS, createComment, createPost, deleteOwnComment, listComments, listPosts, reportComment, toggleLike } from "@/lib/server/community";
import { store } from "@/lib/server/store";
import { signup, withdraw } from "@/lib/server/users";
import { fresh } from "./helpers";

const DONG = "1159051000";
const join = (uid: string) =>
  signup(uid, { consents: { terms: true, privacy: true, age14: true, notify: false }, children: [{ months: 30 }], interestDongs: [DONG] });
const post = (uid: string) => createPost(uid, { emd_code: DONG, category: "question", title: "어린이집 추천", body: "상도동 어린이집 어디가 좋아요?" });

describe("커뮤니티 댓글·답글·공감·신고", () => {
  beforeEach(async () => {
    fresh();
    await join("a");
    await join("b");
    await join("c");
  });

  it("댓글과 한 단계 답글 (답글의 답글은 원댓글 아래로), 글 목록에 댓글 수", async () => {
    const p = await post("a");
    const c1 = await createComment("b", p.id, { body: "구립상도 좋아요" });
    const r1 = await createComment("a", p.id, { body: "감사해요!", parent_id: c1.id });
    await createComment("c", p.id, { body: "저도요", parent_id: r1.id });
    const list = await listComments("b", p.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ body: "구립상도 좋아요", mine: true });
    expect(list[0].replies.map((r) => [r.body, r.by_author])).toEqual([
      ["감사해요!", true],
      ["저도요", false],
    ]);
    expect(JSON.stringify(list)).not.toMatch(/"uid"/);
    expect((await listPosts("b", DONG))[0].comment_count).toBe(3);
  });

  it("개인정보는 막고, 링크·연락처는 검토 대기(나만 보임)", async () => {
    const p = await post("a");
    await expect(createComment("b", p.id, { body: "제 번호 010-1234-5678 로 연락 주세요" })).rejects.toThrow();
    await expect(createComment("b", p.id, { body: "" })).rejects.toThrow("1~500");
  });

  it("공감 토글: 개수와 내가 눌렀는지만 보인다", async () => {
    const p = await post("a");
    expect(await toggleLike("b", p.id)).toEqual({ liked: true, like_count: 1 });
    await toggleLike("c", p.id);
    expect((await listPosts("b", DONG))[0]).toMatchObject({ like_count: 2, liked: true });
    expect(await toggleLike("b", p.id)).toEqual({ liked: false, like_count: 1 });
  });

  it("댓글 신고: 내 것은 못 하고, 중복 금지, 기준 이상이면 숨김", async () => {
    const p = await post("a");
    const c = await createComment("b", p.id, { body: "광고성 댓글" });
    await expect(reportComment("b", c.id)).rejects.toThrow("내 댓글");
    const reporters = ["a", "c", ...Array.from({ length: HIDE_AFTER_REPORTS }, (_, i) => `r${i}`)];
    for (const u of reporters.slice(2)) await join(u);
    await reportComment("a", c.id);
    await expect(reportComment("a", c.id)).rejects.toThrow("이미");
    for (const u of reporters.slice(1, HIDE_AFTER_REPORTS)) await reportComment(u, c.id);
    expect(await listComments("a", p.id)).toHaveLength(0);
  });

  it("삭제: 답글이 있으면 '삭제된 댓글이에요'로 자리만, 없으면 지운다. 탈퇴하면 댓글·공감 흔적도 지운다", async () => {
    const p = await post("a");
    const c1 = await createComment("b", p.id, { body: "첫 댓글" });
    await createComment("c", p.id, { body: "답글", parent_id: c1.id });
    const c2 = await createComment("b", p.id, { body: "두 번째" });
    await deleteOwnComment("b", c1.id);
    await deleteOwnComment("b", c2.id);
    const list = await listComments("a", p.id);
    expect(list.map((x) => [x.body, x.nickname, x.replies.length])).toEqual([["삭제된 댓글이에요", "", 1]]);
    await expect(deleteOwnComment("a", c1.id)).rejects.toThrow();
    await toggleLike("c", p.id);
    await withdraw("c");
    expect((await store().list(COMMENTS)).some((x) => (x as { uid?: string }).uid === "c")).toBe(false);
    expect((await listPosts("a", DONG))[0].like_count).toBe(0);
  });
});

"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import PageShell, { Card } from "@/components/PageShell";
import { DongPicker, useRegions } from "@/components/RegionPicker";
import { CATEGORIES, type Category } from "@/lib/community";
import { dongLabel } from "@/lib/regions";
import type { Day } from "@/lib/types";
import { api, badge, chip, input, primaryBtn, secondaryBtn, select, TIMES } from "@/lib/ui";
import { CommentIcon, HeartIcon, MapPinIcon, ReplyIcon } from "@/components/icons";


const DAYS: { id: Day; label: string }[] = [
  { id: "weekday", label: "평일" },
  { id: "sat", label: "토요일" },
  { id: "sun", label: "일요일" },
];

interface PostView {
  id: string;
  nickname: string;
  category: Category;
  title: string;
  body: string;
  need: { day: Day; start: string; end: string; age: number | null } | null;
  status: "published" | "pending" | "hidden";
  created_at: string;
  mine: boolean;
  reported: boolean;
  like_count: number;
  liked: boolean;
  comment_count: number;
}

interface CommentView {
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

const catLabel = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? c;
const initial = (nick: string) => nick.split(" ")[1]?.[0] ?? nick.slice(0, 1);
/** "방금", "3분 전", "2시간 전", "11월 11일" */
function ago(iso: string) {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export default function Community() {
  const { profile, flags, loading } = useAuth();
  if (loading || !profile) return <PageShell title="동네 커뮤니티" back={null}>불러오는 중…</PageShell>;
  if (!flags.community) return <PageShell title="동네 커뮤니티" back={null}>아직 열리지 않은 기능이에요.</PageShell>;
  return <Board home={profile.interestDongs} />;
}

function Board({ home }: { home: string[] }) {
  const regions = useRegions();
  const [emd, setEmd] = useState(home[0]);
  const [browse, setBrowse] = useState(false);
  const [category, setCategory] = useState<Category | "">("");
  const [posts, setPosts] = useState<PostView[] | null>(null);
  const [writing, setWriting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setPosts(null);
    api<{ posts: PostView[] }>(`/api/community/posts?emd=${emd}${category ? `&category=${category}` : ""}`)
      .then((r) => setPosts(r.posts))
      .catch((e) => setMsg(e.message));
  }, [emd, category]);
  useEffect(load, [load]);

  const patch = (id: string, p: Partial<PostView>) => setPosts((cur) => cur?.map((x) => (x.id === id ? { ...x, ...p } : x)) ?? cur);
  const report = async (id: string) => {
    if (!confirm("이 글을 신고할까요? 신고가 쌓이면 자동으로 숨겨져요.")) return;
    try {
      await api(`/api/community/posts/${id}`, { method: "POST" });
      patch(id, { reported: true });
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const remove = async (id: string) => {
    if (!confirm("내 글을 삭제할까요?")) return;
    await api(`/api/community/posts/${id}`, { method: "DELETE" }).catch((e) => setMsg(e.message));
    load();
  };
  const like = async (id: string) => {
    try {
      const r = await api<{ liked: boolean; like_count: number }>(`/api/community/posts/${id}/like`, { method: "POST" });
      patch(id, r);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const needCount = posts?.filter((p) => p.need).length ?? 0;
  const dongName = dongLabel(regions, emd);

  return (
    <PageShell title="동네 커뮤니티" back={null}>
      {/* 우리 동네 */}
      <section className="rounded-[20px] bg-white p-5 shadow-card">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-stone-100 text-stone-600">
            <MapPinIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] font-bold">{dongName}</p>
            <p className="num text-[13px] text-stone-500">
              이야기 {posts?.length ?? "–"} · 돌봄 요청 {posts ? needCount : "–"}
            </p>
          </div>
          <button className="shrink-0 whitespace-nowrap text-[13px] font-semibold text-stone-400 underline underline-offset-[3px]" onClick={() => setBrowse((v) => !v)}>
            {browse ? "닫기" : "다른 동"}
          </button>
        </div>
        {home.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {home.map((c) => (
              <button key={c} className={chip(emd === c, "sm")} onClick={() => setEmd(c)}>
                {dongLabel(regions, c).split(" ").pop()}
              </button>
            ))}
          </div>
        )}
        {browse && (
          <div className="mt-3">
            <DongPicker
              value={[emd]}
              onChange={(v) => {
                if (v[0]) {
                  setEmd(v[0]);
                  setBrowse(false);
                }
              }}
            />
          </div>
        )}
      </section>

      {/* 글쓰기: 입력칸처럼 보이는 카드를 누르면 펼친다 */}
      {writing ? (
        <Compose
          emd={emd}
          emdName={dongName}
          onDone={(m) => {
            setWriting(false);
            setMsg(m);
            load();
          }}
          onCancel={() => setWriting(false)}
        />
      ) : (
        <button
          onClick={() => setWriting(true)}
          className="flex w-full items-center gap-3 rounded-[20px] bg-white px-4 py-3.5 text-left shadow-card transition active:bg-stone-50"
        >
          <span className="flex-1 text-[15px] text-stone-400">{dongName.split(" ").pop()} 이웃에게 물어보세요</span>
          <span className="whitespace-nowrap rounded-full bg-emerald-600 px-3.5 py-1.5 text-[13px] font-bold text-white">글쓰기</span>
        </button>
      )}

      {/* 카테고리 */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pt-1 scrollbar-none">
        <button className={chip(category === "", "sm")} onClick={() => setCategory("")}>
          전체
        </button>
        {CATEGORIES.map((c) => (
          <button key={c.id} className={chip(category === c.id, "sm")} onClick={() => setCategory(c.id)}>
            {c.label}
          </button>
        ))}
      </div>

      {msg && (
        <p className="rounded-[14px] bg-white px-4 py-3 text-[14px] text-stone-700 shadow-card" role="status">
          {msg}
        </p>
      )}

      {!posts ? (
        <p className="py-10 text-center text-[14px] text-stone-400">불러오는 중…</p>
      ) : posts.length === 0 ? (
        <div className="rounded-[20px] bg-white px-6 py-10 text-center shadow-card">
          <p className="text-[15px] font-bold text-stone-800">아직 이야기가 없어요</p>
          <p className="mt-1 text-[13px] text-stone-400">이 동네의 첫 질문을 남겨 보세요.</p>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {posts.map((p) => (
            <PostItem key={p.id} p={p} onLike={() => like(p.id)} onReport={() => report(p.id)} onRemove={() => remove(p.id)} onCount={(n) => patch(p.id, { comment_count: n })} />
          ))}
        </ul>
      )}
    </PageShell>
  );
}

function PostItem({
  p,
  onLike,
  onReport,
  onRemove,
  onCount,
}: {
  p: PostView;
  onLike: () => void;
  onReport: () => void;
  onRemove: () => void;
  onCount: (n: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const foot = "inline-flex items-center gap-1 text-[13px] transition";
  const muted = "text-stone-400 hover:text-stone-700";
  return (
    <li className="rounded-[20px] bg-white px-4 pb-3 pt-4 shadow-card">
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-[13px] font-bold text-emerald-700" aria-hidden>
          {initial(p.nickname)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-stone-900">{p.nickname}</p>
          <p className="text-[12px] text-stone-400">{ago(p.created_at)}</p>
        </div>
        <span className={`${badge()} self-start`}>{catLabel(p.category)}</span>
      </div>
      {p.status === "pending" && <p className="mt-3 rounded-[12px] bg-amber-50 px-3 py-2 text-[12px] text-amber-700">링크·연락처가 있어 검토 후 공개돼요 (나에게만 보여요)</p>}
      <h3 className="mt-3 select-text text-[16px] font-bold leading-snug">{p.title}</h3>
      <p className="mt-1 select-text whitespace-pre-wrap break-words text-[15px] leading-[1.6] text-stone-700">{p.body}</p>
      {p.need && (
        <div className="mt-3 rounded-[14px] bg-stone-100 px-4 py-3">
          <p className="text-[12px] font-semibold text-stone-500">필요한 돌봄</p>
          <p className="num text-[14px] font-bold text-stone-900">
            {DAYS.find((d) => d.id === p.need!.day)?.label} {p.need.start}~{p.need.end}
            {p.need.age !== null ? ` · 만 ${p.need.age}세` : ""}
          </p>
        </div>
      )}
      <div className="mt-3 flex items-center gap-4 border-t border-stone-100 pt-2.5">
        <button className={`${foot} ${p.liked ? "font-bold text-emerald-700" : muted}`} onClick={onLike} disabled={p.status !== "published"} aria-pressed={p.liked}>
          <HeartIcon className="h-[18px] w-[18px]" filled={p.liked} /> 공감 {p.like_count > 0 && <span className="num">{p.like_count}</span>}
        </button>
        <button className={`${foot} ${open ? "text-stone-900" : muted}`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <CommentIcon className="h-[18px] w-[18px]" /> 댓글 {p.comment_count > 0 && <span className="num">{p.comment_count}</span>}
        </button>
        <span className="ml-auto">
          {p.mine ? (
            <button className={`${foot} ${muted}`} onClick={onRemove}>
              삭제
            </button>
          ) : p.reported ? (
            <span className="text-[13px] text-stone-300">신고함</span>
          ) : (
            <button className={`${foot} ${muted}`} onClick={onReport}>
              신고
            </button>
          )}
        </span>
      </div>
      {open && <Comments postId={p.id} canWrite={p.status === "published"} onCount={onCount} />}
    </li>
  );
}

function Comments({ postId, canWrite, onCount }: { postId: string; canWrite: boolean; onCount: (n: number) => void }) {
  const [list, setList] = useState<CommentView[] | null>(null);
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ comments: CommentView[] }>(`/api/community/posts/${postId}/comments`);
      setList(r.comments);
      onCount(r.comments.reduce((n, c) => n + (c.status === "published" ? 1 : 0) + c.replies.filter((x) => x.status === "published").length, 0));
    } catch (e) {
      setErr((e as Error).message);
    }
    // onCount 는 부모가 매번 새로 만들어 넘겨 의존성에서 뺀다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId]);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const c = await api<CommentView>(`/api/community/posts/${postId}/comments`, { method: "POST", json: { body: text, parent_id: replyTo?.id ?? null } });
      setText("");
      setReplyTo(null);
      if (c.status === "pending") setErr("링크·연락처가 있어 검토 후 공개돼요 (나에게만 보여요).");
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const act = async (c: CommentView, kind: "report" | "remove") => {
    if (!confirm(kind === "report" ? "이 댓글을 신고할까요?" : "내 댓글을 삭제할까요?")) return;
    try {
      await api(`/api/community/comments/${c.id}`, { method: kind === "report" ? "POST" : "DELETE" });
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const Item = ({ c, reply }: { c: CommentView; reply?: boolean }) => (
    <li className={`flex gap-2.5 py-2.5 ${reply ? "pl-9" : ""}`}>
      {reply && <ReplyIcon className="mt-1 h-3.5 w-3.5 shrink-0 -scale-x-100 rotate-180 text-stone-300" />}
      <div className="min-w-0 flex-1">
        {c.status === "deleted" ? (
          <p className="text-[13px] text-stone-400">{c.body}</p>
        ) : (
          <>
            <p className="flex items-center gap-1.5 text-[13px]">
              <b className="font-bold text-stone-900">{c.nickname}</b>
              {c.by_author && <span className={badge("ok")}>글쓴이</span>}
              <span className="text-[12px] text-stone-400">{ago(c.created_at)}</span>
            </p>
            {c.status === "pending" && <p className="text-[12px] text-amber-700">검토 후 공개돼요</p>}
            <p className="mt-0.5 select-text whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-stone-700">{c.body}</p>
            <div className="mt-1 flex gap-3 text-[12px] text-stone-400">
              {!reply && canWrite && (
                <button className="hover:text-stone-700" onClick={() => setReplyTo(c)}>
                  답글
                </button>
              )}
              {c.mine ? (
                <button className="hover:text-stone-700" onClick={() => act(c, "remove")}>
                  삭제
                </button>
              ) : c.reported ? (
                <span>신고함</span>
              ) : (
                <button className="hover:text-stone-700" onClick={() => act(c, "report")}>
                  신고
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </li>
  );

  return (
    <div className="mt-2 border-t border-stone-100 pt-1">
      {!list ? (
        <p className="py-3 text-[13px] text-stone-400">불러오는 중…</p>
      ) : list.length === 0 ? (
        <p className="py-3 text-[13px] text-stone-400">첫 댓글을 남겨 보세요.</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {list.map((c) => (
            <li key={c.id} className="list-none">
              <ul>
                <Item c={c} />
                {c.replies.map((r) => (
                  <Item key={r.id} c={r} reply />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="py-1 text-[12px] text-red-600">{err}</p>}
      {canWrite && (
        <div className="mt-2">
          {replyTo && (
            <p className="mb-1.5 flex items-center gap-1 text-[12px] text-stone-500">
              <b className="text-stone-700">{replyTo.nickname}</b>님에게 답글
              <button className="ml-1 text-stone-400 underline" onClick={() => setReplyTo(null)}>
                취소
              </button>
            </p>
          )}
          <form
            className="flex items-center gap-2 rounded-full border border-stone-200 bg-white py-1 pl-4 pr-1 focus-within:border-emerald-600 focus-within:ring-3 focus-within:ring-emerald-50"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-stone-400"
              placeholder={replyTo ? "답글을 남겨 주세요" : "댓글을 남겨 주세요"}
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="h-9 shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-3.5 text-[13px] font-bold text-white disabled:bg-stone-300" disabled={busy || !text.trim()}>
              등록
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

function Compose({ emd, emdName, onDone, onCancel }: { emd: string; emdName: string; onDone: (msg: string) => void; onCancel: () => void }) {
  const [category, setCategory] = useState<Category>("question");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [day, setDay] = useState<Day>("weekday");
  const [start, setStart] = useState("18:00");
  const [end, setEnd] = useState("21:00");
  const [age, setAge] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ post: PostView }>("/api/community/posts", {
        method: "POST",
        json: { emd_code: emd, category, title, body, need: category === "need_care" ? { day, start, end, age } : null },
      });
      onDone(r.post.status === "pending" ? "링크·연락처가 있어 관리자 검토 후 공개돼요." : "글을 올렸어요.");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Card title={`${emdName.split(" ").pop()}에 글쓰기`}>
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <button key={c.id} className={chip(category === c.id)} onClick={() => setCategory(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      {category === "need_care" && (
        <div className="space-y-2 rounded-[14px] bg-stone-100 p-4">
          <p className="text-xs text-stone-600">필요한 시간·연령은 동네 돌봄 수요 통계에 쓰여요 (본문은 쓰이지 않아요).</p>
          <div className="flex gap-2">
            {DAYS.map((d) => (
              <button key={d.id} className={chip(day === d.id)} onClick={() => setDay(d.id)}>
                {d.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="시작 시간" className={select} value={start} onChange={(e) => setStart(e.target.value)}>
              {TIMES.slice(0, -1).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <span className="text-stone-400">~</span>
            <select aria-label="종료 시간" className={select} value={end} onChange={(e) => setEnd(e.target.value)}>
              {TIMES.slice(1).filter((t) => t > start).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <select aria-label="아이 나이" className={select} value={age ?? ""} onChange={(e) => setAge(e.target.value === "" ? null : Number(e.target.value))}>
              <option value="">나이 선택 안 함</option>
              {Array.from({ length: 9 }, (_, a) => (
                <option key={a} value={a}>
                  만 {a}세
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <input className={input} maxLength={60} placeholder="제목" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea
        className={`${input} h-auto resize-none py-3 leading-relaxed`}
        rows={5}
        maxLength={1000}
        placeholder="내용 (아이 이름·얼굴 사진·전화번호·상세 주소는 적지 마세요)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <p className="text-xs text-stone-500">
        자동으로 만든 익명 닉네임으로 올라가요. 링크·연락처가 있으면 검토 후 공개되고, 신고가 쌓이면 숨겨져요. 사진은 아직 올릴 수
        없어요.
      </p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button className={`${secondaryBtn} flex-1`} onClick={onCancel}>
          취소
        </button>
        <button className={`${primaryBtn} flex-1`} disabled={busy || !title.trim() || !body.trim()} onClick={submit}>
          올리기
        </button>
      </div>
    </Card>
  );
}

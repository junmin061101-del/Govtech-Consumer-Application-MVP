// 동네 커뮤니티 — 웹 app/community 와 같은 API·문구·순서: 우리 동네(관심 동·다른 동) → 글쓰기 → 분류 → 글 목록(공감·댓글·신고·삭제) → 댓글·답글.
// 링크·연락처가 있으면 검토 후 공개(나에게만 보임), 신고가 쌓이면 숨김. 필요한 돌봄 시간·나이는 동네 수요 통계에 쓰인다(본문은 안 씀).
import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Icon, IconText } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { DongPicker } from "../../components/DongPicker";
import { Badge } from "../../components/ResultList";
import { api } from "../../lib/api";
import { useRegions } from "../../lib/regions";
import { color, radius, shadow } from "../../lib/theme";
import { Chip, Input, PrimaryButton, SecondaryButton } from "../../ui";
import { PageShell } from "../../ui/PageShell";
import { Select } from "../../ui/Select";
import { community as CM, regions as R, uiClasses as UI, type types as T } from "../../shared";

const DAYS: { id: T.Day; label: string }[] = [
  { id: "weekday", label: "평일" },
  { id: "sat", label: "토요일" },
  { id: "sun", label: "일요일" },
];
const confirm = (title: string, ok: string, run: () => void) =>
  Alert.alert(title, undefined, [
    { text: "취소", style: "cancel" },
    { text: ok, style: "destructive", onPress: run },
  ]);

export default function CommunityTab() {
  const { profile, flags, loading } = useAuth();
  if (loading || !profile)
    return (
      <PageShell title="동네 커뮤니티">
        <Text style={{ color: color.muted }}>불러오는 중…</Text>
      </PageShell>
    );
  if (!flags.community)
    return (
      <PageShell title="동네 커뮤니티">
        <Text style={{ color: color.muted }}>아직 열리지 않은 기능이에요.</Text>
      </PageShell>
    );
  return <Board home={profile.interestDongs} />;
}

function Board({ home }: { home: string[] }) {
  const regions = useRegions();
  const [emd, setEmd] = useState(home[0]);
  const [browse, setBrowse] = useState(false);
  const [category, setCategory] = useState<CM.Category | "">("");
  const [posts, setPosts] = useState<CM.PostView[] | null>(null);
  const [writing, setWriting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(() => {
    setPosts(null);
    return api<{ posts: CM.PostView[] }>(`/api/community/posts?emd=${emd}${category ? `&category=${category}` : ""}`)
      .then((r) => setPosts(r.posts))
      .catch((e: Error) => setMsg(e.message));
  }, [emd, category]);
  useEffect(() => {
    void load();
  }, [load]);

  const patch = (id: string, p: Partial<CM.PostView>) => setPosts((cur) => cur?.map((x) => (x.id === id ? { ...x, ...p } : x)) ?? cur);
  const report = (id: string) =>
    confirm("이 글을 신고할까요? 신고가 쌓이면 자동으로 숨겨져요.", "신고", async () => {
      try {
        await api(`/api/community/posts/${id}`, { method: "POST" });
        patch(id, { reported: true });
      } catch (e) {
        setMsg((e as Error).message);
      }
    });
  const remove = (id: string) =>
    confirm("내 글을 삭제할까요?", "삭제", async () => {
      await api(`/api/community/posts/${id}`, { method: "DELETE" }).catch((e: Error) => setMsg(e.message));
      void load();
    });
  const like = async (id: string) => {
    try {
      patch(id, await api<{ liked: boolean; like_count: number }>(`/api/community/posts/${id}/like`, { method: "POST" }));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  const needCount = posts?.filter((p) => p.need).length ?? 0;
  const dongName = R.dongLabel(regions, emd);

  return (
    <PageShell
      title="동네 커뮤니티"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void load().finally(() => setRefreshing(false));
      }}
    >
      {/* 우리 동네 */}
      <View style={st.card}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={st.icon}>
            <Icon name="pin" tint={color.sub} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "700", color: color.ink }}>
              {dongName}
            </Text>
            <Text style={{ fontSize: 13, color: color.muted }}>
              이야기 {posts?.length ?? "–"} · 돌봄 요청 {posts ? needCount : "–"}
            </Text>
          </View>
          <Text accessibilityRole="button" onPress={() => setBrowse((v) => !v)} style={st.other}>
            {browse ? "닫기" : "다른 동"}
          </Text>
        </View>
        {home.length > 1 && (
          <View style={{ marginTop: 16, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {home.map((c) => (
              <Chip key={c} sm label={R.dongLabel(regions, c).split(" ").pop() ?? c} on={emd === c} onPress={() => setEmd(c)} />
            ))}
          </View>
        )}
        {browse && (
          <View style={{ marginTop: 12 }}>
            <DongPicker
              value={[emd]}
              onChange={(v) => {
                if (v[0]) {
                  setEmd(v[0]);
                  setBrowse(false);
                }
              }}
            />
          </View>
        )}
      </View>

      {writing ? (
        <Compose
          emd={emd}
          emdName={dongName}
          onDone={(m) => {
            setWriting(false);
            setMsg(m);
            void load();
          }}
          onCancel={() => setWriting(false)}
        />
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setWriting(true)} style={[st.card, st.write]}>
          <Text style={{ flex: 1, fontSize: 15, color: color.faint }}>{dongName.split(" ").pop()} 이웃에게 물어보세요</Text>
          <Text style={st.writeBtn}>글쓰기</Text>
        </Pressable>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 4 }}>
        <Chip sm label="전체" on={category === ""} onPress={() => setCategory("")} />
        {CM.CATEGORIES.map((c) => (
          <Chip key={c.id} sm label={c.label} on={category === c.id} onPress={() => setCategory(c.id)} />
        ))}
      </ScrollView>

      {msg && (
        <Text accessibilityLiveRegion="polite" style={[st.card, { paddingVertical: 12, paddingHorizontal: 16, fontSize: 14, color: color.text }]}>
          {msg}
        </Text>
      )}

      {!posts ? (
        <Text style={{ paddingVertical: 40, textAlign: "center", fontSize: 14, color: color.faint }}>불러오는 중…</Text>
      ) : posts.length === 0 ? (
        <View style={[st.card, { paddingVertical: 40, alignItems: "center" }]}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: "#292524" }}>아직 이야기가 없어요</Text>
          <Text style={{ marginTop: 4, fontSize: 13, color: color.faint }}>이 동네의 첫 질문을 남겨 보세요.</Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {posts.map((p) => (
            <PostItem key={p.id} p={p} onLike={() => void like(p.id)} onReport={() => report(p.id)} onRemove={() => remove(p.id)} onCount={(n) => patch(p.id, { comment_count: n })} />
          ))}
        </View>
      )}
    </PageShell>
  );
}

function PostItem({ p, onLike, onReport, onRemove, onCount }: { p: CM.PostView; onLike: () => void; onReport: () => void; onRemove: () => void; onCount: (n: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[st.card, { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={st.avatar}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: color.primaryDark }}>{CM.nickInitial(p.nickname)}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "700", color: color.ink }}>
            {p.nickname}
          </Text>
          <Text style={{ fontSize: 12, color: color.faint }}>{CM.timeAgo(p.created_at)}</Text>
        </View>
        <Badge>{CM.categoryLabel(p.category)}</Badge>
      </View>
      {p.status === "pending" && <Text style={st.pending}>링크·연락처가 있어 검토 후 공개돼요 (나에게만 보여요)</Text>}
      <Text selectable style={{ marginTop: 12, fontSize: 16, fontWeight: "700", lineHeight: 22, color: color.ink }}>
        {p.title}
      </Text>
      <Text selectable style={{ marginTop: 4, fontSize: 15, lineHeight: 24, color: color.text }}>
        {p.body}
      </Text>
      {p.need && (
        <View style={st.need}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: color.muted }}>필요한 돌봄</Text>
          <Text style={{ fontSize: 14, fontWeight: "700", color: color.ink }}>
            {DAYS.find((d) => d.id === p.need!.day)?.label} {p.need.start}~{p.need.end}
            {p.need.age !== null ? ` · 만 ${p.need.age}세` : ""}
          </Text>
        </View>
      )}
      <View style={st.foot}>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: p.liked, disabled: p.status !== "published" }} disabled={p.status !== "published"} onPress={onLike}>
          <IconText icon="heart" size={18} filled={p.liked} gap={4} tint={p.liked ? color.primaryDark : color.faint} textStyle={[st.footText, p.liked && { fontWeight: "700", color: color.primaryDark }]}>
            공감 {p.like_count > 0 ? p.like_count : ""}
          </IconText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)}>
          <IconText icon="comment" size={18} gap={4} tint={open ? color.ink : color.faint} textStyle={[st.footText, open && { color: color.ink }]}>
            댓글 {p.comment_count > 0 ? p.comment_count : ""}
          </IconText>
        </Pressable>
        <View style={{ marginLeft: "auto" }}>
          {p.mine ? (
            <Text accessibilityRole="button" onPress={onRemove} style={st.footText}>
              삭제
            </Text>
          ) : p.reported ? (
            <Text style={[st.footText, { color: "#d6d3d1" }]}>신고함</Text>
          ) : (
            <Text accessibilityRole="button" onPress={onReport} style={st.footText}>
              신고
            </Text>
          )}
        </View>
      </View>
      {open && <Comments postId={p.id} canWrite={p.status === "published"} onCount={onCount} />}
    </View>
  );
}

function Comments({ postId, canWrite, onCount }: { postId: string; canWrite: boolean; onCount: (n: number) => void }) {
  const [list, setList] = useState<CM.CommentView[] | null>(null);
  const [replyTo, setReplyTo] = useState<CM.CommentView | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await api<{ comments: CM.CommentView[] }>(`/api/community/posts/${postId}/comments`);
      setList(r.comments);
      onCount(CM.publishedCount(r.comments));
    } catch (e) {
      setErr((e as Error).message);
    }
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
      const c = await api<CM.CommentView>(`/api/community/posts/${postId}/comments`, { method: "POST", json: { body: text, parent_id: replyTo?.id ?? null } });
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
  const act = (c: CM.CommentView, kind: "report" | "remove") =>
    confirm(kind === "report" ? "이 댓글을 신고할까요?" : "내 댓글을 삭제할까요?", kind === "report" ? "신고" : "삭제", async () => {
      try {
        await api(`/api/community/comments/${c.id}`, { method: kind === "report" ? "POST" : "DELETE" });
        await load();
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  const Item = ({ c, reply }: { c: CM.CommentView; reply?: boolean }) => (
    <View style={[{ flexDirection: "row", gap: 10, paddingVertical: 10 }, reply && { paddingLeft: 36 }]}>
      {reply && <Text style={{ color: "#d6d3d1" }}>↳</Text>}
      <View style={{ flex: 1, minWidth: 0 }}>
        {c.status === "deleted" ? (
          <Text style={{ fontSize: 13, color: color.faint }}>{c.body}</Text>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: color.ink }}>{c.nickname}</Text>
              {c.by_author && <Badge tone="ok">글쓴이</Badge>}
              <Text style={{ fontSize: 12, color: color.faint }}>{CM.timeAgo(c.created_at)}</Text>
            </View>
            {c.status === "pending" && <Text style={{ fontSize: 12, color: color.warn }}>검토 후 공개돼요</Text>}
            <Text selectable style={{ marginTop: 2, fontSize: 14, lineHeight: 22, color: color.text }}>
              {c.body}
            </Text>
            <View style={{ marginTop: 4, flexDirection: "row", gap: 12 }}>
              {!reply && canWrite && (
                <Text accessibilityRole="button" onPress={() => setReplyTo(c)} style={st.small}>
                  답글
                </Text>
              )}
              {c.mine ? (
                <Text accessibilityRole="button" onPress={() => act(c, "remove")} style={st.small}>
                  삭제
                </Text>
              ) : c.reported ? (
                <Text style={st.small}>신고함</Text>
              ) : (
                <Text accessibilityRole="button" onPress={() => act(c, "report")} style={st.small}>
                  신고
                </Text>
              )}
            </View>
          </>
        )}
      </View>
    </View>
  );

  return (
    <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: color.inset, paddingTop: 4 }}>
      {!list ? (
        <Text style={{ paddingVertical: 12, fontSize: 13, color: color.faint }}>불러오는 중…</Text>
      ) : list.length === 0 ? (
        <Text style={{ paddingVertical: 12, fontSize: 13, color: color.faint }}>첫 댓글을 남겨 보세요.</Text>
      ) : (
        list.map((c, i) => (
          <View key={c.id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.inset } : undefined}>
            <Item c={c} />
            {c.replies.map((r) => (
              <Item key={r.id} c={r} reply />
            ))}
          </View>
        ))
      )}
      {err && <Text style={{ paddingVertical: 4, fontSize: 12, color: color.danger }}>{err}</Text>}
      {canWrite && (
        <View style={{ marginTop: 8 }}>
          {replyTo && (
            <Text style={{ marginBottom: 6, fontSize: 12, color: color.muted }}>
              <Text style={{ fontWeight: "700", color: color.text }}>{replyTo.nickname}</Text>님에게 답글{" "}
              <Text accessibilityRole="button" onPress={() => setReplyTo(null)} style={{ color: color.faint, textDecorationLine: "underline" }}>
                취소
              </Text>
            </Text>
          )}
          <View style={st.commentBox}>
            <TextInput
              style={{ flex: 1, height: 36, fontSize: 14, color: color.ink, paddingVertical: 0 }}
              placeholder={replyTo ? "답글을 남겨 주세요" : "댓글을 남겨 주세요"}
              placeholderTextColor={color.faint}
              maxLength={500}
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => void send()}
              accessibilityLabel={replyTo ? "답글 입력" : "댓글 입력"}
            />
            <Pressable accessibilityRole="button" disabled={busy || !text.trim()} onPress={() => void send()} style={[st.commentSend, (busy || !text.trim()) && { backgroundColor: "#d6d3d1" }]}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>등록</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function Compose({ emd, emdName, onDone, onCancel }: { emd: string; emdName: string; onDone: (msg: string) => void; onCancel: () => void }) {
  const [category, setCategory] = useState<CM.Category>("question");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [day, setDay] = useState<T.Day>("weekday");
  const [start, setStart] = useState("18:00");
  const [end, setEnd] = useState("21:00");
  const [age, setAge] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ post: CM.PostView }>("/api/community/posts", {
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
    <View style={[st.card, { gap: 12 }]}>
      <Text style={{ fontSize: 15, fontWeight: "700", color: color.ink }}>{emdName.split(" ").pop()}에 글쓰기</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {CM.CATEGORIES.map((c) => (
          <Chip key={c.id} label={c.label} on={category === c.id} onPress={() => setCategory(c.id)} />
        ))}
      </View>
      {category === "need_care" && (
        <View style={st.needBox}>
          <Text style={{ fontSize: 12, color: color.sub }}>필요한 시간·연령은 동네 돌봄 수요 통계에 쓰여요 (본문은 쓰이지 않아요).</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {DAYS.map((d) => (
              <Chip key={d.id} label={d.label} on={day === d.id} onPress={() => setDay(d.id)} />
            ))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Select label="시작 시간" value={start} options={UI.TIMES.slice(0, -1).map((t) => ({ value: t, label: t }))} onChange={setStart} style={{ flex: 1 }} />
            <Text style={{ color: color.faint }}>~</Text>
            <Select label="종료 시간" value={end} options={UI.TIMES.slice(1).filter((t) => t > start).map((t) => ({ value: t, label: t }))} onChange={setEnd} style={{ flex: 1 }} />
          </View>
          <Select
            label="아이 나이"
            value={age === null ? "" : String(age)}
            options={[{ value: "", label: "나이 선택 안 함" }, ...Array.from({ length: 9 }, (_, a) => ({ value: String(a), label: `만 ${a}세` }))]}
            onChange={(v) => setAge(v === "" ? null : Number(v))}
          />
        </View>
      )}
      <Input maxLength={60} placeholder="제목" value={title} onChangeText={setTitle} accessibilityLabel="제목" />
      <TextInput
        style={st.textarea}
        multiline
        numberOfLines={5}
        maxLength={1000}
        placeholder="내용 (아이 이름·얼굴 사진·전화번호·상세 주소는 적지 마세요)"
        placeholderTextColor={color.faint}
        value={body}
        onChangeText={setBody}
        accessibilityLabel="내용"
      />
      <Text style={{ fontSize: 12, lineHeight: 18, color: color.muted }}>
        자동으로 만든 익명 닉네임으로 올라가요. 링크·연락처가 있으면 검토 후 공개되고, 신고가 쌓이면 숨겨져요. 사진은 아직 올릴 수 없어요.
      </Text>
      {error && <Text style={{ fontSize: 14, color: color.danger }}>{error}</Text>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <SecondaryButton label="취소" onPress={onCancel} />
        </View>
        <View style={{ flex: 1 }}>
          <PrimaryButton label="올리기" busy={busy} disabled={busy || !title.trim() || !body.trim()} onPress={submit} />
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 20, ...shadow.card },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.inset, alignItems: "center", justifyContent: "center" },
  other: { fontSize: 13, fontWeight: "600", color: color.faint, textDecorationLine: "underline" },
  write: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  writeBtn: { borderRadius: 999, backgroundColor: color.primary, paddingHorizontal: 14, paddingVertical: 6, fontSize: 13, fontWeight: "700", color: "#fff", overflow: "hidden" },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: color.primarySoft, alignItems: "center", justifyContent: "center" },
  pending: { marginTop: 12, borderRadius: 12, backgroundColor: color.warnSoft, paddingHorizontal: 12, paddingVertical: 8, fontSize: 12, color: color.warn, overflow: "hidden" },
  need: { marginTop: 12, borderRadius: radius.inset, backgroundColor: color.inset, paddingHorizontal: 16, paddingVertical: 12 },
  foot: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 16, borderTopWidth: 1, borderTopColor: color.inset, paddingTop: 10 },
  footText: { fontSize: 13, color: color.faint },
  small: { fontSize: 12, color: color.faint },
  commentBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingVertical: 4, paddingLeft: 16, paddingRight: 4 },
  commentSend: { height: 36, borderRadius: 999, backgroundColor: color.primary, paddingHorizontal: 14, justifyContent: "center" },
  needBox: { gap: 8, borderRadius: radius.inset, backgroundColor: color.inset, padding: 16 },
  textarea: { minHeight: 120, borderRadius: radius.input, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, lineHeight: 22, textAlignVertical: "top", color: color.ink },
});

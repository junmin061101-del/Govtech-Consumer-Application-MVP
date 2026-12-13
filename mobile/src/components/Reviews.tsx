// 시설 리뷰 — 웹 components/Reviews 와 같은 화면·문구·규칙 (시설당 1인 1리뷰, 별점·태그·글 500자, 닉네임 첫 글자만, Firestore 규칙).
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { deleteReview, saveReview, subscribeReviews } from "../lib/reviews";
import { color, font, radius, shadow } from "../lib/theme";
import { reviewsCore as RC } from "../shared";

const Stars = ({ value }: { value: number }) => (
  <Text accessibilityLabel={`별점 ${value}점`} style={{ color: "#f59e0b", fontSize: 14 }}>
    {"★".repeat(value)}
    <Text style={{ color: "#d6d3d1" }}>{"★".repeat(5 - value)}</Text>
  </Text>
);
const tagLabel = (id: string) => RC.REVIEW_TAGS.find((t) => t.id === id)?.label ?? id;

export function Reviews({ facilityId }: { facilityId: string }) {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<RC.Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReviews(null);
    setError(null);
    return subscribeReviews(facilityId, setReviews, () => setError("리뷰를 불러오지 못했어요"));
  }, [facilityId]);

  const mine = useMemo(() => reviews?.find((r) => r.uid === user?.uid) ?? null, [reviews, user]);
  const { count, avg } = useMemo(() => RC.summarize(reviews ?? []), [reviews]);

  return (
    <View style={st.card}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
        <Text style={st.h}>리뷰 {reviews ? count : ""}</Text>
        {count > 0 && (
          <Text style={{ fontSize: 14 }}>
            <Text style={{ color: "#f59e0b" }}>★</Text> <Text style={{ fontWeight: "700" }}>{avg.toFixed(1)}</Text>
          </Text>
        )}
      </View>
      {error && <Text style={[st.small, { color: color.danger }]}>{error}</Text>}
      {!reviews && !error && <Text style={st.small}>불러오는 중…</Text>}
      {reviews && reviews.length === 0 && <Text style={st.small}>아직 리뷰가 없어요. 첫 리뷰를 남겨 보세요.</Text>}
      <View style={{ marginTop: 12, gap: 12 }}>
        {reviews?.map((r) => (
          <View key={r.id} style={st.item}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ fontWeight: "500", color: "#292524" }}>
                {RC.maskNickname(r.nickname)}
                {r.uid === user?.uid && <Text style={{ fontSize: 12, color: color.primaryDark }}> (내 리뷰)</Text>}
              </Text>
              <Text style={{ fontSize: 12, color: color.faint }}>{r.updatedAt?.toLocaleDateString("ko-KR") ?? "방금"}</Text>
            </View>
            <Stars value={r.rating} />
            {r.tags.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                {r.tags.map((t) => (
                  <Text key={t} style={st.tag}>
                    {tagLabel(t)}
                  </Text>
                ))}
              </View>
            )}
            {r.text ? (
              <Text selectable style={{ marginTop: 6, fontSize: font.body, color: color.text }}>
                {r.text}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      {user && (
        <View style={{ marginTop: 16 }}>
          <ReviewForm key={`${facilityId}:${mine?.id ?? "new"}`} facilityId={facilityId} mine={mine} user={user} />
        </View>
      )}
    </View>
  );
}

function ReviewForm({ facilityId, mine, user }: { facilityId: string; mine: RC.Review | null; user: { uid: string; nickname: string } }) {
  const [rating, setRating] = useState(mine?.rating ?? 0);
  const [tags, setTags] = useState<string[]>(mine?.tags ?? []);
  const [text, setText] = useState(mine?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const toggleTag = (id: string) => setTags((cur) => (cur.includes(id) ? cur.filter((t) => t !== id) : [...cur, id]));

  const submit = async () => {
    if (rating < 1) return setMsg("별점을 골라 주세요");
    setBusy(true);
    setMsg(null);
    try {
      await saveReview({ facilityId, uid: user.uid, nickname: user.nickname, rating, text, tags });
      setMsg(mine ? "리뷰를 수정했어요" : "리뷰를 남겼어요. 고마워요!");
    } catch {
      setMsg("저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert("내 리뷰를 삭제할까요?", undefined, [
      { text: "취소", style: "cancel" },
      {
        text: "삭제",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await deleteReview(facilityId, user.uid);
          } catch {
            setMsg("삭제하지 못했어요. 잠시 후 다시 시도해 주세요");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  return (
    <View style={[st.item, { gap: 12 }]}>
      <Text style={{ fontSize: 14, fontWeight: "600", color: "#292524" }}>{mine ? "내 리뷰 수정" : "리뷰 남기기"}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="별점" style={{ flexDirection: "row", gap: 4 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: rating === n }} accessibilityLabel={`${n}점`} onPress={() => setRating(n)}>
            <Text style={{ fontSize: 30, lineHeight: 34, color: n <= rating ? "#f59e0b" : "#d6d3d1" }}>★</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {RC.REVIEW_TAGS.map((t) => {
          const on = tags.includes(t.id);
          return (
            <Pressable key={t.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => toggleTag(t.id)} style={[st.tagBtn, on && st.tagOn]}>
              <Text style={{ fontSize: 12, color: on ? "#065f46" : color.sub }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View>
        <TextInput
          value={text}
          onChangeText={(v) => setText(v.slice(0, RC.MAX_TEXT))}
          multiline
          numberOfLines={3}
          placeholder="이용해 본 경험을 자유롭게 적어 주세요 (선택)"
          placeholderTextColor={color.faint}
          style={st.textarea}
          accessibilityLabel="리뷰 내용"
        />
        <Text style={{ textAlign: "right", fontSize: 12, color: color.faint }}>
          {text.length}/{RC.MAX_TEXT}
        </Text>
      </View>
      <Text style={{ fontSize: 12, lineHeight: 18, color: color.muted }}>직접 이용한 경험만 적어 주세요. 특정인의 이름·연락처 등 개인정보나 근거 없는 비방은 삭제될 수 있어요.</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={submit} disabled={busy} style={[st.submit, busy && { opacity: 0.4 }]}>
          <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700" }}>{mine ? "수정하기" : "등록하기"}</Text>
        </Pressable>
        {mine && (
          <Pressable accessibilityRole="button" onPress={remove} disabled={busy} style={st.del}>
            <Text style={{ color: color.sub, fontSize: 15, fontWeight: "600" }}>삭제</Text>
          </Pressable>
        )}
      </View>
      {msg && (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 12, color: color.sub }}>
          {msg}
        </Text>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 20, ...shadow.card },
  h: { fontSize: 14, fontWeight: "700", color: color.ink },
  small: { marginTop: 8, fontSize: 12, color: color.muted },
  item: { borderRadius: radius.inset, backgroundColor: color.inset, padding: 16 },
  tag: { borderRadius: 999, backgroundColor: "#fff", paddingHorizontal: 8, paddingVertical: 2, fontSize: 12, color: color.sub, overflow: "hidden" },
  tagBtn: { borderRadius: 999, borderWidth: 1, borderColor: "#d6d3d1", paddingHorizontal: 10, paddingVertical: 4 },
  tagOn: { borderColor: color.primary, backgroundColor: color.primarySoft },
  textarea: { minHeight: 84, borderRadius: radius.input, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, textAlignVertical: "top", color: color.ink },
  submit: { flex: 1, height: 46, borderRadius: 14, backgroundColor: color.primary, alignItems: "center", justifyContent: "center" },
  del: { height: 46, borderRadius: 14, backgroundColor: "#fff", paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
});

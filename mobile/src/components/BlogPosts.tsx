// 네이버 블로그 글 — 웹 components/BlogPosts 와 같은 규칙: 누를 때만 불러와 그대로 보여 주고 저장하지 않는다(메모리에만). 출처·원문 링크를 단다.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { openWeb } from "../lib/openWeb";
import { color, radius, shadow } from "../lib/theme";
import { reviewLinks as RL } from "../shared";

interface Post {
  title: string;
  description: string;
  link: string;
  blogger: string;
  postdate: string;
}

export function BlogPosts({ name, address = "" }: { name: string; address?: string }) {
  const [state, setState] = useState<{ posts: Post[]; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const more = RL.reviewLinks({ name, address })[0].url;

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setState(await api<{ posts: Post[]; total: number }>(`/api/reviews/blog?q=${encodeURIComponent(name)}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <View style={{ gap: 4 }}>
        <Pressable accessibilityRole="button" onPress={load} disabled={busy} style={[st.loadBtn, busy && { opacity: 0.5 }]}>
          <Text style={st.loadText}>{busy ? "블로그 글 불러오는 중…" : "네이버 블로그 글 바로 보기"}</Text>
        </Pressable>
        {error && (
          <Text style={{ fontSize: 11, color: color.danger }}>
            {error} ·{" "}
            <Text style={{ textDecorationLine: "underline" }} onPress={() => openWeb(more)}>
              네이버에서 보기
            </Text>
          </Text>
        )}
      </View>
    );
  }
  return (
    <View style={st.box}>
      <Text style={st.head}>네이버 블로그 검색 결과 · ‘{name}’</Text>
      {state.posts.length === 0 ? (
        <Text style={{ fontSize: 12, color: color.muted }}>검색된 블로그 글이 없어요.</Text>
      ) : (
        state.posts.map((p) => (
          <View key={p.link} style={st.post}>
            <Text accessibilityRole="link" style={st.title} onPress={() => openWeb(p.link)}>
              {p.title} ↗
            </Text>
            <Text selectable numberOfLines={2} style={st.desc}>
              {p.description}
            </Text>
            <Text style={st.meta}>
              {p.blogger}
              {p.postdate ? ` · ${p.postdate}` : ""}
            </Text>
          </View>
        ))
      )}
      <Text style={st.meta}>
        출처: 네이버 블로그 (NAVER API HUB 검색, 네이버가 보여 준 순서 그대로). 개인 의견이며 협찬 글이나 이 시설과 관계없는 글이 섞일 수 있어요.{" "}
        <Text style={{ textDecorationLine: "underline" }} onPress={() => openWeb(more)}>
          네이버에서 더 보기 ({state.total.toLocaleString()}건)
        </Text>
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  loadBtn: { height: 40, borderRadius: 12, backgroundColor: color.inset, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  loadText: { fontSize: 13, fontWeight: "600", color: "#292524" },
  box: { gap: 8, borderRadius: radius.inset, backgroundColor: color.inset, padding: 12 },
  head: { fontSize: 11, fontWeight: "600", color: color.sub },
  post: { borderRadius: 12, backgroundColor: "#fff", padding: 12, ...shadow.card },
  title: { fontSize: 12, fontWeight: "600", color: "#065f46" },
  desc: { marginTop: 2, fontSize: 11, lineHeight: 15, color: color.sub },
  meta: { marginTop: 2, fontSize: 10, lineHeight: 14, color: color.faint },
});

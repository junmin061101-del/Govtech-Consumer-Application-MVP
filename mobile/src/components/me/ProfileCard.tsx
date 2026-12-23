// 내 정보 맨 위 카드 — 웹 components/me/ProfileCard 와 같은 내용: 프로필 사진(가운데 정사각형 160px JPEG, 40KB 이하)·닉네임 바꾸기·아이·관심 지역.
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "../../ui/icons";
import { useAuth } from "../../auth/AuthProvider";
import { api } from "../../lib/api";
import { firebaseAuth } from "../../lib/firebase";
import { useRegions } from "../../lib/regions";
import { color, radius, shadow } from "../../lib/theme";
import { Input, PrimaryButton } from "../../ui";
import { Sheet } from "../../ui/Sheet";
import { profile as P, regions as R } from "../../shared";

async function pickAvatar(): Promise<string | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error("사진 접근 권한이 필요해요. 휴대폰 설정에서 허용해 주세요");
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, exif: false });
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  const side = Math.min(a.width, a.height);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const ctx = ImageManipulator.manipulate(a.uri);
    ctx.crop({ originX: (a.width - side) / 2, originY: (a.height - side) / 2, width: side, height: side }).resize({ width: 160, height: 160 });
    const img = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: q, base64: true });
    if (img.base64 && (img.base64.length * 3) / 4 <= P.AVATAR_MAX_BYTES) return `data:image/jpeg;base64,${img.base64}`;
  }
  throw new Error("사진을 줄이지 못했어요. 다른 사진을 골라 주세요");
}

export function ProfileCard() {
  const { profile, refresh } = useAuth();
  const regions = useRegions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  if (!profile) return null;
  const avatar = (profile as { avatar?: string | null }).avatar;

  const save = async (patch: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/me", { method: "PUT", json: patch });
      // 닉네임은 로그인 정보에도 들어가므로 토큰을 새로 받는다
      if ("nickname" in patch) await firebaseAuth().currentUser?.getIdToken(true);
      await refresh();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pick = async () => {
    try {
      const a = await pickAvatar();
      if (a) await save({ avatar: a });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const check = P.validateNickname(name);

  return (
    <View style={st.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="프로필 사진 바꾸기" disabled={busy} onPress={pick} style={{ width: 64, height: 64 }}>
          {avatar ? (
            <Image source={{ uri: avatar }} style={st.avatar} />
          ) : (
            <View style={[st.avatar, { backgroundColor: color.primarySoft, alignItems: "center", justifyContent: "center" }]}>
              <Text style={{ fontSize: 24, fontWeight: "700", color: color.primaryDark }}>{profile.nickname.split(" ")[1]?.[0] ?? profile.nickname.slice(0, 1)}</Text>
            </View>
          )}
          <View style={st.cam}>
            <Icon name="camera" size={12} tint="#fff" />
          </View>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text numberOfLines={1} style={st.nick}>
              {profile.nickname}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setName(profile.nickname);
                setEditing(true);
              }}
              style={st.edit}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: color.sub }}>수정</Text>
            </Pressable>
          </View>
          <Text style={{ marginTop: 4, fontSize: 12, color: color.muted }}>게시판에 보이는 이름이에요</Text>
          {avatar && (
            <Text accessibilityRole="button" onPress={() => !busy && void save({ avatar: null })} style={{ marginTop: 4, fontSize: 12, fontWeight: "600", color: color.faint, textDecorationLine: "underline" }}>
              사진 지우기
            </Text>
          )}
        </View>
      </View>
      {err && !editing && <Text style={{ marginTop: 8, fontSize: 12, color: color.danger }}>{err}</Text>}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
        <View style={st.stat}>
          <Text style={st.statLabel}>아이</Text>
          {profile.children.map((c, i) => (
            <Text key={i} style={st.statValue}>
              {P.ageText(P.currentMonths(c))}
            </Text>
          ))}
        </View>
        <View style={st.stat}>
          <Text style={st.statLabel}>관심 지역</Text>
          {profile.interestDongs.map((c) => (
            <Text key={c} numberOfLines={1} style={st.statValue}>
              {R.dongLabel(regions, c).split(" ").slice(-2).join(" ")}
            </Text>
          ))}
        </View>
      </View>
      {editing && (
        <Sheet onClose={() => setEditing(false)} label="닉네임 바꾸기">
          <View style={{ gap: 12, padding: 20 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: color.ink }}>닉네임 바꾸기</Text>
            <Text style={{ fontSize: 13, color: color.muted }}>게시판·댓글에 보여요. 한글·영문·숫자 2~12자. 실명·연락처는 쓰지 마세요.</Text>
            <Input value={name} maxLength={12} onChangeText={setName} accessibilityLabel="새 닉네임" />
            {!check.ok && name.trim() ? <Text style={{ fontSize: 12, color: color.danger }}>{check.error}</Text> : null}
            {err && <Text style={{ fontSize: 12, color: color.danger }}>{err}</Text>}
            <PrimaryButton label="저장" busy={busy} disabled={busy || !check.ok} onPress={async () => (await save({ nickname: name })) && setEditing(false)} />
            <Text style={{ fontSize: 12, color: color.faint }}>이미 쓴 글에는 그때의 닉네임이 남아요.</Text>
          </View>
        </Sheet>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 20, ...shadow.card },
  avatar: { width: 64, height: 64, borderRadius: 32 },
  cam: { position: "absolute", right: -2, bottom: -2, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: "#fff", backgroundColor: color.ink, alignItems: "center", justifyContent: "center" },
  nick: { flexShrink: 1, fontSize: 19, fontWeight: "800", letterSpacing: -0.4, color: color.ink },
  edit: { borderRadius: 999, backgroundColor: color.inset, paddingHorizontal: 10, paddingVertical: 4 },
  stat: { flex: 1, borderRadius: radius.inset, backgroundColor: color.inset, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  statLabel: { fontSize: 12, color: color.muted },
  statValue: { fontSize: 14, fontWeight: "700", color: color.ink },
});

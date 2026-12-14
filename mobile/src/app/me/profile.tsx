// 내 정보 > 아이·관심 지역·알림 설정 (웹 app/me/profile)
import { Text } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { ProfileForm } from "../../components/me/sections";
import { PageShell } from "../../ui/PageShell";

export default function MeProfile() {
  const { profile, refresh } = useAuth();
  return <PageShell title="아이·관심 지역·알림 설정" back>{profile ? <ProfileForm key={profile.updatedAt} onSaved={refresh} /> : <Text>불러오는 중…</Text>}</PageShell>;
}

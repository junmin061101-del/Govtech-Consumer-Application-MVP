// 내 정보 > 약관·동의 (웹 app/me/consents)
import { Text } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { Consents } from "../../components/me/sections";
import { PageShell } from "../../ui/PageShell";

export default function MeConsents() {
  const { profile } = useAuth();
  return (
    <PageShell title="약관·동의" back>
      {profile ? <Consents profile={profile} /> : <Text>불러오는 중…</Text>}
    </PageShell>
  );
}

// 내 정보 > 알림함 (웹 app/me/inbox)
import { Inbox } from "../../components/me/sections";
import { PageShell } from "../../ui/PageShell";

export default function MeInbox() {
  return (
    <PageShell title="알림함" back>
      <Inbox />
    </PageShell>
  );
}

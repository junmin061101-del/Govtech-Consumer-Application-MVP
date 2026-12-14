// 내 정보 > 빈자리 알림 (웹 app/me/alerts)
import { Alerts } from "../../components/me/sections";
import { useRegions } from "../../lib/regions";
import { PageShell } from "../../ui/PageShell";
import { regions as R } from "../../shared";

export default function MeAlerts() {
  const regions = useRegions();
  return (
    <PageShell title="빈자리 알림" back>
      <Alerts regionsLabel={(c) => R.dongLabel(regions, c)} />
    </PageShell>
  );
}

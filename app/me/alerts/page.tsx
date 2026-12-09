"use client";

import PageShell from "@/components/PageShell";
import { useRegions } from "@/components/RegionPicker";
import { Alerts } from "@/components/me/sections";
import { dongLabel } from "@/lib/regions";

export default function MeAlerts() {
  const regions = useRegions();
  return (
    <PageShell title="빈자리 알림" back="/me">
      <Alerts regionsLabel={(c) => dongLabel(regions, c)} />
    </PageShell>
  );
}

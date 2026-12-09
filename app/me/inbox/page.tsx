"use client";

import PageShell from "@/components/PageShell";
import { Inbox } from "@/components/me/sections";

export default function MeInbox() {
  return (
    <PageShell title="알림함" back="/me">
      <Inbox />
    </PageShell>
  );
}

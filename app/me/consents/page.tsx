"use client";

import { useAuth } from "@/components/AuthProvider";
import PageShell from "@/components/PageShell";
import { Consents } from "@/components/me/sections";

export default function MeConsents() {
  const { profile } = useAuth();
  return <PageShell title="약관·동의" back="/me">{profile ? <Consents profile={profile} /> : "불러오는 중…"}</PageShell>;
}

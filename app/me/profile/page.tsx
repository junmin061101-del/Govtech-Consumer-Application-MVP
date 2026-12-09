"use client";

import { useAuth } from "@/components/AuthProvider";
import PageShell from "@/components/PageShell";
import { ProfileForm } from "@/components/me/sections";

export default function MeProfile() {
  const { profile, refresh } = useAuth();
  return <PageShell title="아이·관심 지역·알림 설정" back="/me">{profile ? <ProfileForm key={profile.updatedAt} onSaved={refresh} /> : "불러오는 중…"}</PageShell>;
}

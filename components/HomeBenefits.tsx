"use client";

// 지도 홈 목록 위 한 줄: 가족 정보 → 자격 판정 → 맞춤 혜택 요약. 누르면 혜택 탭, 혜택 이름은 AI 상담(계획·신청 준비)으로.
// 같은 /api/benefits (같은 판정)를 쓰고, 1회성 답(어린이집·고용보험·국적)도 이 탭에 있는 그대로 헤더로 보낸다.
import Link from "next/link";
import { useEffect, useState } from "react";
import { agentHref, onceAnswersHeaders, readOnceAnswers, type BenefitsResponse } from "@/lib/benefits";
import { api } from "@/lib/ui";

export default function HomeBenefits() {
  const [data, setData] = useState<BenefitsResponse | null>(null);
  useEffect(() => {
    api<BenefitsResponse>("/api/benefits", { headers: onceAnswersHeaders(readOnceAnswers()) })
      .then(setData)
      .catch(() => setData(null)); // 홈에서는 조용히 숨긴다 (혜택 탭에서 오류 안내)
  }, []);
  if (!data || data.items.length === 0) return null;
  const top = data.items.filter((i) => i.status === "ELIGIBLE").slice(0, 2);
  const asks = (data.familyQuestions ?? []).reduce((n, q) => n + q.count, 0);
  return (
    <section aria-label="우리 가족 맞춤 혜택" className="mx-3 mt-2 rounded-[18px] bg-white p-3.5 shadow-card">
      <Link href="/benefits" className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[14px] font-bold text-stone-900">우리 가족 맞춤 혜택</p>
        <span className="shrink-0 text-[12px] font-semibold text-emerald-700">
          신청 가능 {data.counts.eligible} · 확인 필요 {data.counts.check}
        </span>
      </Link>
      {top.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {top.map((b) => (
            <li key={b.id}>
              <Link href={agentHref({ targetType: "benefit", targetId: b.id, name: b.name, action: "apply" })} className="block truncate text-[13px] text-stone-700 underline-offset-2 hover:underline">
                {b.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {asks > 0 && (
        <Link href="/benefits" className="mt-1.5 block text-[12px] text-stone-500">
          가족 정보 몇 가지를 알려 주면 &apos;확인 필요&apos;가 줄어요 →
        </Link>
      )}
    </section>
  );
}

// 로컬 Firebase 에뮬레이터(demo-careos)에만: 화면 확인용 가상 공공 혜택 몇 개를 넣고 실제 수집 배치와 같은 색인(buildBenefitIndex)을 만든다.
// 실제 사업·기관·개인정보가 아니다. 운영 Firestore 에는 절대 쓰지 않는다 (에뮬레이터 주소·demo- 프로젝트가 아니면 멈춘다).
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/run-ts.mjs scripts/seed-emulator-benefits.ts
const host = process.env.FIRESTORE_EMULATOR_HOST;
const project = process.env.GCLOUD_PROJECT ?? "demo-careos";
if (!host || !project.startsWith("demo-")) throw new Error("에뮬레이터(FIRESTORE_EMULATOR_HOST)와 demo- 프로젝트에서만 실행해요");
process.env.GCLOUD_PROJECT = project;
process.env.STORE = "firestore";

async function main() {
  const { store } = await import("@/lib/server/store");
  const { SERVICES } = await import("@/lib/server/services");
  const { buildBenefitIndex } = await import("@/lib/server/benefits");
  const now = new Date();
  const base = {
    source: "GOV24",
    audience: "PARENT",
    regionCodes: [] as string[],
    ageMinMonths: null as number | null,
    ageMaxMonths: null as number | null,
    householdTags: [] as string[],
    incomeBrackets: [] as string[],
    field: "보육·교육",
    variants: [],
    onlineUrl: null,
    citation: null,
    hash: "seed",
    collectedAt: now.toISOString(),
    registeredYmd: "",
  };
  const items = [
    { serviceId: "SEED001", name: "(가상) 가정양육수당", agency: "가상 보건복지부", target: "어린이집·유치원을 이용하지 않는 86개월 미만 아동", criteria: "소득과 관계없이 지원", content: "월 10만~20만 원", howToApply: "주민센터 방문 또는 온라인 신청", ageMaxMonths: 86 },
    { serviceId: "SEED002", name: "(가상) 부모급여", agency: "가상 보건복지부", target: "만 0~1세 아동을 키우는 가정", criteria: "소득과 관계없이 지원", content: "만 0세 월 100만 원, 만 1세 월 50만 원", howToApply: "출생신고 때 함께 신청", ageMaxMonths: 23 },
    { serviceId: "SEED003", name: "(가상) 아이돌봄 서비스 이용 지원", agency: "가상 여성가족부", target: "만 12세 이하 아동 가정 중 맞벌이 등 양육 공백 가정", criteria: "기준 중위소득 150% 이하 정부 지원", content: "시간제 돌봄 이용료 일부 지원", howToApply: "아이돌봄 누리집 신청", householdTags: ["DUAL_INCOME"], incomeBrackets: ["MEDIAN_150"] },
    { serviceId: "SEED004", name: "(가상) 서울 중구 영유아 건강검진 지원", agency: "가상 중구 보건소", target: "중구에 사는 영유아", criteria: "주민등록상 중구 거주", content: "건강검진 비용 지원", howToApply: "보건소 방문", regionCodes: ["11140"] },
    { serviceId: "SEED005", name: "(가상) 한부모가족 아동양육비", agency: "가상 여성가족부", target: "한부모가족의 18세 미만 아동", criteria: "기준 중위소득 63% 이하 한부모가족", content: "아동 1인당 월 23만 원", howToApply: "주민센터 신청", householdTags: ["SINGLE_PARENT"], incomeBrackets: ["MEDIAN_63"] },
    { serviceId: "SEED006", name: "(가상) 첫만남이용권", agency: "가상 보건복지부", target: "출생 아동", criteria: "출생신고 후 1년 이내 신청", content: "200만 원 상당 이용권", howToApply: "출생신고 때 함께 신청", ageMaxMonths: 12 },
  ];
  await store().setMany(
    SERVICES,
    items.map((x) => [`GOV24_${x.serviceId}`, { ...base, ...x }] as [string, Record<string, unknown>]),
  );
  console.log("색인:", await buildBenefitIndex(now));
}
main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});

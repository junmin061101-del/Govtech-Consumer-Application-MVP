// 로컬 Firebase 에뮬레이터(demo-careos)에만: 화면 확인용 가상 공공 혜택 몇 개를 넣고 실제 수집 배치와 같은 색인(buildBenefitIndex)을 만든다.
// 지도 시설도 가상으로 몇 곳 넣는다 (전국 자료를 모으면 에뮬레이터 함수 제한 60초를 넘겨 지도가 비어 있게 된다).
// 실제 사업·기관·개인정보가 아니다. 운영 Firestore 에는 절대 쓰지 않는다 (에뮬레이터 주소·demo- 프로젝트가 아니면 멈춘다).
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/run-ts.mjs scripts/seed-emulator-benefits.ts
import type { Facility, FacilityKind } from "@/lib/types";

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
  // 지도 시설: 회현동 둘레의 가상 시설 (빈자리 있음·없음·모름, 이어 맡기기 조합). 실제 원천은 부르지 않는다
  const { lastSync, syncFacilities } = await import("@/lib/server/facilities");
  if (!(await lastSync())?.total) {
    const every = (open: string, close: string) => ({ weekday: { open, close } });
    const place = (n: number, kind: FacilityKind, name: string, type: string, dLat: number, dLng: number, x: Partial<Facility> = {}): Facility => ({
      id: `seed-${n}`, kind, name: `(가상) ${name}`, type, address: `서울특별시 중구 가상로 ${n}`, phone: "", homepage: "",
      lat: 37.5587 + dLat, lng: 126.9787 + dLng, capacity: null, enrolled: null, vacancy: null,
      ageOpen: [0, 1, 2, 3, 4, 5, 6, 7, 8].map((a) => (kind === "daycare" ? a <= 5 : kind === "kindergarten" ? a >= 3 && a <= 5 : a >= 6)),
      extended: {}, asOf: now.toISOString().slice(0, 10), ...x,
    });
    const seats = (capacity: number, enrolled: number) => ({ capacity, enrolled, vacancy: capacity - enrolled });
    const facilities = [
      place(1, "daycare", "회현 햇살 어린이집", "국공립", 0.0008, 0.0006, { ...seats(60, 52), staff: 14 }),
      place(2, "daycare", "남산 새싹 어린이집", "가정", -0.0012, 0.001, seats(20, 20)),
      place(3, "daycare", "명동 밤늦은 어린이집", "민간", 0.002, 0.0025, { ...seats(40, 37), extended: { night: true, closeTime: "21:30" } }),
      place(4, "kindergarten", "남대문 유치원", "공립(병설)", -0.0005, -0.002),
      place(5, "kiumcenter", "회현 우리동네키움센터", "우리동네키움센터", 0.0015, -0.0008, { hours: every("13:00", "18:00") }),
      place(6, "kiumcenter", "중구 저녁 키움센터", "우리동네키움센터", 0.0022, -0.0002, { hours: every("17:00", "21:00") }),
      place(7, "localcenter", "남산 지역아동센터", "지역아동센터", -0.002, -0.0006),
    ];
    const r = await syncFacilities([
      { id: "seed", kind: "daycare", label: "가상 시설", run: async () => ({ facilities, parts: [{ key: "11140", count: facilities.length }], partial: false, complete: true }) },
    ]);
    console.log(`지도 시설(가상): ${r.total}곳`);
  }
}
main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});

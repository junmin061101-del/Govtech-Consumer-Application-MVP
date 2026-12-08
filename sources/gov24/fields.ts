// 보조금24 / 정부24 공공서비스 (data.go.kr 15113968) 응답 키 — 한 곳에서만 고친다 (§3.1).
// 응답 키는 한글이다. 2026-12-08 실제 전량 수집(serviceList·serviceDetail·supportConditions 각 10,892건, 11쪽)으로 확정했다.
// 값 형식(실측): 사용자구분 "개인||가구" 처럼 || 로 이어짐 · 소관기관유형 시군구/광역시도/중앙행정기관/공공기관/교육청/지방공기업/지방출자_출연기관
//   · 소관기관명 "서울특별시 종로구" · 소관기관코드 7자리 행정기관코드(지역 코드 아님) · 수정일시 YYYYMMDDhhmmss
//   · supportConditions 값 "Y" 또는 null, JA0110/JA0111 은 '세' 단위 정수(0~120)

export const GOV24_BASE = "https://api.odcloud.kr/api/gov24/v3";
export const GOV24_PER_PAGE = 1000; // 최대값
export const GOV24_ENDPOINTS = { list: "serviceList", detail: "serviceDetail", conditions: "supportConditions" } as const;

export const F = {
  id: "서비스ID", // = svcId
  name: "서비스명",
  purpose: "서비스목적요약",
  target: "지원대상",
  criteria: "선정기준",
  content: "지원내용",
  howToApply: "신청방법",
  deadline: "신청기한",
  agency: "소관기관명",
  agencyType: "소관기관유형",
  field: "서비스분야",
  supportType: "지원유형",
  userType: "사용자구분",
  detailUrl: "상세조회URL",
  agencyCode: "소관기관코드",
  department: "부서명",
  receiver: "접수기관",
  phone: "전화문의",
  deadlineType: "신청기한유형",
  views: "조회수",
  registered: "등록일시",
  modified: "수정일시",
  // serviceDetail 에만 있는 것
  onlineUrl: "온라인신청사이트URL",
  docs: "구비서류",
  docsByOfficer: "공무원확인구비서류",
  docsSelfCheck: "본인확인필요구비서류",
  contact: "문의처",
  law: "법령",
  localLaw: "자치법규",
  adminRule: "행정규칙",
  receiverName: "접수기관명",
} as const;

/** CareOS 가 보는 분야 (§3.1 검증 기준값: 보육·교육 1,502 / 임신·출산 913 / 보호·돌봄 635 = 3,050, 2026-12-08 실측) */
export const CARE_FIELDS = ["보육·교육", "임신·출산", "보호·돌봄"] as const;

/** 실측 기준값 (수집 결과 점검용). 키워드 건수는 서비스명 기준 실측(스펙 103·20 은 다른 기준으로 센 값으로 보임) */
export const EXPECTED_2026_12_08 = { total: 10892, childcareEdu: 1502, pregnancy: 913, care: 635, careFields: 3050, nameDaycare: 45, nameIdolbom: 9 } as const;

/** supportConditions 불리언 코드 (§3.1 표). 연령(JA0110/JA0111)만 수치형 */
export const COND = {
  male: "JA0101",
  female: "JA0102",
  ageFrom: "JA0110",
  ageTo: "JA0111",
  income: { JA0201: "MEDIAN_0_50", JA0202: "MEDIAN_51_75", JA0203: "MEDIAN_76_100", JA0204: "MEDIAN_101_200", JA0205: "MEDIAN_200_UP" },
  life: { JA0301: "PRE_PARENT", JA0302: "PREGNANT", JA0303: "BIRTH_ADOPTION" },
  household: {
    JA0326: "WORKER",
    JA0327: "JOB_SEEKER",
    JA0328: "DISABLED",
    JA0329: "VETERAN",
    JA0330: "ILLNESS",
    JA0401: "MULTICULTURAL",
    JA0402: "NORTH_DEFECTOR",
    JA0403: "SINGLE_PARENT",
    JA0404: "ONE_PERSON",
    JA0411: "MULTI_CHILD",
    JA0412: "HOMELESS",
    JA0413: "NEW_RESIDENT",
    JA0414: "EXTENDED_FAMILY",
  },
  institution: { JA2101: "SME", JA2102: "WELFARE_FACILITY", JA2103: "ORGANIZATION" },
  none: ["JA0322", "JA0410"],
} as const;

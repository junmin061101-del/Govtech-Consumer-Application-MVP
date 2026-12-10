// 신청서 채우기용 가족 정보 칸 (화면·서버 공용 이름표). 값은 여기에 없다.
// 값은 부모 브라우저(이 화면 메모리 + 확장 프로그램 세션 메모리 30분)에만 있고 CareOS 서버로 보내지 않는다.
// 확장 프로그램 extension/fill.js 의 KEYS 와 같은 이름 (facilityName 은 시설 신청에서 화면이 채운다).
export const FAMILY_FIELDS = [
  ["applicantName", "보호자 이름", "text"],
  ["applicantPhone", "보호자 연락처", "tel"],
  ["address", "주소", "text"],
  ["childName", "아이 이름", "text"],
  ["childBirthDate", "아이 생년월일", "date"],
  ["hopeStartDate", "이용 희망일", "date"],
] as const;
export type FamilyFieldKey = (typeof FAMILY_FIELDS)[number][0];
export type FamilyValues = Partial<Record<FamilyFieldKey, string>>;
/** 확장 프로그램으로 신청서 채우기를 지원하는 사이트 (어댑터가 있는 곳) */
export const FILL_SITES = ["isarang", "bokjiro", "gov24"] as const;

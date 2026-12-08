// Playbook 이 폼에 채울 수 있는 값 (볼트에서 기기 메모리로 복원한 뒤에만). L0(주민번호 뒷자리·비밀번호)는 여기 없다 — 부모가 직접 입력.
export interface FamilyProfileValues {
  applicantName: string;
  applicantPhone: string;
  address: string;
  childName: string;
  childBirthDate: string; // YYYY-MM-DD
  regionCode: string;
  householdType: string;
  facilityName: string;
  hopeStartDate: string;
  /** 서류 파일 참조 (기기 안 파일 핸들 이름) */
  docFile: string;
}

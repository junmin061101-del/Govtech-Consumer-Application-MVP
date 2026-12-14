// 시설 데이터 소스 어댑터. 소스마다 같은 Facility 스키마로 돌려주면 수집기(facilities.ts)가
// 행정동 코드·geohash·수집일을 붙여 저장한다. 새 소스(아이돌봄서비스 등)는 여기에 어댑터를 더한다.
import type { Facility, FacilityKind } from "@/lib/types";
import { seoulKiumCenter, seoulLocalCenter } from "./seoulCareCenter";
import { childcareSheet } from "./childcareSheet";
import { childcareCpms } from "./childcareCpms";
import { seoulChildcare } from "./seoulChildcare";
import { seoulKindergarten } from "./seoulKindergarten";

export interface SourceRun {
  facilities: Facility[];
  /** 구·하위 단위별 결과 (수집 보고용) */
  parts: { key: string; count: number; error?: string; skipped?: string }[];
  /** 샘플 키처럼 일부만 받은 경우 */
  partial: boolean;
  /** 소스 전체를 빠짐없이 받았으면 true → 이번에 없던 시설은 지운다 (구 단위 정리 대신) */
  complete?: boolean;
  /** 인증키 없이 샘플 키로 일부만 받은 경우 (화면에 '샘플 데이터' 안내). 오류로 못 받은 것과 구분한다 */
  sample?: boolean;
  /** 입력 지문 (같은 원본이면 다음 회차에 건너뛰기용, 목록표에 저장) */
  fingerprint?: string;
  /** 다른 소스의 예전 시설 ID → 이 소스의 ID (리뷰·빈자리 알림·신청 작업을 새 ID 로 옮긴다) */
  aliases?: Record<string, string>;
  /** 이 소스가 대신하는 소스. complete 인 회차에 그 소스 자료를 정리한다 */
  supersedes?: string;
}

export interface FacilitySource {
  id: string;
  kind: FacilityKind;
  label: string;
  run(): Promise<SourceRun>;
}

/** 공개 데이터 확인 전까지 비워 두는 소스. 지도에는 카카오 장소 검색(lib/extras.ts)으로 위치만 보인다. */
function pending(id: string, kind: FacilityKind, label: string, todo: string): FacilitySource {
  return {
    id,
    kind,
    label,
    async run() {
      return { facilities: [], parts: [{ key: id, count: 0, skipped: todo }], partial: true };
    },
  };
}

export const SOURCES: FacilitySource[] = [
  // 서울 어린이집 (CHILDCARE_CPMS_KEY 가 있으면 어린이집정보공개포털로 입소대기 등 보강)
  seoulChildcare,
  // 서울 밖 어린이집: 정보공개포털 API (CHILDCARE_CPMS_KEY 있으면 매일, 시설코드·입소대기 포함) → 없으면 월 1회 SHEET(CSV)
  childcareCpms,
  // 키가 없을 때만 실제로 쓰인다 (키가 있으면 아래에서 건너뛴다)
  childcareSheet,
  // 유치원: 서울시 유치원 일반현황(childSchoolInfo) + 카카오 주소 → 좌표
  seoulKindergarten,
  // 지역아동센터: 서울시 지역아동센터 시설현황정보(OA-20967)
  seoulLocalCenter,
  // 우리동네키움센터: 서울시 우리동네키움센터 시설현황정보(OA-20965)
  seoulKiumCenter,
  // 다함께돌봄센터: 서울 전체를 다루는 공개 데이터 없음 (2026-11 조사: 공공데이터포털에는 대전 서구·부산·대구·경기 등
  // 일부 지자체 자료만 있다). 지도에는 카카오 장소 검색으로 위치만 보인다.
  pending("togethercare", "togethercare", "다함께돌봄센터", "서울 공개 데이터 없음"),
];

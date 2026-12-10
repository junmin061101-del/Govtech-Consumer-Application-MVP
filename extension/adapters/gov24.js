// 정부24(www.gov.kr · plus.gov.kr) 어댑터 — 화면 판별·제출 버튼·접수 증거 규칙 (데이터만, 동작 없음).
//
// ⚠️ verified: false — 공개 안내(민원·서비스 신청 절차)를 바탕으로 만든 '합성 기준'이다. 실제 로그인 뒤 화면 검증 전에는
//    서버 ADAPTER_READY(gov24) 를 켜지 않으며, 운영의 정부24 신청 작업은 L2(공식 사이트 인계)로 끝난다.
(function (root) {
  root.CareOSAdapters = root.CareOSAdapters || {};
  root.CareOSAdapters.gov24 = {
    site: "gov24",
    label: "정부24",
    version: "0.2.0-synthetic",
    verified: false,
    // 테스터 모드 설정 화면에 보여 줄 약관 주의 (2026-12-09 조사)
    testerWarning: "정부24 이용약관(2026-03-09 시행) 제14조④9호: 사전 허락 없이 자동화된 수단으로 로그인·로그인 후 개인정보 수집 금지. 매크로 사용 시 1개월~영구 이용 정지 공지(2024-10-15). 정부24 사전 문의·허락 전에는 켜지 마세요.",
    hosts: ["www.gov.kr", "plus.gov.kr"],
    statusMenus: [],
    statusPath: /my_?minwon|mypage|AA040|신청내역/i,
    statusUrl: "https://www.gov.kr/",
    statusHint: "로그인 후 '나의 정부24 > 신청내역'을 열어 주세요",
    text: {
      result: ["신청이 완료", "신청되었습니다", "접수되었습니다", "민원신청이 완료", "정상 접수"],
      status: ["나의 민원", "신청내역", "처리상태", "민원 처리현황"],
      auth: ["본인인증", "본인 인증", "간편인증", "공동인증서", "금융인증서", "휴대폰 인증", "민간인증서", "모바일 신분증"],
      loggedIn: ["로그아웃"],
      error: ["오류가 발생", "세션이 만료", "로그인 시간이 만료", "다시 로그인", "시스템 점검", "잘못된 접근"],
      sessionExpired: ["세션이 만료", "로그인 시간이 만료", "다시 로그인"],
    },
    // 신청서 채우기(테스트판·합성 화면 전용). 실제 화면 라벨로 검증하기 전까지 fill.verified=false → 실제 사이트에서는 꺼짐
    fill: {
      verified: false,
      fields: [
        { key: "applicantName", labels: ["신청인 성명", "성명"] },
        { key: "applicantPhone", labels: ["휴대전화", "연락처"] },
        { key: "address", labels: ["주소"] },
        { key: "childName", labels: ["대상 아동"] },
        { key: "childBirthDate", labels: ["아동 생년월일"] },
        { key: "hopeStartDate", labels: ["희망일"] },
      ],
      nextLabels: ["다음", "다음 단계"],
    },
    submitLabels: ["민원신청하기", "신청하기", "제출하기", "신청", "제출"],
    nextLabels: ["다음", "다음 단계", "확인", "임시저장"],
    receipt: /(?:접수|신청)\s*번호\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,29})/,
    statusWords: ["접수", "처리중", "처리완료", "신청완료", "발급완료"],
  };
})(typeof window !== "undefined" ? window : globalThis);

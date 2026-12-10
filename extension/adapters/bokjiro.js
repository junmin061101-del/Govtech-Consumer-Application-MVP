// 복지로(www.bokjiro.go.kr) 어댑터 — 화면 판별·제출 버튼·접수 증거 규칙 (데이터만, 동작 없음).
//
// ⚠️ verified: false — 공개 안내(온라인 신청 절차)를 바탕으로 만든 '합성 기준'이다. 실제 로그인 뒤 화면 검증 전에는
//    서버 ADAPTER_READY(bokjiro) 를 켜지 않으며, 운영의 복지로 신청 작업은 L2(공식 사이트 인계)로 끝난다.
(function (root) {
  root.CareOSAdapters = root.CareOSAdapters || {};
  root.CareOSAdapters.bokjiro = {
    site: "bokjiro",
    label: "복지로",
    version: "0.2.0-synthetic",
    verified: false,
    // 테스터 모드 설정 화면에 보여 줄 약관 주의 (2026-12-09 조사)
    testerWarning: "복지로 이용약관 원문은 아직 확인하지 못했어요(자동 조회 불가). 사이트 하단 '이용약관'을 직접 읽고 자동화 관련 조항을 확인한 뒤에만 켜세요.",
    hosts: ["www.bokjiro.go.kr"],
    statusMenus: [],
    // 신청내역 화면 주소 조건 (추정). 실제 주소 확인 전까지 글자 조건을 함께 쓴다
    statusPath: /mypage|aplyHist|reqst|신청내역/i,
    // 신청내역은 로그인 뒤 '마이페이지 > 신청내역'에서 연다 (정확한 주소는 검증 후)
    statusUrl: "https://www.bokjiro.go.kr/",
    statusHint: "로그인 후 '마이페이지 > 신청내역'을 열어 주세요",
    text: {
      result: ["신청이 완료", "신청되었습니다", "접수되었습니다", "정상적으로 접수", "신청서가 제출"],
      status: ["신청내역", "나의 신청", "신청 현황", "처리현황"],
      auth: ["본인인증", "본인 인증", "간편인증", "공동인증서", "금융인증서", "휴대폰 인증", "민간인증서", "아이핀"],
      loggedIn: ["로그아웃"],
      error: ["오류가 발생", "세션이 만료", "로그인 시간이 만료", "다시 로그인", "시스템 점검", "잘못된 접근"],
      sessionExpired: ["세션이 만료", "로그인 시간이 만료", "다시 로그인"],
    },
    // 신청서 채우기(테스트판·합성 화면 전용). 실제 화면 라벨로 검증하기 전까지 fill.verified=false → 실제 사이트에서는 꺼짐
    fill: {
      verified: false,
      fields: [
        { key: "applicantName", labels: ["신청인 성명", "신청인"] },
        { key: "applicantPhone", labels: ["휴대전화", "연락처"] },
        { key: "address", labels: ["주소", "거주지 주소"] },
        { key: "childName", labels: ["대상 아동"] },
        { key: "childBirthDate", labels: ["아동 생년월일"] },
        { key: "hopeStartDate", labels: ["희망일", "서비스 희망일"] },
      ],
      nextLabels: ["다음", "다음 단계"],
    },
    submitLabels: ["신청서 제출", "신청하기", "제출하기", "신청", "제출"],
    nextLabels: ["다음", "다음 단계", "확인", "임시저장"],
    receipt: /(?:접수|신청)\s*번호\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,29})/,
    statusWords: ["접수", "처리중", "심사중", "신청완료", "처리완료", "지급결정"],
  };
})(typeof window !== "undefined" ? window : globalThis);

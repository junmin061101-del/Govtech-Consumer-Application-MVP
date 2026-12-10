// 아이사랑(www.childcare.go.kr) 어댑터 — 화면 판별·제출 버튼·접수 증거 규칙 (데이터만, 동작 없음).
//
// ⚠️ verified: false — 공개 페이지·안내 절차를 바탕으로 만든 '합성 기준'이다. 실제 로그인 뒤 화면에서 검증하기 전에는
//    서버의 ADAPTER_READY(isarang) 를 켜지 않으며, 그 전까지 운영의 아이사랑 작업은 L2(공식 사이트 인계)로 끝난다.
//    실제 검증: 권한 있는 성인 테스터 + 약관 검토 후, '구조 수집' 모드로 값 없이 화면 구조만 모아 이 규칙을 고친다.
(function (root) {
  root.CareOSAdapters = root.CareOSAdapters || {};
  root.CareOSAdapters.isarang = {
    site: "isarang",
    label: "아이사랑",
    version: "0.2.0-synthetic",
    verified: false,
    // 테스터 모드 설정 화면에 보여 줄 약관 주의 (2026-12-09 조사)
    testerWarning: "아이사랑 회원 약관 제14조④: 사이트에서 얻은 정보를 사전 승낙 없이 복사·제공 금지. 같은 포털의 유치원입학관리시스템 약관(2026-03-23 시행)은 봇·매크로 접근 금지 — 그 메뉴에서는 쓰지 마세요.",
    hosts: ["www.childcare.go.kr"],
    // 결과·현황 화면 판별에 쓰는 주소 조건 (공개 메뉴 번호)
    statusMenus: ["178"],
    statusUrl: "https://www.childcare.go.kr/?menuno=178",
    statusHint: "",
    applyMenus: ["175"],
    // 화면 판별 문구 (보이는 글자 기준, 공백 정리 후 포함 여부)
    text: {
      result: ["신청이 완료", "신청되었습니다", "접수되었습니다", "접수가 완료", "정상적으로 신청"],
      status: ["신청현황", "입소대기 신청현황", "등록대기 신청현황"],
      auth: ["본인인증", "본인 인증", "휴대폰 인증", "공동인증서", "금융인증서", "간편인증", "아이핀"],
      loggedIn: ["로그아웃"],
      error: ["오류가 발생", "세션이 만료", "다시 로그인", "잘못된 접근", "시스템 점검"],
      sessionExpired: ["세션이 만료", "다시 로그인"],
    },
    // 제출(신청) 버튼 글자 — 시스템은 누르지 않고 테두리만 표시·클릭만 감지한다
    // 신청서 채우기(테스트판·합성 화면 전용). 실제 화면 라벨로 검증하기 전까지 fill.verified=false → 실제 사이트에서는 꺼짐
    fill: {
      verified: false,
      fields: [
        { key: "applicantName", labels: ["보호자 성명", "보호자 이름"] },
        { key: "applicantPhone", labels: ["보호자 연락처", "연락처", "휴대폰"] },
        { key: "address", labels: ["주소"] },
        { key: "childName", labels: ["아동", "대상 아동"] },
        { key: "childBirthDate", labels: ["아동 생년월일", "생년월일"] },
        { key: "hopeStartDate", labels: ["입소 희망일", "이용 희망일"] },
      ],
      nextLabels: ["다음", "다음 단계"],
    },
    submitLabels: ["등록대기 신청", "입소대기 신청", "신청하기", "신청", "제출", "제출하기"],
    // 다음 단계로 가는 버튼 (제출 아님)
    nextLabels: ["다음", "다음 단계", "확인"],
    // 접수번호
    receipt: /(?:접수|신청)\s*번호\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,29})/,
    // 신청현황 표에서 접수로 볼 상태 글자
    statusWords: ["대기", "신청", "접수", "입소확정"],
  };
})(typeof window !== "undefined" ? window : globalThis);

// 관찰 결과 → 서버에 보낼 사건 결정 (순수 함수). 상태 전이 자체는 서버(agent/stateMachine)가 다시 검사한다.
// 원칙: 제출 클릭은 '감지'만, 못 봤다고 미제출로 보지 않는다. 확인이 안 되면 UNKNOWN 으로 가는 사건만 보낸다.
(function (root) {
  /**
   * @param {{state:string, screen:string, loggedIn:boolean, sessionExpired:boolean, receipt:string|null,
   *          statusRow:{status:string}|null, digest:string|null, approvedDigest:string|null, changeSent:boolean}} o
   * @returns {Array<object>} 보낼 사건 (앞에서부터 차례로)
   */
  function decide(o) {
    const s = o.state;
    if ((s === "SUBMIT" || s === "VERIFY") && o.sessionExpired) return [{ type: "CANNOT_CONFIRM", reason: "SESSION_EXPIRED" }];
    // 제출·확인 단계의 오류 화면: 제출됐는지 모른다 → 결과 확인 필요(UNKNOWN). 미제출로 단정하지 않는다
    if ((s === "SUBMIT" || s === "VERIFY") && o.screen === "error") return [{ type: "CANNOT_CONFIRM", reason: "SITE_ERROR" }];
    if (s === "EXECUTE" && o.screen === "auth") return [{ type: "AUTH_DETECTED" }];
    if (s === "WAIT_USER" && o.screen !== "auth" && o.screen !== "login" && o.loggedIn) return [{ type: "AUTH_DONE" }];
    if (s === "SUBMIT" && o.screen === "result") return [{ type: "RESULT_SEEN" }];
    if (s === "VERIFY" && o.screen === "result" && o.receipt) return [{ type: "RECEIPT_CONFIRMED", evidence: { source: "result_page", receiptNo: o.receipt } }];
    if ((s === "VERIFY" || s === "RECOVERING") && o.screen === "status" && o.statusRow)
      return [{ type: "RECEIPT_CONFIRMED", evidence: { source: "status_page", note: `신청현황에 '${o.statusRow.status}' 표시` } }];
    if (s === "SUBMIT" && o.screen === "form" && o.approvedDigest && o.digest && o.digest !== o.approvedDigest && !o.changeSent)
      return [{ type: "PAGE_CHANGED", digest: o.digest }];
    return [];
  }

  /** 상태별로 부모에게 보여 줄 안내 (확장 프로그램 작은 창) */
  const GUIDE = {
    EXECUTE: "신청서를 직접 채워 주세요. 다 채우면 '입력 마쳤어요'를 눌러 주세요.",
    WAIT_USER: "본인인증은 부모님이 직접 해 주세요. 끝나면 자동으로 다음 단계로 넘어가요.",
    REVIEW: "채운 칸을 확인해 주세요. 값은 CareOS 로 보내지 않아요.",
    SUBMIT: "초록 테두리의 제출 버튼은 부모님이 직접 눌러 주세요. CareOS 는 누르지 않아요.",
    VERIFY: "접수 결과를 확인하고 있어요. 접수번호가 안 보이면 신청현황에서 확인해 주세요.",
    UNKNOWN: "제출됐는지 아직 몰라요. 다시 제출하지 말고 신청현황(신청내역)을 먼저 확인해 주세요.",
    RECOVERING: "신청현황 화면을 열면 접수 여부를 확인해요.",
    COMPLETED: "접수를 확인했어요. 지원 결정은 담당 기관이 해요.",
  };

  root.CareOSFlow = { decide, GUIDE };
})(typeof window !== "undefined" ? window : globalThis);

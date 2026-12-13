// 로그인·가입 오류 문구와 비밀번호 규칙 (웹 로그인 화면·모바일 앱 공용). 순수 값.
export const MIN_PASSWORD = 8;

/** Firebase Auth 오류 코드 → 부모에게 보여 줄 말 */
export function authErrorMessage(code: string): string {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "이메일 또는 비밀번호가 맞지 않아요";
    case "auth/email-already-in-use":
      return "이미 가입한 이메일이에요. 로그인해 주세요";
    case "auth/invalid-email":
      return "이메일 주소를 확인해 주세요";
    case "auth/weak-password":
      return `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요`;
    case "auth/too-many-requests":
      return "시도가 너무 많았어요. 잠시 후 다시 시도해 주세요";
    case "auth/network-request-failed":
      return "네트워크 연결을 확인해 주세요";
    default:
      return "잠시 후 다시 시도해 주세요";
  }
}

/** 계정 찾기·계정 변경 화면 오류 (지금 비밀번호 확인·재설정 메일 등) */
export function accountErrorMessage(code: string): string {
  switch (code) {
    case "auth/invalid-email":
    case "auth/missing-email":
      return "이메일 주소를 확인해 주세요";
    case "auth/invalid-credential":
    case "auth/wrong-password":
      return "지금 비밀번호가 맞지 않아요";
    case "auth/email-already-in-use":
      return "이미 가입한 이메일이에요";
    case "auth/requires-recent-login":
      return "보안을 위해 지금 비밀번호를 다시 입력해 주세요";
    case "auth/too-many-requests":
      return "시도가 너무 많았어요. 잠시 후 다시 시도해 주세요";
    case "auth/network-request-failed":
      return "네트워크 연결을 확인해 주세요";
    default:
      return "잠시 후 다시 시도해 주세요";
  }
}

/** 비밀번호 재설정 메일을 보낸 뒤 안내 (fixed: 로그인 상태에서 내 주소로 보낸 경우) */
export const resetMailSentNote = (to: string, fixed: boolean) =>
  `${to}(으)로 비밀번호 재설정 메일을 보냈어요${fixed ? "" : " (가입한 이메일인 경우)"}. 메일의 링크에서 새 비밀번호를 정해 주세요. 메일이 안 보이면 스팸함도 확인해 주세요.`;

export const FIND_ACCOUNT_FOOTNOTE =
  "비밀번호 재설정 메일은 noreply 주소에서 보내요. 링크를 눌러야만 바뀌고, 바꾸면 다른 기기의 로그인은 끊겨요. 비밀번호와 인증번호는 저장하지 않아요.";

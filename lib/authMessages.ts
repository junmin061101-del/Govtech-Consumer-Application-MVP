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

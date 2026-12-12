// 회원가입 (동의·아이 연령·관심 지역) — F1 에서 웹 app/signup 과 같은 구성으로. 지금은 가입 전 계정이 들어오는 자리만.
import { Planned } from "../ui/Planned";
export default function Signup() {
  return <Planned title="회원가입" stage="F1" items={["약관·개인정보·만 14세·알림·AI 대화 수집(선택) 동의", "아이 연령(개월·만 나이, 여러 명)", "관심 지역 1~2개(행정동)", "휴대폰 인증(선택)"]} />;
}

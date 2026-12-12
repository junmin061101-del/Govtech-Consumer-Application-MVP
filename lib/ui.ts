// 화면 공통 스타일 조각과 API 호출. 모든 화면이 이 조각을 같이 써서 카드·칩·버튼 모양을 맞춘다.
// 순수 부분은 모바일 앱과 공유하려고 나눠 두고 여기서 그대로 다시 내보낸다 (웹 import 는 그대로).
import { createApi } from "./apiCore";
import { authFetch } from "./firebase";

export * from "./uiClasses";

/** /api 호출. 로그인했으면 ID 토큰·App Check 토큰을 붙인다 */
export const api = createApi(authFetch);

// /api 호출 규칙 (플랫폼 중립). 웹(lib/ui.ts api)과 모바일 앱이 같은 규칙을 쓴다:
//   JSON 본문이면 Content-Type, 실패면 서버의 error 문구 + status + code(예: TIMEOUT) 를 담은 Error.
export type ApiInit = RequestInit & { json?: unknown };
export type ApiFn = <T>(url: string, init?: ApiInit) => Promise<T>;
/** 서버 오류 (화면이 code·status 로 시간 초과 등을 구분한다) */
export type ApiError = Error & { status?: number; code?: string };

/** 연결 실패 안내 (웹·앱 공통) */
export const OFFLINE_MESSAGE = "인터넷에 연결되지 않았어요. 연결을 확인하고 다시 시도해 주세요";

/** 브라우저·RN fetch 의 연결 실패 (TypeError: Failed to fetch / Network request failed / fetch failed, Firebase network-request-failed) */
export const isNetworkError = (e: unknown) =>
  e instanceof TypeError || /network|failed to fetch|fetch failed/i.test(String((e as { code?: string; message?: string })?.code ?? "") + " " + String((e as Error)?.message ?? ""));

/** fetchFn: 로그인 토큰 등을 붙이는 fetch (웹: authFetch, 앱: 기기 로그인 토큰), base: 앱은 서버 주소 */
export function createApi(fetchFn: (url: string, init: RequestInit) => Promise<Response>, base = ""): ApiFn {
  return async function api<T>(url: string, init?: ApiInit): Promise<T> {
    let r: Response;
    try {
      r = await fetchFn(base + url, {
        ...init,
        headers: { ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}), ...(init?.headers as Record<string, string> | undefined) },
        body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
      });
    } catch (e) {
      // 화면이 취소한 요청은 그대로 알린다. 그 밖의 연결 실패(오프라인·서버에 닿지 않음)는 같은 안내로 바꾼다
      if (init?.signal?.aborted || (e as Error)?.name === "AbortError" || !isNetworkError(e)) throw e;
      throw Object.assign(new Error(OFFLINE_MESSAGE), { code: "OFFLINE" });
    }
    const j = (await r.json().catch(() => ({}))) as { error?: string; code?: unknown };
    if (!r.ok) throw Object.assign(new Error(j.error ?? "잠시 후 다시 시도해 주세요"), { status: r.status, code: typeof j.code === "string" ? j.code : undefined });
    return j as T;
  };
}

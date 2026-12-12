// /api 호출 — 웹과 같은 규칙(lib/apiCore), 같은 서버 API 34개.
import { apiCore } from "../shared";
import { API_BASE } from "./config";
import { authFetch } from "./firebase";

export const api = apiCore.createApi(authFetch, API_BASE);

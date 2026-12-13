// 웹 페이지를 앱 안 브라우저로 연다 (명세 방식 B). '/terms' 처럼 경로면 CareOS 웹 문서, 'https://…' 면 그 주소(외부 사이트·후기 등).
import * as WebBrowser from "expo-web-browser";
import { WEB_ORIGIN } from "./config";

export const openWeb = (pathOrUrl: string) => WebBrowser.openBrowserAsync(/^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${WEB_ORIGIN}${pathOrUrl}`);

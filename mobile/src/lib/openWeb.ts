// 웹 문서(이용약관·개인정보 처리방침 등)를 앱 안 브라우저로 연다 (명세 방식 B).
import * as WebBrowser from "expo-web-browser";
import { WEB_ORIGIN } from "./config";

export const openWeb = (path: string) => WebBrowser.openBrowserAsync(`${WEB_ORIGIN}${path}`);

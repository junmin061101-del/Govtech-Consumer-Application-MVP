// app.json 에 더해, Firebase Android 설정(google-services.json)이 있을 때만 푸시(FCM)를 연결한다.
// 파일은 커밋하지 않는다(공개 저장소). scripts/android-phone-build.sh 가 Firebase 에서 내려받는다. 없어도 앱은 빌드되고 푸시만 꺼진다.
const fs = require("node:fs");
const path = require("node:path");

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    ...(fs.existsSync(path.join(__dirname, "google-services.json")) ? { googleServicesFile: "./google-services.json" } : {}),
  },
});

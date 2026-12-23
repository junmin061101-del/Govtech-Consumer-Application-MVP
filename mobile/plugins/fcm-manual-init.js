// FCM(푸시)이 앱을 켜자마자 기기 토큰을 만들어 Google 에 보내지 않게 한다.
// 토큰은 부모가 '내 정보 > 앱 알림'을 켤 때만 만든다 (src/lib/push.ts getDevicePushTokenAsync 는 이 설정과 상관없이 동작).
const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, "firebase_messaging_auto_init_enabled", "false");
    return c;
  });

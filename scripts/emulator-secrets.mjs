// Functions 에뮬레이터용 비밀값 자리표시(functions/.secret.local). 이미 있으면 그대로 둔다.
import fs from "node:fs";
const file = new URL("../functions/.secret.local", import.meta.url);
const names = ["PKEY_SECRET", "NICKNAME_SECRET", "SEOUL_OPEN_API_KEY", "DATA_GO_KR_SERVICE_KEY", "KAKAO_REST_API_KEY", "NAVER_API_HUB_CLIENT_ID", "NAVER_API_HUB_CLIENT_SECRET", "CHILDCARE_CPMS_KEY"];
const have = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const missing = names.filter((n) => !new RegExp(`^${n}=`, "m").test(have));
if (missing.length) {
  fs.writeFileSync(file, have + (have && !have.endsWith("\n") ? "\n" : "") + missing.map((n) => `${n}=-`).join("\n") + "\n");
  console.log(`functions/.secret.local 에 ${missing.join(", ")} 자리를 만들었습니다 (값은 '-' = 없음). 필요한 값만 채우세요.`);
}

// 볼트(가족 정보 암호화) 로컬 키: 에뮬레이터 전용 무작위 AES-256 키를 functions/.env.local(커밋 안 함, 에뮬레이터만 읽음)에 한 번 만든다.
// 운영은 Cloud KMS(CAREOS_KMS_KEY)만 쓰고 이 키는 쓰지 않는다 (lib/server/vault.ts). 값은 화면에 찍지 않는다.
const envFile = new URL("../functions/.env.local", import.meta.url);
const envHave = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
if (!/^CAREOS_VAULT_KEY=/m.test(envHave)) {
  const key = (await import("node:crypto")).randomBytes(32).toString("base64");
  fs.writeFileSync(envFile, envHave + (envHave && !envHave.endsWith("\n") ? "\n" : "") + `CAREOS_VAULT_KEY=${key}\n`);
  console.log("functions/.env.local 에 에뮬레이터 전용 CAREOS_VAULT_KEY 를 만들었습니다.");
}

// 앱 푸시 화면·토큰 등록을 에뮬레이터에서 시험하도록 켠다 (운영은 승인 전까지 꺼짐). 에뮬레이터 프로젝트에는 발송 권한이 없어 실제로 나가지 않는다.
const envNow = fs.readFileSync(envFile, "utf8");
if (!/^PUSH_SEND=/m.test(envNow)) fs.writeFileSync(envFile, envNow + (envNow.endsWith("\n") ? "" : "\n") + "PUSH_SEND=on\n");

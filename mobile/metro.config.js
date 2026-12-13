// 공유 보안 코어(저장소 루트의 crypto/vault · security/piiScrubber · adapters/playbook/bridge)를
// 복사하지 않고 그대로 번들한다. 루트 전체(Next.js·node_modules)는 보지 않고 세 폴더만 연다.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const root = path.resolve(__dirname, "..");
const SHARED = {
  "@careos/crypto": path.join(root, "crypto"),
  "@careos/security": path.join(root, "security"),
  "@careos/bridge": path.join(root, "adapters/playbook/bridge"),
  // Agent Browser 앱 쪽 실행기 (확장 프로그램과 같은 채우기 규칙). lib/familyFields 를 상대 경로로 부른다
  "@careos/agent-host": path.join(root, "agent/browserHost"),
  // 웹과 같은 업무 로직·타입 (lib/ 순수 모듈만, 목록: src/shared/index.ts · tests/careos2/sharedPurity.test.ts)
  "@careos/lib": path.join(root, "lib"),
  // 웹과 같은 공개 데이터 파일 (전국 시군구 이름표 등)
  "@careos/data": path.join(root, "data"),
};

const config = getDefaultConfig(__dirname);
// agent/stateMachine(합성 검증용 로컬 상태 동기화)·lib/familyFields 를 상대 경로로 부른다
config.watchFolders = [...(config.watchFolders ?? []), ...Object.values(SHARED), path.join(root, "lib"), path.join(root, "agent")];

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const [alias, dir] of Object.entries(SHARED)) {
    if (moduleName === alias || moduleName.startsWith(`${alias}/`)) {
      const rest = moduleName.slice(alias.length).replace(/^\//, "");
      const target = path.join(dir, rest || "index");
      return context.resolveRequest(context, target, platform);
    }
  }
  // 공유 파일이 부르는 패키지(zod 등)는 루트가 아니라 앱의 node_modules 에서 찾는다 (두 벌이 섞이지 않게)
  const fromShared = Object.values(SHARED).some((d) => context.originModulePath.startsWith(d + path.sep));
  if (fromShared && !moduleName.startsWith(".") && !path.isAbsolute(moduleName)) {
    const ctx = { ...context, originModulePath: path.join(__dirname, "index.js") };
    return upstream ? upstream(ctx, moduleName, platform) : ctx.resolveRequest(ctx, moduleName, platform);
  }
  return upstream ? upstream(context, moduleName, platform) : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

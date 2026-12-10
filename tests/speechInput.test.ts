// 음성 받아쓰기 결과 합치기 (브라우저 인식 결과 모양은 Android Chrome·데스크톱 Chrome 에서 관찰되는 형태를 흉내 냄)
import { describe, expect, it } from "vitest";
import { joinText, mergeTranscripts } from "@/components/useSpeechInput";

describe("mergeTranscripts", () => {
  it("Android 연속 모드의 누적 결과는 한 번만 (같은 말 반복 X)", () => {
    expect(mergeTranscripts(["상도동", "상도동 어린이집", "상도동 어린이집 알려줘"])).toBe("상도동 어린이집 알려줘");
    // 띄어쓰기·문장부호가 달라도 누적으로 본다
    expect(mergeTranscripts(["상도동어린이집", "상도동 어린이집 알려줘."])).toBe("상도동 어린이집 알려줘.");
  });
  it("데스크톱 연속 모드의 이어지는 결과는 이어 붙인다", () => {
    expect(mergeTranscripts(["상도동 어린이집", " 알려줘"])).toBe("상도동 어린이집 알려줘");
  });
  it("같은 조각 반복·빈 조각은 버린다", () => {
    expect(mergeTranscripts(["어린이집 알려줘", "알려줘", "", "  "])).toBe("어린이집 알려줘");
    expect(mergeTranscripts(["상도동", "상도동"])).toBe("상도동");
  });
  it("앞서 확정한 말 + 다시 들은 말 (자동 다시 듣기)", () => {
    expect(mergeTranscripts(["상도동 어린이집", "평일 7시부터 9시까지"])).toBe("상도동 어린이집 평일 7시부터 9시까지");
  });
});

describe("joinText", () => {
  it("입력칸에 있던 글 뒤에 띄어 이어 쓴다", () => {
    expect(joinText("만 3세", "상도동 어린이집")).toBe("만 3세 상도동 어린이집");
    expect(joinText("", "상도동")).toBe("상도동");
    expect(joinText("만 3세 ", "")).toBe("만 3세");
  });
});

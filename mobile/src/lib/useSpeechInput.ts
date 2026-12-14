// 음성 입력 (한국어) — 웹 components/useSpeechInput 과 같은 규칙: 마이크 전 글 뒤에 이어 쓰기, 누적·중복 결과 합치기(lib/speechText),
// 잠깐 쉬어 끝나면 60초 안에서 이어 듣기, 보낸 뒤 늦게 온 결과는 버리기. 보내기는 부모가 누른다.
// 인식은 휴대폰의 음성 인식 서비스(Android: Google, iOS: Apple)가 하고, 녹음은 CareOS 서버로 보내지 않는다.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState } from "react";
import { speechText as ST } from "../shared";

const ERRORS: Record<string, string> = {
  "not-allowed": "마이크 권한이 꺼져 있어요. 휴대폰 설정에서 CareOS 마이크를 허용해 주세요.",
  "service-not-allowed": "이 휴대폰에서는 음성 인식을 쓸 수 없어요.",
  "audio-capture": "마이크를 찾지 못했어요.",
  network: "음성 인식 연결이 끊겼어요. 다시 눌러 주세요.",
  "language-not-supported": "이 휴대폰의 음성 인식이 한국어를 지원하지 않아요.",
};

export function useSpeechInput(onText: (text: string, final: boolean) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  const s = useRef({ prefix: "", committed: "", last: "", stopped: true, discarded: false, startedAt: 0, restarts: 0 });

  useEffect(() => {
    try {
      setSupported(ExpoSpeechRecognitionModule.isRecognitionAvailable());
    } catch {
      setSupported(false);
    }
    return () => {
      s.current.stopped = true;
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        /* 이미 멈춤 */
      }
    };
  }, []);

  const listen = useCallback(() => {
    ExpoSpeechRecognitionModule.start({ lang: "ko-KR", interimResults: true, continuous: false, maxAlternatives: 1 });
  }, []);

  useSpeechRecognitionEvent("result", (e) => {
    const r = s.current;
    if (r.discarded || r.stopped) return; // 보낸 뒤 늦게 온 결과로 입력칸을 다시 채우지 않는다
    r.last = ST.mergeTranscripts([e.results[0]?.transcript ?? ""]);
    cb.current(ST.joinText(r.prefix, ST.mergeTranscripts([r.committed, r.last].filter(Boolean))), e.isFinal && r.last.length > 0);
  });
  useSpeechRecognitionEvent("error", (e) => {
    if (e.error === "aborted") return;
    const r = s.current;
    if (e.error === "no-speech" || e.error === "speech-timeout") {
      if (!r.committed && !r.last) setError("말씀이 들리지 않았어요. 다시 눌러 주세요.");
      r.stopped = true;
      return;
    }
    r.stopped = true;
    setError(ERRORS[e.error] ?? "음성을 알아듣지 못했어요. 다시 눌러 주세요.");
  });
  useSpeechRecognitionEvent("end", () => {
    const r = s.current;
    if (r.last) r.committed = ST.mergeTranscripts([r.committed, r.last]);
    r.last = "";
    // 부모가 멈추지 않았으면 이어서 다시 듣는다 (60초·8번 안)
    if (!r.stopped && Date.now() - r.startedAt < ST.MAX_LISTEN_MS && r.restarts < ST.MAX_RESTARTS) {
      r.restarts += 1;
      listen();
      return;
    }
    setListening(false);
    if (r.committed && !r.discarded) cb.current(ST.joinText(r.prefix, r.committed), true);
  });

  const start = useCallback(
    async (prefix = "") => {
      setError(null);
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        setError(ERRORS["not-allowed"]);
        return;
      }
      s.current = { prefix, committed: "", last: "", stopped: false, discarded: false, startedAt: Date.now(), restarts: 0 };
      setListening(true);
      listen();
    },
    [listen],
  );
  /** 멈추기. discard 면 받아쓴 결과를 버린다 (보내기를 누른 경우) */
  const stop = useCallback((opts: { discard?: boolean } = {}) => {
    s.current.stopped = true;
    s.current.discarded = Boolean(opts.discard);
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      setListening(false);
    }
  }, []);

  return { supported, listening, error, start, stop };
}

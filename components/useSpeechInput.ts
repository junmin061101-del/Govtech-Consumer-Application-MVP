"use client";

// 브라우저 음성 인식(Web Speech API, 한국어). Chrome·Edge·Android·Safari(iOS 14.5+)에서 된다. 지원하지 않으면 supported=false.
// 녹음 파일은 CareOS 서버로 보내지 않는다. 글자로 바뀐 문장만 입력칸에 들어간다(변환은 브라우저 제공사가 한다).
//
// 받아쓰기 품질 문제와 대응 (2026-12-10):
// 1) Android Chrome 은 연속 모드에서 결과를 '누적 문장'으로 여러 번 준다("상도동" → "상도동 어린이집" → …).
//    결과를 그냥 이어 붙이면 같은 말이 반복된다 → mergeTranscripts 가 누적·중복 결과를 하나로 합친다.
// 2) 모바일은 잠깐 쉬면 인식이 저절로 끝난다 → 부모가 멈추기 전이면 자동으로 다시 듣고, 앞서 받아쓴 말은 이어 붙인다.
// 3) 마이크를 누르기 전에 입력칸에 쓴 글은 지우지 않고 그 뒤에 이어 쓴다.
import { useEffect, useRef, useState } from "react";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Recognition = any;

const ERRORS: Record<string, string> = {
  "not-allowed": "마이크 권한이 꺼져 있어요. 브라우저 설정에서 마이크를 허용해 주세요.",
  "service-not-allowed": "이 브라우저에서는 음성 인식을 쓸 수 없어요.",
  "audio-capture": "마이크를 찾지 못했어요.",
  network: "음성 인식 연결이 끊겼어요. 다시 눌러 주세요.",
};

/** 한 번 누른 뒤 최대로 듣는 시간 (자동 다시 듣기 포함) */
export const MAX_LISTEN_MS = 60_000;
/** 자동 다시 듣기 횟수 상한 (권한·기기 문제로 바로 끝나는 경우 무한 반복 방지) */
const MAX_RESTARTS = 8;

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** 비교용: 띄어쓰기·문장부호를 뺀 글자 */
const bare = (s: string) => s.replace(/[\s.,!?·~]/g, "");

/**
 * 인식 결과 조각들 → 한 문장. 누적 결과(뒤 조각이 앞 조각을 포함)·같은 조각 반복을 합친다.
 * 예) ["상도동", "상도동 어린이집", "상도동 어린이집 알려줘"] → "상도동 어린이집 알려줘"
 *     ["상도동 어린이집", "알려줘"] → "상도동 어린이집 알려줘"
 */
export function mergeTranscripts(parts: string[]): string {
  const out: string[] = [];
  for (const raw of parts) {
    const t = squash(raw);
    if (!t) continue;
    const last = out[out.length - 1];
    if (last !== undefined) {
      if (bare(t).startsWith(bare(last))) {
        out[out.length - 1] = t; // 누적 결과: 더 긴 쪽으로 바꾼다
        continue;
      }
      if (bare(last).startsWith(bare(t)) || bare(last).endsWith(bare(t))) continue; // 이미 들어 있는 조각
    }
    out.push(t);
  }
  return out.join(" ");
}

/** 입력칸에 있던 글 + 받아쓴 글 (사이 띄어쓰기 하나) */
export const joinText = (...xs: string[]) => squash(xs.filter((x) => squash(x)).join(" "));

/**
 * onText(text, final): 입력칸 전체 글을 돌려준다 (시작 전 글 + 받아쓴 글).
 * start(prefix): 마이크를 누를 때 입력칸에 있던 글. 그 뒤에 이어 쓴다.
 */
export function useSpeechInput(onText: (text: string, final: boolean) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const cb = useRef(onText);
  // 한 번 누른 동안의 상태: 시작 전 글 · 앞선 인식에서 확정한 글 · 부모가 멈췄는지 · 시작 시각 · 다시 듣기 횟수
  const session = useRef({ prefix: "", committed: "", stopped: false, discarded: false, startedAt: 0, restarts: 0, last: "" });
  useEffect(() => {
    cb.current = onText;
  }, [onText]);

  useEffect(() => {
    const w = window as any;
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      session.current.stopped = true;
      rec.current?.abort?.();
    };
  }, []);

  const listen = () => {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return false;
    const r: Recognition = new Ctor();
    r.lang = "ko-KR";
    r.interimResults = true;
    // Android 는 연속 모드가 누적 결과를 반복해서 주므로 한 문장씩 듣고 자동으로 다시 듣는다
    r.continuous = !/Android/i.test(navigator.userAgent);
    r.maxAlternatives = 1;
    r.onresult = (e: any) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0].transcript);
      const s = session.current;
      if (s.discarded) return; // 보낸 뒤 늦게 온 결과로 입력칸을 다시 채우지 않는다
      s.last = mergeTranscripts(parts);
      const final = Boolean(e.results[e.results.length - 1]?.isFinal);
      const text = joinText(s.prefix, mergeTranscripts([s.committed, s.last].filter(Boolean)));
      cb.current(text, final && s.last.length > 0);
    };
    r.onerror = (e: any) => {
      if (e.error === "aborted") return;
      // 말 없이 끝난 것은 자동 다시 듣기에서 흔하다 → 이미 받아쓴 말이 있으면 조용히 끝낸다
      if (e.error === "no-speech") {
        if (!session.current.committed && !session.current.last) setError("말씀이 들리지 않았어요. 다시 눌러 주세요.");
        session.current.stopped = true;
        return;
      }
      session.current.stopped = true;
      setError(ERRORS[e.error] ?? "음성을 알아듣지 못했어요. 다시 눌러 주세요.");
    };
    r.onend = () => {
      const s = session.current;
      // 이번 인식에서 받은 말을 확정하고, 부모가 멈추지 않았으면 이어서 다시 듣는다
      if (s.last) s.committed = mergeTranscripts([s.committed, s.last]);
      s.last = "";
      rec.current = null;
      const keep = !s.stopped && Date.now() - s.startedAt < MAX_LISTEN_MS && s.restarts < MAX_RESTARTS;
      if (keep) {
        s.restarts += 1;
        if (listen()) return;
      }
      setListening(false);
      if (s.committed && !s.discarded) cb.current(joinText(s.prefix, s.committed), true);
    };
    rec.current = r;
    try {
      r.start();
      return true;
    } catch {
      rec.current = null;
      return false;
    }
  };

  const start = (prefix = "") => {
    setError(null);
    session.current = { prefix, committed: "", stopped: false, discarded: false, startedAt: Date.now(), restarts: 0, last: "" };
    if (listen()) setListening(true);
    else setError("음성 인식을 시작하지 못했어요.");
  };

  /** discard: 질문을 보내면서 멈출 때 — 늦게 오는 결과를 입력칸에 넣지 않는다 */
  const stop = (opts: { discard?: boolean } = {}) => {
    session.current.stopped = true;
    if (opts.discard) session.current.discarded = true;
    rec.current?.stop?.();
  };

  return { supported, listening, error, start, stop };
}

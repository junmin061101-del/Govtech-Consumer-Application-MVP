"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { readAgentTopic, type AgentTopic } from "@/lib/benefits";
import { useCurrentLocation, type Here } from "@/components/useCurrentLocation";
import { api, cardList, sectLabel } from "@/lib/ui";
import { reviewLinks } from "@/lib/reviewLinks";
import BlogPosts from "@/components/BlogPosts";
import EmailCompose from "@/components/EmailCompose";
import IsarangGuideCard from "@/components/IsarangGuideCard";
import TaskPanel from "@/components/TaskPanel";
import { canCaptureScreen, IMAGE_ACCEPT, PDF_ACCEPT, shotFromDataUrl, shotFromFile, shotFromScreen, type Shot } from "@/lib/capture";
import { CameraIcon, ChatIcon, ChevronRightIcon, FileIcon, ImageIcon, LinkIcon, LocateIcon, MicIcon, PlusIcon, ScreenIcon, SearchIcon, SendIcon, StopIcon } from "@/components/icons";
import { useSpeechInput } from "@/components/useSpeechInput";
import type { ReactNode } from "react";

// 대화 기록은 이 탭(sessionStorage)에만 둔다. 서버는 저장하지 않고, 매 요청에 기록 전체를 그대로 다시 보낸다.
// 기록은 덧붙이기만 한다 (Gemini 응답의 thoughtSignature 가 앞선 대화와 이어져 있어 중간을 고치면 안 된다).
const STORE_KEY = "careos:agent:v2";
const MAX_STEPS = 8;
/** 서버(lib/server/agent.ts MAX_IMAGES)와 같은 값 */
const MAX_SHOTS = 3;

// Gemini 대화 형식 (role: user | model, parts)
type Part = {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: unknown;
  inlineData?: { mimeType: string; data: string };
  [k: string]: unknown;
};
type Msg = { role: "user" | "model"; parts: Part[] };

const SUGGESTIONS = [
  "부모급여 신청 방법이랑 필요한 서류 알려줘",
  "내 주변에서 평일 저녁 8시까지 맡길 수 있는 곳 찾아줘",
  "지금 자리 있는 어린이집 알려줘",
  "아이돌봄 서비스는 어떻게 신청해?",
  "아이사랑 등록대기 신청 같이 해줘",
];

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 앱이 메시지 앞에 붙이는 정보 줄. AI 는 이 줄로 오늘 날짜·현재 위치(·신청 대상)를 안다 (화면에는 숨긴다) */
function contextLine(here: Here | null, topic: AgentTopic | null = null) {
  const now = new Date();
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const loc = here
    ? `현재 위치: ${here.label} (행정동 ${here.emdCode}, 대략 좌표 ${here.lat.toFixed(3)},${here.lng.toFixed(3)})`
    : "현재 위치: 사용 안 함";
  const t = topic ? ` · 대상: ${topic.targetType === "benefit" ? "혜택" : "시설"} ${topic.targetId} "${topic.name}" (${topic.action === "apply" ? "신청하고 싶어함" : "자격 확인 원함"})` : "";
  return `[오늘 ${ymd}(${WEEK[now.getDay()]}) · ${loc}${t}]`;
}
const CONTEXT_RE = /^\[오늘 [^\]]*\]\n?/;

const TOOL_LABELS: Record<string, string> = {
  get_my_profile: "프로필 확인",
  find_dong: "동네 찾기",
  search_facilities: "시설 검색",
  search_knowledge: "안내 문서 검색",
  list_my_alerts: "알림 확인",
  get_review_links: "후기 링크 찾기",
  draft_email: "메일 초안 쓰기",
  isarang_guide: "아이사랑 안내 준비",
  create_vacancy_alert: "빈자리 알림 등록",
};

type ReviewLinkView = { label: string; url: string };

/** get_review_links 도구 결과(시설 이름·주소) → 버튼용 링크. 링크는 지도 화면과 같은 규칙으로 앱이 만든다 */
function reviewLinksOf(p: Part): { facility: string; address: string; links: ReviewLinkView[] } | null {
  const fr = p.functionResponse as { name?: string; response?: { facility?: unknown; address?: unknown } } | undefined;
  if (fr?.name !== "get_review_links" || typeof fr.response?.facility !== "string" || !fr.response.facility) return null;
  const name = fr.response.facility;
  const address = typeof fr.response.address === "string" ? fr.response.address : "";
  return { facility: name, address, links: reviewLinks({ name, address }) };
}

function load(): Msg[] {
  try {
    return JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "[]");
  } catch {
    return [];
  }
}
/** 확장 프로그램이 보낸 아이사랑 화면은 열려 있는 상담 화면 중 하나만 받는다 (작은 창 > 시트 > 탭) */
const PRIORITY: Record<string, number> = { pip: 3, sheet: 2, page: 1 };
const mounted = new Map<string, number>();
const isTop = (id: string) => [...mounted.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] === id;
export const PAGE_INFO_RE = /^\[아이사랑 화면 정보\]/;

/** 같은 대화를 쓰는 다른 화면(AI 상담 탭·떠 있는 창·작은 창)에 바뀐 것을 알린다 */
const SYNC_EVENT = "careos-agent-sync";

function save(m: Msg[], from: string) {
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(m));
  } catch {
    /* 저장 못 해도 대화는 계속된다 */
  }
  window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: from }));
}

/** 한 줄 안의 **굵게**, [링크](https://…). *기울임* 표시는 기호만 뺀다 */
function Inline({ text }: { text: string }) {
  const tokens = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g);
  return (
    <>
      {tokens.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
        const link = p.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (link) {
          return (
            <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline">
              {link[1]}
            </a>
          );
        }
        return <span key={i}>{p.replace(/(^|\s)\*([^*]+)\*(?=\s|$|[.,)])/g, "$1$2")}</span>;
      })}
    </>
  );
}

/** AI 답변의 간단한 마크다운: 제목(#), 구분선(---), 목록(- , 1.), 굵게. 그 밖은 그대로 보여 준다 */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-1">
      {text.split("\n").map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-1" />;
        if (/^-{3,}$/.test(t)) return <hr key={i} className="my-2 border-stone-200" />;
        const h = t.match(/^#{1,4}\s+(.*)$/);
        if (h) return <p key={i} className="pt-1 font-bold"><Inline text={h[1]} /></p>;
        const bullet = line.match(/^(\s*)[-*]\s+(.*)$/);
        if (bullet) return <p key={i} className={bullet[1] ? "pl-6" : "pl-3"}>· <Inline text={bullet[2]} /></p>;
        return <p key={i} className={/^\s+/.test(line) ? "pl-6" : ""}><Inline text={t} /></p>;
      })}
    </div>
  );
}

/** 답변에 들어 있는 출처 링크를 아래에 칩으로 모아 보여 준다 */
function SourceChips({ text }: { text: string }) {
  const links = [...new Map([...text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => [m[2], m[1]])).entries()].slice(0, 4);
  if (links.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-stone-100 pt-2.5">
      {links.map(([url, label]) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-7 max-w-full items-center gap-1 truncate whitespace-nowrap rounded-full bg-stone-100 px-2.5 text-[12px] font-semibold text-stone-700 hover:bg-stone-200"
        >
          <LinkIcon className="h-3 w-3 shrink-0" /> {label}
        </a>
      ))}
    </div>
  );
}

export type AgentVariant = "page" | "sheet" | "pip";

/**
 * AI 상담 대화 화면. AI 상담 탭(page), 어느 화면에서나 띄우는 시트(sheet), 다른 사이트를 보면서 쓰는 작은 창(pip)이
 * 같은 대화(sessionStorage)를 함께 쓴다.
 */
export default function AgentChat({ variant = "page", actions }: { variant?: AgentVariant; actions?: ReactNode }) {
  const compact = variant !== "page";
  const id = useRef(Math.random().toString(36).slice(2)).current;
  const { flags, loading, profile } = useAuth();
  const aiLog = Boolean(profile?.consents.aiLog?.agreed);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [pageInfo, setPageInfo] = useState<string | null>(null);
  const [camMenu, setCamMenu] = useState(false);
  const [extInstalled, setExtInstalled] = useState(false);
  useEffect(() => setExtInstalled(Boolean(document.documentElement.dataset.careosExt)), []);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // 지도·혜택에서 넘어온 대상: "〈이름〉에 대해 대화하기" — 부모가 필요한 도움을 말할 때까지 모델을 부르지 않는다
  const [topic, setTopic] = useState<AgentTopic | null>(null);
  const [topicSent, setTopicSent] = useState(false);
  useEffect(() => {
    if (variant === "page") setTopic(readAgentTopic(window.location.search));
  }, [variant]);
  // 현재 위치 (지도 화면과 같은 설정을 쓴다)
  const { here, busy: locBusy, error: locError, enable, disable } = useCurrentLocation();
  const toggleLocation = async () => {
    setError(null);
    if (here) disable();
    else await enable();
  };

  // 'CareOS 신청 도우미' 확장 프로그램이 보낸 아이사랑 화면(요약 + 캡처)을 첨부한다. 보내기는 부모가 누른다
  useEffect(() => {
    mounted.set(id, PRIORITY[variant] ?? 0);
    const onMsg = async (e: MessageEvent) => {
      const d = e.data;
      if (e.source !== window || e.origin !== window.location.origin || d?.source !== "careos-ext" || d.type !== "isarang-screen") return;
      if (!isTop(id)) return;
      setPageInfo(String(d.summary ?? "").slice(0, 4000) || null);
      if (typeof d.image === "string") setShot(await shotFromDataUrl(d.image).catch(() => null));
    };
    window.addEventListener("message", onMsg);
    return () => {
      mounted.delete(id);
      window.removeEventListener("message", onMsg);
    };
  }, [id, variant]);

  useEffect(() => {
    setMessages(load());
    const onSync = (e: Event) => {
      if ((e as CustomEvent).detail !== id) {
        setMessages(load());
        // 다른 화면에서 보냈으면 이 화면의 첨부는 비운다
        setShot(null);
        setPageInfo(null);
      }
    };
    window.addEventListener(SYNC_EVENT, onSync);
    return () => window.removeEventListener(SYNC_EVENT, onSync);
  }, [id]);

  // 음성 입력: 말하는 동안 입력칸에 글자가 차고, 말을 마치면 바로 보낸다
  // 음성 입력: 듣는 동안 글자를 입력칸에 채운다. 보내기는 부모가 누른다(멈춘 뒤 고칠 수 있게)
  const speech = useSpeechInput((text) => setInput(text));
  // 중괄호 필수: 최신 브라우저의 scrollIntoView 는 Promise 를 돌려줘서, 그대로 반환하면 React 가 정리 함수로 부르다 터진다
  useEffect(() => {
    void bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  if (loading) return null;
  if (!flags.agent) return <p className="p-6 text-center text-sm text-stone-500">아직 열리지 않은 기능이에요.</p>;

  const shotsUsed = messages.reduce((n, m) => n + m.parts.filter((p) => p.inlineData).length, 0);
  const capture = async (from: "screen" | "file", file?: File) => {
    setError(null);
    if (shotsUsed >= MAX_SHOTS) {
      setError(`사진·파일은 대화당 ${MAX_SHOTS}개까지예요. '새 대화'로 이어서 물어봐 주세요.`);
      return;
    }
    try {
      setShot(from === "screen" ? await shotFromScreen() : await shotFromFile(file!));
    } catch (e) {
      const name = (e as Error)?.name;
      if (name !== "NotAllowedError" && name !== "AbortError") setError((e as Error).message || "캡처하지 못했어요");
    }
  };
  // 카드의 '막히면 화면 보내기': 컴퓨터는 화면 공유로 바로 찍고, 휴대폰은 사진(캡처) 고르기
  const startCapture = () => (canCaptureScreen() ? void capture("screen") : fileRef.current?.click());

  /** 시간 초과(서버 504 · Hosting 60초 초과)인가 */
  const isTimeout = (e: unknown) => (e as { code?: string }).code === "TIMEOUT" || (e as { status?: number }).status === 504;
  const [resumable, setResumable] = useState(false);

  /**
   * 질문 하나를 끝까지 (도구 단계 반복). 한 단계가 시간 초과면 짧은 답 모드로 한 번만 다시 시도하고,
   * 그래도 안 되면 질문을 기록에 둔 채 '다시 시도' 버튼을 보여 준다 (질문을 다시 쓰지 않아도 된다).
   */
  const run = async (start: Msg[]) => {
    let history = start;
    setResumable(false);
    setBusy("생각하는 중…");
    // 오래 걸리면 기다리는 이유를 알려 준다 (도구 단계마다 다시 잰다)
    let slow: ReturnType<typeof setTimeout> | null = null;
    const watch = (label: string) => {
      if (slow) clearTimeout(slow);
      slow = setTimeout(() => setBusy(`${label} — 자료가 많아 조금 걸리고 있어요`), 15_000);
    };
    watch("생각하는 중…");
    // 질문 하나 = turnId 하나 (도구 단계가 여러 번이어도 같은 질문). 요청마다 requestId (같은 요청 두 번 실행 방지)
    const turnId = crypto.randomUUID();
    try {
      for (let i = 0; i < MAX_STEPS; i++) {
        let r: { append: Msg[]; done: boolean; toolLabels: string[] };
        try {
          r = await api("/api/agent", { method: "POST", json: { contents: history, turnId, requestId: crypto.randomUUID() } });
        } catch (e) {
          if (!isTimeout(e)) throw e;
          setBusy("답이 늦어 짧게 다시 물어보고 있어요…");
          watch("답이 늦어 짧게 다시 물어보고 있어요…");
          r = await api("/api/agent", { method: "POST", json: { contents: history, turnId, requestId: crypto.randomUUID(), retry: true } });
        }
        history = [...history, ...r.append];
        setMessages(history);
        save(history, id);
        // AI 가 아이사랑 버튼 표시를 요청하면 확장 프로그램에 전한다 (표시만, 누르지 않음)
        for (const m of r.append) {
          for (const p of m.parts) {
            if (p.functionCall?.name === "point_on_isarang") {
              window.postMessage({ source: "careos-app", type: "highlight", text: p.functionCall.args?.text, note: p.functionCall.args?.note }, window.location.origin);
            }
          }
        }
        if (r.done) break;
        setBusy(`${r.toolLabels.join(", ")} 중…`);
        watch(`${r.toolLabels.join(", ")} 중…`);
      }
    } catch (e) {
      if (isTimeout(e)) {
        setError("답이 늦어지고 있어요. 질문은 그대로 남아 있으니 '다시 시도'를 눌러 주세요.");
        setResumable(true);
      } else setError((e as Error).message);
      // 실패한 질문은 기록 끝에 남아 있으므로, 그대로 두면 다음 질문과 함께 다시 보내진다
    } finally {
      if (slow) clearTimeout(slow);
      setBusy(null);
    }
  };

  /** 시간 초과로 멈춘 질문을 그대로 이어서 (새 질문을 보태지 않는다) */
  const resume = () => {
    if (busy) return;
    setError(null);
    void run(messages);
  };

  const send = async (text: string) => {
    const q = text.trim() || (shot || pageInfo ? "이 화면에서 다음에 뭘 하면 돼?" : "");
    if (!q || busy) return;
    setError(null);
    setInput("");
    // 대상 정보는 그 대상 대화의 첫 질문에만 싣는다
    const parts: Part[] = [{ text: `${contextLine(here, topic && !topicSent ? topic : null)}\n${q}` }];
    if (topic) setTopicSent(true);
    if (pageInfo) parts.push({ text: pageInfo });
    if (shot) parts.push({ inlineData: { mimeType: shot.mimeType, data: shot.data } });
    setShot(null);
    setPageInfo(null);
    const history: Msg[] = [...messages, { role: "user", parts }];
    setMessages(history);
    save(history, id);
    await run(history);
  };


  const reset = () => {
    setMessages([]);
    save([], id);
    setError(null);
    setResumable(false);
  };

  // 화면에 보이는 것: 사용자 질문, AI 의 글, 도구 사용 표시. 도구 결과·사고 내용은 숨긴다
  type View = {
    key: string;
    kind: "user" | "assistant" | "tool" | "links" | "email" | "isarang" | "point";
    pageInfo?: boolean;
    text: string;
    image?: string;
    task?: string;
    links?: ReviewLinkView[];
    address?: string;
    email?: { subject: string; body: string };
  };
  const view = messages.flatMap((m, i): View[] => {
    if (m.role === "user") {
      // 후기 링크 도구의 결과는 버튼으로 바로 보여 준다 (AI 가 주소를 다시 쓰지 않게)
      const linkViews = m.parts.flatMap((p, j): View[] => {
        const links = reviewLinksOf(p);
        return links ? [{ key: `l${i}-${j}`, kind: "links", text: links.facility, links: links.links, address: links.address }] : [];
      });
      if (linkViews.length) return linkViews;
      const info = m.parts.some((p) => p.text && PAGE_INFO_RE.test(p.text));
      const text = m.parts
        .filter((p) => !(p.text && PAGE_INFO_RE.test(p.text)))
        .map((p) => p.text ?? "")
        .join("")
        .replace(CONTEXT_RE, "")
        .trim();
      const img = m.parts.find((p) => p.inlineData)?.inlineData;
      return text || img || info
        ? [{ key: `u${i}`, kind: "user", text, image: img ? `data:${img.mimeType};base64,${img.data}` : undefined, pageInfo: info }]
        : [];
    }
    return m.parts.flatMap((p, j): View[] =>
      p.thought
        ? []
        : p.text?.trim()
          ? [{ key: `a${i}-${j}`, kind: "assistant", text: p.text }]
          : p.functionCall?.name === "point_on_isarang"
            ? [{ key: `p${i}-${j}`, kind: "point", text: String(p.functionCall.args?.text ?? "").slice(0, 60) }]
            : p.functionCall?.name === "isarang_guide"
            ? [
                {
                  key: `g${i}-${j}`,
                  kind: "isarang",
                  text: String(p.functionCall.args?.facility_name ?? "").slice(0, 60),
                  task: String(p.functionCall.args?.task ?? ""),
                },
              ]
            : p.functionCall?.name === "draft_email"
            ? [
                {
                  key: `e${i}-${j}`,
                  kind: "email",
                  text: String(p.functionCall.args?.facility_name ?? "").slice(0, 60),
                  email: { subject: String(p.functionCall.args?.subject ?? "").slice(0, 200), body: String(p.functionCall.args?.body ?? "").slice(0, 5000) },
                },
              ]
            : p.functionCall?.name
              ? [{ key: `t${i}-${j}`, kind: "tool", text: TOOL_LABELS[p.functionCall.name] ?? p.functionCall.name }]
              : [],
    );
  });

  return (
    <main className={`${compact ? "h-full" : "h-app"} flex flex-col bg-stone-100 text-stone-900`}>
      <header className={`bg-stone-100 ${compact ? "" : "pt-[env(safe-area-inset-top)]"}`}>
        <div className={`mx-auto flex h-[52px] max-w-2xl items-center gap-1.5 ${compact ? "px-3" : "px-4"}`}>
          <h1 className={`flex-1 truncate font-extrabold tracking-[-0.035em] ${compact ? "text-[17px]" : "text-[24px]"}`}>AI 상담</h1>
          <button
            onClick={toggleLocation}
            disabled={locBusy}
            aria-pressed={Boolean(here)}
            className={`inline-flex h-8 max-w-[50%] items-center gap-1 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition active:scale-95 ${
              here ? "bg-stone-900 text-white" : "bg-white text-stone-600 shadow-card"
            }`}
          >
            <LocateIcon className="h-3.5 w-3.5 shrink-0" filled={Boolean(here)} />
            <span className="truncate">{locBusy ? "위치 확인 중…" : here ? here.label : compact ? "위치" : "현재 위치 사용"}</span>
          </button>
          {messages.length > 0 && (
            <button
              onClick={reset}
              disabled={Boolean(busy)}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-white px-3 text-[12px] font-semibold text-stone-600 shadow-card transition active:scale-95"
            >
              새 대화
            </button>
          )}
          {actions}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-3 px-4 pb-4 pt-1">
          {variant === "page" && <TaskPanel />}
          {topic && !topicSent && (
            <section className="animate-pop-in rounded-[22px] bg-white p-5 shadow-card" aria-label="대화할 대상">
              <div className="flex items-start gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-emerald-50 text-emerald-700">
                  <ChatIcon className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-stone-400">{topic.targetType === "benefit" ? "혜택" : "시설"} · {topic.action === "apply" ? "신청" : "자격 확인"}</p>
                  <p className="text-[17px] font-bold leading-snug tracking-[-0.02em] text-stone-900">
                    {topic.name}
                    <span className="font-semibold text-stone-500">에 대해 대화하기</span>
                  </p>
                </div>
                <button type="button" onClick={() => setTopic(null)} aria-label="대상 지우기" className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-[18px] text-stone-400 hover:bg-stone-100">
                  ×
                </button>
              </div>
              <p className="mt-3 text-[14px] leading-relaxed text-stone-500">어떤 도움이 필요하세요? 본인인증과 최종 제출은 부모님이 직접 하고, 나머지는 함께 준비해요.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {(topic.action === "apply" ? ["신청 방법 알려줘", "필요한 서류가 뭐야?", "신청 준비 시작할래"] : ["우리 집이 받을 수 있는지 확인해줘", "선정 기준 알려줘", "필요한 서류가 뭐야?"]).map((q) => (
                  <button key={q} type="button" disabled={Boolean(busy)} onClick={() => send(q)} className="h-9 rounded-full border border-stone-200 bg-white px-3.5 text-[13px] font-semibold text-stone-700 transition hover:border-stone-300 active:scale-[0.97] disabled:opacity-40">
                    {q}
                  </button>
                ))}
              </div>
            </section>
          )}
          {view.length === 0 && !(topic && !topicSent) && (
            <div className="animate-pop-in">
              <section className="rounded-[22px] bg-white p-5 shadow-card">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-stone-100 text-stone-500">
                    <ChatIcon className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    <p className="text-[15px] font-bold text-stone-900">CareOS 상담</p>
                    <p className="text-[12px] text-stone-400">돌봄 찾기부터 혜택 신청까지</p>
                  </div>
                </div>
                <p className={`mt-4 font-bold leading-[1.35] tracking-[-0.03em] text-stone-900 ${compact ? "text-[19px]" : "text-[22px]"}`}>
                  필요한 도움을 말하면
                  <br />
                  <span className="text-emerald-700">찾고, 확인하고, 신청까지</span> 함께해요
                </p>
                <p className="mt-2 text-[14px] leading-relaxed text-stone-500">어린이집·돌봄, 받을 수 있는 혜택, 신청 방법과 서류까지 물어보세요. 말로 해도 돼요.</p>
              </section>
              <p className={sectLabel}>이렇게 물어보세요</p>
              <ul className={cardList}>
                {SUGGESTIONS.map((s) => (
                  <li key={s} className="border-b border-stone-100 last:border-0">
                    <button onClick={() => send(s)} className="-mx-4 flex w-[calc(100%+2rem)] items-center gap-3 px-4 py-3.5 text-left transition active:bg-stone-50">
                      <span className="min-w-0 flex-1 text-[15px] text-stone-800">{s}</span>
                      <ChevronRightIcon className="h-4 w-4 shrink-0 text-stone-300" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {view.map((v) =>
            v.kind === "point" ? (
              <p key={v.key} className="px-1 text-[12px] font-semibold text-emerald-700">
                아이사랑 화면에 &lsquo;{v.text}&rsquo; 표시
                {!extInstalled && <span className="text-stone-400"> (PC 확장 프로그램을 설치하면 화면에 테두리로 보여요)</span>}
              </p>
            ) : v.kind === "isarang" ? (
              <IsarangGuideCard key={v.key} task={v.task!} facility={v.text || null} onCapture={startCapture} />
            ) : v.kind === "email" ? (
              <EmailCompose key={v.key} facility={v.text} subject={v.email!.subject} body={v.email!.body} />
            ) : v.kind === "links" ? (
              <div key={v.key} className="max-w-[92%] space-y-2 rounded-[18px] rounded-bl-[6px] bg-white px-4 py-3 shadow-card">
                <p className="text-[13px] font-bold text-stone-800">{v.text} 후기·평판</p>
                <div className="flex flex-wrap gap-1.5">
                  {v.links!.map((l) => (
                    <a
                      key={l.url}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center whitespace-nowrap rounded-full bg-stone-100 px-3 text-[12px] font-semibold text-stone-800 transition hover:bg-stone-200"
                    >
                      {l.label} ↗
                    </a>
                  ))}
                </div>
                {/* 블로그 글은 누를 때 화면에만 불러온다 (AI 대화 기록에 넣지 않는다) */}
                <BlogPosts name={v.text} address={v.address} />
              </div>
            ) : v.kind === "user" ? (
              <div key={v.key} className="flex flex-col items-end gap-1">
                {v.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={v.image} alt="보낸 화면 캡처" className="max-h-48 max-w-[70%] rounded-[16px] object-contain shadow-card" />
                )}
                {v.pageInfo && <span className="rounded-[6px] bg-stone-200/70 px-2 py-0.5 text-[11px] font-bold text-stone-600">아이사랑 화면 정보 첨부</span>}
                {v.text && (
                  <p className="max-w-[85%] animate-pop-in select-text whitespace-pre-wrap rounded-[18px] rounded-br-[6px] bg-emerald-600 px-4 py-2.5 text-[15px] leading-relaxed text-white">
                    {v.text}
                  </p>
                )}
              </div>
            ) : v.kind === "tool" ? (
              <p key={v.key} className="px-1 text-[12px] text-stone-400">
                <SearchIcon className="mr-1 inline h-3 w-3" />
                {v.text}
              </p>
            ) : (
              <div key={v.key} className="max-w-[92%] animate-pop-in select-text rounded-[18px] rounded-bl-[6px] bg-white px-4 py-3 text-[15px] leading-relaxed shadow-card">
                <Rich text={v.text} />
                <SourceChips text={v.text} />
              </div>
            ),
          )}

          {busy && (
            <div className="flex items-center gap-2 px-1" aria-live="polite">
              <span className="inline-flex gap-1 rounded-[18px] rounded-bl-[6px] bg-white px-4 py-3 shadow-card" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span key={i} className="h-1.5 w-1.5 animate-dot rounded-full bg-stone-400" style={{ animationDelay: `${i * 160}ms` }} />
                ))}
              </span>
              <span className="text-[12px] text-stone-500">{busy}</span>
            </div>
          )}
          {(error || locError || speech.error) && <p className="text-sm text-red-600">{error ?? locError ?? speech.error}</p>}
          {resumable && !busy && (
            <button type="button" onClick={resume} className="self-start rounded-[12px] bg-stone-900 px-3.5 py-2 text-[13px] font-bold text-white transition active:scale-[0.97]">
              다시 시도
            </button>
          )}
          <div ref={bottom} />
        </div>
      </div>

      <div className="bg-stone-100 pb-[env(safe-area-inset-bottom)]">
        {pageInfo && !shot && (
          <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 pt-3 text-[11px] text-emerald-800">
            아이사랑 화면 정보가 첨부됐어요. 궁금한 걸 적거나 그대로 &lsquo;보내기&rsquo;를 눌러 주세요.
            <button type="button" onClick={() => setPageInfo(null)} className="text-stone-500 underline">
              빼기
            </button>
          </div>
        )}
        {shot && (
          <div className="mx-auto flex max-w-2xl items-start gap-2.5 px-4 pt-3">
            {shot.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shot.preview} alt="보낼 화면 캡처" className="h-16 w-auto rounded-[12px] shadow-card" />
            ) : (
              <span className="flex h-16 w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-[12px] bg-white px-2 text-stone-600 shadow-card">
                <FileIcon className="h-5 w-5" />
                <span className="w-full truncate text-center text-[10px]">{shot.name ?? "PDF 문서"}</span>
              </span>
            )}
            <p className="flex-1 text-[11px] leading-snug text-amber-800">
              주민등록번호·아이 이름 같은 개인정보가 보이면 &lsquo;빼기&rsquo; 후 가려서 다시 올려 주세요. 답을 만들 때만 Google Gemini 로 보내고
              서버에 저장하지 않아요.
            </p>
            <button
              type="button"
              onClick={() => {
                setShot(null);
                setPageInfo(null);
              }}
              className="shrink-0 whitespace-nowrap text-[12px] font-semibold text-stone-500"
            >
              빼기
            </button>
          </div>
        )}
        {/* 사진 찍기 / 사진·이미지 / PDF 파일 — 형식은 capture.ts 에서 제한 */}
        {(
          [
            [cameraRef, IMAGE_ACCEPT, "environment"],
            [fileRef, IMAGE_ACCEPT, undefined],
            [pdfRef, PDF_ACCEPT, undefined],
          ] as const
        ).map(([ref, accept, cap], i) => (
          <input
            key={i}
            ref={ref}
            type="file"
            accept={accept}
            capture={cap}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void capture("file", f);
            }}
          />
        ))}
        <form
          className="mx-auto flex max-w-2xl items-center gap-2 px-3 py-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (speech.listening) speech.stop({ discard: true });
            void send(input);
          }}
        >
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setCamMenu((v) => !v)}
              disabled={Boolean(busy)}
              aria-label="사진·파일 첨부"
              aria-expanded={camMenu}
              className={`grid h-11 w-11 place-items-center rounded-full transition active:scale-95 disabled:opacity-50 ${
                camMenu ? "bg-stone-900 text-white" : "bg-white text-stone-600 shadow-card"
              }`}
            >
              <PlusIcon className={`h-5 w-5 transition ${camMenu ? "rotate-45" : ""}`} />
            </button>
            {camMenu && (
              <div className="absolute bottom-full left-0 z-20 mb-2 w-60 animate-pop-in overflow-hidden rounded-[18px] bg-white p-1.5 text-[14px] shadow-float">
                {[
                  { icon: <CameraIcon />, label: "사진 찍기", sub: "카메라로 서류·화면 찍기", on: () => cameraRef.current?.click() },
                  { icon: <ImageIcon />, label: "사진·이미지", sub: "JPG·PNG·WEBP", on: () => fileRef.current?.click() },
                  { icon: <FileIcon />, label: "PDF 파일", sub: "안내문·서류 (1MB 이하)", on: () => pdfRef.current?.click() },
                  ...(canCaptureScreen()
                    ? [{ icon: <ScreenIcon />, label: "다른 탭 화면 캡처", sub: "아이사랑 탭을 고르면 한 장만", on: () => void capture("screen") }]
                    : []),
                ].map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    className="flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left transition hover:bg-stone-50"
                    onClick={() => {
                      setCamMenu(false);
                      m.on();
                    }}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-stone-100 text-stone-700">{m.icon}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-stone-900">{m.label}</span>
                      <span className="block text-[12px] text-stone-400">{m.sub}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 입력칸 + 마이크 (듣는 중이면 ●●●●● 표시, 마이크 자리는 ■ 멈춤) */}
          <div
            className={`flex h-11 min-w-0 flex-1 items-center rounded-full border bg-white pl-4 pr-1 transition focus-within:border-emerald-600 focus-within:ring-3 focus-within:ring-emerald-50 ${
              speech.listening ? "border-stone-900" : "border-stone-200"
            }`}
          >
            {speech.listening ? (
              <div className="flex min-w-0 flex-1 items-center gap-2" aria-live="polite">
                <span className="flex shrink-0 items-center gap-1" aria-hidden>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span key={i} className="h-1.5 w-1.5 animate-dot rounded-full bg-stone-900" style={{ animationDelay: `${i * 120}ms` }} />
                  ))}
                </span>
                <span className="truncate text-[15px] text-stone-500">{input || "듣고 있어요"}</span>
              </div>
            ) : (
              <input
                className="h-full w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-stone-400"
                placeholder="예: 상도동에서 평일 7시~21시 만 3세"
                value={input}
                maxLength={500}
                onChange={(e) => setInput(e.target.value)}
                disabled={Boolean(busy)}
              />
            )}
            {speech.supported && (
              <button
                type="button"
                onClick={() => (speech.listening ? speech.stop() : speech.start(input))}
                disabled={Boolean(busy)}
                aria-pressed={speech.listening}
                aria-label={speech.listening ? "음성 입력 멈추기" : "음성으로 입력"}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition active:scale-95 disabled:opacity-40 ${
                  speech.listening ? "bg-stone-900 text-white" : "text-stone-500 hover:bg-stone-100"
                }`}
              >
                {speech.listening ? <StopIcon className="h-4 w-4" /> : <MicIcon className="h-5 w-5" />}
              </button>
            )}
          </div>

          <button
            aria-label="보내기"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-600 text-white transition hover:bg-emerald-700 active:scale-95 disabled:bg-stone-300"
            disabled={Boolean(busy) || (!input.trim() && !shot && !pageInfo)}
          >
            <SendIcon className="h-5 w-5" />
          </button>
        </form>
        <p className={`mx-auto max-w-2xl px-5 pb-2.5 text-[11px] leading-snug text-stone-400 ${compact ? "line-clamp-2" : "line-clamp-3"}`}>
          AI 답변은 틀릴 수 있어요. 빈자리는 공개자료 기준 추정이니 시설에 꼭 확인하고, 자격·입소 여부는 공식 창구에서 확인해 주세요.
          아이 이름·연락처 같은 개인정보는 적지 마세요. 입력한 문장은 답변을 만들 때 Google Gemini(Vertex AI)로 보내요.{" "}
          {speech.supported && "음성 입력은 브라우저(Google·Apple 등)의 음성 인식으로 글자로 바뀌어요. "}
          {aiLog
            ? "대화 내용 수집에 동의해서 개인정보를 가린 대화가 90일 보관돼요 (내 정보에서 끌 수 있어요)."
            : "대화 내용은 저장하지 않고, 누구인지 알 수 없는 통계만 남아요."}
        </p>
      </div>
    </main>
  );
}

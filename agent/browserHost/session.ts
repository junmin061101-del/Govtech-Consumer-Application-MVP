// Agent Browser 한 작업의 진행 (플랫폼 중립). 앱 화면(React Native)·테스트가 같은 것을 쓴다.
//   페이지(PagePort) 관찰 → 사건 결정(확장 프로그램과 같은 flow.decide) → 상태 동기화(TaskSync: 서버 또는 합성용 로컬) → 패널 모델.
//   부모가 하는 일: 본인인증 · 칸 승인 · 서류 선택 · 검토 승인 · 최종 제출 버튼. Agent 가 하는 일: 미리보기 · 승인된 칸 입력 · 최종 아닌 '다음' · 관찰·기록·복구 안내.
// 서버로 가는 것: 상태 사건(값 없음) + 무작위 승인 번호뿐. 가족 정보·화면 값·확인값은 가지 않는다.
import { AgentBrowserHost, type PagePort, type PreviewItem } from "./index";

export interface DeviceEvent {
  type: string;
  [k: string]: unknown;
}
/** 상태 동기화: 운영은 서버(/api/agent/tasks/:id/events, via: app), 합성 검증은 같은 상태 머신을 기기에서 */
export interface TaskSync {
  apply(event: DeviceEvent, stateVersion: number): Promise<{ state: string; stateVersion: number }>;
}
export interface SessionTask {
  id: string;
  site: string;
  targetName: string;
  state: string;
  stateVersion: number;
}

export const STEP_LABEL: Record<string, string> = {
  EXECUTE: "신청서 작성",
  WAIT_USER: "본인인증",
  REVIEW: "검토",
  SUBMIT: "제출",
  VERIFY: "접수 확인",
  UNKNOWN: "결과 확인 필요",
  RECOVERING: "신청현황 확인",
  COMPLETED: "접수 확인 완료",
  REVIEW_EXPIRED: "미제출 확인",
  HANDED_OFF: "직접 진행",
  CANCELLED: "그만둠",
};
const GUIDE: Record<string, string> = {
  EXECUTE: "넣을 내용을 미리 보고, 넣을 칸만 골라 주세요. 다 채우면 '입력 마쳤어요'를 눌러 주세요.",
  WAIT_USER: "본인인증은 부모님이 직접 해 주세요. 끝나면 자동으로 다음 단계로 넘어가요.",
  REVIEW: "신청서 내용을 확인해 주세요. 값은 CareOS 로 보내지 않아요.",
  SUBMIT: "초록 테두리의 제출 버튼은 부모님이 직접 눌러 주세요. CareOS 는 누르지 않아요.",
  VERIFY: "접수 결과를 확인하고 있어요.",
  UNKNOWN: "제출됐는지 아직 몰라요. 다시 제출하지 말고 신청현황을 먼저 확인해 주세요.",
  RECOVERING: "신청현황 화면에서 접수 여부를 확인해요.",
  COMPLETED: "공식 접수를 확인했어요. 지원 결정은 담당 기관이 해요.",
};
export const TERMINAL = ["COMPLETED", "REVIEW_EXPIRED", "HANDED_OFF", "CANCELLED"];

export interface PanelModel {
  state: string;
  step: string;
  guide: string;
  /** 미리보기 중이면 칸 목록 (부모가 고르는 중) */
  preview: PreviewItem[] | null;
  picked: string[];
  /** 검토 단계: 칸 이름·채움 여부만 (값 없음) */
  reviewFields: { label: string; filled: boolean; required: boolean; private: boolean }[];
  hasFamily: boolean;
  note: string;
  errors: string[];
  files: { count: number; attached: number };
  actions: {
    preview: boolean;
    apply: boolean;
    next: boolean;
    prefillDone: boolean;
    approveReview: boolean;
    edit: boolean;
    notSubmitted: boolean;
    startRecovery: boolean;
    handoff: boolean;
  };
  ended: boolean;
}

type PageStatusLite = { screen: string; errors: string[]; files: number; attached: number; fillReady: boolean; hasNext: boolean };

export class AgentSession {
  private task: SessionTask;
  private preview: PreviewItem[] | null = null;
  private picked = new Set<string>();
  private note = "";
  private reviewFields: PanelModel["reviewFields"] = [];
  private page: PageStatusLite = { screen: "other", errors: [], files: 0, attached: 0, fillReady: false, hasNext: false };
  private sent = new Set<string>();
  private changeSent = false;
  private busy: Promise<void> = Promise.resolve();
  private submitMarked = false;

  constructor(
    private readonly o: { host: AgentBrowserHost; port: PagePort; sync: TaskSync; task: SessionTask; onChange?: (m: PanelModel) => void },
  ) {
    this.task = { ...o.task };
  }

  get state() {
    return this.task.state;
  }
  get stateVersion() {
    return this.task.stateVersion;
  }

  private emit() {
    this.o.onChange?.(this.model());
  }

  /** 상태 사건 보내기 (같은 상태에서 같은 사건은 한 번) */
  private async send(e: DeviceEvent, force = false) {
    const key = `${this.task.state}:${e.type}`;
    if (!force && this.sent.has(key)) return false;
    this.sent.add(key);
    try {
      const r = await this.o.sync.apply(e, this.task.stateVersion);
      if (r.state !== this.task.state) {
        this.sent.clear();
        this.changeSent = false;
        this.preview = null;
      }
      this.task = { ...this.task, state: r.state, stateVersion: r.stateVersion };
      if (TERMINAL.includes(r.state)) this.o.host.end(); // 끝나면 가족 정보·승인 삭제
      return true;
    } catch (err) {
      this.note = `기록하지 못했어요: ${(err as Error).message}`.slice(0, 120);
      return false;
    }
  }

  /** 가족 정보 1회 입력 (승인한 칸 값이 바뀌면 승인 무효 → 미리보기부터 다시) */
  async setFamily(values: Record<string, unknown> | null) {
    if (values === null) this.o.host.clearFamily();
    else {
      const r = await this.o.host.setFamily(values);
      if (r.invalidated) this.note = "입력한 정보가 바뀌어 이전 승인이 무효가 됐어요. 미리보기부터 다시 해 주세요.";
    }
    this.preview = null;
    this.emit();
  }

  /** 페이지를 다시 본다: 페이지가 뜨거나 바뀔 때마다 부른다. 겹쳐 불려도 차례로 */
  tick(): Promise<void> {
    this.busy = this.busy.then(() => this.tickNow()).catch(() => undefined);
    return this.busy;
  }

  private async tickNow() {
    // 한 번 관찰로 상태가 바뀌면(예: 결과 화면 → 접수 확인 단계 → 접수번호 확인) 같은 화면을 다시 본다 (최대 3번)
    for (let i = 0; i < 3; i++) {
      const before = this.task.state;
      await this.observeOnce();
      if (this.task.state === before || TERMINAL.includes(this.task.state)) break;
    }
    this.emit();
  }

  private async observeOnce() {
    const s = this.task.state;
    if (TERMINAL.includes(s)) return;
    const st = (await this.o.host.status(this.o.port)) as unknown as PageStatusLite;
    this.page = st;
    const obs = await this.o.port.send<{ screen: string; fields: PanelModel["reviewFields"]; entries: string | null }>("OBSERVE", { state: s });
    this.reviewFields = obs.fields ?? [];
    // 검토 승인 뒤 화면 값이 바뀌었는가 (앱 안에서만 비교, 서버에는 '바뀌었음' 사건만)
    const changed = s === "SUBMIT" && obs.screen === "form" && obs.entries !== null && this.o.host.hasReview() ? await this.o.host.reviewChanged(obs.entries) : false;
    const d = await this.o.port.send<{ events: DeviceEvent[] }>("DECIDE", { state: s, changed, changeSent: this.changeSent, targetName: this.task.targetName });
    for (const e of d.events ?? []) {
      if (e.type === "PAGE_CHANGED") {
        this.changeSent = true;
        this.note = "검토한 뒤 내용이 바뀌었어요. 다시 확인해 주세요. (제출은 막지 않아요)";
      }
      await this.send(e);
    }
    // 제출 단계면 제출 버튼에 테두리 (누르지 않는다)
    const markOn = this.task.state === "SUBMIT" && this.page.screen === "form";
    if (markOn !== this.submitMarked) {
      await this.o.port.send("MARK_SUBMIT", { on: markOn });
      this.submitMarked = markOn;
    }
  }

  /** 페이지가 알려 온 메시지 (FILES·PAGE_INPUT·SUBMIT_CLICK·READY) */
  async onPageMessage(m: { type?: string; attached?: number }) {
    if (m.type === "FILES") {
      this.page = { ...this.page, attached: Number(m.attached) || 0 };
      this.emit();
    } else if (m.type === "SUBMIT_CLICK") {
      if (this.task.state === "SUBMIT") await this.send({ type: "SUBMIT_CLICK_SEEN" });
      this.emit();
    } else if (m.type === "PAGE_INPUT" || m.type === "READY") {
      if (m.type === "READY") this.submitMarked = false; // 새 페이지
      await this.tick();
    }
  }

  // --- 부모가 패널에서 누르는 것 ---

  async startPreview() {
    if (this.task.state !== "EXECUTE") return;
    this.preview = await this.o.host.preview(this.o.port);
    this.picked = new Set(this.preview.filter((i) => i.status === "WILL_FILL").map((i) => i.key));
    this.note = this.preview.length ? "" : "가족 정보를 먼저 입력해 주세요.";
    this.emit();
  }
  toggle(key: string) {
    if (!this.preview?.some((i) => i.key === key && i.status === "WILL_FILL")) return;
    if (this.picked.has(key)) this.picked.delete(key);
    else this.picked.add(key);
    this.emit();
  }
  /** 고른 칸 승인 → 그 칸만 입력 */
  async applyPicked() {
    const id = await this.o.host.approve([...this.picked]);
    if (!id) {
      this.note = "입력할 칸을 하나 이상 골라 주세요.";
      return this.emit();
    }
    const r = await this.o.host.apply(this.o.port, id);
    this.preview = null;
    this.note =
      "invalid" in r
        ? "입력한 정보가 바뀌어 승인이 무효가 됐어요. 미리보기부터 다시 해 주세요."
        : `${r.filled.length}칸 입력했어요${r.failed.length ? ` · ${r.failed.length}칸은 직접 입력해 주세요` : ""}. 화면에서 확인해 주세요.`;
    this.emit();
  }
  async next() {
    const r = await this.o.host.next(this.o.port);
    if (!r.ok) this.note = r.reason === "cap" ? "자동 이동 한도에 닿았어요. 이어서 직접 진행해 주세요." : "누를 수 있는 '다음' 버튼이 없어요.";
    this.emit();
  }
  async prefillDone() {
    await this.send({ type: "PREFILL_DONE" }, true);
    await this.tick();
  }
  /** 검토 승인: 지금 화면 칸·값 묶음을 앱 안에서 HMAC → 서버에는 무작위 승인 번호만 */
  async approveReview() {
    const obs = await this.o.port.send<{ screen: string; entries: string | null }>("OBSERVE", { state: "REVIEW" });
    if (obs.entries === null) {
      this.note = "신청서 화면에서 눌러 주세요.";
      return this.emit();
    }
    const reviewId = await this.o.host.approveReview(obs.entries);
    this.changeSent = false;
    await this.send({ type: "REVIEW_APPROVED", reviewId }, true);
    await this.tick();
  }
  async edit() {
    await this.send({ type: "REVIEW_EDIT" }, true);
    await this.tick();
  }
  async notSubmitted() {
    await this.send({ type: "NOT_SUBMITTED_CONFIRMED", source: "parent" }, true);
    this.emit();
  }
  async startRecovery() {
    await this.send({ type: "START_RECOVERY" }, true);
    await this.tick();
  }
  async handoff() {
    await this.send({ type: "HANDOFF", reason: "PARENT_PREFERS_DIRECT" }, true);
    this.emit();
  }

  model(): PanelModel {
    const s = this.task.state;
    const ended = TERMINAL.includes(s);
    const fillable = s === "EXECUTE" && this.page.fillReady;
    const hasFamily = Boolean(this.o.host.familyValues());
    return {
      state: s,
      step: STEP_LABEL[s] ?? s,
      guide: GUIDE[s] ?? "",
      preview: this.preview,
      picked: [...this.picked],
      reviewFields: s === "REVIEW" ? this.reviewFields : [],
      hasFamily,
      note: this.note,
      errors: this.page.errors ?? [],
      files: { count: this.page.files ?? 0, attached: this.page.attached ?? 0 },
      actions: {
        preview: fillable && hasFamily && !this.preview,
        apply: fillable && Boolean(this.preview?.length),
        next: s === "EXECUTE" && this.page.hasNext,
        prefillDone: s === "EXECUTE" && this.page.screen === "form",
        approveReview: s === "REVIEW" && this.page.screen === "form",
        edit: s === "REVIEW",
        notSubmitted: s === "SUBMIT",
        startRecovery: s === "UNKNOWN",
        handoff: ["EXECUTE", "WAIT_USER", "REVIEW"].includes(s),
      },
      ended,
    };
  }
}

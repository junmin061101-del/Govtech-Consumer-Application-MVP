// 모델 단가 표 (예약·정산용). 예약은 보수적으로: 할인·크레딧·캐시 할인을 가정하지 않는다.
// 단가는 설계 가정이며(CAREOS_2_0_COST_OPTIMIZATION_FINAL §12.2, 2026-12-08), 실제 청구서로 대조해 갱신한다.

export const PRICE_VERSION = "2026-12-conservative";
/** 원화 환산 보수값 (실시간 환율 아님). 실제 환율이 더 높으면 올린다 */
export const FX_KRW_PER_USD = Number(process.env.FX_GUARD_KRW_PER_USD) || 1500;

export interface ModelPrice {
  /** 100만 토큰당 USD */
  input: number;
  output: number;
  cachedInput: number;
}

// gemini-3.8-flash 는 2026-12 도입가 $0.75/$3.75 가 2027-01 $1.50/$7.50 로 오른다는 가정 → 예약은 높은 쪽
const PRICES: Record<string, ModelPrice> = {
  "gemini-3.8-flash": { input: 1.5, output: 7.5, cachedInput: 0.15 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5, cachedInput: 0.03 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5, cachedInput: 0.025 },
  "gemini-embedding-2": { input: 0.15, output: 0, cachedInput: 0.15 },
};

export class UnknownPriceError extends Error {
  constructor(model: string) {
    super(`단가를 모르는 모델이에요: ${model}`);
    this.name = "UnknownPriceError";
  }
}

/** 모르는 모델은 호출하지 않는다 (무료로 가정하지 않음) */
export function priceOf(model: string): ModelPrice {
  const p = PRICES[model];
  if (!p) throw new UnknownPriceError(model);
  return p;
}

/** 토큰 → 원(밀리원 정수, 1원 = 1000). 올림 */
export function costMilliWon(model: string, t: { input: number; cachedInput?: number; output: number }): number {
  const p = priceOf(model);
  const cached = Math.min(t.cachedInput ?? 0, t.input);
  const usd = ((t.input - cached) * p.input + cached * p.cachedInput + t.output * p.output) / 1_000_000;
  return Math.ceil(usd * FX_KRW_PER_USD * 1000);
}

export const won = (milli: number) => Math.round(milli / 10) / 100;

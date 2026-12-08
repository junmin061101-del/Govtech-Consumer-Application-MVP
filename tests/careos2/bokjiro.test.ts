import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BokjiroApiError, createClient, looksEncrypted, memoryCache, parseDetail, parseList, QuotaExceededError } from "@/sources/bokjiro";

const LIST = `<?xml version="1.0" encoding="UTF-8"?>
<wantedList><totalCount>2</totalCount><pageNo>1</pageNo><numOfRows>10</numOfRows><resultCode>0</resultCode><resultMessage>SUCCESS</resultMessage>
<servList><servId>WLF00001188</servId><servNm>가정양육수당</servNm><jurMnofNm>보건복지부</jurMnofNm><servDgst>어린이집 등을 이용하지 않는 영유아 양육수당</servDgst>
<servDtlLink>https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId=WLF00001188</servDtlLink><lastModYmd>20261120</lastModYmd><onapPsbltYn>Y</onapPsbltYn>
<lifeArray>001</lifeArray><intrsThemaArray>090,030</intrsThemaArray><trgterIndvdlArray></trgterIndvdlArray></servList>
<servList><servId>WLF00000024</servId><servNm>보육료 지원</servNm><jurMnofNm>보건복지부</jurMnofNm><servDgst>어린이집 이용 아동 보육료</servDgst><servDtlLink>https://www.bokjiro.go.kr/x</servDtlLink><lastModYmd>20260901</lastModYmd><onapPsbltYn>N</onapPsbltYn><lifeArray>001</lifeArray><intrsThemaArray>090</intrsThemaArray></servList>
</wantedList>`;

const DETAIL = `<wantedDtl><resultCode>0</resultCode><servId>WLF00001188</servId><servNm>가정양육수당</servNm>
<tgtrDtlCn>어린이집·유치원 등을 이용하지 않는 86개월 미만 아동</tgtrDtlCn><slctCritCn>소득 무관</slctCritCn><alwServCn>월 10~20만원</alwServCn>
<applmetList><servSeCode>070</servSeCode><servSeDetailLink>주민센터 방문 또는 복지로 온라인 신청. 신분증·통장사본 지참</servSeDetailLink><servSeDetailNm>신청기관연락처목록</servSeDetailNm></applmetList>
<basfrmList><wlfareInfoDtlCd>040</wlfareInfoDtlCd><servSeDetailNm>사회서비스 신청서</servSeDetailNm><servSeDetailLink>https://www.bokjiro.go.kr/form.hwp</servSeDetailLink></basfrmList>
<baslawList><wlfareInfoDtlCd>030</wlfareInfoDtlCd><servSeDetailNm>영유아보육법 제34조의2</servSeDetailNm></baslawList>
<inqplCtadrList><wlfareInfoDtlCd>010</wlfareInfoDtlCd><servSeDetailNm>보건복지상담센터</servSeDetailNm><servSeDetailLink>129</servSeDetailLink></inqplCtadrList>
<inqplCtadrList><wlfareInfoDtlCd>010</wlfareInfoDtlCd><servSeDetailNm>담당</servSeDetailNm><servSeDetailLink>e1c2kzjZq/Ab9xQw3Lm8==</servSeDetailLink></inqplCtadrList>
<inqplHmpgReldList><wlfareInfoDtlCd>020</wlfareInfoDtlCd><servSeDetailNm>복지로</servSeDetailNm><servSeDetailLink>https://www.bokjiro.go.kr</servSeDetailLink></inqplHmpgReldList>
<servDtlLink>https://www.bokjiro.go.kr/x</servDtlLink><lastModYmd>20261120</lastModYmd></wantedDtl>`;

const fx = (f: string) => readFileSync(`tests/fixtures/careos2/${f}`, "utf8");

describe("sources/bokjiro — 실제 응답 표본 (2026-12-08)", () => {
  it("중앙 목록: 코드 대신 이름으로 오는 배열, 최초 등록일, 온라인 신청 가능", () => {
    const l = parseList(fx("bokjiro-central-list.xml"));
    expect(l.total).toBe(18);
    expect(l.items).toHaveLength(3);
    expect(l.items[0].lifeArray).toContain("영유아");
    expect(l.items[0].intrsThemaArray).toContain("보육");
    expect(l.items[0].lastModYmd).toMatch(/^\d{8}$/);
    expect(l.items[0].onapPsbltYn).not.toBeNull();
  });
  it("지자체 목록: 시도·시군구 이름, 신청 방법, 온라인 신청 여부 없음", () => {
    const l = parseList(fx("bokjiro-local-list.xml"));
    expect(l.items[0]).toMatchObject({ ctpvNm: expect.any(String), sggNm: expect.any(String), onapPsbltYn: null });
    expect(l.items[0].lastModYmd).toMatch(/^\d{8}$/);
  });
  it("중앙 상세(servSe*)·지자체 상세(wlfareInfo*·sprtTrgtCn·aplyMtdCn) 둘 다 읽는다", () => {
    const c = parseDetail(fx("bokjiro-central-detail.xml"));
    expect(c.tgtrDtlCn.length).toBeGreaterThan(5);
    expect(c.applyMethod).toContain("주민센터");
    expect(c.forms[0].url).toMatch(/^https:\/\/bokjiro/);
    expect(c.laws).toContain("영유아보육법");
    expect(c.homepages[0].url).toMatch(/^http/);
    const l = parseDetail(fx("bokjiro-local-detail.xml"));
    expect(l).toMatchObject({ servId: "WLF00005700", ctpvNm: "강원특별자치도", sggNm: "양양군", lastModYmd: expect.stringMatching(/^\d{8}$/) });
    expect(l.tgtrDtlCn).toContain("양양군");
    expect(l.applyMethod).toContain("직접 지원");
  });
});

describe("sources/bokjiro (XML)", () => {
  it("목록·상세 XML 파싱 (코드 배열·온라인 신청 가능·서식·근거법령)", () => {
    const l = parseList(LIST);
    expect(l.total).toBe(2);
    expect(l.items[0]).toMatchObject({ servId: "WLF00001188", onapPsbltYn: true, intrsThemaArray: ["090", "030"], lifeArray: ["001"], lastModYmd: "20261120" });
    const d = parseDetail(DETAIL);
    expect(d).toMatchObject({ tgtrDtlCn: expect.stringContaining("86개월"), alwServCn: "월 10~20만원", laws: ["영유아보육법 제34조의2"] });
    expect(d.applyMethod).toContain("통장사본");
    expect(d.forms[0].url).toContain(".hwp");
    // 암호문 문의처는 표시하지 않는다
    expect(d.contacts).toEqual(["보건복지상담센터 129"]);
    expect(looksEncrypted("e1c2kzjZq/Ab9xQw3Lm8==")).toBe(true);
    expect(looksEncrypted("02-123-4567")).toBe(false);
  });

  it("오류 응답(인증키 등)은 실패로 본다", () => {
    expect(() => parseList("<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>")).toThrow(BokjiroApiError);
    expect(() => parseList("<wantedList><resultCode>99</resultCode><resultMessage>ERR</resultMessage></wantedList>")).toThrow(BokjiroApiError);
  });

  it("캐시 히트면 호출 0, 100건/일 한도에서 더 부르지 않는다 (오래된 캐시라도 쓴다)", async () => {
    let calls = 0;
    const f = (async () => (calls++, new Response(LIST))) as unknown as typeof fetch;
    const cache = memoryCache();
    let t = new Date("2026-12-08T01:00:00Z");
    const c = createClient({ serviceKey: "k", cache, fetch: f, now: () => t });
    await c.list("central");
    expect(calls).toBe(1);
    for (let i = 0; i < 50; i++) expect((await c.list("central")).cached).toBe(true);
    expect(calls).toBe(1); // 캐시 히트 → 호출 0
    // 한도 소진 상황: 다른 페이지 100건을 이미 부른 날
    cache.counts.set("central:2026-12-08", 100);
    await expect(c.list("central", undefined, 2)).rejects.toThrow(QuotaExceededError);
    t = new Date("2026-12-09T03:00:00Z"); // 캐시 만료, 그러나 그날도 한도 소진
    cache.counts.set("central:2026-12-09", 100);
    const stale = await c.list("central");
    expect(stale).toMatchObject({ cached: true, stale: true });
    expect(calls).toBe(1);
  });
});

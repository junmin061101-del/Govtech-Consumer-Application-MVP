import { describe, expect, it } from "vitest";
import { ChildcareApiError, fetchCpms, parseCpms } from "@/sources/childcare";

const OK = `<?xml version="1.0" encoding="UTF-8"?><response><item>
<sidoname>서울특별시</sidoname><sigunname>동작구</sigunname><stcode>11590000123</stcode><crname>구립상도어린이집</crname><crtypename>국공립</crtypename>
<crstatusname>정상</crstatusname><craddr>서울특별시 동작구 양녕로36길 15</craddr><crtelno>02-825-0505</crtelno><crcapat>46</crcapat><crchcnt>45</crchcnt>
<la>37.5021</la><lo>126.9412</lo><class_cnt_02>1</class_cnt_02><class_cnt_03>1</class_cnt_03><crspec>야간연장형</crspec>
<ew_cnt_00>3</ew_cnt_00><ew_cnt_01>5</ew_cnt_01><ew_cnt_02>2</ew_cnt_02><ew_cnt_03>0</ew_cnt_03><ew_cnt_04>0</ew_cnt_04><ew_cnt_05>0</ew_cnt_05><datastdrdt>20261201</datastdrdt>
</item></response>`;
const BAD_KEY = `<?xml version="1.0" encoding="UTF-8"?><response><item><errcode>INFO-100</errcode><errmsg>인증키가 유효하지 않습니다</errmsg></item></response>`;

describe("sources/childcare", () => {
  it("cpmsapi030 정상 응답 → 정원·현원·입소대기·야간연장", async () => {
    expect(parseCpms(OK)[0]).toMatchObject({ STCODE: "11590000123", CRCAPAT: "46", EW_CNT_01: "5" });
    const f = (async () => new Response(OK)) as unknown as typeof fetch;
    const [fac] = await fetchCpms("k", "11590", f);
    expect(fac).toMatchObject({ name: "구립상도어린이집", capacity: 46, enrolled: 45, vacancy: 1, waitlist: [3, 5, 2, 0, 0, 0], extended: { night: true } });
  });

  it("INFO-100 은 HTTP 200 이어도 실패로 처리", async () => {
    expect(() => parseCpms(BAD_KEY)).toThrow(ChildcareApiError);
    const f = (async () => new Response(BAD_KEY, { status: 200 })) as unknown as typeof fetch;
    await expect(fetchCpms("bad", "11590", f)).rejects.toThrow(/INFO-100/);
    await expect(fetchCpms("k", "1159", f)).rejects.toThrow(ChildcareApiError);
  });
});

describe("서울 어린이집 보강 (cpmsapi030, 가상 데이터)", () => {
  it("같은 어린이집 코드에 입소대기·현원을 덧씌우고, 실패한 구는 서울시 자료 그대로", async () => {
    const { enrichWithCpms } = await import("@/lib/server/sources/seoulChildcare");
    const { normalizeRows } = await import("@/lib/normalize");
    const seoulRows = [
      { STCODE: "11590000001", CRNAME: "가상 해님 어린이집", CRSTATUSNAME: "정상", CRTYPENAME: "국공립", CRADDR: "서울특별시 동작구 가상로 1", CRCAPAT: "40", CRCHCNT: "38", LA: "37.50", LO: "126.95" },
      { STCODE: "11110000002", CRNAME: "가상 달님 어린이집", CRSTATUSNAME: "정상", CRTYPENAME: "가정", CRADDR: "서울특별시 종로구 가상로 2", CRCAPAT: "20", CRCHCNT: "20", LA: "37.57", LO: "126.98" },
    ];
    const f = (async (url: string) => {
      const arcode = new URL(url).searchParams.get("arcode");
      if (arcode === "11590")
        return new Response(`<response><item><stcode>11590000001</stcode><crchcnt>35</crchcnt><ew_cnt_00>4</ew_cnt_00><ew_cnt_01>2</ew_cnt_01><crname></crname></item></response>`);
      if (arcode === "11110") return new Response("<response><errcode>INFO-100</errcode><errmsg>키 오류</errmsg></response>");
      return new Response("<response></response>");
    }) as unknown as typeof fetch;
    const { rows, part } = await enrichWithCpms(seoulRows as never, "k", f);
    expect(part).toMatchObject({ key: "cpms", count: 1, error: expect.stringContaining("종로구") });
    const [a, b] = normalizeRows(rows);
    expect(a).toMatchObject({ name: "가상 해님 어린이집", enrolled: 35, vacancy: 5, waitlist: [4, 2, 0, 0, 0, 0] });
    expect(b).toMatchObject({ name: "가상 달님 어린이집", enrolled: 20, waitlist: null });
  });
});

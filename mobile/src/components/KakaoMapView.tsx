// 카카오 지도 (방식 ①: 카카오 JS 지도를 WebView 로) — 웹 components/KakaoMap 과 같은 핀·선택·반경 원·지도에서 찍기·영역 알림.
// 카카오 네이티브 SDK(방식 ②)는 앱 키 발급 뒤 같은 속성(props)으로 바꿔 끼워 비교한다 (docs/mobile/MOBILE_APP_SPEC.md §3.5).
// 키 도메인 검사: 웹과 같은 JavaScript 키를 쓰고 baseUrl 을 웹 주소(카카오 콘솔에 등록된 도메인)로 둔다.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { WEB_ORIGIN } from "../lib/config";
import { color } from "../lib/theme";
import { kakaoPlaces as KP, kinds as K, type types as T } from "../shared";

const KAKAO_KEY = process.env.EXPO_PUBLIC_KAKAO_JS_KEY ?? "";

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  /** 핀 숫자 (빈자리) 또는 종류 한 글자 */
  text: string;
  color: string;
  name: string;
  label: string;
}
export const pinOf = (f: T.Facility): MapPin => ({
  id: f.id,
  lat: f.lat,
  lng: f.lng,
  text: String(f.vacancy ?? K.KIND_META[f.kind].short),
  color: K.KIND_META[f.kind].color,
  name: f.name,
  label: `${K.KIND_META[f.kind].label} ${f.name}, ${f.vacancy === null ? "빈자리 정보 없음" : `빈자리 ${f.vacancy}명`}`,
});

interface Props {
  pins: MapPin[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  center: { lat: number; lng: number } | null;
  radiusM: number;
  pickMode: boolean;
  onPick: (pos: { lat: number; lng: number }) => void;
  initialCenter: { lat: number; lng: number };
  onBounds: (bounds: T.Bounds, level: number) => void;
}
export interface KakaoMapHandle {
  relayout: () => void;
  /** 장소 검색(집·직장·역) — 기준점은 정렬 힌트. 지도가 없으면 빈 목록 */
  searchPlaces: (query: string, center: { lat: number; lng: number }) => Promise<KP.PlaceHit[]>;
  /** 화면 영역 안 다함께돌봄센터 등 (카카오 장소 검색 보강) */
  loadExtras: (bounds: T.Bounds) => Promise<T.Facility[]>;
}

const HTML = (key: string, c: { lat: number; lng: number }) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#f5f5f4}
.pin{display:flex;flex-direction:column;align-items:center;cursor:pointer;background:none;border:0;padding:0}
.pin-count{min-width:30px;padding:3px 9px;border-radius:999px;background:var(--pin,#059669);color:#fff;font-size:13px;font-weight:700;box-shadow:0 1px 4px rgb(0 0 0/.35);border:2px solid #fff;position:relative;font-family:sans-serif}
.pin-count::after{content:"";position:absolute;left:50%;bottom:-7px;transform:translateX(-50%);border:4px solid transparent;border-top-color:var(--pin,#059669)}
.pin[data-selected="true"] .pin-count{transform:scale(1.2);box-shadow:0 0 0 3px rgb(0 0 0/.25),0 1px 4px rgb(0 0 0/.35)}
.pin-name{order:-1;margin-bottom:6px;padding:3px 8px;border-radius:6px;background:#fff;font-size:12px;font-weight:600;white-space:nowrap;box-shadow:0 1px 4px rgb(0 0 0/.3);font-family:sans-serif}
.here-dot{width:14px;height:14px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 2px rgb(37 99 235/.35);transform:translate(-50%,-50%)}
</style></head><body><div id="map"></div>
<script>
var post=function(m){window.ReactNativeWebView.postMessage(JSON.stringify(m))};
window.onerror=function(msg){post({type:"error",message:String(msg)})};
var s=document.createElement("script");
s.src="https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=services&autoload=false";
s.onerror=function(){post({type:"error",message:"카카오 지도를 불러오지 못했어요"})};
s.onload=function(){kakao.maps.load(init)};
document.head.appendChild(s);
var map,pins=[],area=[],pickHandler=null,sel=null;
function init(){
  map=new kakao.maps.Map(document.getElementById("map"),{center:new kakao.maps.LatLng(${c.lat},${c.lng}),level:6});
  var report=function(){var b=map.getBounds(),sw=b.getSouthWest(),ne=b.getNorthEast();post({type:"bounds",bounds:{swLat:sw.getLat(),swLng:sw.getLng(),neLat:ne.getLat(),neLng:ne.getLng()},level:map.getLevel()})};
  kakao.maps.event.addListener(map,"idle",report);
  report();
  post({type:"ready"});
}
window.__map={
  pins:function(list,selectedId){
    pins.forEach(function(o){o.setMap(null)});
    pins=list.map(function(p){
      var el=document.createElement("button");el.type="button";el.className="pin";el.dataset.selected=String(p.id===selectedId);
      el.style.setProperty("--pin",p.color);el.setAttribute("aria-label",p.label);
      var c=document.createElement("span");c.className="pin-count";c.textContent=p.text;el.appendChild(c);
      if(p.id===selectedId){var n=document.createElement("span");n.className="pin-name";n.textContent=p.name;el.appendChild(n)}
      el.addEventListener("click",function(ev){ev.stopPropagation();post({type:"select",id:p.id})});
      var o=new kakao.maps.CustomOverlay({position:new kakao.maps.LatLng(p.lat,p.lng),content:el,yAnchor:1,zIndex:p.id===selectedId?10:1});
      o.setMap(map);return o;
    });
  },
  area:function(center,radius){
    area.forEach(function(o){o.setMap(null)});area=[];
    if(!center)return;
    var pos=new kakao.maps.LatLng(center.lat,center.lng);
    var circle=new kakao.maps.Circle({center:pos,radius:radius,strokeWeight:2,strokeColor:"#059669",strokeOpacity:.9,fillColor:"#10b981",fillOpacity:.12});
    var dot=document.createElement("div");dot.className="here-dot";
    var marker=new kakao.maps.CustomOverlay({position:pos,content:dot,zIndex:0});
    circle.setMap(map);marker.setMap(map);area=[circle,marker];
    map.setBounds(circle.getBounds(),24,24,24,24);
  },
  panTo:function(lat,lng){sel={lat:lat,lng:lng};map.panTo(new kakao.maps.LatLng(lat,lng))},
  clearSel:function(){sel=null},
  pick:function(on){
    if(pickHandler){kakao.maps.event.removeListener(map,"click",pickHandler);pickHandler=null}
    if(on){pickHandler=function(e){post({type:"pick",lat:e.latLng.getLat(),lng:e.latLng.getLng()})};kakao.maps.event.addListener(map,"click",pickHandler)}
  },
  relayout:function(){map.relayout();if(sel)map.setCenter(new kakao.maps.LatLng(sel.lat,sel.lng))},
  // 장소 검색 (웹 lib/kakao·lib/extras 와 같은 호출). 결과 칸만 앱으로 넘기고 변환은 앱(lib/kakaoPlaces)이 한다
  search:function(id,query,o){
    var ps=new kakao.maps.services.Places(),acc=[];
    var pick=function(d){return{id:d.id,place_name:d.place_name,category_name:d.category_name,road_address_name:d.road_address_name,address_name:d.address_name,phone:d.phone,place_url:d.place_url,x:d.x,y:d.y}};
    var done=function(){post({type:"search",id:id,docs:acc})};
    var opt=o.bounds?{size:15,bounds:new kakao.maps.LatLngBounds(new kakao.maps.LatLng(o.bounds.swLat,o.bounds.swLng),new kakao.maps.LatLng(o.bounds.neLat,o.bounds.neLng))}
      :{location:new kakao.maps.LatLng(o.lat,o.lng),sort:kakao.maps.services.SortBy.ACCURACY};
    var go=function(page){
      opt.page=page;
      ps.keywordSearch(query,function(data,status,pg){
        if(status!==kakao.maps.services.Status.OK)return done();
        acc=acc.concat(data.map(pick));
        if(o.pages&&pg.current<pg.last&&page<o.pages)go(page+1);else done();
      },opt);
    };
    go(1);
  }
};
</script></body></html>`;

export const KakaoMapView = forwardRef<KakaoMapHandle, Props>(function KakaoMapView(p, ref) {
  const web = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(KAKAO_KEY ? null : "no-key");
  // 처음 위치는 한 번만 (이후 이동은 아래 효과들이 맡는다)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => HTML(KAKAO_KEY, p.initialCenter), []);
  const cb = useRef(p);
  cb.current = p;
  const run = (js: string) => web.current?.injectJavaScript(`try{${js}}catch(e){};true;`);

  // 검색 요청 ↔ 응답 짝 (WebView 메시지는 비동기)
  const pending = useRef(new Map<number, (docs: KP.KakaoDoc[]) => void>());
  const seq = useRef(0);
  const readyRef = useRef(false);
  readyRef.current = ready;
  const search = (query: string, o: object) =>
    new Promise<KP.KakaoDoc[]>((resolve) => {
      if (!readyRef.current) return resolve([]);
      const id = ++seq.current;
      pending.current.set(id, resolve);
      setTimeout(() => pending.current.delete(id) && resolve([]), 10_000);
      run(`__map.search(${id},${JSON.stringify(query)},${JSON.stringify(o)})`);
    });
  const extrasCache = useRef(new Map<string, T.Facility[]>());

  useImperativeHandle(
    ref,
    () => ({
      relayout: () => run("window.__map&&__map.relayout()"),
      searchPlaces: async (query, c) => KP.toPlaceHits(await search(query, { lat: c.lat, lng: c.lng })),
      loadExtras: async (b) => {
        const key = KP.extrasKey(b);
        const hit = extrasCache.current.get(key);
        if (hit) return hit;
        const results = await Promise.all(KP.EXTRA_SEARCHES.map((s) => search(s.keyword, { bounds: b, pages: KP.EXTRA_MAX_PAGES })));
        const list = KP.extrasFromDocs(results);
        extrasCache.current.set(key, list);
        return list;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (ready) run(`__map.pins(${JSON.stringify(p.pins)},${JSON.stringify(p.selectedId)})`);
  }, [ready, p.pins, p.selectedId]);
  useEffect(() => {
    if (ready) run(`__map.area(${JSON.stringify(p.center)},${p.radiusM})`);
  }, [ready, p.center, p.radiusM]);
  useEffect(() => {
    if (!ready) return;
    const hit = p.pins.find((x) => x.id === p.selectedId);
    run(hit ? `__map.panTo(${hit.lat},${hit.lng})` : "__map.clearSel()");
    // 목록이 바뀌어도 다시 이동하지 않도록 선택에만 반응 (웹과 같음)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, p.selectedId]);
  useEffect(() => {
    if (ready) run(`__map.pick(${p.pickMode})`);
  }, [ready, p.pickMode]);

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data);
      if (m.type === "ready") setReady(true);
      else if (m.type === "bounds") cb.current.onBounds(m.bounds, m.level);
      else if (m.type === "select") cb.current.onSelect(m.id);
      else if (m.type === "pick") cb.current.onPick({ lat: m.lat, lng: m.lng });
      else if (m.type === "search") {
        pending.current.get(m.id)?.(m.docs);
        pending.current.delete(m.id);
      } else if (m.type === "error") setError(String(m.message));
    } catch {
      /* 무시 */
    }
  };

  if (error) {
    return (
      <View style={st.err}>
        <Text style={st.errTitle}>지도를 표시할 수 없어요</Text>
        <Text style={st.errText}>{error === "no-key" ? "mobile/.env.local 에 EXPO_PUBLIC_KAKAO_JS_KEY(카카오 JavaScript 키)를 설정해 주세요." : error}</Text>
        <Text style={st.errText}>지도 없이도 아래 목록에서 결과를 확인할 수 있어요.</Text>
      </View>
    );
  }
  return (
    <WebView
      ref={web}
      source={{ html, baseUrl: WEB_ORIGIN }}
      originWhitelist={["*"]}
      onMessage={onMessage}
      // 시트 높이가 바뀌어 지도 크기가 달라지면 카카오 지도에 알린다 (선택한 시설은 가운데 유지)
      onLayout={() => ready && run("__map.relayout()")}
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
      style={{ flex: 1, backgroundColor: color.surface }}
    />
  );
});

const st = StyleSheet.create({
  err: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 8, backgroundColor: color.surface },
  errTitle: { fontSize: 14, fontWeight: "600", color: color.ink },
  errText: { fontSize: 13, color: color.sub, textAlign: "center" },
});

"use client";

import { useEffect, useRef, useState } from "react";
import { KAKAO_KEY, loadKakao, type Kakao } from "@/lib/kakao";
import { KIND_META } from "@/lib/kinds";
import type { Bounds, Match } from "@/lib/types";

interface Props {
  matches: Match[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  center: { lat: number; lng: number } | null;
  radiusM: number;
  pickMode: boolean;
  onPick: (pos: { lat: number; lng: number }) => void;
  /** 처음 보여 줄 위치 (관심 지역 또는 시·도 중심) */
  initialCenter: { lat: number; lng: number };
  /** 지도 이동이 멈출 때마다 화면 영역과 확대 수준을 알린다 */
  onBounds: (bounds: Bounds, level: number) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const MIN_FIT_PX = 160;

export default function KakaoMap({
  matches,
  selectedId,
  onSelect,
  center,
  radiusM,
  pickMode,
  onPick,
  initialCenter,
  onBounds,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const kakaoRef = useRef<Kakao>(null);
  const selectedRef = useRef<{ lat: number; lng: number } | null>(null);
  const mapRef = useRef<any>(null);
  const pins = useRef<any[]>([]);
  const area = useRef<any[]>([]);
  // 지도가 작을 때 미뤄 둔 '원에 맞추기'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pendingFit = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(KAKAO_KEY ? null : "no-key");

  // 최신 콜백을 idle 리스너에서 쓰기 위한 ref
  const boundsRef = useRef(onBounds);
  useEffect(() => {
    boundsRef.current = onBounds;
  }, [onBounds]);

  // 지도 생성
  useEffect(() => {
    if (!KAKAO_KEY) return;
    let ro: ResizeObserver | undefined;
    loadKakao()
      .then((kakao) => {
        if (!box.current) return;
        kakaoRef.current = kakao;
        const map = new kakao.maps.Map(box.current, {
          center: new kakao.maps.LatLng(initialCenter.lat, initialCenter.lng),
          level: 6,
        });
        mapRef.current = map;
        const report = () => {
          const b = map.getBounds();
          const sw = b.getSouthWest();
          const ne = b.getNorthEast();
          boundsRef.current(
            { swLat: sw.getLat(), swLng: sw.getLng(), neLat: ne.getLat(), neLng: ne.getLng() },
            map.getLevel(),
          );
        };
        kakao.maps.event.addListener(map, "idle", report);
        report();
        // 필터 패널이 열리고 닫히며 컨테이너 크기가 바뀔 때 타일이 깨지지 않게
        // 시설 상세가 열려 지도가 작아지면 선택한 시설을 다시 가운데로
        ro = new ResizeObserver(() => {
          map.relayout();
          // 지도가 아주 작을 때(조건 창이 열려 있을 때) 검색했으면, 다시 커질 때 원(이동 범위)에 맞춘다
          const fit = pendingFit.current;
          if (fit && box.current && box.current.clientHeight >= MIN_FIT_PX) {
            pendingFit.current = null;
            map.setBounds(fit, 24, 24, 24, 24);
          }
          const sel = selectedRef.current;
          if (sel) map.setCenter(new kakao.maps.LatLng(sel.lat, sel.lng));
        });
        ro.observe(box.current);
        setReady(true);
      })
      .catch((e: Error) => setError(e.message));
    return () => ro?.disconnect();
    // 처음 한 번만 만든다. 이후 위치 이동은 아래 효과들이 맡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 시설 핀
  useEffect(() => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!ready || !kakao || !map) return;

    pins.current.forEach((o) => o.setMap(null));
    pins.current = matches.map(({ facility: f }) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "pin";
      el.dataset.selected = String(f.id === selectedId);
      el.style.setProperty("--pin", KIND_META[f.kind].color);
      el.setAttribute(
        "aria-label",
        `${KIND_META[f.kind].label} ${f.name}, ${f.vacancy === null ? "빈자리 정보 없음" : `빈자리 ${f.vacancy}명`}`,
      );
      // 빈자리를 아는 시설은 숫자, 모르는 시설은 종류의 한 글자를 보여준다
      el.innerHTML = `<span class="pin-count">${f.vacancy ?? KIND_META[f.kind].short}</span>${
        f.id === selectedId ? `<span class="pin-name">${f.name.replace(/</g, "&lt;")}</span>` : ""
      }`;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onSelect(f.id);
      });
      const overlay = new kakao.maps.CustomOverlay({
        position: new kakao.maps.LatLng(f.lat, f.lng),
        content: el,
        yAnchor: 1,
        zIndex: f.id === selectedId ? 10 : 1,
      });
      overlay.setMap(map);
      return overlay;
    });
  }, [ready, matches, selectedId, onSelect]);

  // 선호 위치 + 반경
  useEffect(() => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!ready || !kakao || !map) return;

    area.current.forEach((o) => o.setMap(null));
    area.current = [];
    if (!center) return;

    const pos = new kakao.maps.LatLng(center.lat, center.lng);
    const circle = new kakao.maps.Circle({
      center: pos,
      radius: radiusM,
      strokeWeight: 2,
      strokeColor: "#059669",
      strokeOpacity: 0.9,
      fillColor: "#10b981",
      fillOpacity: 0.12,
    });
    const dot = document.createElement("div");
    dot.className = "here-dot";
    const marker = new kakao.maps.CustomOverlay({ position: pos, content: dot, zIndex: 0 });
    circle.setMap(map);
    marker.setMap(map);
    area.current = [circle, marker];
    // 지도가 너무 작으면(조건 창이 덮은 상태) 지금 맞추면 전국이 보일 만큼 멀어진다 → 커질 때 맞춘다
    if ((box.current?.clientHeight ?? 0) < MIN_FIT_PX) pendingFit.current = circle.getBounds();
    else {
      pendingFit.current = null;
      map.setBounds(circle.getBounds(), 24, 24, 24, 24);
    }
  }, [ready, center, radiusM]);

  // 선택한 시설로 이동
  useEffect(() => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!selectedId) selectedRef.current = null;
    if (!ready || !map || !selectedId) return;
    const hit = matches.find((m) => m.facility.id === selectedId);
    selectedRef.current = hit ? { lat: hit.facility.lat, lng: hit.facility.lng } : null;
    if (hit) map.panTo(new kakao.maps.LatLng(hit.facility.lat, hit.facility.lng));
    // matches 변화로 다시 이동하지 않도록 selectedId 에만 반응
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedId]);

  // 지도에서 위치 찍기
  useEffect(() => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!ready || !map) return;
    if (!pickMode) return;
    const handler = (e: any) => onPick({ lat: e.latLng.getLat(), lng: e.latLng.getLng() });
    kakao.maps.event.addListener(map, "click", handler);
    return () => kakao.maps.event.removeListener(map, "click", handler);
  }, [ready, pickMode, onPick]);

  if (error) {
    return (
      <div className="grid h-full place-items-center bg-stone-100 p-6 text-center text-sm text-stone-600">
        <div className="max-w-xs space-y-2">
          <p className="font-semibold text-stone-800">지도를 표시할 수 없어요</p>
          <p>
            {error === "no-key"
              ? ".env.local 에 NEXT_PUBLIC_KAKAO_MAP_KEY(카카오 JavaScript 키)를 설정하고 개발 서버를 다시 시작해 주세요."
              : error}
          </p>
          <p className="text-xs text-stone-500">지도 없이도 아래 목록에서 결과를 확인할 수 있어요.</p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={box}
      className="h-full w-full"
      style={{ cursor: pickMode ? "crosshair" : undefined }}
      onClick={() => !pickMode && onSelect(null)}
    />
  );
}

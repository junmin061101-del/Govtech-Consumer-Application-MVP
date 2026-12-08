"use client";

// 바텀시트: 휴대폰은 아래에서 올라오는 시트(위쪽 손잡이, rounded-t-[28px]), 데스크톱(md 이상)은 가운데 대화상자.
// 바깥을 누르거나 Esc 로 닫는다.
import { useEffect } from "react";

export default function Sheet({
  open = true,
  onClose,
  label,
  children,
  height = "auto",
  maxWidth = "max-w-lg",
}: {
  open?: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  /** 모바일 시트 높이 (예: "80dvh"). auto 면 내용만큼, 최대 90dvh */
  height?: string;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in flex-col justify-end bg-stone-900/30 md:items-center md:justify-center md:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        style={{ height: height === "auto" ? undefined : height }}
        className={`flex max-h-[90dvh] w-full animate-sheet-up flex-col overflow-hidden rounded-t-[28px] bg-white pb-[env(safe-area-inset-bottom)] shadow-float md:max-h-[85dvh] md:animate-pop-in md:rounded-[24px] md:pb-0 ${maxWidth}`}
      >
        <div className="flex shrink-0 justify-center pb-1 pt-2.5 md:hidden" aria-hidden>
          <span className="h-[5px] w-10 rounded-full bg-stone-200" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

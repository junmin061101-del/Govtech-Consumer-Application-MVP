"use client";

// 내 정보 맨 위 카드: 프로필 사진·닉네임(직접 정하기)·아이·관심 지역
import { useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { CameraIcon } from "@/components/icons";
import Sheet from "@/components/Sheet";
import { useRegions } from "@/components/RegionPicker";
import { auth } from "@/lib/firebase";
import { AVATAR_MAX_BYTES, ageText, currentMonths, validateNickname } from "@/lib/profile";
import { dongLabel } from "@/lib/regions";
import { api, input, primaryBtn } from "@/lib/ui";

/** 사진을 가운데에서 정사각형으로 잘라 160px JPEG 로 줄인다 (40KB 넘으면 화질을 낮춰 다시) */
async function shrink(file: File): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error("사진 파일을 골라 주세요");
  if (file.size > 15_000_000) throw new Error("15MB 이하 사진을 골라 주세요");
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const url = c.toDataURL("image/jpeg", q);
    if ((url.length - 23) * 0.75 <= AVATAR_MAX_BYTES) return url;
  }
  throw new Error("사진을 줄이지 못했어요. 다른 사진을 골라 주세요");
}

export default function ProfileCard() {
  const { profile, refresh } = useAuth();
  const regions = useRegions();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  if (!profile) return null;
  const avatar = (profile as { avatar?: string | null }).avatar;

  const save = async (patch: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/me", { method: "PUT", json: patch });
      // 닉네임은 로그인 정보에도 들어가므로 토큰을 새로 받는다
      if ("nickname" in patch) await auth().currentUser?.getIdToken(true);
      await refresh();
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      await save({ avatar: await shrink(f) });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const check = validateNickname(name);

  return (
    <section className="rounded-[20px] bg-white p-5 shadow-card">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} aria-label="프로필 사진 바꾸기" className="relative h-16 w-16 shrink-0">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="" className="h-16 w-16 rounded-full object-cover" />
          ) : (
            <span className="grid h-16 w-16 place-items-center rounded-full bg-emerald-50 text-[24px] font-bold text-emerald-700" aria-hidden>
              {profile.nickname.split(" ")[1]?.[0] ?? profile.nickname.slice(0, 1)}
            </span>
          )}
          <span className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-stone-900 text-white">
            <CameraIcon className="h-3 w-3" />
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[19px] font-extrabold leading-tight tracking-[-0.02em]">{profile.nickname}</p>
            <button
              type="button"
              onClick={() => {
                setName(profile.nickname);
                setEditing(true);
              }}
              className="shrink-0 rounded-full bg-stone-100 px-2.5 py-1 text-[12px] font-semibold text-stone-600 hover:bg-stone-200"
            >
              수정
            </button>
          </div>
          <p className="mt-1 text-[12px] leading-snug text-stone-500">게시판에 보이는 이름이에요</p>
          {avatar && (
            <button type="button" onClick={() => void save({ avatar: null })} disabled={busy} className="mt-1 text-[12px] font-semibold text-stone-400 underline">
              사진 지우기
            </button>
          )}
        </div>
      </div>
      {err && !editing && <p className="mt-2 text-[12px] text-red-600">{err}</p>}

      <dl className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-[14px] bg-stone-100 px-3.5 py-3">
          <dt className="text-[12px] text-stone-500">아이</dt>
          <dd className="num mt-1 space-y-0.5 text-[14px] font-bold leading-snug text-stone-900">
            {profile.children.map((c, i) => (
              <span key={i} className="block">
                {ageText(currentMonths(c))}
              </span>
            ))}
          </dd>
        </div>
        <div className="rounded-[14px] bg-stone-100 px-3.5 py-3">
          <dt className="text-[12px] text-stone-500">관심 지역</dt>
          <dd className="mt-1 space-y-0.5 text-[14px] font-bold leading-snug text-stone-900">
            {profile.interestDongs.map((c) => (
              <span key={c} className="block truncate">
                {dongLabel(regions, c).split(" ").slice(-2).join(" ")}
              </span>
            ))}
          </dd>
        </div>
      </dl>

      {editing && (
        <Sheet onClose={() => setEditing(false)} label="닉네임 바꾸기">
          <div className="space-y-3 p-5">
            <h2 className="text-[18px] font-extrabold">닉네임 바꾸기</h2>
            <p className="text-[13px] text-stone-500">게시판·댓글에 보여요. 한글·영문·숫자 2~12자. 실명·연락처는 쓰지 마세요.</p>
            <input className={input} value={name} maxLength={12} onChange={(e) => setName(e.target.value)} aria-label="새 닉네임" />
            {!check.ok && name.trim() && <p className="text-[12px] text-red-600">{check.error}</p>}
            {err && <p className="text-[12px] text-red-600">{err}</p>}
            <button type="button" className={primaryBtn} disabled={busy || !check.ok} onClick={async () => (await save({ nickname: name })) && setEditing(false)}>
              저장
            </button>
            <p className="text-[12px] text-stone-400">이미 쓴 글에는 그때의 닉네임이 남아요.</p>
          </div>
        </Sheet>
      )}
    </section>
  );
}

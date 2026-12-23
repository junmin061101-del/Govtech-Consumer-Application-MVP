#!/usr/bin/env python3
"""에뮬레이터 화면 확인 도구 (adb + uiautomator). 좌표를 외우지 않고 화면 글자로 찾는다.

  python3 scripts/android-ui.py dump                  # 화면 글자·위치
  python3 scripts/android-ui.py tap "로그인"           # 그 글자(정확히 같거나 포함) 가운데를 누른다 (여러 개면 --nth)
  python3 scripts/android-ui.py type "parent2"        # 지금 입력칸에 글자 입력 (영문·숫자)
  python3 scripts/android-ui.py wait "돌봄지도" 60     # 글자가 보일 때까지 (초)
  python3 scripts/android-ui.py has "회원가입"         # 있으면 종료 코드 0
  python3 scripts/android-ui.py shot out.png          # 실제 화면 그림 (에뮬레이터를 켠 뒤 처음 한 번은 그리기를 켜고 1분 남짓 다시 시작한다)
먼저: source scripts/android-env.sh
"""
import re
import subprocess
import sys
import time


def adb(*args: str) -> str:
    return subprocess.run(["adb", *args], capture_output=True, text=True).stdout


def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    xml = adb("shell", "cat", "/sdcard/ui.xml")
    out = []
    for m in re.finditer(r'<node [^>]*?(?:text|content-desc)="([^"]+)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        t = m.group(1).replace("&#10;", "\n").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
        x1, y1, x2, y2 = map(int, m.groups()[1:])
        out.append((t, (x1 + x2) // 2, (y1 + y2) // 2))
    return out


def find(text: str):
    ns = nodes()
    exact = [n for n in ns if n[0] == text]
    return exact or [n for n in ns if text in n[0]]


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "dump"
    if cmd == "dump":
        for t, x, y in nodes():
            print(f"{t[:70]!r} @{x},{y}")
    elif cmd == "tap":
        nth = int(sys.argv[sys.argv.index("--nth") + 1]) if "--nth" in sys.argv else 0
        hits = find(sys.argv[2])
        if len(hits) <= nth:
            print(f"없음: {sys.argv[2]}")
            sys.exit(1)
        _, x, y = hits[nth]
        adb("shell", "input", "tap", str(x), str(y))
        print(f"tap {sys.argv[2]!r} @{x},{y}")
    elif cmd == "type":
        adb("shell", "input", "text", sys.argv[2].replace(" ", "%s"))
    elif cmd == "wait":
        limit = float(sys.argv[3]) if len(sys.argv) > 3 else 30
        end = time.time() + limit
        while time.time() < end:
            if find(sys.argv[2]):
                print(f"보임: {sys.argv[2]}")
                return
            time.sleep(2)
        print(f"시간 초과: {sys.argv[2]}")
        sys.exit(1)
    elif cmd == "shot":
        # ATD 이미지는 화면 그리기를 꺼 두어 그냥 찍으면 검게 나온다 → 켜고 시스템 화면을 다시 시작한다
        if adb("shell", "getprop", "debug.hwui.drawing_enabled").strip() != "1":
            adb("root")
            adb("wait-for-device")
            adb("shell", "setprop sys.boot_completed 0; setprop debug.hwui.drawing_enabled 1; stop; sleep 2; start")
            while adb("shell", "getprop", "sys.boot_completed").strip() != "1":
                time.sleep(2)
            print("화면 그리기를 켰어요. 앱을 열고 다시 찍어 주세요")
            sys.exit(1)
        png = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout
        with open(sys.argv[2], "wb") as f:
            f.write(png)
    elif cmd == "has":
        sys.exit(0 if find(sys.argv[2]) else 1)


if __name__ == "__main__":
    main()

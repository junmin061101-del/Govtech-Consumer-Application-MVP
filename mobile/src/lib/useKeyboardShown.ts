// 화면 키보드가 떠 있는지. 화면을 키보드 위로 줄이는 것은 앱 전체(app/_layout)가 하고, 여기서는 배치를 바꿀 때만 쓴다.
import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

export function useKeyboardShown() {
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    // iOS 는 움직이기 시작할 때, Android 는 뜬 뒤에만 알려 준다
    const on = Platform.OS === "ios" ? "Will" : "Did";
    const a = Keyboard.addListener(`keyboard${on}Show`, () => setShown(true));
    const b = Keyboard.addListener(`keyboard${on}Hide`, () => setShown(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return shown;
}

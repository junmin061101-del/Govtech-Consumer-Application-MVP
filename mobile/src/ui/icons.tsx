// 모노 라인 아이콘 — 웹 components/icons.tsx 와 같은 그림(24×24, 선 1.9, 둥근 끝). 이모지 대신 쓴다. 웹 그림을 바꾸면 여기도 같이 바꾼다.
// 아래쪽(calendar~sparkle)은 앱에만 있는 화면(신청 진행 중·신청 기록)용으로 같은 선 규칙을 따른다.
import type { ReactNode } from "react";
import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { color } from "../lib/theme";

type Shape = { d?: string; circle?: [number, number, number]; rect?: [number, number, number, number, number]; fill?: "solid" | "filled" };
const ICONS = {
  locate: [{ d: "M20 4 3.5 10.6l7 2.9 2.9 7L20 4Z", fill: "filled" }],
  mic: [{ rect: [9, 3, 6, 11, 3] }, { d: "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" }],
  stop: [{ rect: [7, 7, 10, 10, 2], fill: "solid" }],
  plus: [{ d: "M12 5v14M5 12h14" }],
  send: [{ d: "M12 19V5M6 11l6-6 6 6" }],
  camera: [{ d: "M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9Z" }, { circle: [12, 13, 3.5] }],
  image: [{ rect: [3.5, 4.5, 17, 15, 2] }, { circle: [9, 10, 1.6] }, { d: "m20.5 16-4.5-4.5L7 19.5" }],
  file: [{ d: "M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8L14 3.5Z" }, { d: "M14 3.5V8h4.5M9 13h6M9 16.5h4" }],
  chat: [{ d: "M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7.5L7 20.5V17.5H5A1.5 1.5 0 0 1 3.5 16V7A1.5 1.5 0 0 1 5 5.5Z" }],
  close: [{ d: "M6 6l12 12M18 6 6 18" }],
  check: [{ d: "m5 12.5 4.5 4.5L19 7.5" }],
  chevronRight: [{ d: "m9.5 6 6 6-6 6" }],
  chevronDown: [{ d: "m6 9.5 6 6 6-6" }],
  chevronUp: [{ d: "m6 14.5 6-6 6 6" }],
  bell: [{ d: "M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 20.5a2 2 0 0 0 4 0" }],
  phone: [{ d: "M5.5 4h3l1.5 4-2 1.3a11 11 0 0 0 6.7 6.7L16 14l4 1.5v3A1.5 1.5 0 0 1 18.5 20 15.5 15.5 0 0 1 4 5.5 1.5 1.5 0 0 1 5.5 4Z" }],
  home: [{ d: "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z" }],
  route: [{ circle: [6, 18, 2] }, { circle: [18, 6, 2] }, { d: "M8 18h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16" }],
  link: [{ d: "M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" }],
  heart: [{ d: "M12 19.5S4 15 4 9.5A4 4 0 0 1 12 7.6a4 4 0 0 1 8 1.9c0 5.5-8 10-8 10Z", fill: "filled" }],
  comment: [{ d: "M12 19.5c4.7 0 8.5-3.1 8.5-7s-3.8-7-8.5-7-8.5 3.1-8.5 7c0 1.7.7 3.2 1.9 4.4L4.5 20l3.8-1.3c1.1.5 2.4.8 3.7.8Z" }],
  mail: [{ rect: [3.5, 5.5, 17, 13, 2] }, { d: "m4 7 8 6 8-6" }],
  pin: [{ d: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 1 1 13 0c0 5.4-6.5 11-6.5 11Z" }, { circle: [12, 10, 2.3] }],
  compass: [{ circle: [12, 12, 8.5] }, { d: "m15.5 8.5-2 5-5 2 2-5 5-2Z" }],
  search: [{ circle: [11, 11, 6.5] }, { d: "m16 16 4 4" }],
  alert: [{ d: "M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17.2v.3" }],
  calendar: [{ rect: [4, 5.5, 16, 14.5, 2] }, { d: "M4 10h16M8.5 3.5v4M15.5 3.5v4" }],
  list: [{ d: "M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4.5 6.5h.5M4.5 12h.5M4.5 17.5h.5" }],
  clipboard: [{ rect: [5, 5, 14, 15.5, 2] }, { d: "M9 5V3.5h6V5M9 13l2.2 2.2L15.5 11" }],
  checkCircle: [{ circle: [12, 12, 8.5] }, { d: "m8.3 12.3 2.6 2.6 4.8-5.2" }],
  circle: [{ circle: [12, 12, 8.5] }],
  globe: [{ circle: [12, 12, 8.5] }, { d: "M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5Z" }],
  lock: [{ rect: [5, 10.5, 14, 9.5, 2] }, { d: "M8 10.5V8a4 4 0 0 1 8 0v2.5" }],
  expand: [{ d: "M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6" }],
  shrink: [{ d: "M19.5 10H14V4.5M4.5 14H10v5.5M14 10l6-6M10 14l-6 6" }],
  sparkle: [{ d: "M11 4.5 12.8 10l5.7 1.8-5.7 1.8L11 19.1l-1.8-5.5-5.7-1.8L9.2 10 11 4.5ZM18.5 3.5v3.4M16.8 5.2h3.4" }],
} satisfies Record<string, Shape[]>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, tint = color.ink, filled, weight = 1.9 }: { name: IconName; size?: number; tint?: string; filled?: boolean; weight?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {(ICONS[name] as Shape[]).map((s, i) => {
        const fill = s.fill === "solid" || (s.fill === "filled" && filled) ? tint : "none";
        const stroke = s.fill === "solid" ? "none" : tint;
        if (s.circle) return <Circle key={i} cx={s.circle[0]} cy={s.circle[1]} r={s.circle[2]} fill={fill} stroke={stroke} />;
        if (s.rect) return <Rect key={i} x={s.rect[0]} y={s.rect[1]} width={s.rect[2]} height={s.rect[3]} rx={s.rect[4]} fill={fill} stroke={stroke} />;
        return <Path key={i} d={s.d} fill={fill} stroke={stroke} />;
      })}
    </Svg>
  );
}

/** 아이콘 + 글 한 줄 */
export function IconText({ icon, size = 16, tint, filled, gap = 6, style, textStyle, numberOfLines, children }: { icon: IconName; size?: number; tint?: string; filled?: boolean; gap?: number; style?: StyleProp<ViewStyle>; textStyle?: StyleProp<TextStyle>; numberOfLines?: number; children: ReactNode }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap }, style]}>
      <Icon name={icon} size={size} tint={tint} filled={filled} />
      <Text numberOfLines={numberOfLines} style={[{ flexShrink: 1 }, textStyle]}>
        {children}
      </Text>
    </View>
  );
}

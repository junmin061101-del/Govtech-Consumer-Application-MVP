// 공통 화면 조각 — 웹 lib/uiClasses(card·primaryBtn·input·badge 등)와 같은 모양을 RN 으로.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Icon, IconText, type IconName } from "./icons";
import { navTabs } from "../shared";
import { color, font, radius, shadow, size } from "../lib/theme";

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** 메인 CTA (화면당 하나): emerald, 높이 54, 모서리 16 */
export function PrimaryButton({ label, onPress, disabled, busy, icon }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean; icon?: IconName }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [s.primary, (disabled || busy) && s.disabled, pressed && s.pressed]}>
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : icon ? (
        <IconText icon={icon} size={20} tint="#fff" textStyle={s.primaryText}>
          {label}
        </IconText>
      ) : (
        <Text style={s.primaryText}>{label}</Text>
      )}
    </Pressable>
  );
}

/** 보조 버튼: stone-100, 높이 46, 모서리 14 */
export function SecondaryButton({ label, onPress, disabled, icon }: { label: string; onPress: () => void; disabled?: boolean; icon?: IconName }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [s.secondary, disabled && s.disabled, pressed && s.pressed]}>
      {icon ? (
        <IconText icon={icon} size={20} textStyle={s.secondaryText}>
          {label}
        </IconText>
      ) : (
        <Text style={s.secondaryText}>{label}</Text>
      )}
    </Pressable>
  );
}

/** 입력칸: 높이 50, 모서리 14, stone-200 테두리 */
export function Input(props: TextInputProps) {
  return <TextInput placeholderTextColor={color.faint} {...props} style={[s.input, props.style]} />;
}

/** 탭 아이콘 (웹과 같은 path, 24×24 모노 라인) */
export function TabIcon({ name, active, tint }: { name: navTabs.TabIcon; active: boolean; tint: string }) {
  const p = navTabs.TAB_ICON_PATHS[name];
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={active ? 2.2 : 1.8}>
      <Path d={p.d} strokeLinecap={p.cap} strokeLinejoin={p.join} />
    </Svg>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  primary: { height: size.button, borderRadius: radius.button, backgroundColor: color.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  primaryText: { color: "#fff", fontSize: font.button, fontWeight: "700" },
  secondary: { height: size.buttonSecondary, borderRadius: radius.inset, backgroundColor: color.inset, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  secondaryText: { color: color.ink, fontSize: 15, fontWeight: "600" },
  disabled: { opacity: 0.4 },
  pressed: { transform: [{ scale: 0.985 }] },
  input: { height: size.input, borderRadius: radius.input, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", paddingHorizontal: 16, fontSize: 15, color: color.ink },
  muted: { color: color.muted, fontSize: font.sub },
});

/** 체크 상자 줄 (웹 accent-emerald 체크박스 + 글) */
export function CheckRow({ checked, onToggle, children }: { checked: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={onToggle} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
      <View style={[cs.box, checked && cs.on]}>{checked && <Text style={cs.mark}>✓</Text>}</View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}
/** 칩 (웹 chip: 선택 = stone-900 잉크, 아니면 흰 바탕 stone-200 테두리) */
export function Chip({ label, on, onPress, sm, dot, icon }: { label: string; on: boolean; onPress: () => void; sm?: boolean; /** 앞에 붙는 색 점 (시설 종류) */ dot?: string; icon?: IconName }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[cs.chip, sm && { height: size.chipSm, paddingHorizontal: 12 }, on && cs.chipOn, dot || icon ? { flexDirection: "row", alignItems: "center", gap: 6 } : null]}>
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      {icon ? <Icon name={icon} size={16} tint={on ? "#fff" : color.sub} /> : null}
      <Text style={[cs.chipText, sm && { fontSize: 13 }, on && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}
/** 알림 문구 (웹 Msg: ok=emerald, err=red, plain=stone) */
export function Note({ text, tone = "plain" }: { text: string; tone?: "ok" | "err" | "plain" }) {
  const bg = tone === "ok" ? "#ecfdf5" : tone === "err" ? "#fef2f2" : color.inset;
  const fg = tone === "ok" ? "#065f46" : tone === "err" ? "#b91c1c" : color.text;
  return <Text style={{ backgroundColor: bg, color: fg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, lineHeight: 19, overflow: "hidden" }}>{text}</Text>;
}
const cs = StyleSheet.create({
  box: { width: 20, height: 20, marginTop: 1, borderRadius: 5, borderWidth: 1.5, borderColor: "#a8a29e", alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  on: { backgroundColor: color.primary, borderColor: color.primary },
  mark: { color: "#fff", fontSize: 13, fontWeight: "800", lineHeight: 15 },
  chip: { height: size.chip, paddingHorizontal: 16, borderRadius: radius.chip, borderWidth: 1, borderColor: color.line, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: color.ink, borderColor: color.ink },
  chipText: { fontSize: 14, fontWeight: "600", color: color.sub },
});

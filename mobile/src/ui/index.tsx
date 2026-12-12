// 공통 화면 조각 — 웹 lib/uiClasses(card·primaryBtn·input·badge 등)와 같은 모양을 RN 으로.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { navTabs } from "../shared";
import { color, font, radius, shadow, size } from "../lib/theme";

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** 메인 CTA (화면당 하나): emerald, 높이 54, 모서리 16 */
export function PrimaryButton({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled || busy} style={({ pressed }) => [s.primary, (disabled || busy) && s.disabled, pressed && s.pressed]}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>{label}</Text>}
    </Pressable>
  );
}

/** 보조 버튼: stone-100, 높이 46, 모서리 14 */
export function SecondaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [s.secondary, disabled && s.disabled, pressed && s.pressed]}>
      <Text style={s.secondaryText}>{label}</Text>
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

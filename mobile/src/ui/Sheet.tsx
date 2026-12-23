// 바텀시트 — 웹 components/Sheet 와 같은 모양: 아래에서 올라오고(위쪽 손잡이, 모서리 28), 바깥을 누르거나 뒤로 가기로 닫는다. 최대 90%.
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { color, shadow } from "../lib/theme";

export function Sheet({ onClose, label, children, scroll = true }: { onClose: () => void; label: string; children: ReactNode; scroll?: boolean }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* 시트 안에 글을 쓸 때 화면 키보드 위로 올린다 */}
      <KeyboardAvoidingView behavior="padding" style={st.root}>
        <Pressable accessibilityLabel="닫기" style={StyleSheet.absoluteFill} onPress={onClose} />
        <SafeAreaView edges={["bottom"]} style={st.sheet} accessibilityViewIsModal accessibilityLabel={label}>
          <View style={st.grab}>
            <View style={st.grabBar} />
          </View>
          {scroll ? <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(28,25,23,0.3)" },
  sheet: { maxHeight: "90%", backgroundColor: color.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", ...shadow.float },
  grab: { alignItems: "center", paddingTop: 10, paddingBottom: 4 },
  grabBar: { width: 40, height: 5, borderRadius: 999, backgroundColor: color.line },
});

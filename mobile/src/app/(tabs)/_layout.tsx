// 하단 5탭 — 웹 BottomNav 와 같은 목록·이름·아이콘·플래그(lib/navTabs).
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../auth/AuthProvider";
import { color, size } from "../../lib/theme";
import { navTabs } from "../../shared";
import { TabIcon } from "../../ui";

/** 웹 주소 → 이 폴더의 화면 이름 */
const ROUTE: Record<navTabs.NavTab["href"], string> = { "/": "index", "/benefits": "benefits", "/agent": "agent", "/community": "community", "/me": "me" };

export default function TabsLayout() {
  const { flags } = useAuth();
  const { bottom } = useSafeAreaInsets();
  const visible = new Set(navTabs.visibleTabs(flags).map((t) => t.href));
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: color.ink,
        tabBarInactiveTintColor: color.faint,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        // 휴대폰 아래쪽 버튼·제스처 영역만큼 더 높게 (높이를 고정하면 그 안에서 여백을 빼 아이콘이 눌린다)
        tabBarStyle: { height: size.tabbar + bottom, borderTopColor: "rgba(28,25,23,0.06)", backgroundColor: "rgba(255,255,255,0.95)" },
      }}
    >
      {navTabs.NAV_TABS.map((t) => (
        <Tabs.Screen
          key={t.href}
          name={ROUTE[t.href]}
          options={{
            title: t.label,
            // 플래그가 꺼진 탭은 숨긴다 (웹과 같음). 보이는 탭에는 href 키를 넣지 않는다 (넣으면 Link 단추로 바뀐다)
            ...(visible.has(t.href) ? {} : { href: null }),
            tabBarIcon: ({ focused, color: tint }) => <TabIcon name={t.icon} active={focused} tint={String(tint)} />,
          }}
        />
      ))}
    </Tabs>
  );
}

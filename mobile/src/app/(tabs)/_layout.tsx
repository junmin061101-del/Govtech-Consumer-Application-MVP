// 하단 5탭 — 웹 BottomNav 와 같은 목록·이름·아이콘·플래그(lib/navTabs).
import { Tabs } from "expo-router";
import { useAuth } from "../../auth/AuthProvider";
import { color, size } from "../../lib/theme";
import { navTabs } from "../../shared";
import { TabIcon } from "../../ui";

/** 웹 주소 → 이 폴더의 화면 이름 */
const ROUTE: Record<navTabs.NavTab["href"], string> = { "/": "index", "/benefits": "benefits", "/agent": "agent", "/community": "community", "/me": "me" };

export default function TabsLayout() {
  const { flags } = useAuth();
  const visible = new Set(navTabs.visibleTabs(flags).map((t) => t.href));
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.ink,
        tabBarInactiveTintColor: color.faint,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        tabBarStyle: { height: size.tabbar, borderTopColor: "rgba(28,25,23,0.06)", backgroundColor: "rgba(255,255,255,0.95)" },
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

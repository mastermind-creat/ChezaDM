import { View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MessageCircle, Phone, Radio, Users } from 'lucide-react-native';
import { useRooms } from '../../hooks/useRooms';
import { useTheme } from '../../context/ThemeContext';

function TabIconPill({
  focused,
  accentHex,
  children,
}: {
  focused: boolean;
  accentHex: string;
  children: React.ReactNode;
}) {
  return (
    <View
      style={{
        paddingHorizontal: 14,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: focused ? `${accentHex}22` : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </View>
  );
}

function TabsLayoutInner() {
  const { rooms } = useRooms();
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();

  const totalUnread = rooms.reduce((sum, r) => sum + (r.unreadCount ?? 0), 0);
  const liveCount = rooms.filter((r) => r.isBroadcast === true).length;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
          borderTopWidth: 1,
          height: 60 + insets.bottom,
          paddingTop: 6,
          paddingBottom: Math.max(8, insets.bottom),
        },
        tabBarActiveTintColor: accent.hex,
        tabBarInactiveTintColor: theme.muted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarIcon: ({ color, focused }) => (
            <TabIconPill focused={focused} accentHex={accent.hex}>
              <MessageCircle color={color} size={20} strokeWidth={focused ? 2.4 : 2} />
            </TabIconPill>
          ),
          tabBarBadge: totalUnread > 0 ? (totalUnread > 99 ? '99+' : totalUnread) : undefined,
          tabBarBadgeStyle: {
            backgroundColor: accent.hex,
            color: '#ffffff',
            fontSize: 10,
            fontWeight: '700',
          },
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: 'Calls',
          tabBarIcon: ({ color, focused }) => (
            <TabIconPill focused={focused} accentHex={accent.hex}>
              <Phone color={color} size={20} strokeWidth={focused ? 2.4 : 2} />
            </TabIconPill>
          ),
        }}
      />
      <Tabs.Screen
        name="live"
        options={{
          title: 'Live',
          tabBarIcon: ({ color, focused }) => (
            <TabIconPill focused={focused} accentHex={accent.hex}>
              <Radio color={color} size={20} strokeWidth={focused ? 2.4 : 2} />
            </TabIconPill>
          ),
          tabBarBadge: liveCount > 0 ? (liveCount > 9 ? '9+' : liveCount) : undefined,
          tabBarBadgeStyle: {
            backgroundColor: '#E11D48',
            color: '#ffffff',
            fontSize: 10,
            fontWeight: '700',
          },
        }}
      />
      <Tabs.Screen
        name="join"
        options={{
          href: null,
          title: 'Join',
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: 'Friends',
          tabBarIcon: ({ color, focused }) => (
            <TabIconPill focused={focused} accentHex={accent.hex}>
              <Users color={color} size={20} strokeWidth={focused ? 2.4 : 2} />
            </TabIconPill>
          ),
        }}
      />
    </Tabs>
  );
}

export default function TabsLayout() {
  return <TabsLayoutInner />;
}

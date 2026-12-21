import { Tabs } from 'expo-router';
import NeumorphicTabBar from '../../components/NeumorphicTabBar';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <NeumorphicTabBar state={props.state} navigation={props.navigation} />}
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen name="chats" options={{ title: 'Chats' }} />
      <Tabs.Screen name="calls" options={{ title: 'Calls' }} />
      <Tabs.Screen name="live" options={{ title: 'Live' }} />
      <Tabs.Screen name="join" options={{ href: null, title: 'Join' }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends' }} />
    </Tabs>
  );
}

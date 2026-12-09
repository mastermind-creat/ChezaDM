import { View, Text } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export default function LiveScreen() {
  const { theme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: theme.muted, fontSize: 16 }}>Live — Phase 6</Text>
    </View>
  );
}

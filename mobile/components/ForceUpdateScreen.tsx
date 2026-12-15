import React, { useEffect } from 'react';
import {
  BackHandler,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowUpCircle } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

interface ForceUpdateScreenProps {
  currentVersion: string;
  minSupported: string;
  latestVersion: string;
  apkUrl: string;
  notes?: string;
}

/**
 * Non-dismissible full-screen gate shown when the installed APK is below `minSupported`.
 * Disables the Android hardware back button and renders only the Update action.
 */
export default function ForceUpdateScreen({
  currentVersion,
  minSupported,
  latestVersion,
  apkUrl,
  notes,
}: ForceUpdateScreenProps) {
  const { theme, accent } = useTheme();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  const handleUpdate = () => {
    if (!apkUrl) return;
    Linking.openURL(apkUrl).catch(() => {});
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: theme.border },
        ]}
      >
        <View style={[styles.iconBox, { backgroundColor: `${accent.hex}22` }]}>
          <ArrowUpCircle size={34} color={accent.hex} />
        </View>

        <Text style={[styles.title, { color: theme.text }]}>Update required</Text>

        <Text style={[styles.body, { color: theme.muted }]}>
          ChezaDM v{currentVersion} is no longer supported (minimum required: v{minSupported}). Please update to v{latestVersion} to continue.
        </Text>

        {Boolean(notes?.trim()) && (
          <View
            style={[
              styles.notesBox,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.notesText, { color: theme.text }]}>{notes?.trim()}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.updateBtn, { backgroundColor: accent.hex }]}
          onPress={handleUpdate}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Update ChezaDM"
        >
          <Text style={styles.updateBtnText}>Update</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  notesBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  updateBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  updateBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});

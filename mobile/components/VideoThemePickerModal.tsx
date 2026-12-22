import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Lock,
  Smartphone,
  Sparkles,
  Upload,
  Wallet,
  X,
} from 'lucide-react-native';
import {
  CURATED_VIDEO_THEMES,
  MONETIZATION_PRICING,
  type CuratedVideoTheme,
} from '@shared/constants/videoThemes';
import { getApiBase } from '@shared/services/apiClient';
import { isPaystackCheckoutUrl, resolveApiMediaUrl } from '@shared/utils/safeUrl';
import { useAuth } from '../context/AuthContext';
import { hexToRgba, useTheme } from '../context/ThemeContext';
import { useWallet } from '../context/WalletContext';
import { extFromUri, readFileAsBytes } from '../utils/binary';
import MonetizationModal from './MonetizationModal';

const MAX_VIDEO_SECONDS = 30;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const CHUNK_BYTES = 768 * 1024;
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

interface VideoThemePickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (themeValue: string, scope: 'chat' | 'all') => void | Promise<void>;
  authToken: string | null;
  title?: string;
  subtitle?: string;
  allowScopeChoice?: boolean;
  defaultScope?: 'chat' | 'all';
  scopeChatLabel?: string;
  activeWallpaper?: string;
}

function detectMedia(
  assetType?: string | null,
  mimeType?: string | null,
  uri?: string
): { kind: 'image' | 'video'; mime: string } | null {
  const lowerMime = (mimeType || '').toLowerCase().split(';')[0].trim();
  const normalizedMime = lowerMime === 'image/jpg' ? 'image/jpeg' : lowerMime;
  if (ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
    return { kind: 'image', mime: normalizedMime };
  }
  if (ALLOWED_VIDEO_MIMES.has(normalizedMime)) {
    return { kind: 'video', mime: normalizedMime };
  }

  const ext = uri ? extFromUri(uri, '').toLowerCase() : '';
  if (['jpg', 'jpeg'].includes(ext)) return { kind: 'image', mime: 'image/jpeg' };
  if (ext === 'png') return { kind: 'image', mime: 'image/png' };
  if (ext === 'webp') return { kind: 'image', mime: 'image/webp' };
  if (ext === 'gif') return { kind: 'image', mime: 'image/gif' };
  if (ext === 'webm') return { kind: 'video', mime: 'video/webm' };
  if (ext === 'mov' || ext === 'qt') return { kind: 'video', mime: 'video/quicktime' };
  if (ext === 'mp4' || ext === 'm4v') return { kind: 'video', mime: 'video/mp4' };

  if (assetType === 'image') return { kind: 'image', mime: 'image/jpeg' };
  if (assetType === 'video') return { kind: 'video', mime: 'video/mp4' };
  return null;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function uploadBinaryWithXhr(
  url: string,
  headers: Record<string, string>,
  bytes: Uint8Array,
  signal: AbortSignal,
  onProgress: (fraction: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.timeout = 45_000;
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));

    const onAbort = () => {
      xhr.abort();
      reject(new Error('Upload cancelled'));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(1, ev.loaded / ev.total));
      }
    };

    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve(xhr.responseText || '{}');
        return;
      }
      let message = `Upload failed (${xhr.status})`;
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch {
        // ignore parse failure
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('Upload transfer interrupted'));
    };

    xhr.ontimeout = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('Upload timed out'));
    };

    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    xhr.send(buffer);
  });
}

export default function VideoThemePickerModal({
  visible,
  onClose,
  onSelect,
  authToken,
  title = 'Video Chat Themes',
  subtitle = 'Pick a curated video theme or upload custom media',
  allowScopeChoice = false,
  defaultScope = 'chat',
  scopeChatLabel = 'This chat',
  activeWallpaper,
}: VideoThemePickerModalProps) {
  const { user } = useAuth();
  const { theme, accent } = useTheme();
  const {
    wallet,
    monetization,
    refreshMonetization,
    purchaseMonetizationItem,
    verifyPaystackPayment,
  } = useWallet();
  const insets = useSafeAreaInsets();
  const abortRef = useRef<AbortController | null>(null);
  const verifyingRef = useRef(false);

  const [galleryTab, setGalleryTab] = useState<'curated' | 'upload'>('curated');
  const [selectedCurated, setSelectedCurated] = useState<CuratedVideoTheme | null>(null);
  const [applyScope, setApplyScope] = useState<'chat' | 'all'>(defaultScope);
  const [showVerifiedModal, setShowVerifiedModal] = useState(false);

  // Curated theme purchase state
  const [purchaseBusy, setPurchaseBusy] = useState<'WALLET' | 'STK_PUSH' | 'CHECKOUT' | null>(null);
  const [purchasePhone, setPurchasePhone] = useState(
    wallet?.payoutSettings.method === 'MPESA'
      ? wallet.payoutSettings.accountNumber
      : user?.phone || ''
  );
  const [pendingStk, setPendingStk] = useState<{
    mode: 'STK_PUSH' | 'CHECKOUT';
    reference: string;
    themeValue: string;
    displayText?: string;
    authorizationUrl?: string;
  } | null>(null);
  const [verifyingStk, setVerifyingStk] = useState(false);
  const [openedCheckoutLink, setOpenedCheckoutLink] = useState(false);
  const [applyingCurated, setApplyingCurated] = useState(false);

  // Custom upload state
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('video');
  const [mimeType, setMimeType] = useState<string>('video/mp4');
  const [durationSec, setDurationSec] = useState<number>(10);
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [reading, setReading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');

  const isVerified = useMemo(() => {
    const exp = Number(monetization?.premiumExpiresAt || user?.premiumExpiresAt || 0);
    return Boolean(monetization?.isVerified || user?.isVerified) && exp > Date.now();
  }, [monetization?.isVerified, monetization?.premiumExpiresAt, user?.isVerified, user?.premiumExpiresAt]);

  const unlockedSet = useMemo(() => {
    const set = new Set<string>(['zen_fountain']);
    for (const id of monetization?.unlockedThemeIds || []) {
      set.add(id);
    }
    return set;
  }, [monetization?.unlockedThemeIds]);

  const reset = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setSelectedCurated(null);
    setPendingStk(null);
    setOpenedCheckoutLink(false);
    setPurchaseBusy(null);
    setApplyingCurated(false);
    setPickedUri(null);
    setMediaKind('video');
    setMimeType('video/mp4');
    setDurationSec(10);
    setFileBytes(null);
    setReading(false);
    setUploading(false);
    setProgressPct(0);
    setError(null);
  }, []);

  useEffect(() => {
    if (!visible) {
      reset();
      return;
    }
    setApplyScope(defaultScope);
    if (user && !user.isAnonymous) {
      void refreshMonetization();
    }
  }, [visible, defaultScope, user, refreshMonetization, reset]);

  useEffect(() => {
    if (purchasePhone.trim()) return;
    const fallback =
      wallet?.payoutSettings.method === 'MPESA'
        ? wallet.payoutSettings.accountNumber
        : user?.phone || '';
    if (fallback) setPurchasePhone(fallback);
  }, [wallet?.payoutSettings.method, wallet?.payoutSettings.accountNumber, user?.phone, purchasePhone]);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const handleVerifyThemePayment = useCallback(
    async (silentIfPending = false) => {
      const currentPending = pendingStk;
      if (!currentPending?.reference || verifyingRef.current) return;
      verifyingRef.current = true;
      setVerifyingStk(true);
      if (!silentIfPending) setError(null);
      try {
        const res = await verifyPaystackPayment(currentPending.reference);
        if (res.status === 'SUCCESS') {
          await refreshMonetization().catch(() => {});
          await onSelect(currentPending.themeValue, applyScope);
          handleClose();
        } else if (res.status === 'FAILED') {
          setError(res.message || 'Payment was declined or cancelled.');
          setPendingStk(null);
          setOpenedCheckoutLink(false);
        } else if (!silentIfPending) {
          setError(res.message || 'Awaiting confirmation. Complete payment and verify again.');
        }
      } catch (err) {
        if (!silentIfPending) {
          setError(err instanceof Error ? err.message : 'Unable to verify payment.');
        }
      } finally {
        verifyingRef.current = false;
        setVerifyingStk(false);
      }
    },
    [pendingStk, verifyPaystackPayment, refreshMonetization, onSelect, applyScope, handleClose]
  );

  useEffect(() => {
    if (!visible || !openedCheckoutLink || !pendingStk?.reference) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void handleVerifyThemePayment(true);
    });
    return () => sub.remove();
  }, [visible, openedCheckoutLink, pendingStk?.reference, handleVerifyThemePayment]);

  useEffect(() => {
    if (!visible || pendingStk?.mode !== 'STK_PUSH' || !pendingStk.reference) return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyThemePayment(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [visible, pendingStk?.mode, pendingStk?.reference, handleVerifyThemePayment]);

  const handleApplyCurated = (item: CuratedVideoTheme) => {
    if (applyingCurated) return;
    setError(null);
    setApplyingCurated(true);
    try {
      const maybePromise = onSelect(item.themeValue, applyScope);
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        void (maybePromise as Promise<void>).catch(() => {});
      }
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply video theme.');
      setApplyingCurated(false);
    }
  };

  const handleUnlockCurated = async (method: 'WALLET' | 'STK_PUSH' | 'CHECKOUT') => {
    if (!selectedCurated || purchaseBusy) return;
    if (!user || user.isAnonymous) {
      setError('Save your account with a username & password in Settings to unlock paid themes.');
      return;
    }
    if (method === 'STK_PUSH' && !purchasePhone.trim()) {
      setError('Enter your M-Pesa phone number (e.g. 0712345678).');
      return;
    }
    setError(null);
    setPurchaseBusy(method);
    try {
      const res = await purchaseMonetizationItem({
        itemType: 'VIDEO_THEME',
        itemId: selectedCurated.id,
        paymentMethod: method,
        phone: method === 'STK_PUSH' ? purchasePhone.trim() : undefined,
      });
      if (res.status === 'COMPLETED') {
        await handleApplyCurated(selectedCurated);
      } else if (res.reference) {
        setPendingStk({
          mode: res.paymentMethod === 'CHECKOUT' ? 'CHECKOUT' : 'STK_PUSH',
          reference: res.reference,
          themeValue: selectedCurated.themeValue,
          displayText: res.displayText,
          authorizationUrl: res.authorizationUrl,
        });
        setOpenedCheckoutLink(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock theme.');
    } finally {
      setPurchaseBusy(null);
    }
  };

  const handlePickMedia = async () => {
    if (reading || uploading) return;
    setError(null);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo library access to pick a photo or video.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        videoMaxDuration: MAX_VIDEO_SECONDS,
        quality: 0.85,
      });
      if (res.canceled || !res.assets?.[0]) return;

      const asset = res.assets[0];
      const detected = detectMedia(asset.type, asset.mimeType, asset.fileName ?? asset.uri);
      if (!detected) {
        setError('Please pick a JPG, PNG, WebP, GIF picture or MP4, WebM, MOV video.');
        return;
      }

      if (detected.kind === 'video') {
        const rawDurSec =
          typeof asset.duration === 'number' && asset.duration > 0
            ? Math.round(asset.duration / 1000)
            : 10;
        if (rawDurSec > MAX_VIDEO_SECONDS) {
          setError(
            `Selected video is ${rawDurSec}s. Please select or trim a clip ${MAX_VIDEO_SECONDS}s or shorter.`
          );
          return;
        }
        setDurationSec(Math.min(MAX_VIDEO_SECONDS, Math.max(1, rawDurSec)));
      } else {
        setDurationSec(0);
      }

      if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_MEDIA_BYTES) {
        setError(`Selected file is ${formatSize(asset.fileSize)}. Maximum allowed size is 10 MB.`);
        return;
      }

      setReading(true);
      const bytes = await readFileAsBytes(asset.uri);
      if (bytes.length === 0) {
        setError('Selected media file is empty.');
        return;
      }
      if (bytes.length > MAX_MEDIA_BYTES) {
        setError(`File is ${formatSize(bytes.length)}. Maximum allowed size is 10 MB.`);
        return;
      }

      setPickedUri(asset.uri);
      setMediaKind(detected.kind);
      setMimeType(detected.mime);
      setFileBytes(bytes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the selected media.');
    } finally {
      setReading(false);
    }
  };

  const handleApplyUpload = async () => {
    if (!fileBytes || uploading || reading) return;
    setError(null);
    setUploading(true);
    setProgressPct(5);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      if (!baseUrl) throw new Error('API base URL is not configured.');

      if (mediaKind === 'image') {
        const headers: Record<string, string> = {
          'Content-Type': 'application/octet-stream',
          'X-Requested-With': 'ChezaDM',
          'X-File-Mime': mimeType,
        };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;

        const rawJson = await uploadBinaryWithXhr(
          `${baseUrl}/api/chat-theme-images/upload`,
          headers,
          fileBytes,
          controller.signal,
          (frac) => setProgressPct(Math.min(96, Math.max(8, Math.round(frac * 90 + 5))))
        );
        const parsed = JSON.parse(rawJson) as { image?: { themeValue?: string }; error?: string };
        if (!parsed.image?.themeValue) {
          throw new Error(parsed.error || 'Could not save picture chat theme.');
        }

        setProgressPct(100);
        await onSelect(parsed.image.themeValue, applyScope);
        handleClose();
        return;
      }

      const authHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ChezaDM',
      };
      if (authToken) authHeaders.Authorization = `Bearer ${authToken}`;

      const totalBytes = fileBytes.length;
      const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTES));

      const initRes = await fetch(`${baseUrl}/api/chat-theme-videos/upload/init`, {
        method: 'POST',
        headers: authHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          mimeType,
          totalBytes,
          totalChunks,
          durationSec,
        }),
      });
      const initData = (await initRes.json().catch(() => ({}))) as {
        uploadId?: string;
        error?: string;
      };
      if (!initRes.ok || !initData.uploadId) {
        throw new Error(initData.error || `Could not start upload (${initRes.status})`);
      }

      const uploadId = initData.uploadId;

      for (let idx = 0; idx < totalChunks; idx += 1) {
        if (controller.signal.aborted) throw new Error('Upload cancelled');
        const start = idx * CHUNK_BYTES;
        const end = Math.min(totalBytes, start + CHUNK_BYTES);
        const chunk = fileBytes.subarray(start, end);

        let lastErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const chunkHeaders: Record<string, string> = {
              'Content-Type': 'application/octet-stream',
              'X-Requested-With': 'ChezaDM',
              'X-Upload-Id': uploadId,
              'X-Chunk-Index': String(idx),
            };
            if (authToken) chunkHeaders.Authorization = `Bearer ${authToken}`;

            await uploadBinaryWithXhr(
              `${baseUrl}/api/chat-theme-videos/upload/chunk`,
              chunkHeaders,
              chunk,
              controller.signal,
              (frac) => {
                const overall = ((idx + frac) / totalChunks) * 90 + 5;
                setProgressPct(Math.min(95, Math.max(5, Math.round(overall))));
              }
            );
            lastErr = null;
            break;
          } catch (err) {
            if (controller.signal.aborted) throw err;
            lastErr = err;
            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            }
          }
        }
        if (lastErr) {
          throw lastErr instanceof Error ? lastErr : new Error('Chunk upload failed.');
        }
      }

      setProgressPct(97);
      const completeRes = await fetch(`${baseUrl}/api/chat-theme-videos/upload/complete`, {
        method: 'POST',
        headers: authHeaders,
        signal: controller.signal,
        body: JSON.stringify({ uploadId }),
      });
      const completeData = (await completeRes.json().catch(() => ({}))) as {
        video?: { themeValue?: string };
        error?: string;
      };
      if (!completeRes.ok || !completeData.video?.themeValue) {
        throw new Error(completeData.error || `Could not finalize upload (${completeRes.status})`);
      }

      setProgressPct(100);
      await onSelect(completeData.video.themeValue, applyScope);
      handleClose();
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Could not apply media chat theme.');
      setUploading(false);
      setProgressPct(0);
    } finally {
      abortRef.current = null;
    }
  };

  const selectedCuratedUnlocked = selectedCurated
    ? Boolean(selectedCurated.isFree || isVerified || unlockedSet.has(selectedCurated.id))
    : false;
  const walletBalanceKes = wallet?.balanceKes ?? 0;

  const renderScopeSelector = () => {
    if (!allowScopeChoice) return null;
    return (
      <View style={[styles.scopeTrack, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => setApplyScope('chat')}
          activeOpacity={0.8}
          style={[
            styles.scopeBtn,
            applyScope === 'chat' && { backgroundColor: accent.hex },
          ]}
        >
          <Text
            style={[
              styles.scopeBtnText,
              { color: applyScope === 'chat' ? '#ffffff' : theme.muted },
            ]}
            numberOfLines={1}
          >
            {scopeChatLabel} only
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setApplyScope('all')}
          activeOpacity={0.8}
          style={[
            styles.scopeBtn,
            applyScope === 'all' && { backgroundColor: accent.hex },
          ]}
        >
          <Text
            style={[
              styles.scopeBtnText,
              { color: applyScope === 'all' ? '#ffffff' : theme.muted },
            ]}
            numberOfLines={1}
          >
            Default (All chats)
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <>
      <Modal
        visible={visible && !showVerifiedModal}
        transparent
        animationType="slide"
        onRequestClose={handleClose}
        statusBarTranslucent
      >
        <View style={styles.overlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleClose} />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                paddingBottom: Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            {/* Header */}
            <View style={[styles.header, { borderBottomColor: theme.border }]}>
              <TouchableOpacity
                onPress={() => {
                  if (selectedCurated) {
                    setSelectedCurated(null);
                    setPendingStk(null);
                    setError(null);
                  } else {
                    handleClose();
                  }
                }}
                hitSlop={8}
                style={styles.headerBtn}
              >
                <ArrowLeft size={20} color={theme.text} />
              </TouchableOpacity>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
                  {selectedCurated ? selectedCurated.title : title}
                </Text>
                <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
                  {selectedCurated
                    ? selectedCurated.isFree
                      ? 'Free video theme'
                      : isVerified
                        ? 'Included free with Verified'
                        : selectedCuratedUnlocked
                          ? 'Unlocked forever'
                          : `KES ${selectedCurated.priceKes} · One-time unlock`
                    : subtitle}
                </Text>
              </View>
              <TouchableOpacity onPress={handleClose} hitSlop={8} style={styles.headerBtn}>
                <X size={18} color={theme.muted} />
              </TouchableOpacity>
            </View>

            {/* CURATED FULL PREVIEW + UNLOCK */}
            {selectedCurated ? (
              <ScrollView
                style={{ flexGrow: 0 }}
                contentContainerStyle={styles.body}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={[styles.curatedPreviewBox, { borderColor: theme.border }]}>
                  <Video
                    key={selectedCurated.id}
                    source={{ uri: resolveApiMediaUrl(selectedCurated.path, baseUrl) }}
                    style={StyleSheet.absoluteFill}
                    resizeMode={ResizeMode.COVER}
                    shouldPlay
                    isLooping
                    isMuted
                  />
                  <View style={styles.curatedPreviewScrim} />
                  <View style={styles.previewBubblesWrap}>
                    <View style={styles.sampleBubbleThem}>
                      <Text style={styles.sampleBubbleThemText}>{selectedCurated.subtitle}</Text>
                    </View>
                    <View
                      style={[
                        styles.sampleBubbleMe,
                        { backgroundColor: hexToRgba(accent.hex, 0.78) },
                      ]}
                    >
                      <Text style={styles.sampleBubbleMeText}>
                        {selectedCurated.title} looks great!
                      </Text>
                    </View>
                  </View>
                </View>

                {renderScopeSelector()}

                {error && (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                {selectedCuratedUnlocked ? (
                  <View style={styles.footerInline}>
                    <TouchableOpacity
                      onPress={() => {
                        setSelectedCurated(null);
                        setError(null);
                      }}
                      activeOpacity={0.8}
                      style={[
                        styles.cancelBtn,
                        { backgroundColor: theme.surface, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.cancelText, { color: theme.text }]}>Gallery</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void handleApplyCurated(selectedCurated)}
                      disabled={applyingCurated}
                      activeOpacity={0.85}
                      style={[
                        styles.applyBtn,
                        { backgroundColor: accent.hex, opacity: applyingCurated ? 0.65 : 1 },
                      ]}
                    >
                      {applyingCurated ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Check size={16} color="#ffffff" />
                      )}
                      <Text style={styles.applyText}>
                        {applyingCurated
                          ? 'Applying...'
                          : allowScopeChoice && applyScope === 'all'
                            ? 'Set Default Theme'
                            : 'Apply Theme'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : pendingStk ? (
                  <View
                    style={[
                      styles.unlockCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.unlockRow}>
                      <Smartphone size={16} color="#10B981" />
                      <Text style={[styles.unlockTitle, { color: theme.text }]}>
                        {pendingStk.mode === 'STK_PUSH'
                          ? 'M-Pesa STK Push Sent'
                          : 'Complete Paystack Checkout'}
                      </Text>
                    </View>
                    <Text style={[styles.unlockSub, { color: theme.muted }]}>
                      {pendingStk.displayText ||
                        `Check ${purchasePhone} and enter your M-Pesa PIN for KES ${selectedCurated.priceKes} (ChezaDM via Paystack).`}
                    </Text>

                    {pendingStk.mode === 'CHECKOUT' &&
                    pendingStk.authorizationUrl &&
                    isPaystackCheckoutUrl(pendingStk.authorizationUrl) ? (
                      <TouchableOpacity
                        style={[styles.applyBtn, { backgroundColor: accent.hex }]}
                        onPress={async () => {
                          setOpenedCheckoutLink(true);
                          await Linking.openURL(pendingStk.authorizationUrl!);
                        }}
                        activeOpacity={0.85}
                      >
                        <ExternalLink size={15} color="#ffffff" />
                        <Text style={styles.applyText}>
                          Pay KES {selectedCurated.priceKes} on Paystack
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    <View style={styles.footerInline}>
                      <TouchableOpacity
                        style={[
                          styles.applyBtn,
                          { backgroundColor: '#10B981', opacity: verifyingStk ? 0.6 : 1 },
                        ]}
                        disabled={verifyingStk}
                        onPress={() => void handleVerifyThemePayment(false)}
                        activeOpacity={0.85}
                      >
                        {verifyingStk ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <CheckCircle2 size={16} color="#ffffff" />
                        )}
                        <Text style={styles.applyText}>
                          {verifyingStk ? 'Checking...' : "I've Paid · Apply"}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.cancelBtn,
                          { backgroundColor: theme.card, borderColor: theme.border },
                        ]}
                        onPress={() => {
                          setPendingStk(null);
                          setOpenedCheckoutLink(false);
                        }}
                      >
                        <Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.unlockCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.unlockHeaderRow}>
                      <View style={styles.unlockRow}>
                        <Lock size={15} color="#F59E0B" />
                        <Text style={[styles.unlockTitle, { color: theme.text }]}>
                          Unlock forever
                        </Text>
                      </View>
                      <Text style={styles.priceText}>KES {selectedCurated.priceKes}</Text>
                    </View>

                    {!user || user.isAnonymous ? (
                      <Text style={[styles.unlockSub, { color: theme.muted }]}>
                        Save your account in Settings to unlock paid themes, or apply Zen Fountain free anytime.
                      </Text>
                    ) : (
                      <>
                        <TextInput
                          style={[
                            styles.phoneInput,
                            {
                              backgroundColor: theme.card,
                              borderColor: theme.border,
                              color: theme.text,
                            },
                          ]}
                          value={purchasePhone}
                          onChangeText={setPurchasePhone}
                          keyboardType="phone-pad"
                          placeholder="M-Pesa number (0712345678)"
                          placeholderTextColor={theme.muted}
                        />
                        <TouchableOpacity
                          style={[
                            styles.applyBtn,
                            {
                              backgroundColor: '#10B981',
                              opacity: purchaseBusy ? 0.6 : 1,
                            },
                          ]}
                          disabled={Boolean(purchaseBusy)}
                          onPress={() => void handleUnlockCurated('STK_PUSH')}
                          activeOpacity={0.85}
                        >
                          {purchaseBusy === 'STK_PUSH' ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Smartphone size={16} color="#ffffff" />
                          )}
                          <Text style={styles.applyText}>
                            Pay via M-Pesa (KES {selectedCurated.priceKes})
                          </Text>
                        </TouchableOpacity>

                        <View style={styles.footerInline}>
                          <TouchableOpacity
                            style={[
                              styles.secondaryBtn,
                              {
                                backgroundColor: theme.card,
                                borderColor: theme.border,
                                opacity:
                                  purchaseBusy || walletBalanceKes < selectedCurated.priceKes
                                    ? 0.45
                                    : 1,
                              },
                            ]}
                            disabled={
                              Boolean(purchaseBusy) || walletBalanceKes < selectedCurated.priceKes
                            }
                            onPress={() => void handleUnlockCurated('WALLET')}
                            activeOpacity={0.85}
                          >
                            {purchaseBusy === 'WALLET' ? (
                              <ActivityIndicator size="small" color={accent.hex} />
                            ) : (
                              <Wallet size={14} color="#10B981" />
                            )}
                            <Text style={[styles.secondaryBtnText, { color: theme.text }]} numberOfLines={1}>
                              Wallet ({walletBalanceKes.toLocaleString()})
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={[
                              styles.secondaryBtn,
                              {
                                backgroundColor: 'rgba(14,165,233,0.14)',
                                borderColor: 'rgba(14,165,233,0.35)',
                              },
                            ]}
                            onPress={() => setShowVerifiedModal(true)}
                            activeOpacity={0.85}
                          >
                            <Crown size={14} color="#0EA5E9" />
                            <Text style={[styles.secondaryBtnText, { color: '#0EA5E9' }]} numberOfLines={1}>
                              All 8 Free · KES {MONETIZATION_PRICING.VERIFIED_BADGE_KES}
                            </Text>
                          </TouchableOpacity>
                        </View>

                        <TouchableOpacity
                          style={styles.checkoutLinkBtn}
                          disabled={Boolean(purchaseBusy)}
                          onPress={() => void handleUnlockCurated('CHECKOUT')}
                        >
                          <Text style={[styles.checkoutLinkText, { color: theme.muted }]}>
                            {purchaseBusy === 'CHECKOUT'
                              ? 'Preparing Paystack link...'
                              : 'Or pay with Card / Paystack Checkout'}
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                )}
              </ScrollView>
            ) : (
              <>
                {/* Segmented Tabs */}
                <View style={styles.tabStrip}>
                  <View
                    style={[
                      styles.tabTrack,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <TouchableOpacity
                      onPress={() => setGalleryTab('curated')}
                      activeOpacity={0.85}
                      style={[
                        styles.tabBtn,
                        galleryTab === 'curated' && { backgroundColor: accent.hex },
                      ]}
                    >
                      <Film size={14} color={galleryTab === 'curated' ? '#ffffff' : theme.muted} />
                      <Text
                        style={[
                          styles.tabBtnText,
                          { color: galleryTab === 'curated' ? '#ffffff' : theme.muted },
                        ]}
                      >
                        Video Themes ({CURATED_VIDEO_THEMES.length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setGalleryTab('upload')}
                      activeOpacity={0.85}
                      style={[
                        styles.tabBtn,
                        galleryTab === 'upload' && { backgroundColor: accent.hex },
                      ]}
                    >
                      <Upload size={14} color={galleryTab === 'upload' ? '#ffffff' : theme.muted} />
                      <Text
                        style={[
                          styles.tabBtnText,
                          { color: galleryTab === 'upload' ? '#ffffff' : theme.muted },
                        ]}
                      >
                        Custom Upload
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {galleryTab === 'curated' ? (
                  <ScrollView
                    style={{ flexGrow: 0 }}
                    contentContainerStyle={styles.galleryBody}
                    showsVerticalScrollIndicator={false}
                  >
                    {renderScopeSelector()}

                    {!isVerified && !user?.isAnonymous ? (
                      <TouchableOpacity
                        style={styles.verifiedPromoBanner}
                        onPress={() => setShowVerifiedModal(true)}
                        activeOpacity={0.85}
                      >
                        <Crown size={16} color="#F59E0B" />
                        <Text style={[styles.verifiedPromoText, { color: theme.text }]}>
                          Verified gets all 8 themes free (KES {MONETIZATION_PRICING.VERIFIED_BADGE_KES} / 30d)
                        </Text>
                        <Text style={styles.verifiedPromoAction}>Upgrade</Text>
                      </TouchableOpacity>
                    ) : null}

                    <View style={styles.grid}>
                      {CURATED_VIDEO_THEMES.map((item) => {
                        const isActive = activeWallpaper === item.themeValue;
                        const unlocked = Boolean(
                          item.isFree || isVerified || unlockedSet.has(item.id)
                        );
                        const statusLabel = isActive
                          ? 'Active'
                          : item.isFree
                            ? 'Free'
                            : isVerified
                              ? 'Verified'
                              : unlocked
                                ? 'Unlocked'
                                : `KES ${item.priceKes}`;
                        const statusBg = isActive
                          ? accent.hex
                          : item.isFree
                            ? '#10B981'
                            : unlocked
                              ? '#0EA5E9'
                              : 'rgba(15,23,42,0.82)';

                        return (
                          <TouchableOpacity
                            key={item.id}
                            activeOpacity={0.88}
                            onPress={() => {
                              setError(null);
                              setPendingStk(null);
                              setSelectedCurated(item);
                            }}
                            style={[
                              styles.themeCard,
                              {
                                borderColor: isActive ? accent.hex : theme.border,
                                borderWidth: isActive ? 2 : 1,
                              },
                            ]}
                          >
                            <Svg
                              style={StyleSheet.absoluteFill}
                              width="100%"
                              height="100%"
                              preserveAspectRatio="none"
                            >
                              <Defs>
                                <LinearGradient id={`vt_${item.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                                  <Stop offset="0%" stopColor={item.accentHex} stopOpacity="0.95" />
                                  <Stop offset="55%" stopColor="#0F172A" stopOpacity="0.92" />
                                  <Stop offset="100%" stopColor="#020617" stopOpacity="1" />
                                </LinearGradient>
                              </Defs>
                              <Rect x="0" y="0" width="100%" height="100%" fill={`url(#vt_${item.id})`} />
                            </Svg>
                            <View style={styles.themeCardTopRow}>
                              <View style={[styles.statusTag, { backgroundColor: statusBg }]}>
                                {!unlocked && <Lock size={10} color="#F59E0B" />}
                                <Text style={styles.statusTagText}>{statusLabel}</Text>
                              </View>
                            </View>
                            <View style={styles.themeCardCenterIcon}>
                              <Film size={24} color="rgba(255,255,255,0.88)" />
                            </View>
                            <View style={styles.themeCardScrim}>
                              <Text style={styles.themeCardTitle} numberOfLines={1}>
                                {item.title}
                              </Text>
                              <Text style={styles.themeCardSub} numberOfLines={1}>
                                {item.subtitle}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                ) : (
                  <>
                    <View style={styles.body}>
                      {renderScopeSelector()}

                      {pickedUri && fileBytes ? (
                        <View
                          style={[
                            styles.previewBox,
                            { backgroundColor: '#000000', borderColor: theme.border },
                          ]}
                        >
                          {mediaKind === 'image' ? (
                            <Image
                              source={{ uri: pickedUri }}
                              style={StyleSheet.absoluteFill}
                              contentFit="cover"
                            />
                          ) : (
                            <Video
                              source={{ uri: pickedUri }}
                              style={StyleSheet.absoluteFill}
                              resizeMode={ResizeMode.COVER}
                              shouldPlay
                              isLooping
                              isMuted
                            />
                          )}
                          <View style={styles.previewOverlay}>
                            <View style={styles.metaBadge}>
                              <Sparkles size={11} color="#ffffff" />
                              <Text style={styles.metaBadgeText}>
                                {mediaKind === 'image'
                                  ? `Photo · ${formatSize(fileBytes.length)}`
                                  : `${durationSec}s · ${formatSize(fileBytes.length)}`}
                              </Text>
                            </View>
                            {!uploading && (
                              <TouchableOpacity
                                onPress={handlePickMedia}
                                activeOpacity={0.85}
                                style={styles.changePill}
                              >
                                <Text style={styles.changePillText}>Change</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={handlePickMedia}
                          disabled={reading}
                          activeOpacity={0.85}
                          style={[
                            styles.dropZone,
                            { backgroundColor: theme.surface, borderColor: theme.border },
                          ]}
                        >
                          {reading ? (
                            <ActivityIndicator size="small" color={accent.hex} />
                          ) : (
                            <View style={[styles.iconCircle, { backgroundColor: `${accent.hex}22` }]}>
                              <View style={{ flexDirection: 'row', gap: 4 }}>
                                <ImageIcon size={20} color={accent.hex} />
                                <Film size={20} color={accent.hex} />
                              </View>
                            </View>
                          )}
                          <Text style={[styles.dropTitle, { color: theme.text }]}>
                            {reading ? 'Reading media...' : 'Pick a Photo or Video'}
                          </Text>
                          <Text style={[styles.dropSub, { color: theme.muted }]}>
                            JPG, PNG, WebP, GIF or MP4, WebM, MOV up to 30s (max 10 MB)
                          </Text>
                        </TouchableOpacity>
                      )}

                      {uploading && (
                        <View
                          style={[
                            styles.progressCard,
                            { backgroundColor: theme.surface, borderColor: theme.border },
                          ]}
                        >
                          <View style={styles.progressHeader}>
                            <Text style={[styles.progressLabel, { color: theme.text }]}>
                              {mediaKind === 'image'
                                ? 'Uploading photo theme...'
                                : 'Uploading video theme...'}
                            </Text>
                            <Text style={[styles.progressPctText, { color: accent.hex }]}>
                              {progressPct}%
                            </Text>
                          </View>
                          <View style={[styles.progressTrack, { backgroundColor: theme.border }]}>
                            <View
                              style={[
                                styles.progressFill,
                                { backgroundColor: accent.hex, width: `${progressPct}%` },
                              ]}
                            />
                          </View>
                        </View>
                      )}

                      {error && (
                        <View style={styles.errorBox}>
                          <Text style={styles.errorText}>{error}</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.footer}>
                      <TouchableOpacity
                        onPress={handleClose}
                        activeOpacity={0.8}
                        style={[
                          styles.cancelBtn,
                          { backgroundColor: theme.surface, borderColor: theme.border },
                        ]}
                      >
                        <Text style={[styles.cancelText, { color: theme.text }]}>Cancel</Text>
                      </TouchableOpacity>

                      {pickedUri && fileBytes ? (
                        <TouchableOpacity
                          onPress={handleApplyUpload}
                          disabled={uploading || reading}
                          activeOpacity={0.85}
                          style={[
                            styles.applyBtn,
                            { backgroundColor: accent.hex, opacity: uploading ? 0.65 : 1 },
                          ]}
                        >
                          {uploading ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                          ) : (
                            <Check size={16} color="#ffffff" />
                          )}
                          <Text style={styles.applyText}>
                            {uploading
                              ? `Applying ${progressPct}%`
                              : mediaKind === 'image'
                                ? 'Apply Photo Theme'
                                : 'Apply Video Theme'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={handlePickMedia}
                          disabled={reading}
                          activeOpacity={0.85}
                          style={[styles.applyBtn, { backgroundColor: accent.hex }]}
                        >
                          <Upload size={16} color="#ffffff" />
                          <Text style={styles.applyText}>Choose Media</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      <MonetizationModal
        visible={showVerifiedModal}
        onClose={() => setShowVerifiedModal(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  headerBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  tabStrip: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabTrack: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  scopeTrack: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  scopeBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  scopeBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  galleryBody: {
    padding: 16,
    gap: 12,
  },
  verifiedPromoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(14,165,233,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(14,165,233,0.32)',
  },
  verifiedPromoText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  verifiedPromoAction: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0EA5E9',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  themeCard: {
    width: '48.4%',
    height: 186,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#020617',
    justifyContent: 'space-between',
  },
  themeCardTopRow: {
    padding: 8,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  themeCardCenterIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
  },
  statusTagText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  themeCardScrim: {
    backgroundColor: 'rgba(2,6,23,0.78)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 1,
  },
  themeCardTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  themeCardSub: {
    color: '#CBD5E1',
    fontSize: 10,
    fontWeight: '500',
  },
  curatedPreviewBox: {
    height: 230,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    backgroundColor: '#020617',
  },
  curatedPreviewScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2,6,23,0.28)',
  },
  previewBubblesWrap: {
    padding: 12,
    gap: 8,
  },
  sampleBubbleThem: {
    alignSelf: 'flex-start',
    maxWidth: '80%',
    backgroundColor: 'rgba(15,23,42,0.68)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  sampleBubbleThemText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '500',
  },
  sampleBubbleMe: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
  },
  sampleBubbleMeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  unlockCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  unlockHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unlockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unlockTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  unlockSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  priceText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#10B981',
  },
  phoneInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
  },
  secondaryBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  checkoutLinkBtn: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkoutLinkText: {
    fontSize: 11,
    fontWeight: '600',
  },
  footerInline: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  body: {
    padding: 16,
    gap: 12,
  },
  dropZone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 18,
    paddingVertical: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 64,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dropTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  dropSub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  previewBox: {
    height: 220,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  previewOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  metaBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  changePill: {
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
  },
  changePillText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  progressCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  progressPctText: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  errorBox: {
    backgroundColor: 'rgba(244,63,94,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.28)',
    borderRadius: 12,
    padding: 10,
  },
  errorText: {
    color: '#F43F5E',
    fontSize: 12,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  cancelBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
  applyBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  applyText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});

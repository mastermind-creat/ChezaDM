import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import { ArrowLeft, Check, Film, Image as ImageIcon, Sparkles, Upload, X } from 'lucide-react-native';
import { getApiBase } from '@shared/services/apiClient';
import { useTheme } from '../context/ThemeContext';
import { extFromUri, readFileAsBytes } from '../utils/binary';

const MAX_VIDEO_SECONDS = 30;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const CHUNK_BYTES = 768 * 1024;
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

interface VideoThemePickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (themeValue: string) => void | Promise<void>;
  authToken: string | null;
  title?: string;
  subtitle?: string;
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
  title = 'Photo or Video Theme',
  subtitle = 'Choose a photo or looping video (up to 30s, max 10 MB)',
}: VideoThemePickerModalProps) {
  const { theme, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const abortRef = useRef<AbortController | null>(null);

  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<'image' | 'video'>('video');
  const [mimeType, setMimeType] = useState<string>('video/mp4');
  const [durationSec, setDurationSec] = useState<number>(10);
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [reading, setReading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setPickedUri(null);
    setMediaKind('video');
    setMimeType('video/mp4');
    setDurationSec(10);
    setFileBytes(null);
    setReading(false);
    setUploading(false);
    setProgressPct(0);
    setError(null);
  };

  useEffect(() => {
    if (!visible) reset();
  }, [visible]);

  const handleClose = () => {
    reset();
    onClose();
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

  const handleApply = async () => {
    if (!fileBytes || uploading || reading) return;
    setError(null);
    setUploading(true);
    setProgressPct(5);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const baseUrl = (getApiBase() || process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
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
        await onSelect(parsed.image.themeValue);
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
      await onSelect(completeData.video.themeValue);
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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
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
            <TouchableOpacity onPress={handleClose} hitSlop={8} style={styles.headerBtn}>
              <ArrowLeft size={20} color={theme.text} />
            </TouchableOpacity>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
                {title}
              </Text>
              <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
            <TouchableOpacity onPress={handleClose} hitSlop={8} style={styles.headerBtn}>
              <X size={18} color={theme.muted} />
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View style={styles.body}>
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
              <View style={[styles.progressCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.progressHeader}>
                  <Text style={[styles.progressLabel, { color: theme.text }]}>
                    {mediaKind === 'image' ? 'Uploading photo theme...' : 'Uploading video theme...'}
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

          {/* Footer */}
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
                onPress={handleApply}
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
        </View>
      </View>
    </Modal>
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
    width: 34,
    height: 34,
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
    minHeight: 44,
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
    minHeight: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  applyText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});

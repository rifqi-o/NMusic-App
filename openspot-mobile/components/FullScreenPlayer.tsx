import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  SafeAreaView,
  StatusBar,
  Alert,
  Animated,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { FlatList, GestureHandlerRootView } from 'react-native-gesture-handler';

import { Track } from '../types/music';
import { useLikedSongs } from '../hooks/useLikedSongs';
import { PlaylistStorage, Playlist } from '@/lib/playlist-storage';
import { DownloadButton } from './DownloadButton';
import { WavyScrubber } from './WavyScrubber';
import { MusicAPI } from '@/lib/music-api';
import { useTranslation } from 'react-i18next';
import TrackPlayer, { RepeatMode } from 'react-native-track-player';

const SUCCESS_TOAST_DURATION = 2000;
const TABLET_BREAKPOINT = 768;

type NPSubtab = 'queue' | 'lyrics';

interface SyncedLyricLine {
  timeSec: number;
  text: string;
}

const decodeHtmlEntities = (text: string): string => {
  if (!text) return '';
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&#x60;/g, '`')
    .replace(/&#x3D;/g, '=');
};

const formatTime = (millis: number): string => {
  const safeMillis = Math.max(0, millis || 0);
  const totalSeconds = Math.floor(safeMillis / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

function parseLrcLyrics(lrc: string): SyncedLyricLine[] {
  if (!lrc) return [];
  const lines = lrc.split('\n');
  const parsed: SyncedLyricLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of lines) {
    const matches = [...raw.matchAll(regex)];
    if (matches.length === 0) continue;
    const text = raw.replace(regex, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = parseInt(m[1], 10) || 0;
      const sec = parseInt(m[2], 10) || 0;
      const msRaw = m[3] ? m[3].padEnd(3, '0').slice(0, 3) : '0';
      const ms = parseInt(msRaw, 10) || 0;
      parsed.push({
        timeSec: min * 60 + sec + ms / 1000,
        text,
      });
    }
  }
  return parsed.sort((a, b) => a.timeSec - b.timeSec);
}

interface FullScreenPlayerProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  isPlaying: boolean;
  onPlayingChange: (playing: boolean) => void;
  position: number;
  duration: number;
  onSeek: (value: number) => void;
  volume: number;
  onVolumeChange: (value: number) => void;
  isMuted: boolean;
  onMuteToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onShuffle: () => void;
  onShare?: () => void;
  musicQueue?: any;
  onQueueToggle?: () => void;
  onPlaylistsUpdated?: () => void;
}

export function FullScreenPlayer({
  isOpen,
  onClose,
  track,
  isPlaying,
  onPlayingChange,
  position,
  duration,
  onSeek,
  onNext,
  onPrevious,
  onShuffle,
  onShare,
  musicQueue,
  onQueueToggle,
  onPlaylistsUpdated,
}: FullScreenPlayerProps) {
  const router = useRouter();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isTablet = windowWidth >= TABLET_BREAKPOINT;
  const isLandscape = windowWidth > windowHeight;

  const { isLiked, toggleLike } = useLikedSongs();
  const { t } = useTranslation();

  const [activeSubtab, setActiveSubtab] = useState<NPSubtab>('queue');
  const [showAddModal, setShowAddModal] = useState(false);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [addSuccess, setAddSuccess] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(RepeatMode.Off);

  const [syncedLyrics, setSyncedLyrics] = useState<SyncedLyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string>('');
  const [lyricsLoading, setLyricsLoading] = useState(false);

  const likeScaleAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error' | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!track) return;
    const loadPlaylists = async () => {
      const pls = await PlaylistStorage.getPlaylists();
      setPlaylists(pls);
      const preSel = pls
        .filter((pl) => pl.trackIds.includes(track.id.toString()))
        .map((pl) => pl.name);
      setSelected(preSel);
    };
    void loadPlaylists();
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const controller = new AbortController();
    setSyncedLyrics([]);
    setPlainLyrics('');
    setLyricsLoading(true);

    const cleanTitle = decodeHtmlEntities(track.title)
      .replace(/\(.*?\)|\[.*?\]/g, '')
      .trim();
    const cleanArtist = decodeHtmlEntities(track.artist).split(',')[0].trim();

    const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(cleanArtist)}`;

    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data?.syncedLyrics) {
          setSyncedLyrics(parseLrcLyrics(data.syncedLyrics));
        }
        if (data?.plainLyrics) {
          setPlainLyrics(data.plainLyrics);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) {
          setLyricsLoading(false);
        }
      });

    return () => controller.abort();
  }, [track?.id, track?.title, track?.artist]);

  useEffect(() => {
    if (isOpen) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 280,
        useNativeDriver: true,
      }).start();
      TrackPlayer.getRepeatMode().then(setRepeatMode).catch(() => {});
    } else {
      fadeAnim.setValue(0);
    }
  }, [isOpen, fadeAnim]);

  useEffect(() => {
    return () => {
      if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  const handleClose = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
  }, [onClose]);

  const handlePlayPause = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPlayingChange(!isPlaying);
  }, [isPlaying, onPlayingChange]);

  const handlePrevious = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPrevious();
  }, [onPrevious]);

  const handleNext = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onNext();
  }, [onNext]);

  const handleLike = useCallback(() => {
    if (!track) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    Animated.sequence([
      Animated.timing(likeScaleAnim, {
        toValue: 1.28,
        duration: 140,
        useNativeDriver: true,
      }),
      Animated.timing(likeScaleAnim, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ]).start();

    toggleLike(track);
  }, [track, toggleLike, likeScaleAnim]);

  const handleShufflePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onShuffle();
  }, [onShuffle]);

  const handleArtistPress = useCallback(() => {
    if (!track) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
    router.push({
      pathname: '/search',
      params: { q: track.artist, type: 'artist' },
    });
  }, [router, track, onClose]);

  const handleSeekPct = useCallback(
    (pct: number) => {
      if (duration <= 0) return;
      onSeek((pct / 100) * duration);
    },
    [duration, onSeek]
  );

  const handleRepeatToggle = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const newMode =
      repeatMode === RepeatMode.Off
        ? RepeatMode.Track
        : repeatMode === RepeatMode.Track
          ? RepeatMode.Queue
          : RepeatMode.Off;

    try {
      await TrackPlayer.setRepeatMode(newMode);
      setRepeatMode(newMode);
    } catch {}
  }, [repeatMode]);

  const toggleSelect = useCallback((name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  }, []);

  const handleAddToPlaylist = useCallback(async () => {
    if (!track) return;
    setAdding(true);
    try {
      await PlaylistStorage.addTrackToPlaylists(track, selected);
      const toRemove = playlists.filter(
        (pl) => !selected.includes(pl.name) && pl.trackIds.includes(track.id.toString())
      );
      for (const pl of toRemove) {
        await PlaylistStorage.removeTrackFromPlaylist(track.id.toString(), pl.name);
      }
      setAddSuccess(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      if (successTimeoutRef.current) clearTimeout(successTimeoutRef.current);
      successTimeoutRef.current = setTimeout(() => {
        setAddSuccess(false);
        setShowAddModal(false);
      }, SUCCESS_TOAST_DURATION);

      onPlaylistsUpdated?.();
      const updated = await PlaylistStorage.getPlaylists();
      setPlaylists(updated);
      const newSelected = updated
        .filter((pl) => pl.trackIds.includes(track.id.toString()))
        .map((pl) => pl.name);
      setSelected(newSelected);
    } catch {
      Alert.alert(t('components.error'), t('components.playlist_update_failed'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setAdding(false);
    }
  }, [track, selected, playlists, onPlaylistsUpdated, t]);

  const openPlaylistModal = useCallback(async () => {
    if (!track) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const pls = await PlaylistStorage.getPlaylists();
    setPlaylists(pls);
    const preSel = pls
      .filter((pl) => pl.trackIds.includes(track.id.toString()))
      .map((pl) => pl.name);
    setSelected(preSel);
    setShowAddModal(true);
  }, [track]);

  const showToast = useCallback((message: string, type: 'success' | 'error') => {
    setToastMessage(message);
    setToastType(type);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
      setToastType(null);
    }, SUCCESS_TOAST_DURATION);
  }, []);

  if (!track) return null;

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;
  const remainingMillis = Math.max(0, duration - position);
  const currentSec = position / 1000;

  let activeLyricIndex = -1;
  for (let i = 0; i < syncedLyrics.length; i++) {
    if (syncedLyrics[i].timeSec <= currentSec + 0.25) {
      activeLyricIndex = i;
    } else {
      break;
    }
  }

  const queueTracks: Track[] = musicQueue?.tracks || [track];
  const currentQueueIndex: number =
    typeof musicQueue?.currentIndex === 'number' ? musicQueue.currentIndex : 0;

  const availablePlaylists = playlists.filter((p) => p.name !== 'offline');
  const hasPlaylists = availablePlaylists.length > 0;
  const hasSelection = selected.length > 0;

  const coverUri =
    (track as any).offlineThumbUri ||
    track.images?.large ||
    MusicAPI.getOptimalImage(track.images);

  const isOfflineTrack = Boolean((track as any).offlineUri || (track as any).isOffline);
  const sourceLabel = isOfflineTrack
    ? 'Offline Storage'
    : track.provider === 'ytmusic'
      ? 'YT Music Stream'
      : 'Hi-Res Stream';

  const heroHeight = isLandscape
    ? Math.min(windowHeight * 0.56, 250)
    : isTablet
      ? Math.min(windowHeight * 0.42, 360)
      : Math.min(windowHeight * 0.37, 315);

  const PlaylistModal = (
    <Modal
      visible={showAddModal}
      transparent
      animationType="fade"
      onRequestClose={() => setShowAddModal(false)}
    >
      <BlurView intensity={55} tint="dark" style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.modalTitle}>
            {t('components.add_to_playlist') || 'Tambah ke Playlist'}
          </Text>
          {hasPlaylists ? (
            <FlatList
              data={availablePlaylists}
              keyExtractor={(item) => item.name}
              style={{ width: '100%', maxHeight: 280 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalItem}
                  onPress={() => toggleSelect(item.name)}
                >
                  <Ionicons
                    name={selected.includes(item.name) ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={selected.includes(item.name) ? '#A78BFA' : '#9CA3AF'}
                  />
                  <Text style={styles.modalItemText}>{item.name}</Text>
                </TouchableOpacity>
              )}
            />
          ) : (
            <View style={styles.emptyPlaylistContainer}>
              <Ionicons name="musical-notes" size={44} color="#9CA3AF" />
              <Text style={styles.emptyPlaylistText}>
                {t('components.no_playlists_yet') ||
                  'Buka tab Koleksi untuk membuat playlist pertamamu'}
              </Text>
            </View>
          )}
          <TouchableOpacity
            style={[
              styles.modalButton,
              { backgroundColor: hasSelection ? '#8B5CF6' : '#262636' },
              (!hasSelection || adding) && { opacity: 0.55 },
            ]}
            onPress={handleAddToPlaylist}
            disabled={!hasSelection || adding}
          >
            <Text style={styles.modalButtonText}>
              {adding
                ? t('components.updating') || 'Menyimpan...'
                : t('components.update') || 'Simpan'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.modalCancel}
            onPress={() => setShowAddModal(false)}
          >
            <Text style={styles.modalCancelText}>
              {t('components.cancel') || 'Batal'}
            </Text>
          </TouchableOpacity>
          {addSuccess && (
            <Text style={styles.modalSuccessText}>
              {t('components.added_to_playlist') || 'Playlist diperbarui!'}
            </Text>
          )}
        </View>
      </BlurView>
    </Modal>
  );

  return (
    <Modal
      visible={isOpen}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaView style={styles.container}>
          <StatusBar barStyle="light-content" backgroundColor="#000000" translucent />

          {/* Ambient Blurred Artwork Backdrop */}
          <View style={styles.ambientContainer} pointerEvents="none">
            <Image
              source={{ uri: coverUri }}
              style={styles.ambientImage}
              contentFit="cover"
            />
            <BlurView intensity={95} tint="dark" style={StyleSheet.absoluteFill} />
            <LinearGradient
              colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0.88)', '#000000']}
              locations={[0, 0.48, 0.85]}
              style={StyleSheet.absoluteFill}
            />
          </View>

          {toastMessage && (
            <View
              style={[
                styles.toastContainer,
                { backgroundColor: toastType === 'error' ? '#E11D48' : '#7C3AED' },
              ]}
            >
              <Ionicons
                name={toastType === 'error' ? 'alert-circle' : 'checkmark-circle'}
                size={20}
                color="#fff"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.toastText}>{toastMessage}</Text>
            </View>
          )}

          <Animated.View style={[styles.mainContent, { opacity: fadeAnim }]}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.scrollContent,
                isLandscape && styles.scrollContentLandscape,
              ]}
            >
              {/* iOS 27 Apple-Fade Full-Bleed Hero Artwork */}
              <View
                style={[
                  styles.heroWrapper,
                  { height: heroHeight },
                  isLandscape && styles.heroWrapperLandscape,
                ]}
              >
                <Image
                  source={{ uri: coverUri }}
                  style={styles.heroImage}
                  contentFit="cover"
                />

                {/* Top Scrim for Floating Glass Controls */}
                <LinearGradient
                  colors={['rgba(0,0,0,0.58)', 'rgba(0,0,0,0.18)', 'transparent']}
                  style={styles.heroTopScrim}
                />

                {/* Bottom Dissolve into Pitch-Black #000000 */}
                <LinearGradient
                  colors={['transparent', 'rgba(0,0,0,0.68)', '#000000']}
                  locations={[0.1, 0.68, 1]}
                  style={styles.heroBottomFade}
                />

                {/* Top Drag Handle */}
                <TouchableOpacity
                  onPress={handleClose}
                  activeOpacity={0.7}
                  style={styles.dragHandleTouch}
                >
                  <View style={styles.dragHandleBar} />
                </TouchableOpacity>

                {/* Floating iOS 27 Glass Header Bar */}
                <View style={styles.floatingHeaderRow}>
                  <TouchableOpacity
                    onPress={handleClose}
                    activeOpacity={0.8}
                    style={styles.glassCircleBtn}
                  >
                    <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
                    <Ionicons name="chevron-down" size={21} color="#FFFFFF" />
                  </TouchableOpacity>

                  {/* Grouped iOS 27 Glass Action Pill */}
                  <View style={styles.glassActionPill}>
                    <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />

                    <Animated.View style={{ transform: [{ scale: likeScaleAnim }] }}>
                      <TouchableOpacity
                        onPress={handleLike}
                        activeOpacity={0.75}
                        style={styles.pillIconBtn}
                      >
                        <Ionicons
                          name={isLiked(track.id) ? 'heart' : 'heart-outline'}
                          size={18}
                          color={isLiked(track.id) ? '#FB7185' : '#FFFFFF'}
                        />
                      </TouchableOpacity>
                    </Animated.View>

                    <TouchableOpacity
                      onPress={openPlaylistModal}
                      activeOpacity={0.75}
                      style={styles.pillIconBtn}
                    >
                      <Ionicons name="add-circle-outline" size={19} color="#FFFFFF" />
                    </TouchableOpacity>

                    <DownloadButton
                      track={track}
                      style={styles.pillIconBtn}
                      iconColor="#FFFFFF"
                      accentColor="#A78BFA"
                      showNotification={showToast}
                      iconSize={18}
                      showText={false}
                    />

                    {onShare && (
                      <TouchableOpacity
                        onPress={onShare}
                        activeOpacity={0.75}
                        style={styles.pillIconBtn}
                      >
                        <Ionicons name="share-outline" size={18} color="#FFFFFF" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>

              {/* Controls & Metadata Container */}
              <View
                style={[
                  styles.bodySection,
                  isLandscape && styles.bodySectionLandscape,
                ]}
              >
                {/* Centered Track Title, Artist & Audio Source Pill */}
                <View style={styles.titleBlock}>
                  <Text style={styles.trackTitle} numberOfLines={2}>
                    {decodeHtmlEntities(track.title)}
                  </Text>
                  <TouchableOpacity onPress={handleArtistPress} activeOpacity={0.7}>
                    <Text style={styles.trackArtist} numberOfLines={1}>
                      {decodeHtmlEntities(track.artist)}
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.sourceBadge}>
                    <Ionicons
                      name={isOfflineTrack ? 'checkmark-circle' : 'radio'}
                      size={11}
                      color="#A78BFA"
                    />
                    <Text style={styles.sourceBadgeText}>{sourceLabel}</Text>
                  </View>
                </View>

                {/* NMusic Wavy Scrubber & Tabular Time Row */}
                <View style={styles.scrubberSection}>
                  <WavyScrubber
                    progressPct={progressPct}
                    isPlaying={isPlaying}
                    onSeekPct={handleSeekPct}
                  />
                  <View style={styles.timeRow}>
                    <Text style={styles.timeText}>{formatTime(position)}</Text>
                    <Text style={styles.timeText}>-{formatTime(remainingMillis)}</Text>
                  </View>
                </View>

                {/* 5-Button NMusic Luminous Transport Controls */}
                <View style={styles.transportRow}>
                  <TouchableOpacity
                    onPress={handleShufflePress}
                    activeOpacity={0.8}
                    style={[
                      styles.secondaryControlBtn,
                      musicQueue?.isShuffled && styles.secondaryControlBtnActive,
                    ]}
                  >
                    <Ionicons
                      name="shuffle"
                      size={18}
                      color={musicQueue?.isShuffled ? '#DDD6FE' : '#9CA3AF'}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handlePrevious}
                    activeOpacity={0.8}
                    style={styles.skipControlBtn}
                  >
                    <Ionicons name="play-skip-back" size={22} color="#F4F4F6" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handlePlayPause}
                    activeOpacity={0.85}
                    style={[
                      styles.luminousPlayBtn,
                      { borderRadius: isPlaying ? 22 : 33 },
                    ]}
                  >
                    <Ionicons
                      name={isPlaying ? 'pause' : 'play'}
                      size={28}
                      color="#FFFFFF"
                      style={!isPlaying ? { marginLeft: 3 } : undefined}
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleNext}
                    activeOpacity={0.8}
                    style={styles.skipControlBtn}
                  >
                    <Ionicons name="play-skip-forward" size={22} color="#F4F4F6" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleRepeatToggle}
                    activeOpacity={0.8}
                    style={[
                      styles.secondaryControlBtn,
                      repeatMode !== RepeatMode.Off && styles.secondaryControlBtnActive,
                    ]}
                  >
                    <Ionicons
                      name="repeat"
                      size={18}
                      color={repeatMode !== RepeatMode.Off ? '#DDD6FE' : '#9CA3AF'}
                    />
                    {repeatMode === RepeatMode.Track && (
                      <View style={styles.repeatBadge}>
                        <Text style={styles.repeatBadgeText}>1</Text>
                      </View>
                    )}
                    {repeatMode === RepeatMode.Queue && (
                      <View style={styles.repeatBadge}>
                        <Text style={styles.repeatBadgeText}>∞</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </View>

                {/* NMusic Segmented Pill Tabs (Antrean | Lirik) */}
                <View style={styles.segmentedPillContainer}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setActiveSubtab('queue');
                    }}
                    style={[
                      styles.segmentedTabBtn,
                      activeSubtab === 'queue' && styles.segmentedTabBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentedTabText,
                        activeSubtab === 'queue' && styles.segmentedTabTextActive,
                      ]}
                    >
                      Antrean ({queueTracks.length})
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setActiveSubtab('lyrics');
                    }}
                    style={[
                      styles.segmentedTabBtn,
                      activeSubtab === 'lyrics' && styles.segmentedTabBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentedTabText,
                        activeSubtab === 'lyrics' && styles.segmentedTabTextActive,
                      ]}
                    >
                      Lirik
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Tab Content Card */}
                {activeSubtab === 'queue' ? (
                  <View style={styles.glassCard}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardHeaderTitle}>Berikutnya</Text>
                      {onQueueToggle && (
                        <TouchableOpacity
                          onPress={() => {
                            onClose();
                            onQueueToggle();
                          }}
                        >
                          <Text style={styles.cardHeaderLink}>Kelola Antrean</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {queueTracks.slice(0, 12).map((qTrack, idx) => {
                      const isCurrent = idx === currentQueueIndex;
                      const qThumb =
                        (qTrack as any).offlineThumbUri ||
                        MusicAPI.getOptimalImage(qTrack.images);
                      return (
                        <TouchableOpacity
                          key={`${qTrack.id}-${idx}`}
                          activeOpacity={0.8}
                          onPress={() => {
                            Haptics.selectionAsync().catch(() => {});
                            if (musicQueue?.setCurrentIndex) {
                              musicQueue.setCurrentIndex(idx);
                              onPlayingChange(true);
                            }
                          }}
                          style={[
                            styles.queueRow,
                            isCurrent && styles.queueRowActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.queueIndex,
                              isCurrent && { color: '#DDD6FE', fontWeight: '800' },
                            ]}
                          >
                            {isCurrent ? '▶' : idx + 1}
                          </Text>
                          <Image
                            source={{ uri: qThumb }}
                            style={styles.queueThumb}
                            contentFit="cover"
                          />
                          <View style={styles.queueMeta}>
                            <Text
                              style={[
                                styles.queueTitle,
                                isCurrent && { color: '#DDD6FE' },
                              ]}
                              numberOfLines={1}
                            >
                              {decodeHtmlEntities(qTrack.title)}
                            </Text>
                            <Text style={styles.queueArtist} numberOfLines={1}>
                              {decodeHtmlEntities(qTrack.artist)}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.glassCard}>
                    {lyricsLoading ? (
                      <Text style={styles.emptyLyricText}>Memuat lirik...</Text>
                    ) : syncedLyrics.length > 0 ? (
                      <View style={styles.lyricsList}>
                        {syncedLyrics.map((line, idx) => {
                          const isLineActive = idx === activeLyricIndex;
                          return (
                            <TouchableOpacity
                              key={`${line.timeSec}-${idx}`}
                              activeOpacity={0.75}
                              onPress={() => onSeek(line.timeSec * 1000)}
                            >
                              <Text
                                style={[
                                  styles.lyricLine,
                                  isLineActive && styles.lyricLineActive,
                                ]}
                              >
                                {line.text}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : plainLyrics ? (
                      <Text style={styles.plainLyricText}>{plainLyrics}</Text>
                    ) : (
                      <Text style={styles.emptyLyricText}>
                        Lirik tidak tersedia untuk lagu ini.
                      </Text>
                    )}
                  </View>
                )}
              </View>
            </ScrollView>
          </Animated.View>

          {PlaylistModal}
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  ambientContainer: {
    ...StyleSheet.absoluteFillObject,
  },
  ambientImage: {
    width: '100%',
    height: '65%',
    opacity: 0.45,
  },
  mainContent: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 42,
  },
  scrollContentLandscape: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 20,
  },
  heroWrapper: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  heroWrapperLandscape: {
    width: '42%',
    borderRadius: 24,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroTopScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 110,
  },
  heroBottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 145,
  },
  dragHandleTouch: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 8,
    zIndex: 20,
  },
  dragHandleBar: {
    width: 42,
    height: 4.5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  floatingHeaderRow: {
    position: 'absolute',
    top: 26,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 15,
  },
  glassCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18, 18, 28, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  glassActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 2,
    backgroundColor: 'rgba(18, 18, 28, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  pillIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodySection: {
    paddingHorizontal: 20,
    marginTop: -24,
  },
  bodySectionLandscape: {
    flex: 1,
    marginTop: 0,
    paddingHorizontal: 0,
  },
  titleBlock: {
    alignItems: 'center',
    marginBottom: 14,
  },
  trackTitle: {
    color: '#F4F4F6',
    fontSize: 21,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  trackArtist: {
    color: '#9CA3AF',
    fontSize: 14.5,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 4,
  },
  sourceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 9,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 8,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.32)',
  },
  sourceBadgeText: {
    color: '#DDD6FE',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  scrubberSection: {
    marginBottom: 14,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  timeText: {
    color: '#9CA3AF',
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    marginBottom: 22,
  },
  secondaryControlBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    position: 'relative',
  },
  secondaryControlBtnActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.26)',
    borderColor: 'rgba(167, 139, 250, 0.42)',
  },
  skipControlBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  luminousPlayBtn: {
    width: 66,
    height: 66,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 10,
  },
  repeatBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#8B5CF6',
    borderRadius: 7,
    minWidth: 15,
    height: 15,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  repeatBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  segmentedPillContainer: {
    flexDirection: 'row',
    backgroundColor: '#111118',
    borderRadius: 999,
    padding: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    marginBottom: 14,
  },
  segmentedTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedTabBtnActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
  segmentedTabText: {
    color: '#9CA3AF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  segmentedTabTextActive: {
    color: '#DDD6FE',
  },
  glassCard: {
    backgroundColor: '#12121A',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  cardHeaderTitle: {
    color: '#F4F4F6',
    fontSize: 13.5,
    fontWeight: '700',
  },
  cardHeaderLink: {
    color: '#A78BFA',
    fontSize: 12,
    fontWeight: '600',
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 14,
    gap: 10,
  },
  queueRowActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.22)',
  },
  queueIndex: {
    width: 18,
    textAlign: 'center',
    color: '#6B7280',
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  queueThumb: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#1F1F2E',
  },
  queueMeta: {
    flex: 1,
    minWidth: 0,
  },
  queueTitle: {
    color: '#F4F4F6',
    fontSize: 13.5,
    fontWeight: '600',
  },
  queueArtist: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 1,
  },
  lyricsList: {
    gap: 12,
    paddingVertical: 4,
  },
  lyricLine: {
    color: 'rgba(244, 244, 246, 0.42)',
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },
  lyricLineActive: {
    color: '#DDD6FE',
    fontSize: 17,
    fontWeight: '800',
  },
  plainLyricText: {
    color: '#E5E7EB',
    fontSize: 14,
    lineHeight: 22,
  },
  emptyLyricText: {
    color: '#9CA3AF',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBox: {
    borderRadius: 26,
    padding: 22,
    width: '84%',
    alignItems: 'center',
    backgroundColor: '#14141E',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modalTitle: {
    color: '#F4F4F6',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 16,
  },
  modalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    width: '100%',
    marginBottom: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  modalItemText: {
    color: '#F4F4F6',
    marginLeft: 12,
    fontSize: 14,
    fontWeight: '600',
  },
  modalButton: {
    marginTop: 14,
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 999,
    alignItems: 'center',
  },
  modalButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  modalCancel: {
    marginTop: 12,
  },
  modalCancelText: {
    color: '#9CA3AF',
    fontSize: 14,
    fontWeight: '600',
  },
  modalSuccessText: {
    color: '#A78BFA',
    marginTop: 10,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyPlaylistContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  emptyPlaylistText: {
    color: '#9CA3AF',
    fontSize: 13.5,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 20,
  },
  toastContainer: {
    position: 'absolute',
    top: 56,
    left: 20,
    right: 20,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    zIndex: 1000,
  },
  toastText: {
    color: '#fff',
    fontSize: 13.5,
    fontWeight: '600',
    flex: 1,
  },
});
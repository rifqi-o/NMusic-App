import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { MusicPlayerContext } from './_layout';
import { MusicAPI } from '@/lib/music-api';
import { Track } from '@/types/music';
import { useLikedSongs } from '@/hooks/useLikedSongs';

interface MoodChip {
  id: string;
  label: string;
  queryPool: string[];
}

const HOME_CHIP: MoodChip = {
  id: 'beranda',
  label: 'Beranda',
  queryPool: [
    'Lagu Pop Indonesia Hits',
    'Top Hits Indonesia Viral',
    'Lagu Indonesia Terpopuler',
    'Indonesian Indie Pop Hits',
    'Musik Santai Indonesia',
  ],
};

const MOOD_POOL: MoodChip[] = [
  {
    id: 'jawa-koplo',
    label: 'Jawa / Koplo',
    queryPool: [
      'Lagu Jawa Populer',
      'Dangdut Koplo Terbaru',
      'Denny Caknan Guyon Waton',
      'Ambyar Jawa Hits',
      'Jawa Akustik Santai',
    ],
  },
  {
    id: 'santai',
    label: 'Santai',
    queryPool: [
      'Lagu Akustik Santai Indonesia',
      'Indie Chill Indonesia',
      'Lagu Senja Kopi Santai',
      'Acoustic Chill Covers',
      'Lofi Chill Beats',
    ],
  },
  {
    id: 'fokus',
    label: 'Fokus',
    queryPool: [
      'Instrumental Piano Fokus',
      'Lo-Fi Study Beats',
      'Ambient Chill Instrumental',
      'Deep Focus Music',
      'Acoustic Guitar Instrumental',
    ],
  },
  {
    id: 'energik',
    label: 'Energik',
    queryPool: [
      'Lagu Upbeat Indonesia',
      'Workout Pop Hits',
      'EDM Remix Viral',
      'Pop Rock Indonesia Enerjik',
      'Party Hits Viral',
    ],
  },
  {
    id: 'nostalgia',
    label: 'Nostalgia 2000an',
    queryPool: [
      'Band Indonesia 2000an Hits',
      'Lagu Lawas Indonesia 2000an',
      'Peterpan Sheila On 7 Dewa 19',
      'Pop Melayu 2000an',
      'Nostalgia Pop Indonesia',
    ],
  },
  {
    id: 'malam',
    label: 'Larut Malam',
    queryPool: [
      'Lagu Galau Malam Hari',
      'Midnight R&B Chill',
      'Slow Pop Indonesia',
      'Late Night Acoustic',
      'Sad Indie Indonesia',
    ],
  },
];

const COLORS = {
  bg: '#000000',
  surfaceLow: '#0D0D12',
  surfaceHigh: '#15151E',
  surfaceHighest: '#1F1F2D',
  primary: '#A78BFA',
  primaryStrong: '#8B5CF6',
  secondaryContainer: 'rgba(139, 92, 246, 0.24)',
  secondaryBorder: 'rgba(167, 139, 250, 0.45)',
  secondaryText: '#DDD6FE',
  glassBorder: 'rgba(255, 255, 255, 0.08)',
  textPrimary: '#F4F4F6',
  textSecondary: '#9CA3AF',
  rose: '#FB7185',
};

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickRandomQuery(pool: string[], exclude?: string): string {
  const candidates = exclude && pool.length > 1 ? pool.filter((q) => q !== exclude) : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function getTrackArtwork(track: Track): string {
  return track.images?.large || track.images?.thumbnail || track.images?.small || track.albumCover || '';
}

function NMusicLogo() {
  return (
    <LinearGradient
      colors={['#8B5CF6', '#5B21B6']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.logoBadge}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Defs>
          <SvgGradient id="waveGrad" x1="0" y1="0" x2="24" y2="24">
            <Stop offset="0%" stopColor="#FFFFFF" />
            <Stop offset="100%" stopColor="#DDD6FE" />
          </SvgGradient>
        </Defs>
        <Rect x="3" y="9" width="2.6" height="6" rx="1.3" fill="url(#waveGrad)" />
        <Rect x="7.8" y="5" width="2.6" height="14" rx="1.3" fill="url(#waveGrad)" />
        <Rect x="12.6" y="3" width="2.6" height="18" rx="1.3" fill="url(#waveGrad)" />
        <Rect x="17.4" y="7" width="2.6" height="10" rx="1.3" fill="url(#waveGrad)" />
      </Svg>
    </LinearGradient>
  );
}

function EqualizerBars({ isPlaying }: { isPlaying: boolean }) {
  const bar1 = useSharedValue(0.4);
  const bar2 = useSharedValue(0.9);
  const bar3 = useSharedValue(0.5);

  useEffect(() => {
    if (isPlaying) {
      bar1.value = withRepeat(
        withSequence(withTiming(1, { duration: 320 }), withTiming(0.3, { duration: 320 })),
        -1,
        true
      );
      bar2.value = withRepeat(
        withSequence(withTiming(0.35, { duration: 280 }), withTiming(1, { duration: 280 })),
        -1,
        true
      );
      bar3.value = withRepeat(
        withSequence(withTiming(0.95, { duration: 360 }), withTiming(0.25, { duration: 360 })),
        -1,
        true
      );
    } else {
      bar1.value = withTiming(0.45, { duration: 200 });
      bar2.value = withTiming(0.65, { duration: 200 });
      bar3.value = withTiming(0.4, { duration: 200 });
    }
  }, [isPlaying, bar1, bar2, bar3]);

  const s1 = useAnimatedStyle(() => ({ height: 14 * bar1.value }));
  const s2 = useAnimatedStyle(() => ({ height: 14 * bar2.value }));
  const s3 = useAnimatedStyle(() => ({ height: 14 * bar3.value }));

  return (
    <View style={styles.eqContainer}>
      <Animated.View style={[styles.eqBar, s1]} />
      <Animated.View style={[styles.eqBar, s2]} />
      <Animated.View style={[styles.eqBar, s3]} />
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { handleTrackSelect, isPlaying, currentTrack } = useContext(MusicPlayerContext);
  const { isLiked, toggleLike, getLikedSongsAsTrack } = useLikedSongs();
  const likedTracks = getLikedSongsAsTrack();

  const [moodChips, setMoodChips] = useState<MoodChip[]>(() => [HOME_CHIP, ...shuffleArray(MOOD_POOL)]);
  const [activeChipId, setActiveChipId] = useState<string>('beranda');
  const [mixTracks, setMixTracks] = useState<Track[]>([]);
  const [recentTracks, setRecentTracks] = useState<Track[]>([]);
  const [isLoadingMix, setIsLoadingMix] = useState<boolean>(true);
  const [activeArtistLabel, setActiveArtistLabel] = useState<string>('Untukmu');

  const lastQueryRef = useRef<string>('');
  const scrollY = useSharedValue(0);
  const spinDeg = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const headerBlurStyle = useAnimatedStyle(() => ({
    opacity: withTiming(scrollY.value > 20 ? 1 : 0, { duration: 220 }),
  }));

  const rerollIconStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spinDeg.value}deg` }],
  }));

  const loadRecentlyPlayed = useCallback(async () => {
    try {
      const recent = await MusicAPI.getRecentlyPlayed();
      setRecentTracks(recent);
    } catch {
      setRecentTracks([]);
    }
  }, []);

  const fetchMixForChip = useCallback(
    async (chip: MoodChip, animateSpin = false) => {
      if (animateSpin) {
        spinDeg.value = 0;
        spinDeg.value = withTiming(360, { duration: 550, easing: Easing.out(Easing.cubic) });
      }
      setIsLoadingMix(true);

      let selectedQuery = pickRandomQuery(chip.queryPool, lastQueryRef.current);
      if (chip.id === 'beranda' && likedTracks.length > 0 && Math.random() > 0.45) {
        const randomLiked = likedTracks[Math.floor(Math.random() * likedTracks.length)];
        if (randomLiked?.artist) {
          selectedQuery = `${randomLiked.artist} lagu populer`;
        }
      }
      lastQueryRef.current = selectedQuery;

      try {
        const res = await MusicAPI.searchTracks(selectedQuery);
        const rawTracks = res?.tracks || [];
        const uniqueMap = new Map<string, Track>();
        for (const t of rawTracks) {
          const key = `${t.id}`;
          if (!uniqueMap.has(key)) uniqueMap.set(key, t);
        }
        const shuffled = shuffleArray(Array.from(uniqueMap.values())).slice(0, 18);
        setMixTracks(shuffled);

        if (chip.id === 'beranda' && shuffled[0]?.artist) {
          setActiveArtistLabel(shuffled[0].artist.split(',')[0].trim());
        } else {
          setActiveArtistLabel(chip.label);
        }
      } catch (err) {
        console.error('Failed to load NMusic mix:', err);
      } finally {
        setIsLoadingMix(false);
      }
    },
    [likedTracks, spinDeg]
  );

  useEffect(() => {
    void loadRecentlyPlayed();
    void fetchMixForChip(HOME_CHIP, false);
  }, []);

  const handleSelectChip = (chip: MoodChip) => {
    setActiveChipId(chip.id);
    void fetchMixForChip(chip, true);
  };

  const handleShuffleMoodChips = () => {
    setMoodChips([HOME_CHIP, ...shuffleArray(MOOD_POOL)]);
  };

  const handleRerollMix = () => {
    const activeChip = moodChips.find((c) => c.id === activeChipId) || HOME_CHIP;
    void fetchMixForChip(activeChip, true);
  };

  const handlePlayFromList = useCallback(
    (track: Track, list: Track[], index: number) => {
      handleTrackSelect(track, list, index);
      setRecentTracks((prev) => {
        const filtered = prev.filter((item) => String(item.id) !== String(track.id));
        return [track, ...filtered].slice(0, 20);
      });
    },
    [handleTrackSelect]
  );

  const carouselTracks = useMemo(() => {
    if (recentTracks.length > 0) return recentTracks;
    return likedTracks.slice(0, 12);
  }, [recentTracks, likedTracks]);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />

      {/* Floating Liquid Glass Top Header */}
      <View style={[styles.headerWrapper, { paddingTop: insets.top + 8 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, headerBlurStyle]} pointerEvents="none">
          <BlurView intensity={55} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={styles.headerGlassTint} />
        </Animated.View>

        <View style={styles.topRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => handleSelectChip(HOME_CHIP)}
            style={styles.brandGroup}
          >
            <NMusicLogo />
            <Text style={styles.brandTitle}>NMusic</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => router.push('/search')}
            style={styles.searchPill}
          >
            <Ionicons name="search" size={15} color={COLORS.textSecondary} />
            <Text style={styles.searchPillText} numberOfLines={1}>
              Cari lagu, artis...
            </Text>
          </TouchableOpacity>
        </View>

        {/* Mood / Genre Chips Row */}
        <View style={styles.chipsBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScrollContent}
          >
            {moodChips.map((chip) => {
              const selected = chip.id === activeChipId;
              return (
                <TouchableOpacity
                  key={chip.id}
                  activeOpacity={0.8}
                  onPress={() => handleSelectChip(chip)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {chip.label}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={handleShuffleMoodChips}
              accessibilityLabel="Acak urutan kategori suasana"
              style={styles.shuffleChipsBtn}
            >
              <Ionicons name="shuffle" size={15} color={COLORS.primary} />
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>

      {/* Main Scroll Feed */}
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + 104, paddingBottom: currentTrack ? 165 : 105 },
        ]}
      >
        {/* Dengarkan Lagi Carousel */}
        {carouselTracks.length > 0 && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHeading}>Dengarkan Lagi</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.carouselContent}
            >
              {carouselTracks.map((track, idx) => {
                const isActive = currentTrack && String(currentTrack.id) === String(track.id);
                return (
                  <TouchableOpacity
                    key={`recent-${track.id}-${idx}`}
                    activeOpacity={0.82}
                    onPress={() => handlePlayFromList(track, carouselTracks, idx)}
                    style={[styles.recentCard, isActive && styles.recentCardActive]}
                  >
                    <Image
                      source={{ uri: getTrackArtwork(track) }}
                      style={styles.recentArt}
                      contentFit="cover"
                      transition={200}
                    />
                    <Text
                      style={[styles.recentTitle, isActive && { color: COLORS.secondaryText }]}
                      numberOfLines={1}
                    >
                      {track.title}
                    </Text>
                    <Text style={styles.recentArtist} numberOfLines={1}>
                      {track.artist}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Mix Untukmu Section Header + Acak Ulang */}
        <View style={styles.mixHeaderRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.mixTitle} numberOfLines={1}>
              {activeChipId === 'beranda' ? `Mix Untukmu · ${activeArtistLabel}` : `Mix · ${activeArtistLabel}`}
            </Text>
            <Text style={styles.mixSubtitle}>{mixTracks.length} Lagu</Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleRerollMix}
            style={styles.rerollButton}
          >
            <Animated.View style={rerollIconStyle}>
              <Ionicons name="refresh" size={14} color={COLORS.secondaryText} />
            </Animated.View>
            <Text style={styles.rerollText}>Acak Ulang</Text>
          </TouchableOpacity>
        </View>

        {/* Loading Skeleton or Tracklist */}
        {isLoadingMix && mixTracks.length === 0 ? (
          <View style={styles.skeletonList}>
            {Array.from({ length: 6 }).map((_, idx) => (
              <View key={idx} style={styles.skeletonRow}>
                <View style={styles.skeletonThumb} />
                <View style={{ flex: 1, gap: 8 }}>
                  <View style={styles.skeletonLineLong} />
                  <View style={styles.skeletonLineShort} />
                </View>
              </View>
            ))}
          </View>
        ) : mixTracks.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="musical-notes-outline" size={28} color={COLORS.textSecondary} />
            <Text style={styles.emptyTitle}>Belum ada lagu dimuat</Text>
            <Text style={styles.emptySub}>Ketuk Acak Ulang untuk memuat rekomendasi baru.</Text>
          </View>
        ) : (
          <View style={styles.trackList}>
            {mixTracks.map((track, idx) => {
              const isMatch = currentTrack && String(currentTrack.id) === String(track.id);
              const liked = isLiked(track.id);

              return (
                <Animated.View
                  key={`mix-${track.id}-${idx}`}
                  entering={FadeInDown.delay(Math.min(idx * 25, 250)).duration(240)}
                >
                  <Pressable
                    onPress={() => handlePlayFromList(track, mixTracks, idx)}
                    style={({ pressed }) => [
                      styles.trackRow,
                      isMatch && styles.trackRowActive,
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <View style={styles.trackIndexBox}>
                      {isMatch ? (
                        <EqualizerBars isPlaying={isPlaying} />
                      ) : (
                        <Text style={styles.trackIndexText}>{idx + 1}</Text>
                      )}
                    </View>

                    <Image
                      source={{ uri: getTrackArtwork(track) }}
                      style={styles.trackThumb}
                      contentFit="cover"
                      transition={180}
                    />

                    <View style={styles.trackInfo}>
                      <Text
                        style={[styles.trackTitle, isMatch && { color: COLORS.secondaryText }]}
                        numberOfLines={1}
                      >
                        {track.title}
                      </Text>
                      <Text
                        style={[
                          styles.trackArtist,
                          isMatch && { color: 'rgba(221, 214, 254, 0.78)' },
                        ]}
                        numberOfLines={1}
                      >
                        {track.artist}
                      </Text>
                    </View>

                    {track.duration > 0 && (
                      <Text style={styles.trackDuration}>{formatDuration(track.duration)}</Text>
                    )}

                    <TouchableOpacity
                      onPress={() => toggleLike(track)}
                      hitSlop={10}
                      style={styles.heartBtn}
                    >
                      <Ionicons
                        name={liked ? 'heart' : 'heart-outline'}
                        size={18}
                        color={liked ? COLORS.rose : COLORS.textSecondary}
                      />
                    </TouchableOpacity>
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        )}

        {isLoadingMix && mixTracks.length > 0 && (
          <View style={styles.refreshingOverlay}>
            <ActivityIndicator size="small" color={COLORS.primary} />
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  headerWrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    paddingBottom: 8,
  },
  headerGlassTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(8, 8, 12, 0.68)',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.glassBorder,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 12,
  },
  brandGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  logoBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTitle: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  searchPill: {
    flex: 1,
    maxWidth: 210,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  searchPillText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    flex: 1,
  },
  chipsBar: {
    marginTop: 10,
  },
  chipsScrollContent: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipSelected: {
    backgroundColor: COLORS.secondaryContainer,
    borderColor: COLORS.secondaryBorder,
  },
  chipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: COLORS.secondaryText,
    fontWeight: '700',
  },
  shuffleChipsBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  sectionBlock: {
    marginBottom: 22,
  },
  sectionHeading: {
    color: COLORS.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 10,
  },
  carouselContent: {
    gap: 12,
    paddingRight: 8,
  },
  recentCard: {
    width: 124,
    padding: 6,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceLow,
  },
  recentCardActive: {
    backgroundColor: COLORS.secondaryContainer,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  recentArt: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceHighest,
    marginBottom: 8,
  },
  recentTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  recentArtist: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
  },
  mixHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  mixTitle: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  mixSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  rerollButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.secondaryContainer,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  rerollText: {
    color: COLORS.secondaryText,
    fontSize: 12,
    fontWeight: '700',
  },
  trackList: {
    gap: 6,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceLow,
  },
  trackRowActive: {
    backgroundColor: COLORS.secondaryContainer,
    borderWidth: 1,
    borderColor: COLORS.secondaryBorder,
  },
  trackIndexBox: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackIndexText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  eqContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 14,
  },
  eqBar: {
    width: 2.5,
    borderRadius: 2,
    backgroundColor: COLORS.primary,
  },
  trackThumb: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: COLORS.surfaceHighest,
  },
  trackInfo: {
    flex: 1,
    minWidth: 0,
  },
  trackTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  trackArtist: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  trackDuration: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  heartBtn: {
    padding: 6,
  },
  skeletonList: {
    gap: 8,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceLow,
  },
  skeletonThumb: {
    width: 44,
    height: 44,
    borderRadius: 11,
    backgroundColor: COLORS.surfaceHighest,
  },
  skeletonLineLong: {
    width: '68%',
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.surfaceHighest,
  },
  skeletonLineShort: {
    width: '40%',
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.surfaceHigh,
  },
  emptyCard: {
    paddingVertical: 32,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: COLORS.surfaceLow,
    alignItems: 'center',
  },
  emptyTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 10,
  },
  emptySub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  refreshingOverlay: {
    marginTop: 12,
    alignItems: 'center',
  },
});
import React, { useMemo, useState, createContext, useRef, useEffect } from 'react';
import { Tabs, usePathname } from 'expo-router';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Player } from '@/components/Player';
import { QueueDisplay } from '@/components/QueueDisplay';
import { useMusicQueue } from '@/hooks/useMusicQueue';
import { Track } from '@/types/music';
import {
  View,
  Modal,
  Text,
  TouchableOpacity,
  StyleSheet,
  Linking,
  ScrollView,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { MusicAPI } from '@/lib/music-api';
import { useTranslation } from 'react-i18next';
import { useConnectivity } from '@/hooks/useConnectivity';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useApiStatus } from '@/hooks/useApiStatus';
import { useToast } from '@/hooks/useToast';

interface PlatformUpdateConfig {
  latest_version: string;
  min_supported_version: string;
  force_update: boolean;
  changelog: Record<string, string[]>;
  release_url: string;
}

interface UpdateConfig {
  android: PlatformUpdateConfig;
  ios: PlatformUpdateConfig;
}

const UPDATE_CONFIG_URL =
  'https://raw.githubusercontent.com/BlackHatDevX/openspot-config/refs/heads/main/update-mobile.json';

interface MusicPlayerContextType {
  musicQueue: ReturnType<typeof useMusicQueue>;
  isPlaying: boolean;
  currentTrack: Track | null;
  handleTrackSelect: (track: Track, trackList?: Track[], startIndex?: number) => void;
  handleQueueTrackSelect: (track: Track, index: number) => void;
  handlePlayingStateChange: (playing: boolean) => void;
  toggleQueue: () => void;
  setPendingAutoPlay: () => void;
}

export const MusicPlayerContext = createContext<MusicPlayerContextType>({
  musicQueue: {} as ReturnType<typeof useMusicQueue>,
  isPlaying: false,
  currentTrack: null,
  handleTrackSelect: () => {},
  handleQueueTrackSelect: () => {},
  handlePlayingStateChange: () => {},
  toggleQueue: () => {},
  setPendingAutoPlay: () => {},
});

function NavTabIcon({ routeName, color }: { routeName: string; color: string }) {
  switch (routeName) {
    case 'index':
      return (
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M3 10.5L12 3l9 7.5" />
          <Path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />
        </Svg>
      );
    case 'search':
      return (
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="11" cy="11" r="7" />
          <Line x1="20" y1="20" x2="16.2" y2="16.2" />
        </Svg>
      );
    case 'library':
      return (
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M4 19.5V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v15" />
          <Path d="M10 19.5V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v15" />
          <Path d="M16 5.5l4 13.5" />
        </Svg>
      );
    case 'downloads':
      return (
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M12 3v12" />
          <Path d="M7.5 10.5L12 15l4.5-4.5" />
          <Path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </Svg>
      );
    default:
      return (
        <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
          <Circle cx="12" cy="12" r="3" />
          <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </Svg>
      );
  }
}

const TAB_LABELS: Record<string, string> = {
  index: 'Beranda',
  search: 'Cari',
  library: 'Koleksi',
  downloads: 'Unduhan',
  settings: 'Atur',
};

function NMusicFloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const visibleRoutes = state.routes.filter((route) => {
    if (route.name.includes('media')) return false;
    const opts = descriptors[route.key]?.options as { href?: string | null } | undefined;
    return opts?.href !== null;
  });

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.dockOuterWrapper,
        { bottom: Math.max(insets.bottom, 10) },
      ]}
    >
      <View style={styles.dockPill}>
        <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={styles.dockGlassOverlay} />

        <View style={styles.dockRow}>
          {visibleRoutes.map((route) => {
            const routeIndex = state.routes.findIndex((r) => r.key === route.key);
            const isFocused = state.index === routeIndex;
            const color = isFocused ? '#DDD6FE' : '#9CA3AF';
            const label = TAB_LABELS[route.name] || route.name;

            const onPress = () => {
              Haptics.selectionAsync().catch(() => {});
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params);
              }
            };

            return (
              <TouchableOpacity
                key={route.key}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={isFocused ? { selected: true } : {}}
                onPress={onPress}
                style={[styles.dockItem, isFocused && styles.dockItemActive]}
              >
                <NavTabIcon routeName={route.name} color={color} />
                <Text style={[styles.dockLabel, { color }]} numberOfLines={1}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabLayout() {
  const musicQueue = useMusicQueue();
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const pendingPlayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { isOffline } = useConnectivity();
  const pathname = usePathname();
  const { isProviderDisabled } = useApiStatus();
  const { toastMessage, toastType, showToast } = useToast();

  const [updateConfig, setUpdateConfig] = useState<UpdateConfig | null>(null);
  const [showForceUpdate, setShowForceUpdate] = useState(false);
  const currentVersion = Constants.expoConfig?.version ?? '3.1.5';

  const compareVersions = (v1: string, v2: string): number => {
    const parts1 = v1.split('.').map(Number);
    const parts2 = v2.split('.').map(Number);
    for (let i = 0; i < Math.max(parts1.length, parts2.length); i++) {
      const a = parts1[i] || 0;
      const b = parts2[i] || 0;
      if (a > b) return 1;
      if (a < b) return -1;
    }
    return 0;
  };

  const platformUpdateConfig = updateConfig
    ? Platform.OS === 'ios'
      ? updateConfig.ios
      : updateConfig.android
    : null;

  useEffect(() => {
    const checkUpdateOnStart = async () => {
      try {
        const res = await fetch(UPDATE_CONFIG_URL);
        const data: UpdateConfig = await res.json();
        setUpdateConfig(data);

        const platformConfig = Platform.OS === 'ios' ? data.ios : data.android;
        const isSupported =
          compareVersions(currentVersion, platformConfig.min_supported_version) >= 0;
        const hasUpdate = compareVersions(platformConfig.latest_version, currentVersion) > 0;

        if (!isSupported || (platformConfig.force_update && hasUpdate)) {
          setShowForceUpdate(true);
        }
      } catch (error) {
        console.error('Auto update check failed:', error);
      }
    };
    void checkUpdateOnStart();
  }, [currentVersion]);

  const pendingAutoPlayRef = useRef(false);

  const setPendingAutoPlay = () => {
    pendingAutoPlayRef.current = true;
  };

  const currentTrack = useMemo(
    () => musicQueue.tracks[musicQueue.currentIndex] ?? null,
    [musicQueue.tracks, musicQueue.currentIndex]
  );

  const handleTrackSelect = (track: Track, trackList?: Track[], startIndex?: number) => {
    const trackProvider = track.provider || 'saavn';
    if (isProviderDisabled(trackProvider as 'saavn' | 'ytmusic')) {
      showToast('Currently API is down. Please use Saavn.', 'error');
      return;
    }

    if (pendingPlayTimeoutRef.current) {
      clearTimeout(pendingPlayTimeoutRef.current);
      pendingPlayTimeoutRef.current = null;
    }

    const isSameTrack = currentTrack?.id === track.id;
    const isSameQueue = trackList
      ? trackList.length === musicQueue.tracks.length &&
        trackList[startIndex ?? 0]?.id === track.id &&
        musicQueue.currentIndex === (startIndex ?? 0)
      : true;

    if (isSameTrack && isSameQueue) {
      pendingAutoPlayRef.current = !isPlaying;
      setIsPlaying((prev) => !prev);
      return;
    }

    setIsPlaying(false);
    pendingAutoPlayRef.current = true;

    if (trackList && startIndex !== undefined) {
      musicQueue.setQueueTracks(trackList, startIndex);
    } else {
      musicQueue.setQueueTracks([track], 0);
    }

    void MusicAPI.addToRecentlyPlayed(track);
    setIsPlaying(true);
  };

  const handleQueueTrackSelect = (track: Track, index: number) => {
    const trackProvider = track.provider || 'saavn';
    if (isProviderDisabled(trackProvider as 'saavn' | 'ytmusic')) {
      showToast('Currently API is down. Please use Saavn.', 'error');
      return;
    }

    const isSameTrack = currentTrack?.id === track.id;
    if (isSameTrack) {
      setIsPlaying((prev) => !prev);
      return;
    }
    setIsPlaying(false);
    pendingAutoPlayRef.current = true;
    musicQueue.setCurrentIndex(index);
    setIsPlaying(true);
  };

  const handlePlayingStateChange = (playing: boolean) => {
    setIsPlaying(playing);
  };

  const toggleQueue = () => {
    setIsQueueOpen((prev) => !prev);
  };

  const closeQueue = () => {
    setIsQueueOpen(false);
  };

  const dockBottom = Math.max(insets.bottom, 10);

  return (
    <MusicPlayerContext.Provider
      value={{
        musicQueue,
        isPlaying,
        currentTrack,
        handleTrackSelect,
        handleQueueTrackSelect,
        handlePlayingStateChange,
        toggleQueue,
        setPendingAutoPlay,
      }}
    >
      <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: '#000000' }}>
        <View style={{ flex: 1, position: 'relative', backgroundColor: '#000000' }}>
          {isOffline && !pathname?.includes('/downloads') && <OfflineBanner />}
          <Tabs
            tabBar={(props) => <NMusicFloatingTabBar {...props} />}
            screenOptions={{
              headerShown: false,
              sceneStyle: { backgroundColor: '#000000' },
            }}
          >
            <Tabs.Screen name="index" options={{ title: t('tabs.home') }} />
            <Tabs.Screen name="search" options={{ title: t('tabs.search') }} />
            <Tabs.Screen name="library" options={{ title: t('tabs.library') }} />
            <Tabs.Screen name="downloads" options={{ title: t('tabs.downloads') }} />
            <Tabs.Screen name="settings" options={{ title: t('settings.settings') }} />
            <Tabs.Screen name="media/[type]/[id]" options={{ href: null }} />
          </Tabs>

          {isQueueOpen && (
            <QueueDisplay
              isOpen={isQueueOpen}
              onClose={closeQueue}
              musicQueue={musicQueue}
              onTrackSelect={handleQueueTrackSelect}
              currentTrack={currentTrack}
            />
          )}

          {currentTrack && (
            <View
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                left: 12,
                right: 12,
                bottom: dockBottom + 66,
                zIndex: 100,
              }}
            >
              <Player
                track={currentTrack}
                isPlaying={isPlaying}
                onPlayingChange={handlePlayingStateChange}
                musicQueue={musicQueue}
                onQueueToggle={toggleQueue}
                pendingAutoPlayRef={pendingAutoPlayRef}
                showToast={showToast}
              />
            </View>
          )}
        </View>

        {/* Force Update Modal */}
        <Modal visible={showForceUpdate} transparent animationType="fade">
          <View style={styles.forceUpdateOverlay}>
            <View style={styles.forceUpdateCard}>
              <Ionicons
                name="warning"
                size={48}
                color="#FB7185"
                style={{ alignSelf: 'center', marginBottom: 12 }}
              />
              <Text style={styles.forceUpdateTitle}>
                {platformUpdateConfig &&
                compareVersions(currentVersion, platformUpdateConfig.min_supported_version) < 0
                  ? 'Update Required'
                  : 'Update Available'}
              </Text>
              <Text style={styles.forceUpdateText}>
                {platformUpdateConfig &&
                compareVersions(currentVersion, platformUpdateConfig.min_supported_version) < 0
                  ? `Your version (v${currentVersion}) is no longer supported. Minimum required: v${platformUpdateConfig.min_supported_version}`
                  : `A new version (v${platformUpdateConfig?.latest_version}) is available. Please update to continue.`}
              </Text>
              {platformUpdateConfig?.changelog &&
                platformUpdateConfig.changelog[platformUpdateConfig.latest_version] && (
                  <ScrollView style={styles.changelogBox}>
                    <Text style={styles.changelogTitle}>What&apos;s New:</Text>
                    {platformUpdateConfig.changelog[platformUpdateConfig.latest_version].map(
                      (item, idx) => (
                        <Text key={idx} style={styles.changelogItem}>
                          - {item}
                        </Text>
                      )
                    )}
                  </ScrollView>
                )}
              <TouchableOpacity
                style={styles.updateButton}
                onPress={() =>
                  Linking.openURL(
                    platformUpdateConfig?.release_url ||
                      'https://github.com/BlackHatDevX/openspot-music-app/releases'
                  )
                }
              >
                <Text style={styles.updateButtonText}>Update Now</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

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
              style={styles.toastIcon}
            />
            <Text style={styles.toastText}>{toastMessage}</Text>
          </View>
        )}
      </SafeAreaView>
    </MusicPlayerContext.Provider>
  );
}

const styles = StyleSheet.create({
  dockOuterWrapper: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 90,
  },
  dockPill: {
    height: 58,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 10,
  },
  dockGlassOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(16, 16, 24, 0.76)',
  },
  dockRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    gap: 2,
  },
  dockItem: {
    flex: 1,
    height: 46,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dockItemActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.35)',
  },
  dockLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  forceUpdateOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  forceUpdateCard: {
    width: '90%',
    maxHeight: '70%',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: '#12121A',
    padding: 24,
    alignItems: 'center',
  },
  forceUpdateTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#F4F4F6',
    marginBottom: 8,
    textAlign: 'center',
  },
  forceUpdateText: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 20,
  },
  changelogBox: {
    width: '100%',
    maxHeight: 150,
    borderRadius: 14,
    backgroundColor: '#1A1A24',
    padding: 12,
    marginBottom: 16,
  },
  changelogTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F4F4F6',
    marginBottom: 8,
  },
  changelogItem: {
    fontSize: 13,
    color: '#9CA3AF',
    marginBottom: 4,
    lineHeight: 18,
  },
  updateButton: {
    width: '100%',
    borderRadius: 14,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  updateButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  toastContainer: {
    position: 'absolute',
    top: 65,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    zIndex: 120,
  },
  toastIcon: {
    marginRight: 10,
  },
  toastText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
});
import React, { useState, useCallback, useContext, useRef, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  TextInput,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PlaylistStorage } from '@/lib/playlist-storage';
import { Track } from '@/types/music';
import { useLikedSongs } from '@/hooks/useLikedSongs';
import { MusicAPI } from '@/lib/music-api';
import { MusicPlayerContext } from './_layout';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColorScheme } from '@/hooks/useColorScheme';
import { useTranslation } from 'react-i18next';
import { useConnectivity } from '@/hooks/useConnectivity';

type SortKey = 'dateAdded' | 'title' | 'artist';

interface OfflineTrackMeta {
  trackData: Track;
  fileUri?: string;
  thumbUri?: string;
}

interface TrackRowProps {
  item: Track;
  thumbUri: string | null;
  isLikedTrack: boolean;
  isSelected: boolean;
  selectionMode: boolean;
  isActiveTrack: boolean;
  isCurrentlyPlaying: boolean;
  accentColor: string;
  textPrimary: string;
  textSecondary: string;
  surface: string;
  border: string;
  onPlay: () => void;
  onLike: () => void;
  onDelete: () => void;
  onLongPress: () => void;
  onSelect: () => void;
}

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

const DownloadTrackRow = React.memo(
  ({
    item,
    thumbUri,
    isLikedTrack,
    isSelected,
    selectionMode,
    isActiveTrack,
    isCurrentlyPlaying,
    accentColor,
    textPrimary,
    textSecondary,
    surface,
    border,
    onPlay,
    onLike,
    onDelete,
    onLongPress,
    onSelect,
  }: TrackRowProps) => (
    <TouchableOpacity
      onPress={selectionMode ? onSelect : onPlay}
      onLongPress={onLongPress}
      activeOpacity={0.75}
      style={[
        styles.trackRow,
        {
          backgroundColor: surface,
          borderColor: isSelected ? accentColor : isActiveTrack ? accentColor : border,
        },
        (isSelected || isActiveTrack) && { borderWidth: 1.5 },
      ]}
    >
      <View style={styles.albumArtWrapper}>
        <Image
          source={{ uri: thumbUri || item.images?.large || item.albumCover }}
          style={styles.albumArt}
          contentFit="cover"
        />
        {isSelected && (
          <View style={[styles.artOverlay, { backgroundColor: accentColor + 'cc' }]}>
            <Ionicons name="checkmark" size={22} color="#fff" />
          </View>
        )}
        {isActiveTrack && !isSelected && (
          <View style={[styles.artOverlay, { backgroundColor: 'rgba(0,0,0,0.68)' }]}>
            <Ionicons
              name={isCurrentlyPlaying ? 'musical-notes' : 'pause'}
              size={18}
              color={accentColor}
            />
          </View>
        )}
      </View>

      <View style={styles.info}>
        <Text
          style={[styles.title, { color: isActiveTrack ? accentColor : textPrimary }]}
          numberOfLines={1}
        >
          {item.title}
        </Text>
        <Text style={[styles.artist, { color: textSecondary }]} numberOfLines={1}>
          {item.artist}
        </Text>
      </View>

      {!selectionMode && (
        <>
          <TouchableOpacity onPress={onLike} style={styles.iconButton} hitSlop={HIT_SLOP}>
            <Ionicons
              name={isLikedTrack ? 'heart' : 'heart-outline'}
              size={20}
              color={isLikedTrack ? '#FB7185' : textPrimary}
            />
          </TouchableOpacity>
          <TouchableOpacity onPress={onDelete} style={styles.iconButton} hitSlop={HIT_SLOP}>
            <Ionicons name="trash" size={20} color="#FB7185" />
          </TouchableOpacity>
          <TouchableOpacity onPress={onPlay} style={styles.iconButton} hitSlop={HIT_SLOP}>
            <Ionicons
              name={isCurrentlyPlaying ? 'pause-circle' : 'play-circle'}
              size={26}
              color={accentColor}
            />
          </TouchableOpacity>
        </>
      )}
    </TouchableOpacity>
  )
);
DownloadTrackRow.displayName = 'DownloadTrackRow';

export default function DownloadsScreen() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const isDark = colorScheme !== 'light';
  const { isOffline } = useConnectivity();

  const theme = useMemo(
    () => ({
      background: isDark ? '#000000' : '#f5efe6',
      surface: isDark ? '#12121A' : '#fffaf2',
      border: isDark ? 'rgba(255, 255, 255, 0.11)' : '#e4d5c5',
      textPrimary: isDark ? '#F4F4F6' : '#2d2219',
      textSecondary: isDark ? '#9CA3AF' : '#7a6251',
      accent: isDark ? '#A78BFA' : '#6D28D9',
      accentBg: isDark ? 'rgba(139, 92, 246, 0.18)' : 'rgba(109, 40, 217, 0.12)',
    }),
    [isDark]
  );

  const [tracks, setTracks] = useState<Track[]>([]);
  const [thumbMap, setThumbMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('dateAdded');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);

  const { isLiked, toggleLike } = useLikedSongs();
  const { handleTrackSelect, currentTrack, isPlaying } = useContext(MusicPlayerContext);

  const searchInputRef = useRef<TextInput>(null);
  const tracksRef = useRef<Track[]>([]);
  tracksRef.current = tracks;

  const fetchOfflineTracks = useCallback(async () => {
    setLoading(true);
    try {
      const playlists = await PlaylistStorage.getPlaylists();
      const offline = playlists.find((pl) => pl.name === 'offline');
      if (!offline) {
        setTracks([]);
        return;
      }

      const reversedIds = [...offline.trackIds].reverse();

      const entries = await Promise.all(
        reversedIds.map(async (id) => {
          try {
            const raw = await AsyncStorage.getItem(`offline_${id}`);
            if (raw) {
              const meta: OfflineTrackMeta = JSON.parse(raw);
              if (meta.trackData) return { id, meta };
            }
          } catch {}

          if (!isOffline) {
            try {
              const resolved = await MusicAPI.resolveTrackById(id);
              if (resolved) return { id, meta: { trackData: resolved } as OfflineTrackMeta };
            } catch (e) {
              console.warn(`API fallback failed for track ${id}:`, e);
            }
          }
          return null;
        })
      );

      const valid = entries.filter(Boolean) as { id: string; meta: OfflineTrackMeta }[];
      setTracks(valid.map((e) => e.meta.trackData));

      const newThumbMap: Record<string, string> = {};
      for (const { id, meta } of valid) {
        if (meta.thumbUri) newThumbMap[id] = meta.thumbUri;
      }
      setThumbMap(newThumbMap);
    } finally {
      setLoading(false);
    }
  }, [isOffline]);

  useFocusEffect(
    React.useCallback(() => {
      fetchOfflineTracks();
      return () => {
        setSelectionMode(false);
        setSelectedIds(new Set());
      };
    }, [fetchOfflineTracks])
  );

  const displayedTracks = useMemo(() => {
    let result = [...tracks];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (tItem) =>
          tItem.title.toLowerCase().includes(q) || tItem.artist.toLowerCase().includes(q)
      );
    }
    if (sortKey === 'title') result.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortKey === 'artist') result.sort((a, b) => a.artist.localeCompare(b.artist));
    return result;
  }, [tracks, searchQuery, sortKey]);

  const handlePlay = useCallback(
    (track: Track, indexInDisplayed: number) => {
      if (displayedTracks.length === 0) return;
      handleTrackSelect(track, displayedTracks, indexInDisplayed);
    },
    [displayedTracks, handleTrackSelect]
  );

  const handleShuffle = useCallback(() => {
    if (displayedTracks.length === 0) return;
    const shuffled = [...displayedTracks].sort(() => Math.random() - 0.5);
    handleTrackSelect(shuffled[0], shuffled, 0);
  }, [displayedTracks, handleTrackSelect]);

  const handlePlayAll = useCallback(() => {
    if (displayedTracks.length > 0) {
      handleTrackSelect(displayedTracks[0], displayedTracks, 0);
    }
  }, [displayedTracks, handleTrackSelect]);

  const deleteTrack = useCallback(async (track: Track) => {
    try {
      await PlaylistStorage.removeTrackFromPlaylist(track.id.toString(), 'offline');
      const raw = await AsyncStorage.getItem(`offline_${track.id}`);
      if (raw) {
        const { fileUri, thumbUri } = JSON.parse(raw);
        if (fileUri) await FileSystem.deleteAsync(fileUri, { idempotent: true });
        if (thumbUri) await FileSystem.deleteAsync(thumbUri, { idempotent: true });
        await AsyncStorage.removeItem(`offline_${track.id}`);
      }

      setTracks((prev) => prev.filter((tItem) => tItem.id !== track.id));
      setThumbMap((prev) => {
        const next = { ...prev };
        delete next[track.id.toString()];
        return next;
      });
    } catch {
      Alert.alert('Error', 'Failed to delete offline file.');
    }
  }, []);

  const handleDelete = useCallback(
    (track: Track) => {
      Alert.alert(
        t('components.delete_download') || 'Delete Download',
        `Remove "${track.title}" from offline music?`,
        [
          { text: t('common.cancel') || 'Cancel', style: 'cancel' },
          {
            text: t('common.delete') || 'Delete',
            style: 'destructive',
            onPress: () => deleteTrack(track),
          },
        ]
      );
    },
    [deleteTrack, t]
  );

  const handleDeleteSelected = useCallback(() => {
    Alert.alert(
      'Delete Selected',
      `Remove ${selectedIds.size} track${selectedIds.size > 1 ? 's' : ''} from offline music?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            const toDelete = tracksRef.current.filter((tItem) =>
              selectedIds.has(tItem.id.toString())
            );
            await Promise.all(toDelete.map(deleteTrack));
            setSelectionMode(false);
            setSelectedIds(new Set());
          },
        },
      ]
    );
  }, [selectedIds, deleteTrack]);

  const toggleSelection = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      if (next.size === 0) setSelectionMode(false);
      return next;
    });
  }, []);

  const enterSelectionMode = useCallback((id: string) => {
    setSelectionMode(true);
    setSelectedIds(new Set([id]));
  }, []);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(displayedTracks.map((tItem) => tItem.id.toString())));
  }, [displayedTracks]);

  const renderItem = useCallback(
    ({ item, index }: { item: Track; index: number }) => {
      const isActiveTrack = currentTrack?.id?.toString() === item.id?.toString();
      const isCurrentlyPlaying = isActiveTrack && isPlaying;

      return (
        <DownloadTrackRow
          item={item}
          thumbUri={thumbMap[item.id.toString()] ?? null}
          isLikedTrack={isLiked(item.id)}
          isSelected={selectedIds.has(item.id.toString())}
          selectionMode={selectionMode}
          isActiveTrack={isActiveTrack}
          isCurrentlyPlaying={isCurrentlyPlaying}
          accentColor={theme.accent}
          textPrimary={theme.textPrimary}
          textSecondary={theme.textSecondary}
          surface={theme.surface}
          border={theme.border}
          onPlay={() => handlePlay(item, index)}
          onLike={() => toggleLike(item)}
          onDelete={() => handleDelete(item)}
          onLongPress={() => enterSelectionMode(item.id.toString())}
          onSelect={() => toggleSelection(item.id.toString())}
        />
      );
    },
    [
      thumbMap,
      isLiked,
      selectedIds,
      selectionMode,
      theme,
      currentTrack,
      isPlaying,
      handlePlay,
      toggleLike,
      handleDelete,
      enterSelectionMode,
      toggleSelection,
    ]
  );

  const keyExtractor = useCallback((item: Track) => item.id.toString(), []);

  const SORT_LABELS: Record<SortKey, string> = {
    dateAdded: t('downloads.date_added'),
    title: t('downloads.title'),
    artist: t('downloads.artist'),
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['top']}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.background}
        translucent={false}
      />
      <View style={styles.content}>
        <View style={styles.header}>
          {selectionMode ? (
            <>
              <TouchableOpacity onPress={exitSelectionMode} hitSlop={HIT_SLOP}>
                <Ionicons name="close" size={24} color={theme.textPrimary} />
              </TouchableOpacity>
              <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
                {selectedIds.size} selected
              </Text>
              <View style={styles.headerActions}>
                <TouchableOpacity
                  onPress={selectAll}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="checkmark-done" size={19} color={theme.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleDeleteSelected}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="trash" size={19} color="#FB7185" />
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>
                {t('components.downloads')}
                {tracks.length > 0 && (
                  <Text style={[styles.trackCount, { color: theme.textSecondary }]}>
                    {' '}
                    ({tracks.length})
                  </Text>
                )}
              </Text>
              <View style={styles.headerActions}>
                <TouchableOpacity
                  onPress={() => {
                    setShowSearch((v) => !v);
                    setShowSortMenu(false);
                  }}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="search" size={18} color={theme.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setShowSortMenu((v) => !v);
                    setShowSearch(false);
                  }}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="filter" size={18} color={theme.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleShuffle}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Ionicons name="shuffle" size={18} color={theme.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handlePlayAll}
                  style={[
                    styles.headerButton,
                    { backgroundColor: theme.accentBg, borderColor: theme.accent },
                  ]}
                >
                  <Ionicons name="play" size={18} color={theme.accent} />
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>

        {showSearch && (
          <View
            style={[
              styles.searchBar,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Ionicons
              name="search"
              size={16}
              color={theme.textSecondary}
              style={{ marginRight: 8 }}
            />
            <TextInput
              ref={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search downloads..."
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.textPrimary }]}
              autoFocus
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={HIT_SLOP}>
                <Ionicons name="close-circle" size={16} color={theme.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {showSortMenu && (
          <View
            style={[
              styles.sortMenu,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
              <TouchableOpacity
                key={key}
                onPress={() => {
                  setSortKey(key);
                  setShowSortMenu(false);
                }}
                style={[
                  styles.sortOption,
                  sortKey === key && { backgroundColor: theme.accentBg },
                ]}
              >
                <Text
                  style={[
                    styles.sortLabel,
                    { color: sortKey === key ? theme.accent : theme.textPrimary },
                  ]}
                >
                  {SORT_LABELS[key]}
                </Text>
                {sortKey === key && <Ionicons name="checkmark" size={16} color={theme.accent} />}
              </TouchableOpacity>
            ))}
          </View>
        )}

        {(sortKey !== 'dateAdded' || searchQuery) && !showSearch && !showSortMenu && (
          <View style={styles.activeFilters}>
            {searchQuery ? (
              <View
                style={[
                  styles.filterChip,
                  { backgroundColor: theme.accentBg, borderColor: theme.accent },
                ]}
              >
                <Text style={[styles.filterChipText, { color: theme.accent }]}>
                  &quot;{searchQuery}&quot;
                </Text>
                <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={HIT_SLOP}>
                  <Ionicons name="close" size={12} color={theme.accent} />
                </TouchableOpacity>
              </View>
            ) : null}
            {sortKey !== 'dateAdded' && (
              <View
                style={[
                  styles.filterChip,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.filterChipText, { color: theme.textSecondary }]}>
                  {SORT_LABELS[sortKey]}
                </Text>
                <TouchableOpacity onPress={() => setSortKey('dateAdded')} hitSlop={HIT_SLOP}>
                  <Ionicons name="close" size={12} color={theme.textSecondary} />
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {loading ? (
          <ActivityIndicator size="large" color={theme.accent} style={{ marginTop: 40 }} />
        ) : displayedTracks.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-download-outline" size={52} color={theme.textSecondary} />
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              {searchQuery ? `No results for "${searchQuery}"` : t('components.no_offline_music')}
            </Text>
          </View>
        ) : (
          <FlatList
            data={displayedTracks}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            contentContainerStyle={{ paddingBottom: 155 }}
            removeClippedSubviews
            maxToRenderPerBatch={10}
            windowSize={8}
            initialNumToRender={12}
            getItemLayout={(_, index) => ({ length: 78, offset: 78 * index, index })}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1, paddingTop: 16, paddingHorizontal: 14 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  trackCount: { fontSize: 16, fontWeight: '500' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerButton: { padding: 9, borderRadius: 999, borderWidth: 1 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 14.5, paddingVertical: 0 },
  sortMenu: { borderWidth: 1, borderRadius: 16, marginBottom: 10, overflow: 'hidden' },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sortLabel: { fontSize: 14.5, fontWeight: '600' },
  activeFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
  },
  filterChipText: { fontSize: 12.5, fontWeight: '600' },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    marginBottom: 10,
    padding: 10,
  },
  albumArtWrapper: { position: 'relative', marginRight: 12 },
  albumArt: { width: 52, height: 52, borderRadius: 12, backgroundColor: '#1F1F2E' },
  artOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1, marginRight: 8 },
  title: { fontSize: 14.5, fontWeight: '700', marginBottom: 2 },
  artist: { fontSize: 12.5 },
  iconButton: { padding: 6, borderRadius: 16 },
  emptyState: { alignItems: 'center', marginTop: 64, gap: 14 },
  emptyText: { fontSize: 14.5, textAlign: 'center' },
});
import React, { useState, useContext, useCallback } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  Text,
  Modal,
  TextInput,
  FlatList,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PlaylistList } from '@/components/PlaylistList';
import { PlaylistCard } from '@/components/PlaylistCard';
import { useLikedSongs } from '@/hooks/useLikedSongs';
import { MusicPlayerContext } from './_layout';
import { Ionicons } from '@expo/vector-icons';
import { PlaylistStorage, Playlist } from '@/lib/playlist-storage';
import { MusicAPI } from '@/lib/music-api';
import { useFocusEffect, useRouter } from 'expo-router';
import { useColorScheme } from '@/hooks/useColorScheme';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { importSpotifyPlaylist } from '@/lib/spotify-import';

export default function LibraryScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const isDark = colorScheme !== 'light';
  const theme = {
    background: isDark ? '#000000' : '#f5efe6',
    surface: isDark ? '#12121A' : '#fffaf2',
    surfaceAlt: isDark ? '#1A1A26' : '#efe4d6',
    textPrimary: isDark ? '#F4F4F6' : '#2d2219',
    textSecondary: isDark ? '#9CA3AF' : '#7a6251',
    border: isDark ? 'rgba(255, 255, 255, 0.11)' : '#e4d5c5',
    accent: isDark ? '#8B5CF6' : '#6D28D9',
    accentSoft: isDark ? '#A78BFA' : '#6D28D9',
  };

  const { handleTrackSelect, currentTrack, isPlaying } = useContext(MusicPlayerContext);
  const { getLikedSongsAsTrack, isLiked, toggleLike } = useLikedSongs();
  const likedTracks = getLikedSongsAsTrack();

  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<any[]>([]);
  const [showLikedSongs, setShowLikedSongs] = useState(false);
  const [savedMedia, setSavedMedia] = useState<any[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importName, setImportName] = useState('');
  const [importStatus, setImportStatus] = useState<'idle' | 'fetching' | 'resolving' | 'done' | 'error'>('idle');
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0 });
  const [playlistCovers, setPlaylistCovers] = useState<Record<string, string>>({});

  const fetchSavedMedia = useCallback(async () => {
    const allKeys = await AsyncStorage.getAllKeys();
    const savedKeys = allKeys.filter((key) => key.startsWith('saved_'));
    const savedItems = await Promise.all(
      savedKeys.map(async (key) => {
        const data = await AsyncStorage.getItem(key);
        return data ? JSON.parse(data) : null;
      })
    );
    setSavedMedia(savedItems.filter(Boolean));
  }, []);

  const handleRemoveSavedMedia = async (key: string) => {
    await AsyncStorage.removeItem(key);
    fetchSavedMedia();
  };

  const handleSavedMediaPress = (item: any) => {
    router.push(
      `/media/${item.type}/${item.id}?title=${encodeURIComponent(item.title)}&image=${encodeURIComponent(item.image)}`
    );
  };

  const refreshSelectedPlaylistTracks = async (playlistName: string) => {
    const updated = (await PlaylistStorage.getPlaylists()).find((pl) => pl.name === playlistName);
    if (!updated) {
      setSelectedPlaylist(null);
      setPlaylistTracks([]);
      return;
    }
    setSelectedPlaylist(updated);
    const tracks = await PlaylistStorage.getPlaylistTracks(updated);
    setPlaylistTracks(tracks);
  };

  const fetchPlaylists = useCallback(async () => {
    const pls = await PlaylistStorage.getPlaylists();
    const filteredPlaylists = pls.filter((pl) => pl.name !== 'offline');
    setPlaylists(filteredPlaylists);

    const covers: Record<string, string> = {};
    for (const pl of filteredPlaylists) {
      if (pl.trackIds.length > 0) {
        const track = await PlaylistStorage.getTrackData(pl.trackIds[0]);
        if (track && track.images) {
          covers[pl.name] = MusicAPI.getOptimalImage(track.images);
        }
      }
    }
    setPlaylistCovers(covers);
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      fetchPlaylists();
      fetchSavedMedia();
    }, [fetchPlaylists, fetchSavedMedia])
  );

  const handlePlaylistPress = async (playlist: Playlist) => {
    await refreshSelectedPlaylistTracks(playlist.name);
  };

  const handleCreatePlaylist = async () => {
    setShowCreateModal(true);
  };

  const handleCreatePlaylistSubmit = async () => {
    if (!newPlaylistName.trim()) return;
    await PlaylistStorage.addPlaylist({
      name: newPlaylistName.trim(),
      cover: '',
      trackIds: [],
    });
    setNewPlaylistName('');
    setShowCreateModal(false);
    fetchPlaylists();
  };

  const handleImportSpotify = async () => {
    if (!importUrl.trim() || !importName.trim()) return;
    setImportStatus('fetching');
    setImportProgress({ current: 0, total: 0 });
    try {
      const result = await importSpotifyPlaylist(
        importUrl.trim(),
        importName.trim(),
        (msg, current, total) => {
          if (current !== undefined && total !== undefined) {
            setImportProgress({ current, total });
            if (current < total) {
              setImportStatus('resolving');
            } else {
              setImportStatus('done');
            }
          }
        }
      );
      setImportStatus(result.success ? 'done' : 'error');
    } catch (e) {
      console.error('Spotify import failed:', e);
      setImportStatus('error');
    }
  };

  const handleBackToLibrary = () => {
    setSelectedPlaylist(null);
    setShowLikedSongs(false);
    setPlaylistTracks([]);
  };

  const handleRemoveTrackFromPlaylist = async (trackId: string, playlistName: string) => {
    await PlaylistStorage.removeTrackFromPlaylist(trackId, playlistName);
    await fetchPlaylists();
    if (selectedPlaylist) await refreshSelectedPlaylistTracks(playlistName);
  };

  const handlePlaylistPlay = async (playlist: Playlist, shuffle = false) => {
    const tracks = await PlaylistStorage.getPlaylistTracks(playlist);
    if (tracks.length > 0) {
      let playTracks = tracks;
      if (shuffle) {
        playTracks = [...tracks].sort(() => Math.random() - 0.5);
      }
      handleTrackSelect(playTracks[0], playTracks, 0);
    }
  };

  const handleLikedSongsPlay = (shuffle = false) => {
    let playTracks = likedTracks;
    if (shuffle) {
      playTracks = [...likedTracks].sort(() => Math.random() - 0.5);
    }
    if (playTracks.length > 0) {
      handleTrackSelect(playTracks[0], playTracks, 0);
    }
  };

  const handleDeletePlaylist = async (playlist: Playlist) => {
    Alert.alert(
      'Delete Playlist',
      `Are you sure you want to delete the playlist "${playlist.name}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const all = await PlaylistStorage.getPlaylists();
            const updated = all.filter((pl) => pl.name !== playlist.name);
            await PlaylistStorage.savePlaylists(updated);
            fetchPlaylists();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.container, { backgroundColor: theme.background }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.background}
        translucent={false}
      />
      {showLikedSongs ? (
        <View style={[styles.scrollContent, { flex: 1 }]}>
          <TouchableOpacity onPress={handleBackToLibrary} style={styles.backButton}>
            <Ionicons name="chevron-back" size={22} color={theme.textPrimary} />
            <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '600', marginLeft: 4 }}>
              {t('components.back_to_library')}
            </Text>
          </TouchableOpacity>
          <PlaylistCard
            playlist={{
              name: t('library.liked_songs'),
              cover: likedTracks[0]?.images?.large || 'https://misc.scdn.co/liked-songs/liked-songs-640.png',
              trackCount: likedTracks.length,
            }}
            onPress={() => {}}
            onShuffle={() => handleLikedSongsPlay(true)}
            onPlay={() => handleLikedSongsPlay(false)}
            theme={{
              surface: theme.surface,
              border: theme.border,
              textPrimary: theme.textPrimary,
              textSecondary: theme.textSecondary,
              accent: theme.accent,
              icon: theme.textPrimary,
            }}
          />
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>{t('components.tracks')}</Text>
          <FlatList
            data={likedTracks}
            keyExtractor={(item) => item.id.toString()}
            renderItem={({ item, index }) => {
              const isActiveTrack = currentTrack?.id?.toString() === item.id?.toString();
              const isCurrentlyPlaying = isActiveTrack && isPlaying;
              return (
                <TouchableOpacity
                  onPress={() => handleTrackSelect(item, likedTracks, index)}
                  activeOpacity={0.75}
                  style={[
                    styles.playlistTrackRow,
                    {
                      backgroundColor: theme.surface,
                      borderColor: isActiveTrack ? theme.accentSoft : theme.border,
                    },
                    isActiveTrack && { borderWidth: 1.5 },
                  ]}
                >
                  <View style={styles.playlistArtWrapper}>
                    <Image
                      source={{ uri: item.images?.large || item.albumCover }}
                      style={styles.playlistAlbumArt}
                      contentFit="cover"
                    />
                    {isActiveTrack && (
                      <View style={[styles.playlistArtOverlay, { backgroundColor: 'rgba(0,0,0,0.68)' }]}>
                        <Ionicons
                          name={isCurrentlyPlaying ? 'musical-notes' : 'pause'}
                          size={18}
                          color={theme.accentSoft}
                        />
                      </View>
                    )}
                  </View>
                  <View style={styles.playlistTrackInfo}>
                    <Text
                      style={[
                        styles.playlistTrackTitle,
                        { color: isActiveTrack ? theme.accentSoft : theme.textPrimary },
                      ]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    <Text style={[styles.playlistTrackArtist, { color: theme.textSecondary }]} numberOfLines={1}>
                      {item.artist}
                    </Text>
                  </View>
                  <View style={styles.playlistActionRow}>
                    <TouchableOpacity style={styles.playlistIconButton} onPress={() => toggleLike(item)}>
                      <Ionicons
                        name={isLiked(item.id) ? 'heart' : 'heart-outline'}
                        size={20}
                        color={isLiked(item.id) ? '#FB7185' : theme.textPrimary}
                      />
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={{ color: theme.textSecondary, marginTop: 16 }}>
                {t('components.no_liked_songs')}
              </Text>
            }
            contentContainerStyle={{ paddingBottom: 155 }}
            removeClippedSubviews
            maxToRenderPerBatch={10}
            windowSize={8}
            initialNumToRender={12}
          />
        </View>
      ) : !selectedPlaylist ? (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            {t('components.your_library')}
          </Text>
          <PlaylistCard
            playlist={{
              name: t('library.liked_songs'),
              cover: likedTracks[0]?.images?.large || 'https://misc.scdn.co/liked-songs/liked-songs-640.png',
              trackCount: likedTracks.length,
            }}
            onPress={() => setShowLikedSongs(true)}
            onShuffle={() => handleLikedSongsPlay(true)}
            onPlay={() => handleLikedSongsPlay(false)}
            theme={{
              surface: theme.surface,
              border: theme.border,
              textPrimary: theme.textPrimary,
              textSecondary: theme.textSecondary,
              accent: theme.accent,
              icon: theme.textPrimary,
            }}
          />
          {savedMedia.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>{t('library.saved')}</Text>
              <View style={styles.savedMediaGrid}>
                {savedMedia.map((item) => (
                  <TouchableOpacity
                    key={`saved_${item.type}_${item.id}`}
                    style={[
                      styles.savedMediaItem,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                    onPress={() => handleSavedMediaPress(item)}
                    onLongPress={() => handleRemoveSavedMedia(`saved_${item.type}_${item.id}`)}
                  >
                    <Image source={{ uri: item.image }} style={styles.savedMediaImage} contentFit="cover" />
                    <Text style={[styles.savedMediaTitle, { color: theme.textPrimary }]} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Text style={[styles.savedMediaMeta, { color: theme.textSecondary }]}>
                      {t(`media.${item.type}`)}
                    </Text>
                    <TouchableOpacity
                      style={styles.savedMediaRemove}
                      onPress={() => handleRemoveSavedMedia(`saved_${item.type}_${item.id}`)}
                    >
                      <Ionicons name="close-circle" size={20} color="#FB7185" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
          <PlaylistList
            playlists={playlists.map((pl) => ({
              ...pl,
              trackCount: pl.trackIds.length,
              cover: playlistCovers[pl.name] || 'https://misc.scdn.co/liked-songs/liked-songs-640.png',
            }))}
            onPlaylistPress={handlePlaylistPress}
            onPlaylistShuffle={(pl) => handlePlaylistPlay(pl, true)}
            onPlaylistPlay={(pl) => handlePlaylistPlay(pl, false)}
            onPlaylistLongPress={handleDeletePlaylist}
            onPlaylistDelete={handleDeletePlaylist}
            theme={{
              surface: theme.surface,
              border: theme.border,
              textPrimary: theme.textPrimary,
              textSecondary: theme.textSecondary,
              accent: theme.accent,
              icon: theme.textPrimary,
            }}
          />
          <TouchableOpacity
            style={[
              styles.createButton,
              {
                backgroundColor: isDark ? 'rgba(139, 92, 246, 0.14)' : theme.surface,
                borderColor: isDark ? 'rgba(167, 139, 250, 0.32)' : theme.border,
              },
            ]}
            onPress={handleCreatePlaylist}
          >
            <Ionicons name="add-circle" size={22} color={theme.accentSoft} style={{ marginRight: 8 }} />
            <Text style={[styles.createButtonText, { color: theme.accentSoft }]}>
              {t('components.create_playlist')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.createButton,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
                marginTop: 10,
              },
            ]}
            onPress={() => setShowImportModal(true)}
          >
            <Ionicons name="cloud-download" size={21} color={theme.accentSoft} style={{ marginRight: 8 }} />
            <Text style={[styles.createButtonText, { color: theme.textPrimary }]}>
              Import from Spotify
            </Text>
          </TouchableOpacity>
          <View style={{ height: 155 }} />
        </ScrollView>
      ) : (
        <View style={[styles.scrollContent, { flex: 1 }]}>
          <TouchableOpacity onPress={handleBackToLibrary} style={styles.backButton}>
            <Ionicons name="chevron-back" size={22} color={theme.textPrimary} />
            <Text style={{ color: theme.textPrimary, fontSize: 16, fontWeight: '600', marginLeft: 4 }}>
              {t('components.back_to_library')}
            </Text>
          </TouchableOpacity>
          <PlaylistCard
            playlist={{
              ...selectedPlaylist,
              trackCount: selectedPlaylist.trackIds.length,
              cover: (() => {
                if (selectedPlaylist.trackIds.length > 0) {
                  const lastTrackId = selectedPlaylist.trackIds[selectedPlaylist.trackIds.length - 1];
                  const track = [...likedTracks, ...playlistTracks].find(
                    (tItem) => tItem.id.toString() === lastTrackId
                  );
                  if (track && track.images) {
                    return MusicAPI.getOptimalImage(track.images);
                  }
                }
                return 'https://misc.scdn.co/liked-songs/liked-songs-640.png';
              })(),
            }}
            onPress={() => {}}
            onShuffle={() => handlePlaylistPlay(selectedPlaylist, true)}
            onPlay={() => handlePlaylistPlay(selectedPlaylist, false)}
            theme={{
              surface: theme.surface,
              border: theme.border,
              textPrimary: theme.textPrimary,
              textSecondary: theme.textSecondary,
              accent: theme.accent,
              icon: theme.textPrimary,
            }}
          />
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>{t('components.tracks')}</Text>
          <FlatList
            data={playlistTracks}
            keyExtractor={(item) => item.id.toString()}
            renderItem={({ item, index }) => {
              const isActiveTrack = currentTrack?.id?.toString() === item.id?.toString();
              const isCurrentlyPlaying = isActiveTrack && isPlaying;
              return (
                <TouchableOpacity
                  onPress={() => handleTrackSelect(item, playlistTracks, index)}
                  activeOpacity={0.75}
                  style={[
                    styles.playlistTrackRow,
                    {
                      backgroundColor: theme.surface,
                      borderColor: isActiveTrack ? theme.accentSoft : theme.border,
                    },
                    isActiveTrack && { borderWidth: 1.5 },
                  ]}
                >
                  <View style={styles.playlistArtWrapper}>
                    <Image
                      source={{ uri: item.images?.large || item.albumCover }}
                      style={styles.playlistAlbumArt}
                      contentFit="cover"
                    />
                    {isActiveTrack && (
                      <View style={[styles.playlistArtOverlay, { backgroundColor: 'rgba(0,0,0,0.68)' }]}>
                        <Ionicons
                          name={isCurrentlyPlaying ? 'musical-notes' : 'pause'}
                          size={18}
                          color={theme.accentSoft}
                        />
                      </View>
                    )}
                  </View>
                  <View style={styles.playlistTrackInfo}>
                    <Text
                      style={[
                        styles.playlistTrackTitle,
                        { color: isActiveTrack ? theme.accentSoft : theme.textPrimary },
                      ]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    <Text style={[styles.playlistTrackArtist, { color: theme.textSecondary }]} numberOfLines={1}>
                      {item.artist}
                    </Text>
                  </View>
                  <View style={styles.playlistActionRow}>
                    <TouchableOpacity style={styles.playlistIconButton} onPress={() => toggleLike(item)}>
                      <Ionicons
                        name={isLiked(item.id) ? 'heart' : 'heart-outline'}
                        size={20}
                        color={isLiked(item.id) ? '#FB7185' : theme.textPrimary}
                      />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.playlistIconButton}
                      onPress={() => handleRemoveTrackFromPlaylist(item.id.toString(), selectedPlaylist.name)}
                    >
                      <Ionicons name="trash" size={20} color="#FB7185" />
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={{ color: theme.textSecondary, marginTop: 16 }}>
                {t('components.no_tracks_playlist')}
              </Text>
            }
            contentContainerStyle={{ paddingBottom: 155 }}
            extraData={playlistTracks}
            removeClippedSubviews
            maxToRenderPerBatch={10}
            windowSize={8}
            initialNumToRender={12}
          />
        </View>
      )}

      <Modal
        visible={showCreateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
              {t('components.create_playlist')}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: theme.surfaceAlt,
                  color: theme.textPrimary,
                  borderColor: theme.border,
                },
              ]}
              placeholder={t('components.playlist_name')}
              placeholderTextColor={theme.textSecondary}
              value={newPlaylistName}
              onChangeText={setNewPlaylistName}
            />
            <TouchableOpacity
              style={[styles.modalPrimaryBtn, { backgroundColor: theme.accent }]}
              onPress={handleCreatePlaylistSubmit}
            >
              <Text style={styles.modalPrimaryBtnText}>{t('components.create_playlist')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelButton} onPress={() => setShowCreateModal(false)}>
              <Text style={{ color: theme.textSecondary, fontSize: 14, fontWeight: '600' }}>
                {t('components.cancel')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={showImportModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowImportModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Import from Spotify</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: theme.surfaceAlt,
                  color: theme.textPrimary,
                  borderColor: theme.border,
                },
              ]}
              placeholder="Spotify playlist URL"
              placeholderTextColor={theme.textSecondary}
              value={importUrl}
              onChangeText={setImportUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: theme.surfaceAlt,
                  color: theme.textPrimary,
                  borderColor: theme.border,
                },
              ]}
              placeholder="New playlist name"
              placeholderTextColor={theme.textSecondary}
              value={importName}
              onChangeText={setImportName}
            />
            {importStatus !== 'idle' && (
              <Text style={[styles.importStatusText, { color: theme.textSecondary }]}>
                {importStatus === 'fetching' && 'Fetching playlist...'}
                {importStatus === 'resolving' &&
                  `Importing track ${importProgress.current} of ${importProgress.total}...`}
                {importStatus === 'done' && (
                  <Text style={{ color: theme.accentSoft }}>
                    Done! {importProgress.current} track{importProgress.current !== 1 ? 's' : ''} matched
                  </Text>
                )}
                {importStatus === 'error' && (
                  <Text style={{ color: '#FB7185' }}>
                    Could not import from that playlist. Try another URL.
                  </Text>
                )}
              </Text>
            )}
            <View style={{ flexDirection: 'row', marginTop: 14, gap: 10, width: '100%' }}>
              <TouchableOpacity
                style={[
                  styles.importModalButton,
                  { backgroundColor: theme.surfaceAlt, borderColor: theme.border },
                ]}
                onPress={() => {
                  setShowImportModal(false);
                  if (importStatus !== 'fetching' && importStatus !== 'resolving') {
                    setImportStatus('idle');
                    setImportUrl('');
                    setImportName('');
                    fetchPlaylists();
                  }
                }}
              >
                <Text style={{ color: theme.textPrimary, fontSize: 14, fontWeight: '600' }}>
                  {importStatus === 'done' || importStatus === 'error' ? 'Close' : 'Cancel'}
                </Text>
              </TouchableOpacity>
              {importStatus === 'idle' && (
                <TouchableOpacity
                  style={[
                    styles.importModalButton,
                    { backgroundColor: theme.accent, borderColor: theme.accent },
                  ]}
                  onPress={handleImportSpotify}
                >
                  <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>Import</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 60,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
    marginBottom: 16,
    marginLeft: 2,
  },
  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 14,
    marginTop: 16,
  },
  createButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBox: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 22,
    width: '84%',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 16,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    width: '100%',
    marginBottom: 12,
    fontSize: 15,
  },
  modalPrimaryBtn: {
    width: '100%',
    borderRadius: 999,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  cancelButton: {
    marginTop: 12,
    paddingVertical: 4,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    marginLeft: 2,
  },
  playlistTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    marginBottom: 10,
    padding: 10,
  },
  playlistArtWrapper: {
    position: 'relative',
    marginRight: 12,
  },
  playlistAlbumArt: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: '#1F1F2E',
  },
  playlistArtOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistTrackInfo: {
    flex: 1,
    marginRight: 8,
  },
  playlistTrackTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    marginBottom: 2,
  },
  playlistTrackArtist: {
    fontSize: 12.5,
  },
  playlistActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistIconButton: {
    padding: 6,
    borderRadius: 16,
  },
  savedMediaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 18,
  },
  savedMediaItem: {
    width: '48%',
    borderRadius: 18,
    borderWidth: 1,
    padding: 10,
    position: 'relative',
  },
  savedMediaImage: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    marginBottom: 8,
  },
  savedMediaTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  savedMediaMeta: {
    fontSize: 12,
  },
  savedMediaRemove: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 12,
    padding: 4,
  },
  importStatusText: {
    fontSize: 13.5,
    marginVertical: 10,
    textAlign: 'center',
  },
  importModalButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
});
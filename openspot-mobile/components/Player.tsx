import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  Animated,
  ActivityIndicator,
} from 'react-native';
import TrackPlayer, { Capability, Event, State, useProgress } from 'react-native-track-player';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as FileSystem from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';

import { Track } from '../types/music';
import { MusicAPI } from '../lib/music-api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FullScreenPlayer } from './FullScreenPlayer';
import { useTranslation } from 'react-i18next';

interface PlayerProps {
  track: Track | null;
  isPlaying: boolean;
  onPlayingChange: (playing: boolean) => void;
  musicQueue: any;
  onQueueToggle: () => void;
  pendingAutoPlayRef?: React.MutableRefObject<boolean>;
  showToast?: (message: string, type: 'success' | 'error') => void;
}

export function Player({
  track,
  isPlaying,
  onPlayingChange,
  musicQueue,
  onQueueToggle,
  pendingAutoPlayRef: externalPendingAutoPlayRef,
  showToast,
}: PlayerProps) {
  const playerReadyRef = useRef(false);
  const [playerReady, setPlayerReady] = useState(false);
  const internalPendingAutoPlayRef = useRef(false);
  const pendingAutoPlayRef = externalPendingAutoPlayRef || internalPendingAutoPlayRef;
  const lastQueueSignatureRef = useRef<string | null>(null);
  const lastTrackIdRef = useRef<string | number | null>(null);

  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullScreenOpen, setIsFullScreenOpen] = useState(false);
  const [isSeeking] = useState(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [downloadStatus, setDownloadStatus] = useState<'idle' | 'downloading' | 'success' | 'error'>('idle');
  const [downloadError, setDownloadError] = useState<string>('');
  const [shareMode, setShareMode] = useState(false);

  const { t } = useTranslation();
  const rotationValue = useRef(new Animated.Value(0)).current;
  const rotationAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const isMountedRef = useRef(true);
  const downloadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentTrackIdRef = useRef<string | number | null>(null);
  const queueBuildAbortRef = useRef<AbortController | null>(null);
  const queueBuildGenRef = useRef(0);
  const queueBuildDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const isInternalChangeRef = useRef(false);
  const internalChangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastNextCallRef = useRef(0);

  const suppressInternalChanges = useCallback((dur: number = 800) => {
    isInternalChangeRef.current = true;
    if (internalChangeTimerRef.current) {
      clearTimeout(internalChangeTimerRef.current);
    }
    internalChangeTimerRef.current = setTimeout(() => {
      isInternalChangeRef.current = false;
      internalChangeTimerRef.current = null;
    }, dur);
  }, []);

  const { position: tpPosition, duration: tpDuration } = useProgress(250);

  useEffect(() => {
    const setupPlayer = async () => {
      try {
        if (!playerReadyRef.current) {
          try {
            await TrackPlayer.setupPlayer();
          } catch (setupError: any) {
            if (!setupError?.message?.includes('already been initialized')) {
              throw setupError;
            }
          }

          await TrackPlayer.reset();
          await TrackPlayer.updateOptions({
            capabilities: [
              Capability.Play,
              Capability.Pause,
              Capability.SkipToNext,
              Capability.SkipToPrevious,
              Capability.SeekTo,
              Capability.Stop,
            ],
            compactCapabilities: [Capability.Play, Capability.Pause, Capability.SkipToNext],
          });
          await TrackPlayer.setVolume(volume);
          playerReadyRef.current = true;
          if (isMountedRef.current) {
            setPlayerReady(true);
          }
        }
      } catch (error) {
        console.error('Failed to setup TrackPlayer:', error);
      }
    };

    setupPlayer();

    return () => {
      isMountedRef.current = false;
      currentTrackIdRef.current = null;
      if (downloadTimeoutRef.current) clearTimeout(downloadTimeoutRef.current);
      if (downloadAbortRef.current) downloadAbortRef.current.abort();
      if (queueBuildAbortRef.current) queueBuildAbortRef.current.abort();
      if (queueBuildDebounceRef.current) clearTimeout(queueBuildDebounceRef.current);
      stopRotation();
      TrackPlayer.stop().catch(() => {});
      TrackPlayer.reset().catch(() => {});
    };
  }, []);

  useEffect(() => {
    TrackPlayer.setVolume(volume).catch(() => {});
  }, [volume]);

  useEffect(() => {
    if (!isSeeking) {
      setPosition(tpPosition * 1000);
    }
    setDuration((prev) => {
      const next = tpDuration * 1000;
      return prev !== next ? next : prev;
    });
  }, [tpPosition, tpDuration, isSeeking]);

  useEffect(() => {
    if (!playerReady) return;
    suppressInternalChanges(800);
    if (isPlaying) {
      pendingAutoPlayRef.current = true;
      TrackPlayer.play().catch(() => {});
    } else {
      TrackPlayer.pause().catch(() => {});
    }
    return () => {
      if (internalChangeTimerRef.current) {
        clearTimeout(internalChangeTimerRef.current);
        internalChangeTimerRef.current = null;
      }
    };
  }, [isPlaying, playerReady, pendingAutoPlayRef, suppressInternalChanges]);

  const startRotation = useCallback(() => {
    if (rotationAnimationRef.current) {
      rotationAnimationRef.current.stop();
    }
    rotationAnimationRef.current = Animated.loop(
      Animated.timing(rotationValue, {
        toValue: 1,
        duration: 10000,
        useNativeDriver: true,
      }),
      { iterations: -1 }
    );
    rotationAnimationRef.current.start();
  }, [rotationValue]);

  const stopRotation = useCallback(() => {
    if (rotationAnimationRef.current) {
      rotationAnimationRef.current.stop();
      rotationAnimationRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (isPlaying) {
      startRotation();
    } else {
      stopRotation();
    }
    return () => stopRotation();
  }, [isPlaying, startRotation]);

  const resolveTrackUrl = async (tItem: Track): Promise<string> => {
    try {
      const offlineData = await AsyncStorage.getItem(`offline_${tItem.id}`);
      if (offlineData) {
        const { fileUri } = JSON.parse(offlineData);
        if (fileUri) {
          const info = await FileSystem.getInfoAsync(fileUri);
          if (info.exists) return fileUri;
        }
      }
    } catch {}
    return MusicAPI.getStreamUrl(tItem.id.toString(), tItem);
  };

  const musicQueueRef = useRef(musicQueue);
  useEffect(() => {
    musicQueueRef.current = musicQueue;
  }, [musicQueue]);

  const handleNext = useCallback(() => {
    if (Date.now() - lastNextCallRef.current < 300) return;
    lastNextCallRef.current = Date.now();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const queue = musicQueueRef.current;
    const nextTrack = queue.playNext();
    if (nextTrack) {
      suppressInternalChanges(500);
      onPlayingChange(true);
    } else {
      onPlayingChange(false);
    }
  }, [onPlayingChange, suppressInternalChanges]);

  const handlePrevious = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const queue = musicQueueRef.current;
    const prevTrack = queue.playPrevious();
    if (prevTrack) {
      suppressInternalChanges(500);
      pendingAutoPlayRef.current = true;
      onPlayingChange(true);
    }
  }, [pendingAutoPlayRef, onPlayingChange, suppressInternalChanges]);

  useEffect(() => {
    const sub = TrackPlayer.addEventListener(Event.PlaybackQueueEnded, () => {
      if (isInternalChangeRef.current) return;
      pendingAutoPlayRef.current = true;
      handleNext();
    });
    return () => sub.remove();
  }, [handleNext, pendingAutoPlayRef]);

  useEffect(() => {
    const sub = TrackPlayer.addEventListener(Event.PlaybackState, (event) => {
      if (isInternalChangeRef.current) return;
      if (event.state === State.Playing) {
        if (!isPlaying) onPlayingChange(true);
      } else if (event.state === State.Paused) {
        if (isPlaying) onPlayingChange(false);
      }
    });
    return () => sub.remove();
  }, [isPlaying, onPlayingChange]);

  useEffect(() => {
    const sub = TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, async (event) => {
      if (isInternalChangeRef.current) return;
      const activeTrack = event.track;
      if (!activeTrack?.id) return;
      if (!musicQueueRef.current?.tracks?.length) {
        if (musicQueueRef.current?.setCurrentIndex) {
          musicQueueRef.current.setCurrentIndex(-1);
        }
        return;
      }
      const queueIndex = musicQueueRef.current.tracks.findIndex(
        (tItem: Track) => tItem.id.toString() === activeTrack.id
      );
      if (queueIndex >= 0 && musicQueueRef.current.setCurrentIndex) {
        musicQueueRef.current.setCurrentIndex(queueIndex);
      }
    });
    return () => sub.remove();
  }, []);

  const syncTrackPlayerQueue = useCallback(async () => {
    if (!playerReady) {
      pendingAutoPlayRef.current = false;
      return;
    }
    if (!musicQueue?.tracks?.length || musicQueue.currentIndex < 0) {
      pendingAutoPlayRef.current = false;
      return;
    }
    if (!track) {
      pendingAutoPlayRef.current = false;
      return;
    }

    if (queueBuildDebounceRef.current) clearTimeout(queueBuildDebounceRef.current);
    if (queueBuildAbortRef.current) {
      queueBuildAbortRef.current.abort();
      queueBuildAbortRef.current = null;
    }

    queueBuildGenRef.current = -(Math.abs(queueBuildGenRef.current) + 1);
    const myGen = Math.abs(queueBuildGenRef.current);

    queueBuildDebounceRef.current = setTimeout(async () => {
      queueBuildDebounceRef.current = null;
      if (Math.abs(queueBuildGenRef.current) !== myGen) return;

      const queueTracks = musicQueue.tracks as Track[];
      const startIndex = musicQueue.currentIndex as number;
      const orderHash = queueTracks.map((tItem) => tItem.id).join(',');
      const activeT = queueTracks[startIndex];
      const signature = `${activeT?.id}|${queueTracks.length}|${startIndex}|${orderHash}`;
      const isSameSignature = lastQueueSignatureRef.current === signature;

      const currentTrackId = String(activeT?.id);
      if (lastTrackIdRef.current !== currentTrackId) {
        lastTrackIdRef.current = currentTrackId;
        lastQueueSignatureRef.current = null;
      }

      if (isSameSignature) {
        if (pendingAutoPlayRef.current || isPlaying) {
          pendingAutoPlayRef.current = false;
          await TrackPlayer.play();
        } else {
          await TrackPlayer.pause();
        }
        return;
      }

      lastQueueSignatureRef.current = signature;
      currentTrackIdRef.current = activeT?.id;

      const current = queueTracks[startIndex];
      if (!current) return;

      const shouldPlayNow = pendingAutoPlayRef.current || isPlaying;
      pendingAutoPlayRef.current = false;

      suppressInternalChanges(1500);

      const activeTrack = await TrackPlayer.getActiveTrack();
      const isSameTrack = activeTrack?.id === current.id.toString();

      try {
        if (isSameTrack) {
          const tpQueue = await TrackPlayer.getQueue();
          const currentIndexInTp = tpQueue.findIndex((item) => item.id === current.id.toString());
          if (currentIndexInTp !== -1) {
            for (let i = tpQueue.length - 1; i >= 0; i--) {
              if (i !== currentIndexInTp) {
                try {
                  await TrackPlayer.remove(i);
                } catch {}
              }
            }
          }
        } else {
          let currentUrl: string;
          try {
            currentUrl = await resolveTrackUrl(current);
          } catch (streamError) {
            console.error('[Player] Failed to resolve stream URL:', streamError);
            await TrackPlayer.pause();
            onPlayingChange(false);
            if (showToast) {
              showToast(t('player.stream_error_message'), 'error');
            } else {
              Alert.alert(t('player.stream_error_title'), t('player.stream_error_message'));
            }
            return;
          }
          const currentItem = {
            id: current.id.toString(),
            url: currentUrl,
            title: current.title,
            artist: current.artist,
            artwork: MusicAPI.getOptimalImage(current.images),
            duration: current.duration ? Math.floor(current.duration / 1000) : undefined,
          };
          await TrackPlayer.reset();
          await TrackPlayer.add([currentItem]);

          const nextTrack = queueTracks[startIndex + 1];
          if (nextTrack) {
            try {
              const nextUrl = await resolveTrackUrl(nextTrack);
              await TrackPlayer.add({
                id: nextTrack.id.toString(),
                url: nextUrl,
                title: nextTrack.title,
                artist: nextTrack.artist,
                artwork: MusicAPI.getOptimalImage(nextTrack.images),
                duration: nextTrack.duration ? Math.floor(nextTrack.duration / 1000) : undefined,
              });
            } catch {}
          }

          if (shouldPlayNow) await TrackPlayer.play();
          else await TrackPlayer.pause();
        }
      } finally {
        suppressInternalChanges(800);
      }

      if (queueBuildAbortRef.current) {
        queueBuildAbortRef.current.abort();
      }
      queueBuildAbortRef.current = new AbortController();

      void (async () => {
        const signal = queueBuildAbortRef.current?.signal;
        if (!signal) return;
        try {
          for (let i = startIndex + 1; i < queueTracks.length; i++) {
            if (signal.aborted) break;
            const tItem = queueTracks[i];
            try {
              const url = await resolveTrackUrl(tItem);
              await TrackPlayer.add([
                {
                  id: tItem.id.toString(),
                  url,
                  title: tItem.title,
                  artist: tItem.artist,
                  artwork: MusicAPI.getOptimalImage(tItem.images),
                  duration: tItem.duration ? Math.floor(tItem.duration / 1000) : undefined,
                },
              ]);
            } catch {}
          }
          for (let i = startIndex - 1; i >= 0; i--) {
            if (signal.aborted) break;
            const tItem = queueTracks[i];
            try {
              const url = await resolveTrackUrl(tItem);
              await TrackPlayer.add(
                [
                  {
                    id: tItem.id.toString(),
                    url,
                    title: tItem.title,
                    artist: tItem.artist,
                    artwork: MusicAPI.getOptimalImage(tItem.images),
                    duration: tItem.duration ? Math.floor(tItem.duration / 1000) : undefined,
                  },
                ],
                0
              );
            } catch (e) {
              console.error(e);
            }
          }
        } catch (error) {
          console.error('[Player] Queue build error (gen:', myGen, '):', error);
        } finally {
          if (Math.abs(queueBuildGenRef.current) === myGen) {
            queueBuildGenRef.current = myGen;
          }
          if (queueBuildAbortRef.current?.signal === signal) {
            queueBuildAbortRef.current = null;
          }
        }
      })();
    }, 50);
  }, [playerReady, musicQueue?.tracks, musicQueue?.currentIndex, track, isPlaying, onPlayingChange, pendingAutoPlayRef, t]);

  useEffect(() => {
    if (!playerReady) return;
    void syncTrackPlayerQueue();
  }, [playerReady, syncTrackPlayerQueue]);

  const handlePlayPause = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      suppressInternalChanges(500);
      if (isPlaying) {
        await TrackPlayer.pause();
        onPlayingChange(false);
      } else {
        pendingAutoPlayRef.current = true;
        await TrackPlayer.play();
        onPlayingChange(true);
      }
    } catch (error) {
      console.error('Error in handlePlayPause:', error);
      isInternalChangeRef.current = false;
    }
  }, [isPlaying, onPlayingChange, pendingAutoPlayRef, suppressInternalChanges]);

  const handleSeek = async (value: number) => {
    try {
      setPosition(value);
      await TrackPlayer.seekTo(value / 1000);
    } catch (error) {
      console.error('Error seeking:', error);
    }
  };

  const handleVolumeChange = async (value: number) => {
    setVolume(value);
    await TrackPlayer.setVolume(isMuted ? 0 : value).catch(() => {});
  };

  const handleMute = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const newMutedState = !isMuted;
    setIsMuted(newMutedState);
    await TrackPlayer.setVolume(newMutedState ? 0 : volume).catch(() => {});
  };

  const handleShuffle = () => musicQueue.toggleShuffle();

  const handleShare = async () => {
    if (!track) return;
    if (downloadStatus === 'downloading') return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (isPlaying) {
      TrackPlayer.pause().catch(() => {});
      onPlayingChange(false);
    }

    if (isMountedRef.current) {
      setShareMode(true);
      setDownloadProgress(0);
      setDownloadStatus('idle');
      setDownloadError('');
      setIsDownloadModalOpen(true);
    }

    if (downloadAbortRef.current) downloadAbortRef.current.abort();
    downloadAbortRef.current = new AbortController();

    try {
      const signal = downloadAbortRef.current.signal;
      const isAvailable = await Sharing.isAvailableAsync();
      if (!isAvailable) {
        if (isMountedRef.current) {
          setDownloadError('Sharing is not available on this device');
          setDownloadStatus('error');
        }
        return;
      }

      if (isMountedRef.current) setDownloadStatus('downloading');
      const audioUrl = await MusicAPI.getDownloadUrl(track.id.toString(), track);

      const sanitizeFileName = (name: string): string => {
        if (!name) return 'unknown';
        const sanitized = name.replace(/[<>:"/\\|?*]/g, '').trim();
        return sanitized.length > 0 ? sanitized.substring(0, 50) : 'unknown';
      };
      const safeTitle = sanitizeFileName(track.title);
      const safeArtist = sanitizeFileName(track.artist);
      const safeFileName = `${safeTitle}_${safeArtist}_${Date.now()}.mp3`;
      const fileUri = FileSystem.documentDirectory + safeFileName;

      const fileInfo = await FileSystem.getInfoAsync(fileUri);
      if (fileInfo.exists) {
        if (isMountedRef.current) {
          setDownloadError('File already exists. Please try again for a unique filename.');
          setDownloadStatus('error');
        }
        return;
      }

      const downloadResumable = FileSystem.createDownloadResumable(
        audioUrl,
        fileUri,
        { sessionType: FileSystem.FileSystemSessionType.BACKGROUND },
        (dp) => {
          if (isMountedRef.current && !signal.aborted) {
            const progress = dp.totalBytesWritten / dp.totalBytesExpectedToWrite;
            setDownloadProgress(Math.round(progress * 100));
          }
        }
      );

      const downloadResult = await downloadResumable.downloadAsync();
      if (signal.aborted) return;

      if (downloadResult) {
        await Sharing.shareAsync(downloadResult.uri, {
          mimeType: 'audio/mpeg',
          dialogTitle: `Share ${track.title} by ${track.artist}`,
          UTI: 'public.audio',
        });

        if (isMountedRef.current) {
          setDownloadStatus('success');
          if (downloadTimeoutRef.current) clearTimeout(downloadTimeoutRef.current);
          downloadTimeoutRef.current = setTimeout(() => {
            if (isMountedRef.current) {
              setIsDownloadModalOpen(false);
              downloadTimeoutRef.current = null;
            }
          }, 3000);
        }
      }
    } catch (error) {
      console.error('Download failed:', error);
      if (isMountedRef.current) {
        setDownloadError('Download failed. Please check your internet connection and try again.');
        setDownloadStatus('error');
      }
    }
  };

  const handleCloseDownloadModal = () => {
    if (downloadAbortRef.current) downloadAbortRef.current.abort();
    if (downloadTimeoutRef.current) {
      clearTimeout(downloadTimeoutRef.current);
      downloadTimeoutRef.current = null;
    }
    if (isMountedRef.current) {
      setIsDownloadModalOpen(false);
      setShareMode(false);
    }
  };

  if (!track) return null;

  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (position / duration) * 100)) : 0;

  return (
    <>
      {/* NMusic Floating Liquid Glass Pill Mini-Player */}
      <View style={styles.pillContainer}>
        <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={styles.pillGlassTint} />

        {/* Bottom Progress Line */}
        <View style={styles.bottomProgressTrack}>
          <View style={[styles.bottomProgressFill, { width: `${progressPct}%` }]} />
        </View>

        <TouchableOpacity
          style={styles.pillMainTouch}
          activeOpacity={0.85}
          onPress={() => setIsFullScreenOpen(true)}
        >
          <Image
            source={{ uri: MusicAPI.getOptimalImage(track.images) }}
            style={styles.pillArt}
            contentFit="cover"
          />
          <View style={styles.pillTextBox}>
            <Text style={styles.pillTitle} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={styles.pillArtist} numberOfLines={1}>
              {track.artist}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.pillControls}>
          <TouchableOpacity
            onPress={handlePrevious}
            hitSlop={6}
            style={styles.pillSideBtn}
          >
            <Ionicons name="play-skip-back" size={16} color="#D1D5DB" />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handlePlayPause}
            activeOpacity={0.85}
            style={[
              styles.pillPlayBtn,
              { borderRadius: isPlaying ? 13 : 20 },
            ]}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={17}
              color="#FFFFFF"
              style={!isPlaying ? { marginLeft: 2 } : undefined}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleNext}
            hitSlop={6}
            style={styles.pillSideBtn}
          >
            <Ionicons name="play-skip-forward" size={16} color="#D1D5DB" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Download / Share Modal */}
      <Modal
        visible={isDownloadModalOpen}
        transparent
        animationType="fade"
        onRequestClose={handleCloseDownloadModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.downloadModal}>
            <LinearGradient colors={['#161622', '#1F1F2E']} style={styles.modalGradient}>
              <View style={styles.modalHeader}>
                <Ionicons name="download" size={22} color="#A78BFA" />
                <Text style={styles.modalTitle}>
                  {shareMode ? t('player.share') : t('components.download')}
                </Text>
                <TouchableOpacity style={styles.closeButton} onPress={handleCloseDownloadModal}>
                  <Ionicons name="close" size={20} color="#9CA3AF" />
                </TouchableOpacity>
              </View>
              <View style={styles.modalContent}>
                <View style={styles.trackInfo}>
                  <Image
                    source={{ uri: MusicAPI.getOptimalImage(track.images) }}
                    style={styles.modalAlbumArt}
                    contentFit="cover"
                  />
                  <View style={styles.trackDetails}>
                    <Text style={styles.trackTitle} numberOfLines={1}>
                      {track.title}
                    </Text>
                    <Text style={styles.trackArtist} numberOfLines={1}>
                      {track.artist}
                    </Text>
                  </View>
                </View>
                <View style={styles.statusContainer}>
                  {downloadStatus === 'idle' && (
                    <Text style={styles.statusText}>{t('components.preparing_download')}</Text>
                  )}
                  {downloadStatus === 'downloading' && (
                    <>
                      <ActivityIndicator size="large" color="#A78BFA" style={styles.spinner} />
                      <Text style={styles.statusText}>{t('components.downloading')}</Text>
                      <View style={styles.downloadProgressContainer}>
                        <View style={styles.downloadProgressBar}>
                          <View style={[styles.progressFillBar, { width: `${downloadProgress}%` }]} />
                        </View>
                        <Text style={styles.progressText}>{downloadProgress}%</Text>
                      </View>
                    </>
                  )}
                  {downloadStatus === 'success' && (
                    <>
                      <Ionicons name="checkmark-circle" size={44} color="#A78BFA" style={styles.successIcon} />
                      <Text style={styles.successText}>{t('components.download_complete')}</Text>
                    </>
                  )}
                  {downloadStatus === 'error' && (
                    <>
                      <Ionicons name="alert-circle" size={44} color="#FB7185" style={styles.errorIcon} />
                      <Text style={styles.errorText}>{t('components.download_failed')}</Text>
                      <Text style={styles.errorSubtext}>{downloadError}</Text>
                      <TouchableOpacity
                        style={styles.retryButton}
                        onPress={() => {
                          handleCloseDownloadModal();
                          setTimeout(() => handleShare(), 300);
                        }}
                      >
                        <Text style={styles.retryButtonText}>{t('components.try_again')}</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            </LinearGradient>
          </View>
        </View>
      </Modal>

      <FullScreenPlayer
        isOpen={isFullScreenOpen}
        onClose={() => setIsFullScreenOpen(false)}
        track={track}
        isPlaying={isPlaying}
        onPlayingChange={onPlayingChange}
        position={position}
        duration={duration}
        onSeek={handleSeek}
        volume={volume}
        onVolumeChange={handleVolumeChange}
        isMuted={isMuted}
        onMuteToggle={handleMute}
        onNext={handleNext}
        onPrevious={handlePrevious}
        onShuffle={handleShuffle}
        onShare={handleShare}
        musicQueue={musicQueue}
        onQueueToggle={onQueueToggle}
      />
    </>
  );
}

const styles = StyleSheet.create({
  pillContainer: {
    height: 56,
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 10,
  },
  pillGlassTint: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(18, 18, 28, 0.78)',
  },
  bottomProgressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 22,
    right: 22,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    overflow: 'hidden',
  },
  bottomProgressFill: {
    height: '100%',
    backgroundColor: '#A78BFA',
  },
  pillMainTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  pillArt: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1F1F2E',
  },
  pillTextBox: {
    flex: 1,
    minWidth: 0,
  },
  pillTitle: {
    color: '#F4F4F6',
    fontSize: 13.5,
    fontWeight: '700',
  },
  pillArtist: {
    color: '#9CA3AF',
    fontSize: 11.5,
    marginTop: 1,
  },
  pillControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  pillSideBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillPlayBtn: {
    width: 38,
    height: 38,
    backgroundColor: '#8B5CF6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  downloadModal: {
    width: '85%',
    maxWidth: 360,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  modalGradient: {
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#F4F4F6',
    flex: 1,
    textAlign: 'center',
  },
  closeButton: {
    padding: 5,
  },
  modalContent: {
    paddingVertical: 10,
  },
  trackInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  modalAlbumArt: {
    width: 56,
    height: 56,
    borderRadius: 14,
    marginRight: 12,
  },
  trackDetails: {
    flex: 1,
  },
  trackTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F4F4F6',
    marginBottom: 2,
  },
  trackArtist: {
    fontSize: 13,
    color: '#9CA3AF',
  },
  statusContainer: {
    alignItems: 'center',
    marginTop: 10,
  },
  statusText: {
    fontSize: 14,
    color: '#9CA3AF',
    marginBottom: 10,
  },
  spinner: {
    marginBottom: 10,
  },
  downloadProgressContainer: {
    alignItems: 'center',
    width: '100%',
  },
  downloadProgressBar: {
    width: '100%',
    height: 6,
    backgroundColor: '#2A2A3A',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressFillBar: {
    height: '100%',
    backgroundColor: '#A78BFA',
    borderRadius: 4,
  },
  progressText: {
    fontSize: 13,
    color: '#9CA3AF',
  },
  successIcon: {
    marginBottom: 10,
  },
  successText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#A78BFA',
    marginBottom: 5,
  },
  errorIcon: {
    marginBottom: 10,
  },
  errorText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FB7185',
    marginBottom: 5,
  },
  errorSubtext: {
    fontSize: 13,
    color: '#9CA3AF',
    textAlign: 'center',
    marginBottom: 15,
  },
  retryButton: {
    backgroundColor: '#8B5CF6',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 12,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
});
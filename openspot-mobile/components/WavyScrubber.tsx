import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';

interface WavyScrubberProps {
  progressPct: number;
  isPlaying: boolean;
  onSeekPct: (pct: number) => void;
}

function buildWavePath(playedWidth: number, phase: number, amplitude: number): string {
  const startX = 4;
  const endX = Math.max(startX + 2, playedWidth);
  const midY = 12;
  if (amplitude < 0.08) {
    return `M ${startX} ${midY} L ${endX.toFixed(1)} ${midY}`;
  }
  const parts: string[] = [`M ${startX} ${midY}`];
  const step = 3;
  for (let x = startX + step; x <= endX; x += step) {
    const y = midY + Math.sin(x * 0.24 + phase) * amplitude;
    parts.push(`L ${x.toFixed(1)} ${y.toFixed(2)}`);
  }
  return parts.join(' ');
}

export function WavyScrubber({ progressPct, isPlaying, onSeekPct }: WavyScrubberProps) {
  const widthRef = useRef(300);
  const pctRef = useRef(progressPct);
  const playingRef = useRef(isPlaying);
  const phaseRef = useRef(0);
  const ampRef = useRef(isPlaying ? 3.2 : 0);
  const [dragging, setDragging] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!dragging) {
      pctRef.current = progressPct;
    }
  }, [progressPct, dragging]);

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    let rafId: number | null = null;
    const animate = () => {
      const targetAmp = playingRef.current ? 3.2 : 0;
      ampRef.current += (targetAmp - ampRef.current) * 0.16;
      if (playingRef.current) {
        phaseRef.current -= 0.16;
      }
      setTick((t) => (t + 1) % 10000);
      if (playingRef.current || ampRef.current > 0.08 || dragging) {
        rafId = requestAnimationFrame(animate);
      }
    };
    rafId = requestAnimationFrame(animate);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, dragging]);

  const scrubAt = (x: number) => {
    const w = Math.max(1, widthRef.current);
    const nextPct = Math.max(0, Math.min(100, (x / w) * 100));
    pctRef.current = nextPct;
    onSeekPct(nextPct);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          setDragging(true);
          scrubAt(evt.nativeEvent.locationX);
        },
        onPanResponderMove: (evt) => {
          scrubAt(evt.nativeEvent.locationX);
        },
        onPanResponderRelease: () => {
          setDragging(false);
        },
        onPanResponderTerminate: () => {
          setDragging(false);
        },
      }),
    []
  );

  const clamped = Math.max(0, Math.min(100, pctRef.current));
  const totalWidth = 300;
  const thumbX = 4 + (clamped / 100) * (totalWidth - 8);
  const wavePath = buildWavePath(Math.max(4, thumbX - 4), phaseRef.current, ampRef.current);

  return (
    <View
      onLayout={(e) => {
        widthRef.current = e.nativeEvent.layout.width;
      }}
      {...panResponder.panHandlers}
      style={styles.container}
    >
      <Svg width="100%" height={26} viewBox="0 0 300 24" preserveAspectRatio="none">
        <Line
          x1={Math.min(totalWidth - 4, thumbX + 5)}
          y1={12}
          x2={totalWidth - 4}
          y2={12}
          stroke="rgba(255, 255, 255, 0.2)"
          strokeWidth={3.8}
          strokeLinecap="round"
        />
        <Path
          d={wavePath}
          fill="none"
          stroke="#A78BFA"
          strokeWidth={3.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Rect
          x={thumbX - 2}
          y={4}
          width={4}
          height={16}
          rx={2}
          fill="#DDD6FE"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 30,
    justifyContent: 'center',
  },
});
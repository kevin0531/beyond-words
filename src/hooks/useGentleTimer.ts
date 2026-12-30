import { useEffect, useState } from 'react';

export interface GentleTimerState {
  elapsedSeconds: number;
  progress: number; // 0 to 1
  isOvertime: boolean;
  formattedElapsed: string;
}

export function useGentleTimer(
  startedAt: number | null,
  enabled: boolean,
  targetMinutes: number
): GentleTimerState {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || startedAt === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [startedAt, enabled]);

  if (!enabled || startedAt === null) {
    return {
      elapsedSeconds: 0,
      progress: 0,
      isOvertime: false,
      formattedElapsed: '0:00',
    };
  }

  const elapsedSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const targetSeconds = Math.max(60, targetMinutes * 60);
  const progress = Math.min(1, elapsedSeconds / targetSeconds);
  const isOvertime = elapsedSeconds >= targetSeconds;

  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const formattedElapsed = `${mins}:${String(secs).padStart(2, '0')}`;

  return {
    elapsedSeconds,
    progress,
    isOvertime,
    formattedElapsed,
  };
}

// PURE text formatting shared by the screens.
export const formatSongTime = (sec: number): string => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, '0')}`;
export const formatDuration = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
/** bar.beat.sixteenth, each counted from 1. */
export const formatBarPosition = (step: number, perfBars: number): string => {
  const s = Math.max(0, step);
  return `${(Math.floor(s / 16) % perfBars) + 1}.${(Math.floor(s / 4) % 4) + 1}.${(Math.floor(s) % 4) + 1}`;
};

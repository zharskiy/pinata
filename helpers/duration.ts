export const formatDuration = (ms: number): string => {
  if (!Number.isFinite(ms)) {
    return "";
  }

  const seconds = Math.max(0, Math.floor(ms / 1_000));

  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) {
    return seconds % 60 === 0 ? `${minutes}m` : `${minutes}m ${seconds % 60}s`;
  }

  const hours = Math.floor(minutes / 60);

  return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
};

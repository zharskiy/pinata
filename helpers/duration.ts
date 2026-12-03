const twoDigits = (value: number) => String(value).padStart(2, "0");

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
    return `${minutes}m ${twoDigits(seconds % 60)}s`;
  }

  return `${Math.floor(minutes / 60)}h ${twoDigits(minutes % 60)}m`;
};

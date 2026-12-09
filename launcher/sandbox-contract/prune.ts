export const PRUNE_CONTAINER_SETTINGS = { PI_PRUNE_SIDE: "sandbox" } as const;

export const pruneLaunchSettings = (launchId: string) => ({ PI_PRUNE_LAUNCH: launchId });

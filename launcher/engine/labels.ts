export const LABELS = {
  managed: "pinata.managed",
  install: "pinata.install",
  repoHash: "pinata.repo-hash",
  launchId: "pinata.launch-id",
  imageDigest: "pinata.image-digest",
  relayInputs: "pinata.relay-inputs",
  sessionDir: "pinata.session-dir",
  role: "pinata.role",
  serviceName: "pinata.service-name",
  servicesHash: "pinata.services-hash",
  volumeIdentity: "pinata.volume-identity",
} as const;

type Labels = Record<string, string>;

export const ownedLabels = (install: string) => ({ [LABELS.managed]: "true", [LABELS.install]: install });

export const roleOf = (labels: Labels) => labels[LABELS.role];

export const isSession = (labels: Labels) => roleOf(labels) === "agent";

import type { EgressSettings } from "./files.ts";

/** @deprecated Remove after 2027-06-22: the empty `deny` list that a proxy daemon started by a release before the egress.deny removal needs to accept egress.json. */
export const withOldDaemonFields = (settings: EgressSettings) => ({ ...settings, deny: [] });

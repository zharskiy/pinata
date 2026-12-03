import type { IncomingHttpHeaders } from "node:http";

const HOP_BY_HOP = new Set(["connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"]);

const UPGRADE_HEADERS = new Set(["connection", "upgrade"]);

const PROXY_PREFIX = "proxy-";

const connectionTokens = (headers: IncomingHttpHeaders) =>
  new Set(
    String(headers.connection ?? "")
      .split(",")
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token !== "" && !UPGRADE_HEADERS.has(token)),
  );

const isHopByHop = (name: string, tokens: Set<string>) =>
  HOP_BY_HOP.has(name) || tokens.has(name) || name.startsWith(PROXY_PREFIX);

export const isEndToEnd = (headers: IncomingHttpHeaders, keepUpgrade = false) => {
  const tokens = connectionTokens(headers);

  return (name: string) => {
    const lower = name.toLowerCase();

    return (keepUpgrade && UPGRADE_HEADERS.has(lower)) || !isHopByHop(lower, tokens);
  };
};

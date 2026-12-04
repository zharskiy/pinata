import { errorMessage, isPlainObject } from "../../helpers/index.ts";
import type { Migrator, Origin, Places, Server } from "./migrator.ts";
import { isLoopbackSse, legacySse, sibling, sseSiblings } from "./server.ts";
import { parseJson } from "./text.ts";

export type Entry = { name: string; origin: string; server: Server; notes: string[] };

export type Skipped = { name: string; origin: string; reason: string; present?: true };

type Target = { label: string; text?: string };

type Repaired = { name: string; from: string; to: string };

export type Plan = {
  added: Entry[];
  skipped: Skipped[];
  repaired?: Repaired[];
  text?: string;
  error?: string;
};

type Working = Record<string, string>;

type Parsed = { config: Record<string, unknown>; servers: Record<string, unknown>; indent: string };

const SERVER_NAME = /^[A-Za-z0-9_-]+$/;

const validName = (name: string) => SERVER_NAME.test(name);

const namespace = (name: string) => name.replace(/-/g, "_");

const parseTarget = (target: Target): Parsed | string => {
  const indent = (target.text && /^([ \t]+)\S/m.exec(target.text)?.[1]) || "  ";

  if (target.text === undefined || target.text.trim() === "") {
    return { config: {}, servers: {}, indent };
  }

  try {
    const config: unknown = parseJson(target.text);

    if (!isPlainObject(config) || (config.mcpServers !== undefined && !isPlainObject(config.mcpServers))) {
      return `${target.label}: expected an object with an "mcpServers" object`;
    }

    return { config, servers: isPlainObject(config.mcpServers) ? config.mcpServers : {}, indent };
  } catch (error) {
    return `${target.label}: ${errorMessage(error)}`;
  }
};

const mergeText = (parsed: Parsed, entries: readonly Entry[], repaired: readonly Repaired[]) => {
  const servers = {
    ...parsed.servers,
    ...Object.fromEntries(
      repaired.map(({ name, to }) => [name, { ...(parsed.servers[name] as Server), url: to }]),
    ),
    ...Object.fromEntries(entries.map((entry) => [entry.name, entry.server])),
  };

  return `${JSON.stringify({ ...parsed.config, mcpServers: servers }, null, parsed.indent)}\n`;
};

const SSE_UNSUPPORTED = "uses the legacy SSE transport, which pi does not support";

const sseSkip = (url: string, working: Working | undefined) => {
  if (!isLoopbackSse(url)) {
    return `${SSE_UNSUPPORTED}; add it by hand at its streamable HTTP URL, often ${sibling(url, "mcp")}`;
  }

  const [mcp, stream] = sseSiblings(url);

  return working === undefined
    ? `${SSE_UNSUPPORTED}; run pinata install on your Mac, which finds its streamable HTTP URL (${mcp} or ${stream})`
    : `${SSE_UNSUPPORTED}, and nothing answered at ${mcp} or ${stream}; start the IDE with its MCP server on and run pinata install again`;
};

export const loopbackSseUrls = (origins: readonly Origin[], text: string) => {
  const parsed = parseTarget({ label: "", text });

  if (typeof parsed === "string") {
    return [];
  }

  const servers = [
    ...origins.flatMap((origin) => Object.values(origin.servers)),
    ...Object.values(parsed.servers),
  ];

  return [
    ...new Set(
      servers
        .filter(isPlainObject)
        .filter(legacySse)
        .map((server) => server.url)
        .filter(isLoopbackSse),
    ),
  ];
};

type Candidate = { name: string; origin: string; raw: unknown; note?: string; convert: Migrator["convert"] };

export const planImport = (
  origins: readonly Origin[],
  target: Target,
  places: Places,
  working?: Working,
): Plan => {
  const parsed = parseTarget(target);

  if (typeof parsed === "string") {
    return { added: [], skipped: [], error: parsed };
  }

  const candidates: Candidate[] = origins.flatMap((origin) =>
    Object.entries(origin.servers).map(([name, raw]) => ({
      name,
      origin: origin.label,
      raw,
      note: origin.note,
      convert: origin.convert,
    })),
  );

  const existing = Object.keys(parsed.servers);

  const step = (plan: Plan, candidate: Candidate, index: number): Plan => {
    const { name, origin } = candidate;
    const skip = (reason: string, present = false): Plan => ({
      ...plan,
      skipped: [...plan.skipped, { name, origin, reason, ...(present ? { present: true as const } : {}) }],
    });
    const first = candidates.findIndex((other) => other.name === name);

    if (first < index) {
      return skip(`also defined in ${candidates[first].origin}, which wins`);
    }

    if (!validName(name)) {
      return skip("pi server names use only letters, digits, _ and -");
    }

    const clash = existing.find((other) => namespace(other) === namespace(name));

    if (clash !== undefined) {
      return skip(
        clash === name
          ? `already in ${target.label}, left unchanged`
          : `pi treats it as the same server as "${clash}" in ${target.label}, left unchanged`,
        true,
      );
    }

    const twin = plan.added.find((entry) => namespace(entry.name) === namespace(name));

    if (twin) {
      return skip(`pi treats it as the same server as "${twin.name}", imported above`);
    }

    const { raw } = candidate;
    const converted = isPlainObject(raw) ? candidate.convert(raw, places) : { skip: "is not an object" };

    if ("skip" in converted) {
      return skip(converted.skip);
    }

    const sse = isPlainObject(raw) && legacySse(raw) ? (raw.url as string) : undefined;
    const to = sse === undefined ? undefined : working?.[sse];

    if (sse !== undefined && to === undefined) {
      return skip(sseSkip(sse, working));
    }

    const moved = to === undefined ? [] : [`url ${sse} became ${to}, which answered as an MCP server`];
    const notes = [...converted.notes, ...moved, ...(candidate.note ? [candidate.note] : [])];
    const server = to === undefined ? converted.server : { ...converted.server, url: to };

    return { ...plan, added: [...plan.added, { name, origin, server, notes }] };
  };

  const plan = candidates.reduce<Plan>(step, { added: [], skipped: [] });
  const repaired = Object.entries(parsed.servers).flatMap(([name, server]): Repaired[] => {
    if (!isPlainObject(server) || !legacySse(server)) {
      return [];
    }

    const to = working?.[server.url as string];

    return to === undefined ? [] : [{ name, from: server.url as string, to }];
  });

  if (plan.added.length === 0 && repaired.length === 0) {
    return plan;
  }

  return {
    ...plan,
    ...(repaired.length > 0 ? { repaired } : {}),
    text: mergeText(parsed, plan.added, repaired),
  };
};

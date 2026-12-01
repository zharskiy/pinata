import type { Conversion, Migrator, Origin, Places, Server } from "./migrator.ts";
import { isLoopbackSse, isPlainObject, legacySse, sibling, sseSiblings } from "./server.ts";
import { errorText, parseJson } from "./text.ts";

export type Entry = { name: string; origin: string; server: Server; notes: string[] };

export type Skipped = { name: string; origin: string; reason: string; present?: true };

type Target = { label: string; text?: string };

type Repaired = { name: string; from: string; to: string; disabled?: true };

type Repair = Repaired & { server: Server };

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
    return `${target.label}: ${errorText(error)}`;
  }
};

const repairServer = (server: Server, url: string, enable: boolean): Server => {
  const { enabled, ...rest } = server;

  return enable ? { ...rest, url } : { ...server, url };
};

const mergeText = (parsed: Parsed, entries: readonly Entry[], repaired: readonly Repair[]) => {
  const servers = {
    ...parsed.servers,
    ...Object.fromEntries(repaired.map(({ name, server }) => [name, server])),
    ...Object.fromEntries(entries.map((entry) => [entry.name, entry.server])),
  };

  return `${JSON.stringify({ ...parsed.config, mcpServers: servers }, null, parsed.indent)}\n`;
};

const SSE_UNSUPPORTED = "uses the legacy SSE transport, which pi does not support";

const settleSse = (
  converted: Extract<Conversion, { server: Server }>,
  working: Working | undefined,
): { server: Server; notes: string[] } => {
  const { server, notes, sse } = converted;

  if (sse === undefined) {
    return { server, notes };
  }

  const url = isLoopbackSse(sse) ? working?.[sse] : undefined;

  if (url !== undefined) {
    return {
      server: { ...server, url },
      notes: [...notes, `url ${sse} became ${url}, which answered as an MCP server`],
    };
  }

  const disabled = { ...server, enabled: false };

  if (!isLoopbackSse(sse)) {
    return {
      server: disabled,
      notes: [
        ...notes,
        `${SSE_UNSUPPORTED}, so it was added disabled; set its url to the server's streamable HTTP URL, often ${sibling(sse, "mcp")}, then remove "enabled": false`,
      ],
    };
  }

  const [mcp, stream] = sseSiblings(sse);
  const note =
    working === undefined
      ? `${SSE_UNSUPPORTED}, so it was added disabled; run pinata install on your Mac, which finds its streamable HTTP URL (${mcp} or ${stream}), or set the url by hand and remove "enabled": false`
      : `${SSE_UNSUPPORTED}, and nothing answered at ${mcp} or ${stream}, so it was added disabled; start the app that serves it (a JetBrains IDE with its MCP server on) and run pinata install again`;

  return { server: disabled, notes: [...notes, note] };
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

    const converted = isPlainObject(candidate.raw)
      ? candidate.convert(candidate.raw, places)
      : { skip: "is not an object" };

    if ("skip" in converted) {
      return skip(converted.skip);
    }

    const settled = settleSse(converted, working);
    const notes = candidate.note ? [...settled.notes, candidate.note] : settled.notes;

    return { ...plan, added: [...plan.added, { name, origin, server: settled.server, notes }] };
  };

  const enabledAt = (name: string, url: string) => {
    const candidate = candidates.find((other) => other.name === name);
    const converted =
      candidate !== undefined && isPlainObject(candidate.raw)
        ? candidate.convert(candidate.raw, places)
        : undefined;

    if (converted === undefined || "skip" in converted) {
      return false;
    }

    const { server } = settleSse(converted, working);

    return server.url === url && server.enabled !== false;
  };

  const plan = candidates.reduce<Plan>(step, { added: [], skipped: [] });
  const repairs = Object.entries(parsed.servers).flatMap(([name, server]): Repair[] => {
    if (!isPlainObject(server) || !legacySse(server) || !isLoopbackSse(server.url)) {
      return [];
    }

    const to = working?.[server.url];

    if (to === undefined) {
      return [];
    }

    const fixed = repairServer(server, to, enabledAt(name, to));
    const disabled = fixed.enabled === false ? { disabled: true as const } : {};

    return [{ name, from: server.url, to, ...disabled, server: fixed }];
  });
  const repaired = repairs.map(({ server, ...repair }) => repair);

  if (plan.added.length === 0 && repaired.length === 0) {
    return plan;
  }

  return {
    ...plan,
    ...(repaired.length > 0 ? { repaired } : {}),
    text: mergeText(parsed, plan.added, repairs),
  };
};

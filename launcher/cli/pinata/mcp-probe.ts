import { request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { sseSiblings } from "../../../common/mcp-migrate/index.ts";
import { isJsonObject } from "../../shared/index.ts";
import { launcherVersion } from "../versions.ts";

const LIMIT_MS = 1500;

const MAX_BODY = 64 * 1024;

const PROTOCOL_VERSION = "2025-03-26";

type Answer = { session?: string; message: unknown };

const dial = <T>(
  url: URL,
  method: string,
  headers: OutgoingHttpHeaders,
  limit: number,
  read: (response: IncomingMessage, settle: (value: T | undefined) => void) => void,
  body?: string,
) =>
  new Promise<T | undefined>((resolve) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      {
        host: url.hostname.replace(/^\[(.*)\]$/, "$1"),
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        agent: false,
        headers: { ...headers, Host: url.host },
      },
      (response) => read(response, settle),
    );
    const timer = setTimeout(() => settle(undefined), limit);

    function settle(value: T | undefined) {
      clearTimeout(timer);
      resolve(value);
      request.destroy();
    }

    request.on("error", () => settle(undefined));
    request.end(body);
  });

const REQUEST_ID = 1;

const answered = (message: unknown) =>
  isJsonObject(message) &&
  message.id === REQUEST_ID &&
  isJsonObject(message.result) &&
  typeof message.result.protocolVersion === "string" &&
  isJsonObject(message.result.serverInfo);

const parse = (data: string): unknown => {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
};

const eventData = (event: string) =>
  event
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");

const firstMessage = (type: string, text: string, ended: boolean) => {
  if (!type.includes("text/event-stream")) {
    return ended ? (parse(text) ?? null) : undefined;
  }

  const events = text.replace(/\r\n?/g, "\n").split("\n\n");
  const hit = (ended ? events : events.slice(0, -1)).map(eventData).map(parse).find(answered);

  return hit ?? (ended ? null : undefined);
};

const readAnswer = (response: IncomingMessage, settle: (value: Answer | undefined) => void) => {
  if (response.statusCode !== 200) {
    settle(undefined);

    return;
  }

  const type = response.headers["content-type"] ?? "";
  const session = response.headers["mcp-session-id"];
  const answer = (message: unknown) => ({ ...(typeof session === "string" ? { session } : {}), message });
  const chunks: Buffer[] = [];

  response.on("data", (chunk: Buffer) => {
    chunks.push(chunk);

    const text = Buffer.concat(chunks).toString("utf8");
    const full = text.length >= MAX_BODY;
    const message = firstMessage(type, text.slice(0, MAX_BODY), full);

    if (message !== undefined) {
      settle(answer(message));
    }
  });
  response.on("end", () => settle(answer(firstMessage(type, Buffer.concat(chunks).toString("utf8"), true))));
};

const initialize = async () =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: REQUEST_ID,
    method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "pinata", version: await launcherVersion().catch(() => "unknown") },
    },
  });

const closeSession = (url: URL, session: string, limit: number) =>
  dial<true>(
    url,
    "DELETE",
    { "Mcp-Session-Id": session, "Mcp-Protocol-Version": PROTOCOL_VERSION },
    limit,
    (response, settle) => {
      response.resume();
      response.on("end", () => settle(true));
    },
  );

export const probeMcp = async (url: string, limit = LIMIT_MS) => {
  try {
    const target = new URL(url);
    const answer = await dial<Answer>(
      target,
      "POST",
      { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      limit,
      readAnswer,
      await initialize(),
    );

    if (!answered(answer?.message)) {
      return false;
    }

    if (answer?.session !== undefined) {
      await closeSession(target, answer.session, limit);
    }

    return true;
  } catch {
    return false;
  }
};

const firstWorking = (candidates: string[], limit: number) =>
  candidates.reduce<Promise<string | undefined>>(
    async (found, candidate) => (await found) ?? ((await probeMcp(candidate, limit)) ? candidate : undefined),
    Promise.resolve(undefined),
  );

export const workingUrls = async (urls: string[], limit = LIMIT_MS): Promise<Record<string, string>> => {
  const hits = await Promise.all(
    urls.map(async (url) => {
      const hit = await firstWorking(sseSiblings(url), limit);

      return hit === undefined ? [] : [[url, hit] as const];
    }),
  );

  return Object.fromEntries(hits.flat());
};

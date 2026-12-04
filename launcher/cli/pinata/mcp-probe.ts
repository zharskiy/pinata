import { request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { sseSiblings } from "../../../common/mcp-migrate/index.ts";
import { isPlainObject, KIB, parseJsonOrUndefined } from "../../../helpers/index.ts";
import { dialHost } from "../../shared/index.ts";
import { launcherVersion } from "../core/versions.ts";

const LIMIT_MS = 1500;

const MAX_BODY = 64 * KIB;

const PROTOCOL_VERSION = "2025-03-26";

const STATELESS_VERSION = "2026-07-28";

const STATELESS_HEADERS = { "Mcp-Protocol-Version": STATELESS_VERSION, "Mcp-Method": "server/discover" };

type Answer = { status?: number; session?: string; message: unknown };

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
        host: dialHost(url.hostname),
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

const replied = (message: unknown) =>
  isPlainObject(message) &&
  message.id === REQUEST_ID &&
  (isPlainObject(message.result) || isPlainObject(message.error));

const answered = (message: unknown) =>
  isPlainObject(message) &&
  message.id === REQUEST_ID &&
  isPlainObject(message.result) &&
  typeof message.result.protocolVersion === "string" &&
  isPlainObject(message.result.serverInfo);

const discovered = (message: unknown) =>
  isPlainObject(message) &&
  message.id === REQUEST_ID &&
  isPlainObject(message.result) &&
  isPlainObject(message.result.capabilities) &&
  Array.isArray(message.result.supportedVersions) &&
  message.result.supportedVersions.includes(STATELESS_VERSION);

const rejected = ({ status, message }: Answer) =>
  isPlainObject(message) &&
  message.jsonrpc === "2.0" &&
  isPlainObject(message.error) &&
  typeof message.error.code === "number" &&
  typeof message.error.message === "string" &&
  (status === 400 || message.id === REQUEST_ID);

const eventData = (event: string) =>
  event
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).replace(/^ /, ""))
    .join("\n");

const firstMessage = (type: string, text: string, ended: boolean) => {
  if (!type.includes("text/event-stream")) {
    return ended ? (parseJsonOrUndefined(text) ?? null) : undefined;
  }

  const events = text.replace(/\r\n?/g, "\n").split("\n\n");
  const hit = (ended ? events : events.slice(0, -1)).map(eventData).map(parseJsonOrUndefined).find(replied);

  return hit ?? (ended ? null : undefined);
};

const readAnswer = (response: IncomingMessage, settle: (value: Answer | undefined) => void) => {
  if (response.statusCode !== 200 && response.statusCode !== 400) {
    settle(undefined);

    return;
  }

  const type = response.headers["content-type"] ?? "";
  const session = response.headers["mcp-session-id"];
  const answer = (message: unknown) => ({
    status: response.statusCode,
    ...(typeof session === "string" ? { session } : {}),
    message,
  });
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

const clientInfo = async () => ({ name: "pinata", version: await launcherVersion().catch(() => "unknown") });

const initialize = async () =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: REQUEST_ID,
    method: "initialize",
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: await clientInfo() },
  });

const discover = async () =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: REQUEST_ID,
    method: "server/discover",
    params: {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": STATELESS_VERSION,
        "io.modelcontextprotocol/clientInfo": await clientInfo(),
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  });

const post = (url: URL, limit: number, body: string, headers: OutgoingHttpHeaders = {}) =>
  dial<Answer>(
    url,
    "POST",
    { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    limit,
    readAnswer,
    body,
  );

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
    const started = Date.now();
    const answer = await post(target, limit, await initialize());

    if (answer !== undefined && rejected(answer)) {
      const left = limit - (Date.now() - started);
      const found = await post(target, left, await discover(), STATELESS_HEADERS);

      return found?.status === 200 && discovered(found.message);
    }

    if (answer?.status !== 200 || !answered(answer.message)) {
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

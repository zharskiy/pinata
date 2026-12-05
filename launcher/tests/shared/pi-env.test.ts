import { describe, expect, it } from "vitest";
import { isLauncherSetVariable } from "../../shared/index.ts";

describe("isLauncherSetVariable", () => {
  it.each([
    "PI_CODING_AGENT_DIR",
    "BASH_ENV",
    "HTTPS_PROXY",
    "https_proxy",
    "Https_Proxy",
    "no_proxy",
    "ALL_PROXY",
    "NODE_USE_ENV_PROXY",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "REQUESTS_CA_BUNDLE",
    "GIT_SSL_CAINFO",
    "PINATA",
    "PINATA_AWAIT_HANDOVER",
    "PINATA_LAUNCH_ID",
    "PINATA_STATUS",
    "PI_PRUNE_SIDE",
    "PI_UPDATE_NOTICE_JSON",
    "PI_SELF_UPDATE_COMMAND",
    "GIT_TERMINAL_PROMPT",
    "HOME",
    "PATH",
    "PWD",
  ])("is true for %s", (name) => {
    expect(isLauncherSetVariable(name)).toBe(true);
  });

  it.each([
    "TERM",
    "LANG",
    "COLORTERM",
    "TMUX",
    "EDITOR",
    "path",
    "ssl_cert_file",
    "PINATA_TRUST_HASH",
    "JAVA_TOOL_OPTIONS",
    "PINATA_PROXY_TOKEN",
    "PINATA_PROXY_HOST",
    "PINATA_PROXY_PORT",
    "GITLAB_TOKEN",
    "GITLAB_HOST",
  ])("is false for %s", (name) => {
    expect(isLauncherSetVariable(name)).toBe(false);
  });
});

import type { CredentialRule, DeriveConfig } from "../config/index.ts";
import type { CommandRunner, HostMcpRoute, JsonObject } from "../shared/index.ts";

export type { JsonObject } from "../shared/index.ts";

export interface HostPiFiles {
  agentDir: string;
  auth?: JsonObject;
  models?: JsonObject;
  mcp?: JsonObject;
  settings?: JsonObject;
  notices?: string[];
}

interface ProviderHostEntry {
  hosts: string[];
  envVars?: string[];
}

export type ProviderHosts = Record<string, ProviderHostEntry>;

export interface ToolsInput {
  env: Record<string, string | undefined>;
  runner: CommandRunner;
  excludedRoots: string[];
}

export interface GitIdentity {
  name?: string;
  email?: string;
}

export interface DerivedTools {
  git: GitIdentity;
}

export interface ToolsSection {
  value: DerivedTools;
  notices: string[];
}

export interface DeriveInput {
  files: HostPiFiles;
  tools?: ToolsSection;
  providerHosts: ProviderHosts;
  manual: CredentialRule[];
  hostMcp?: string[];
  salt: string;
  env: Record<string, string | undefined>;
  derive: DeriveConfig;
}

interface DerivedFiles {
  "auth.json": JsonObject;
  "models.json": JsonObject;
  "mcp.json": JsonObject;
}

export interface DerivedSandboxPi {
  rules: CredentialRule[];
  hosts: string[];
  files: DerivedFiles;
  tools: DerivedTools;
  oauthServers: McpOAuthServer[];
  notices: string[];
  hostMcp: HostMcpRoute[];
}

export interface HostPi {
  command: string[];
  hostJob: string[];
  version: string;
  packageDir: string;
  location: string;
}

export interface McpOAuthServer {
  name: string;
  url: string;
}

import type { CredentialRule } from "../config/index.ts";
import { deriveAuth } from "./derive-auth.ts";
import { deriveMcp } from "./derive-mcp.ts";
import { deriveModels } from "./derive-models.ts";
import { endpointKey } from "./endpoints.ts";
import { objectOr } from "./json.ts";
import { mergeSections } from "./rules.ts";
import type { DerivedSandboxPi, DeriveInput } from "./types.ts";

const keptDerived = (derived: CredentialRule[], manual: CredentialRule[]) => {
  const manualHosts = new Set(manual.map((rule) => rule.host.toLowerCase()));

  return derived.filter((rule) => !manualHosts.has(rule.host));
};

export const deriveSandboxPi = (input: DeriveInput): DerivedSandboxPi => {
  const context = { salt: input.salt, agentDir: input.files.agentDir };
  const models = objectOr(input.files.models);
  const providers = objectOr(models.providers);
  const auth = deriveAuth(context, {
    auth: objectOr(input.files.auth),
    modelsProviders: providers,
    providerHosts: input.providerHosts,
    env: input.env,
  });
  const modelsSection = deriveModels(context, { ...models, providers }, input.providerHosts);
  const manual = input.manual;
  const mcp = deriveMcp(context, objectOr(input.files.mcp), auth.credentials, input.hostMcp ?? [], manual);
  const gitIdentity = input.gitIdentity ?? { value: {}, notices: [] };
  const sections = mergeSections<unknown>([auth, modelsSection, mcp]);
  const derived = keptDerived(sections.rules, manual);
  const notices = [...(input.files.notices ?? []), ...sections.notices, ...gitIdentity.notices];

  return {
    rules: [...derived, ...manual],
    hosts: [...new Set(derived.map(endpointKey))],
    files: {
      "auth.json": auth.value,
      "models.json": modelsSection.value,
      "mcp.json": mcp.value,
    },
    gitIdentity: gitIdentity.value,
    oauthServers: derived.flatMap((rule) =>
      "mcpOAuth" in rule.secret ? [{ name: rule.secret.mcpOAuth.server, url: rule.secret.mcpOAuth.url }] : [],
    ),
    notices: [...new Set(notices)],
    hostMcp: mcp.routes,
  };
};

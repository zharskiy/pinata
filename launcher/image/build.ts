import { readFile } from "node:fs/promises";
import type { SandboxConfig } from "../config/index.ts";
import { errorMessage, LauncherError, shortHash, stableHash } from "../shared/index.ts";
import { type BuildContextInput, buildInContext, imageAsset } from "./context.ts";
import { sandboxDockerfile } from "./dockerfile.ts";
import { caFiles, JDK_NET_PROPERTIES, jdkNetProperties, TRUST_SCRIPT } from "./trust.ts";

interface InputsSource {
  config: SandboxConfig;
  piVersion: string;
  env?: Record<string, string | undefined>;
  trustPem?: string;
  proxyCaPem?: string;
}

export interface SandboxInputs {
  tag: string;
  args: Record<string, string>;
  files: Record<string, string>;
}

const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

const PI_PACKAGE = "@earendil-works/pi-coding-agent";

const TAG_PREFIX = "pinata-sandbox:";

const COPIED_ASSETS = [TRUST_SCRIPT, "entrypoint.sh", "bash-env.sh", "forwarder.mjs"];

const checkedVersion = (name: string, value: string) => {
  if (!VERSION_PATTERN.test(value)) {
    throw new LauncherError(`image: invalid ${name} version "${value}"`);
  }

  return value;
};

const sortedUnique = (entries: string[] = []) => [...new Set(entries)].sort();

const assetFiles = async () => {
  const texts = await Promise.all(COPIED_ASSETS.map((name) => readFile(imageAsset(name), "utf8")));

  return Object.fromEntries(COPIED_ASSETS.map((name, index) => [name, texts[index] ?? ""]));
};

export const sandboxInputs = async (source: InputsSource): Promise<SandboxInputs> => {
  const { image } = source.config;
  const args = {
    PI_VERSION: checkedVersion("pi", source.piVersion),
    PINATA_PACKAGES: sortedUnique(image.packages).join(" "),
    PINATA_NPM_GLOBAL: sortedUnique(image.npmGlobal).join(" "),
  };
  const files = {
    Dockerfile: await sandboxDockerfile(image.dockerfile, source.env?.HOME || undefined),
    ...(await assetFiles()),
    [JDK_NET_PROPERTIES]: jdkNetProperties(),
    ...(await caFiles({ proxyCaPem: source.proxyCaPem, extraPem: source.trustPem })),
  };

  return { tag: `${TAG_PREFIX}${shortHash(stableHash({ args, files }))}`, args, files };
};

const unpublishedPi = (version: string) => (error: unknown) => {
  const message = errorMessage(error);

  throw message.includes(`No matching version found for ${PI_PACKAGE}@${version}`)
    ? new LauncherError(
        message,
        `the host pi is version ${version}, which the npm registry does not have; install a published pi on the host`,
      )
    : error;
};

export const buildSandboxImage = (input: BuildContextInput, inputs: SandboxInputs) =>
  buildInContext(input, inputs).catch(unpublishedPi(inputs.args.PI_VERSION));

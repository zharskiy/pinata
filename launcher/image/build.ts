import { readFile } from "node:fs/promises";
import { errorMessage } from "../../shared/helpers/index.ts";
import type { SandboxConfig } from "../config/index.ts";
import { isSafeVersion, LauncherError, shortHash, stableHash } from "../shared/index.ts";
import { type BuildContextInput, buildInContext, type ContextBuild, imageAsset } from "./context.ts";
import { sandboxDockerfile } from "./dockerfile.ts";
import { lockFiles, PI_PACKAGE } from "./lockfile.ts";
import { caFiles, JDK_NET_PROPERTIES, jdkNetProperties, TRUST_SCRIPT } from "./trust.ts";

interface InputsSource {
  config: SandboxConfig;
  piVersion: string;
  env?: Record<string, string | undefined>;
  trustPem?: string;
  proxyCaPem?: string;
}

const TAG_PREFIX = "pinata-sandbox:";

const COPIED_ASSETS = [TRUST_SCRIPT, "entrypoint.sh", "bash-env.sh", "forwarder.mjs"];

const checkedPiVersion = (version: string) => {
  if (!isSafeVersion(version)) {
    throw new LauncherError(`image: invalid pi version "${version}"`);
  }

  return version;
};

const sortedUnique = (entries: string[] = []) => [...new Set(entries)].sort();

const assetFiles = async () => {
  const texts = await Promise.all(COPIED_ASSETS.map((name) => readFile(imageAsset(name), "utf8")));

  return Object.fromEntries(COPIED_ASSETS.map((name, index) => [name, texts[index] ?? ""]));
};

export const sandboxInputs = async (source: InputsSource): Promise<ContextBuild> => {
  const { image } = source.config;
  const home = source.env?.HOME || undefined;
  const args = {
    PI_VERSION: checkedPiVersion(source.piVersion),
    PINATA_PACKAGES: sortedUnique(image.packages).join(" "),
    PINATA_NPM_GLOBAL: sortedUnique(image.npmGlobal).join(" "),
  };
  const files = {
    Dockerfile: await sandboxDockerfile(image.dockerfile, home),
    ...(await assetFiles()),
    [JDK_NET_PROPERTIES]: jdkNetProperties(),
    ...(await caFiles({ proxyCaPem: source.proxyCaPem, extraPem: source.trustPem })),
    ...(await lockFiles(image, home, args.PI_VERSION)),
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

export const buildSandboxImage = (input: BuildContextInput, inputs: ContextBuild) =>
  buildInContext(input, inputs, unpublishedPi(inputs.args.PI_VERSION));

import { errorMessage } from "../../shared/helpers/index.ts";
import { parentProxyOf } from "../config/index.ts";
import { LauncherError } from "../shared/index.ts";

interface BuildProxy {
  args: Record<string, string>;
  failure: (error: unknown) => never;
}

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];

const CREDENTIALS_HINT =
  "the parent proxy needs credentials, which an image build cannot use without writing them into the image, so the build ran without it; build once on a network whose proxy needs no credentials, and later launches reuse that image until pi, pinata's image files, the CAs or the image keys change";

const rethrown = (error: unknown): never => {
  throw error;
};

const credentialsHinted = (error: unknown): never => {
  const ownHint = error instanceof LauncherError ? error.hint : undefined;
  const hint = ownHint === undefined ? CREDENTIALS_HINT : `${ownHint}; ${CREDENTIALS_HINT}`;

  throw new LauncherError(errorMessage(error), hint);
};

const urlHost = (host: string, hostAlias: string) => {
  const reachable = LOOPBACK_HOSTS.includes(host) ? hostAlias : host;

  return reachable.includes(":") ? `[${reachable}]` : reachable;
};

export const buildProxy = (env: Record<string, string | undefined>, hostAlias: string): BuildProxy => {
  const target = parentProxyOf(env);

  if (target === undefined || "unsupported" in target) {
    return { args: {}, failure: rethrown };
  }

  if (target.hasCredentials) {
    return { args: {}, failure: credentialsHinted };
  }

  const url = `http://${urlHost(target.host, hostAlias)}:${target.port}`;
  const noProxy = target.noProxy.join(",");
  const args = {
    HTTP_PROXY: url,
    http_proxy: url,
    HTTPS_PROXY: url,
    https_proxy: url,
    ...(noProxy === "" ? {} : { NO_PROXY: noProxy, no_proxy: noProxy }),
  };

  return { args, failure: rethrown };
};

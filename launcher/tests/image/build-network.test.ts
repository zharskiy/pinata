import { describe, expect, it } from "vitest";
import type { BuildOptions } from "../../backend/index.ts";
import { ensureSandboxImage } from "../../image/index.ts";
import { LauncherError } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { tempDir as sharedTempDir } from "../support/temp-dir.ts";

const PACKAGE_ARGS = { PI_VERSION: "1.5.0", PINATA_PACKAGES: "", PINATA_NPM_GLOBAL: "" };

const tempDir = () => sharedTempDir("network");

const recordingBackend = () => {
  const fake = createFakeBackend();
  const buildArgs: Array<Record<string, string> | undefined> = [];
  const backend = {
    ...fake.backend,
    buildImage: async (contextDir: string, tag: string, options?: BuildOptions) => {
      buildArgs.push(options?.args);

      return fake.backend.buildImage(contextDir, tag, options);
    },
  };

  return { backend, buildArgs, fake };
};

describe("image build network", () => {
  it("takes the proxy from the launcher env", async () => {
    const recording = recordingBackend();

    await ensureSandboxImage({
      backend: recording.backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env: { https_proxy: "http://proxy.corp.example:8080", NO_PROXY: "internal.example" },
    });

    expect(recording.buildArgs[0]).toEqual({
      HTTP_PROXY: "http://proxy.corp.example:8080",
      http_proxy: "http://proxy.corp.example:8080",
      HTTPS_PROXY: "http://proxy.corp.example:8080",
      https_proxy: "http://proxy.corp.example:8080",
      NO_PROXY: "internal.example",
      no_proxy: "internal.example",
      ...PACKAGE_ARGS,
    });
  });

  it.each([
    ["http://127.0.0.1:3128", "http://host.lima.internal:3128"],
    ["http://localhost:3128/", "http://host.lima.internal:3128"],
    ["http://[::1]:3128", "http://host.lima.internal:3128"],
    ["http://proxy.corp.example", "http://proxy.corp.example:80"],
  ])(
    "gives the build the runtime's parent proxy %s, a loopback one pointed at the host",
    async (local, reachable) => {
      const recording = recordingBackend();

      await ensureSandboxImage({
        backend: recording.backend,
        config: sandboxConfig(),
        piVersion: "1.5.0",
        stateDir: await tempDir(),
        env: { HTTPS_PROXY: local, HTTP_PROXY: "http://other.corp.example:8080" },
      });

      expect(recording.buildArgs[0]).toEqual({
        HTTPS_PROXY: reachable,
        https_proxy: reachable,
        HTTP_PROXY: reachable,
        http_proxy: reachable,
        ...PACKAGE_ARGS,
      });
    },
  );

  it.each([
    [{ HTTPS_PROXY: "127.0.0.1:3128" }],
    [{ HTTPS_PROXY: "socks5://127.0.0.1:1080" }],
    [{ HTTP_PROXY: "http://dev:hunter2@proxy.corp.example:8080" }],
  ])("builds without a proxy where the runtime uses none: %o", async (env) => {
    const recording = recordingBackend();

    await ensureSandboxImage({
      backend: recording.backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env,
    });

    expect(recording.buildArgs[0]).toEqual(PACKAGE_ARGS);
  });

  it("uses the lower-case https_proxy when HTTPS_PROXY is empty, as the runtime does", async () => {
    const recording = recordingBackend();

    await ensureSandboxImage({
      backend: recording.backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env: { HTTPS_PROXY: "", https_proxy: "http://127.0.0.1:3128" },
    });

    expect(recording.buildArgs[0]).toMatchObject({ HTTPS_PROXY: "http://host.lima.internal:3128" });
  });

  it("sends no proxy build args without a parent proxy", async () => {
    const recording = recordingBackend();

    await ensureSandboxImage({
      backend: recording.backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env: {},
    });

    expect(recording.buildArgs).toEqual([PACKAGE_ARGS]);
  });

  it("builds without the parent proxy when it needs credentials, which a build cannot use without baking them in", async () => {
    const recording = recordingBackend();

    await ensureSandboxImage({
      backend: recording.backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env: { HTTPS_PROXY: "http://dev:hunter2@proxy.corp.example:8080" },
    });

    expect(recording.buildArgs).toEqual([PACKAGE_ARGS]);
  });

  it("keeps a failed build's message behind a credentialed proxy and hints at a network without one, never echoing the credentials", async () => {
    const recording = recordingBackend();
    const backend = {
      ...recording.backend,
      buildImage: async () => Promise.reject(new LauncherError("engine: could not resolve deb.debian.org")),
    };
    const failure = ensureSandboxImage({
      backend,
      config: sandboxConfig(),
      piVersion: "1.5.0",
      stateDir: await tempDir(),
      env: { HTTPS_PROXY: "http://dev:hunter2@proxy.corp.example:8080" },
    });

    await expect(failure).rejects.toThrow("engine: could not resolve deb.debian.org");
    await expect(failure).rejects.toMatchObject({
      hint: expect.stringMatching(
        /^the parent proxy needs credentials, .*so the build ran without it; build once on a network whose proxy needs no credentials/,
      ),
    });
    await expect(failure).rejects.not.toThrow(/hunter2/);
    await expect(failure.catch((error: LauncherError) => error.hint)).resolves.not.toMatch(/hunter2/);
  });

  it("reuses the image behind a credentialed proxy without building", async () => {
    const recording = recordingBackend();
    const stateDir = await tempDir();
    const input = { backend: recording.backend, config: sandboxConfig(), piVersion: "1.5.0", stateDir };

    await ensureSandboxImage({ ...input, env: {} });

    await ensureSandboxImage({
      ...input,
      env: { HTTPS_PROXY: "http://dev:hunter2@proxy.corp.example:8080" },
    });

    expect(recording.buildArgs).toHaveLength(1);
  });
});

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SandboxConfig } from "../../config/index.ts";
import { installIdOf } from "../../engine/index.ts";
import { buildSandboxImage, sandboxInputs } from "../../image/build.ts";
import { LauncherError } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { rejectionOf } from "../support/rejection.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { tempDir, writeText } from "../support/temp-dir.ts";

type ImageConfig = SandboxConfig["image"];

const configWith = (image: Partial<ImageConfig>) => sandboxConfig({ image });

const inputsWith = (
  image: Partial<ImageConfig> = {},
  extra: { proxyCaPem?: string; trustPem?: string } = {},
) => sandboxInputs({ config: configWith(image), piVersion: "1.5.0", ...extra });

const certificate = (body: string) => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;

const pemFile = async (text: string) => {
  const path = join(tempDir("build-ca"), "ca.pem");

  await writeText(path, text);

  return path;
};

const userFile = async (text: string) => {
  const path = join(tempDir("build-user"), "extra.Dockerfile");

  await writeText(path, text);

  return path;
};

const PNPM_HASH = "ab".repeat(64);

const LOCKFILE = [
  "lockfileVersion: '9.0'",
  "",
  "packages:",
  "",
  "  '@earendil-works/pi-coding-agent@1.5.0':",
  `    resolution: {integrity: sha512-${"A".repeat(86)}==}`,
  "",
].join("\n");

const lockfileWith = async (text: string) => {
  const folder = tempDir("build-lock");

  await writeText(
    join(folder, "package.json"),
    JSON.stringify({ packageManager: `pnpm@10.0.0+sha512.${PNPM_HASH}` }),
  );
  await writeText(join(folder, "pnpm-lock.yaml"), text);

  return join(folder, "pnpm-lock.yaml");
};

describe("sandboxInputs", () => {
  it("puts the Dockerfile, the sandbox scripts and the JDK net.properties into the context", async () => {
    const inputs = await inputsWith();

    expect(Object.keys(inputs.files).sort()).toEqual([
      "Dockerfile",
      "bash-env.sh",
      "entrypoint.sh",
      "forwarder.mjs",
      "jdk-net.properties",
      "trust-jdk.sh",
    ]);
    expect(inputs.files["entrypoint.sh"]).toContain("sleep infinity");
    expect(inputs.files["bash-env.sh"]).toContain("command_not_found_handle");
    expect(inputs.files["forwarder.mjs"]).toContain("node:net");
  });

  it("puts the lockfile and its package.json under lock/, which the context holds even when image.lockfile is not set", async () => {
    const inputs = await inputsWith({ lockfile: await lockfileWith(LOCKFILE) });

    expect(Object.keys(inputs.files).filter((name) => name.startsWith("lock/"))).toEqual([
      "lock/pnpm-lock.yaml",
      "lock/package.json",
    ]);
    expect(inputs.files["lock/pnpm-lock.yaml"]).toBe(LOCKFILE);
    expect(inputs.args).toEqual({ PI_VERSION: "1.5.0", PINATA_PACKAGES: "", PINATA_NPM_GLOBAL: "" });
    expect(Object.keys((await inputsWith()).files).filter((name) => name.startsWith("lock/"))).toEqual([]);
  });

  it("refuses a lockfile that does not lock the host pi before anything is built", async () => {
    const lockfile = await lockfileWith(LOCKFILE);

    await expect(sandboxInputs({ config: configWith({ lockfile }), piVersion: "1.6.0" })).rejects.toThrow(
      "locks @earendil-works/pi-coding-agent 1.5.0, and the host pi is 1.6.0",
    );
  });

  it("writes the sandbox proxy into the JDK net.properties fragment", async () => {
    expect((await inputsWith()).files["jdk-net.properties"]).toBe(
      [
        "http.proxyHost=pinata-proxy",
        "http.proxyPort=3128",
        "https.proxyHost=pinata-proxy",
        "https.proxyPort=3128",
        "http.nonProxyHosts=localhost|127.*|[::1]|pinata-proxy",
        "",
      ].join("\n"),
    );
  });

  it("puts the proxy CA and every extra CA into their own folders, one certificate per file", async () => {
    const proxyCaPem = await pemFile(`${certificate("proxy")}\n`);
    const trustPem = await pemFile(
      `${certificate("first")}\nnoise\n${certificate("second")}\n${certificate("first")}\n`,
    );
    const inputs = await inputsWith({}, { proxyCaPem, trustPem });
    const certificates = Object.entries(inputs.files).filter(([name]) => name.endsWith(".crt"));

    expect(certificates.map(([name]) => name.replace(/-[0-9a-f]{12}\.crt$/, "")).sort()).toEqual([
      "extra-ca/extra",
      "extra-ca/extra",
      "proxy-ca/proxy",
    ]);
    expect(certificates.map(([, text]) => text).sort()).toEqual(
      [certificate("first"), certificate("proxy"), certificate("second")].map((pem) => `${pem}\n`),
    );
  });

  it("passes the pi version, the packages and the npm globals sorted and without repeats as build args", async () => {
    const first = await inputsWith({ packages: ["jq", "chromium=120.0"], npmGlobal: ["b@1.0.0", "a@1.0.0"] });
    const second = await inputsWith({
      packages: ["chromium=120.0", "jq", "jq"],
      npmGlobal: ["a@1.0.0", "b@1.0.0", "a@1.0.0"],
    });

    expect(first.args).toEqual({
      PI_VERSION: "1.5.0",
      PINATA_PACKAGES: "chromium=120.0 jq",
      PINATA_NPM_GLOBAL: "a@1.0.0 b@1.0.0",
    });
    expect(second.tag).toBe(first.tag);
  });

  it("sends empty package args when no image keys are set", async () => {
    expect((await inputsWith()).args).toEqual({
      PI_VERSION: "1.5.0",
      PINATA_PACKAGES: "",
      PINATA_NPM_GLOBAL: "",
    });
  });

  it("tags the image by its content, which changes with a CA, pi, a package or the image.dockerfile text", async () => {
    const plain = await inputsWith();
    const tags = [
      plain.tag,
      (await inputsWith({}, { proxyCaPem: await pemFile(certificate("proxy")) })).tag,
      (await inputsWith({}, { trustPem: await pemFile(certificate("extra")) })).tag,
      (await sandboxInputs({ config: configWith({}), piVersion: "1.6.0" })).tag,
      (await inputsWith({ packages: ["jq"] })).tag,
      (await inputsWith({ npmGlobal: ["typescript@5.6.0"] })).tag,
      (await inputsWith({ dockerfile: await userFile("RUN true\n") })).tag,
      (await inputsWith({ lockfile: await lockfileWith(LOCKFILE) })).tag,
      (await inputsWith({ lockfile: await lockfileWith(`${LOCKFILE}\n`) })).tag,
    ];

    expect(plain.tag).toMatch(/^pinata-sandbox:[0-9a-f]{12}$/);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it("keeps the tag when only the parent proxy or the credential rules change", async () => {
    const plain = await inputsWith();
    const proxied = await sandboxInputs({
      config: sandboxConfig({
        credentials: {
          rules: [
            { id: "llm", host: "llm.example.com", placeholder: "pinata-llm", secret: { env: "LLM_KEY" } },
          ],
          derive: {},
        },
      }),
      piVersion: "1.5.0",
      env: { HTTPS_PROXY: "http://proxy.corp.example:8080" },
    });

    expect(proxied.tag).toBe(plain.tag);
  });

  it("refuses a pi version that is not a plain version string", async () => {
    await expect(sandboxInputs({ config: sandboxConfig(), piVersion: "1.5.0; rm -rf /" })).rejects.toThrow(
      /invalid pi version/,
    );
  });
});

describe("buildSandboxImage", () => {
  it("builds the context under its content tag with the build args and this install's label", async () => {
    const fake = createFakeBackend();
    const stateDir = tempDir("build-state");
    const inputs = await inputsWith({ packages: ["jq"] });
    const image = await buildSandboxImage({ backend: fake.backend, stateDir }, inputs);

    expect(image).toEqual({ id: "sha256:image-built-1", digest: "sha256:built-1" });
    expect(fake.builds.map((build) => [build.tag, build.args])).toEqual([[inputs.tag, inputs.args]]);
    expect(fake.builds[0]?.files).toEqual(inputs.files);
    expect(fake.builds[0]?.labels).toEqual({ "pinata.install": installIdOf(stateDir) });
  });

  it("gives the context the CA and lock folders the Dockerfile copies, empty when there is no CA or lockfile", async () => {
    const fake = createFakeBackend();
    const inputs = await inputsWith();

    await buildSandboxImage({ backend: fake.backend, stateDir: tempDir("build-state") }, inputs);

    expect(fake.builds[0]?.folders).toEqual(["extra-ca", "proxy-ca", "lock"]);
    expect(Object.keys(inputs.files).filter((name) => name.includes("-ca/"))).toEqual([]);
  });

  it("hints that the host pi is not published when npm has no such pi version", async () => {
    const fake = createFakeBackend();
    const npmFailure = [
      "engine: The command '/bin/sh -c npm install' returned a non-zero code: 1",
      "  npm error code ETARGET",
      "  npm error notarget No matching version found for @earendil-works/pi-coding-agent@9.9.9-dev.",
    ].join("\n");
    const backend = {
      ...fake.backend,
      buildImage: async () => Promise.reject(new LauncherError(npmFailure)),
    };
    const inputs = await sandboxInputs({ config: sandboxConfig(), piVersion: "9.9.9-dev" });
    const failure = await rejectionOf(
      buildSandboxImage({ backend, stateDir: tempDir("build-state") }, inputs),
    );

    expect(failure?.message).toBe(npmFailure);
    expect(failure?.hint).toBe(
      "the host pi is version 9.9.9-dev, which the npm registry does not have; install a published pi on the host",
    );
  });

  it("keeps the hint of a build failure that is not about the pi version", async () => {
    const fake = createFakeBackend();
    const backend = {
      ...fake.backend,
      buildImage: async () =>
        Promise.reject(
          new LauncherError("engine: npm error 404 Not Found - GET https://registry.npmjs.org/x", "own"),
        ),
    };
    const failure = await rejectionOf(
      buildSandboxImage({ backend, stateDir: tempDir("build-state") }, await inputsWith()),
    );

    expect(failure?.hint).toBe("own");
  });

  it("pulls the base images, and builds from the local ones when that build fails", async () => {
    const fake = createFakeBackend();
    const pulls: Array<boolean | undefined> = [];
    const backend = {
      ...fake.backend,
      buildImage: async (...[context, tag, options]: Parameters<typeof fake.backend.buildImage>) => {
        pulls.push(options?.pull);

        return options?.pull
          ? Promise.reject(new LauncherError("engine: registry unreachable"))
          : fake.backend.buildImage(context, tag, options);
      },
    };
    const inputs = await inputsWith();

    await buildSandboxImage({ backend, stateDir: tempDir("build-state") }, inputs);

    expect(pulls).toEqual([true, false]);
    expect(fake.localImages.has(inputs.tag)).toBe(true);
  });

  it("builds only once when the launch aborts the build", async () => {
    const fake = createFakeBackend();
    const stop = new AbortController();
    const builds: string[] = [];
    const backend = {
      ...fake.backend,
      buildImage: async (...[, tag]: Parameters<typeof fake.backend.buildImage>) => {
        builds.push(tag);

        stop.abort();

        return Promise.reject(new LauncherError("engine: build aborted"));
      },
    };
    const failure = await rejectionOf(
      buildSandboxImage(
        { backend, stateDir: tempDir("build-state"), signal: stop.signal },
        await inputsWith(),
      ),
    );

    expect(failure?.message).toBe("engine: build aborted");
    expect(builds).toHaveLength(1);
  });

  it("writes no build context under the state dir", async () => {
    const fake = createFakeBackend();
    const stateDir = tempDir("build-state");

    await buildSandboxImage({ backend: fake.backend, stateDir }, await inputsWith());

    expect(await readdir(stateDir)).toEqual([]);
  });
});

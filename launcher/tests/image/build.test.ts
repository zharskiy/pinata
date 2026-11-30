import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type BuildOptions, installIdOf } from "../../backend/index.ts";
import type { SandboxConfig } from "../../config/index.ts";
import { buildSandboxImage, sandboxInputs } from "../../image/build.ts";
import { LauncherError } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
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
  const path = join(await tempDir("build-ca"), "ca.pem");

  await writeText(path, text);

  return path;
};

const userFile = async (text: string) => {
  const path = join(await tempDir("build-user"), "extra.Dockerfile");

  await writeText(path, text);

  return path;
};

const failureOf = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: LauncherError) => error,
  );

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
          derive: { enabled: true },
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
    const stateDir = await tempDir("build-state");
    const inputs = await inputsWith({ packages: ["jq"] });
    const image = await buildSandboxImage({ backend: fake.backend, stateDir }, inputs);

    expect(image).toEqual({ id: "sha256:image-built-1", digest: "sha256:built-1" });
    expect(fake.builds.map((build) => [build.tag, build.args])).toEqual([[inputs.tag, inputs.args]]);
    expect(fake.builds[0]?.files).toEqual(inputs.files);
    expect(fake.builds[0]?.labels).toEqual({ "pinata.install": installIdOf(stateDir) });
  });

  it("gives the context the CA folders the Dockerfile copies, empty when there is no CA", async () => {
    const fake = createFakeBackend();
    const caFolders: Array<Array<{ name: string; folder: boolean; entries: string[] }>> = [];
    const backend = {
      ...fake.backend,
      buildImage: async (contextDir: string, tag: string, options?: BuildOptions) => {
        const listed = await Promise.all(
          ["extra-ca", "proxy-ca"].map(async (name) => {
            const path = join(contextDir, name);
            const folder = await stat(path).then(
              (found) => found.isDirectory(),
              () => false,
            );

            return { name, folder, entries: folder ? await readdir(path) : [] };
          }),
        );

        caFolders.push(listed);

        return fake.backend.buildImage(contextDir, tag, options);
      },
    };

    await buildSandboxImage({ backend, stateDir: await tempDir("build-state") }, await inputsWith());

    expect(caFolders).toEqual([
      [
        { name: "extra-ca", folder: true, entries: [] },
        { name: "proxy-ca", folder: true, entries: [] },
      ],
    ]);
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
    const failure = await failureOf(
      buildSandboxImage({ backend, stateDir: await tempDir("build-state") }, inputs),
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
    const failure = await failureOf(
      buildSandboxImage({ backend, stateDir: await tempDir("build-state") }, await inputsWith()),
    );

    expect(failure?.hint).toBe("own");
  });

  it("removes the build context afterwards", async () => {
    const fake = createFakeBackend();
    const stateDir = await tempDir("build-state");

    await buildSandboxImage({ backend: fake.backend, stateDir }, await inputsWith());

    expect(await readdir(stateDir)).toEqual([]);
  });
});

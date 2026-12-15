import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { imageAsset } from "../../image/context.ts";
import { sandboxDockerfile, withUserSteps } from "../../image/dockerfile.ts";
import { GUEST_PATHS, LauncherError, LOCKED_NODE_MODULES } from "../../shared/index.ts";
import { tempDir } from "../support/temp-dir.ts";

const MARKER = "# image.dockerfile";

const PI_INSTALL = "RUN test -n";

const staticDockerfile = () => readFile(imageAsset("Dockerfile"), "utf8");

const stepsOf = (text: string) => text.trimEnd().split(/\n\n+/);

const stepIndex = (steps: string[], start: string) => {
  const index = steps.findIndex((step) => step.startsWith(start));

  expect(index, start).toBeGreaterThanOrEqual(0);

  return index;
};

const userFile = async (text: string) => {
  const path = join(tempDir("dockerfile"), "extra.Dockerfile");

  await writeFile(path, text);

  return path;
};

describe("the sandbox Dockerfile", () => {
  it("has the user steps marker exactly once and no USER instruction before it", async () => {
    const steps = stepsOf(await staticDockerfile());
    const marker = steps.indexOf(MARKER);

    expect(steps.filter((step) => step === MARKER)).toHaveLength(1);
    expect(steps.slice(0, marker).some((step) => /^USER /m.test(step))).toBe(false);
  });

  it("ends after the marker in a fixed tail that trusts JDKs, installs the sandbox scripts and runs as pi", async () => {
    const steps = stepsOf(await staticDockerfile());

    expect(steps.slice(steps.indexOf(MARKER) + 1)).toEqual([
      "USER root",
      "RUN /usr/local/lib/pinata/trust-jdk.sh",
      "COPY bash-env.sh forwarder.mjs /usr/local/lib/pinata/",
      "COPY entrypoint.sh /usr/local/bin/pinata-entrypoint",
      [
        "RUN chmod 0644 /usr/local/lib/pinata/bash-env.sh /usr/local/lib/pinata/forwarder.mjs \\",
        " && chmod 0755 /usr/local/bin/pinata-entrypoint \\",
        " && touch /etc/bash.bashrc \\",
        " && { grep -qxF '. /usr/local/lib/pinata/bash-env.sh' /etc/bash.bashrc || { printf '%s\\n' '. /usr/local/lib/pinata/bash-env.sh' | cat - /etc/bash.bashrc > /etc/bash.bashrc.new && mv /etc/bash.bashrc.new /etc/bash.bashrc; }; }",
      ].join("\n"),
      "ENV BASH_ENV=/usr/local/lib/pinata/bash-env.sh",
      "USER pi",
      "WORKDIR /home/pi",
      'ENTRYPOINT ["/usr/local/bin/pinata-entrypoint"]',
      "CMD []",
    ]);
  });

  it("declares the pi version without a default right before the pi install, so a pi update reuses the earlier steps", async () => {
    const steps = stepsOf(await staticDockerfile());
    const declared = steps.indexOf("ARG PI_VERSION");

    expect(steps[0]).toMatch(/^FROM node:24-bookworm-slim@sha256:[0-9a-f]{64}$/);
    expect(declared).toBeGreaterThan(0);
    expect(steps.slice(0, declared).some((step) => step.includes("PI_VERSION"))).toBe(false);
    expect(steps[declared + 1]).toMatch(/^RUN test -n "\$\{PI_VERSION\}"[\s\S]*npm install --global/);
  });

  it("copies the lock folder before the pi install and installs from it only when it holds a lockfile", async () => {
    const steps = stepsOf(await staticDockerfile());
    const declared = steps.indexOf("ARG PI_VERSION");
    const install = steps[declared + 1] ?? "";
    const [unlocked = "", locked = ""] = install.split(/\n {4}else \\\n/);

    expect(steps[declared - 1]).toBe(`COPY lock/ ${dirname(LOCKED_NODE_MODULES)}/`);
    expect(install).toContain(`if [ ! -e ${dirname(LOCKED_NODE_MODULES)}/pnpm-lock.yaml ]; then`);
    expect(unlocked).toMatch(/npm install --global "@earendil-works\/pi-coding-agent@\$\{PI_VERSION\}"/);
    expect(unlocked).not.toContain("--ignore-scripts");
    expect(locked).toMatch(/npm pack --loglevel=warn --pack-destination \/tmp\/pnpm "pnpm@\$\{pnpm_version\}"/);
    expect(locked).toContain("sha512sum --check --strict --quiet -");
    expect(locked).toMatch(/npm install --global --ignore-scripts --offline "\$\{pnpm_tarball\}"/);
    expect(locked).toContain("pnpm install --frozen-lockfile --prod --ignore-scripts");
    expect(locked).toContain(
      `PI_SKIP_VERSION_CHECK=1 PI_TELEMETRY=0 ${LOCKED_NODE_MODULES}/.bin/pi --version`,
    );
    expect(locked).toMatch(/\[ "\$\{pi_version\}" = "\$\{PI_VERSION\}" \]/);
  });

  it("puts the locked bins last on PATH, so the image's own pinata command wins", async () => {
    const steps = stepsOf(await staticDockerfile());

    expect(steps[stepIndex(steps, PI_INSTALL) + 1]).toBe(`ENV PATH="\${PATH}:${LOCKED_NODE_MODULES}/.bin"`);
    expect(steps.filter((step) => step.includes("ENV PATH"))).toHaveLength(1);
  });

  it("sets the home and workdir before the marker, so packages and the user's lines run in /home/pi", async () => {
    const steps = stepsOf(await staticDockerfile());
    const install = stepIndex(steps, PI_INSTALL);
    const marker = steps.indexOf(MARKER);
    const home = stepIndex(steps, "ENV HOME=/home/pi");
    const workdir = steps.indexOf("WORKDIR /home/pi");

    expect(home).toBeGreaterThan(install);
    expect(workdir).toBeGreaterThan(home);
    expect(workdir).toBeLessThan(marker);
  });

  it("orders the proxy CA, packages, npm globals and the JDK trust script after the pi install and before the marker", async () => {
    const steps = stepsOf(await staticDockerfile());
    const order = [
      PI_INSTALL,
      "COPY proxy-ca/ /usr/local/share/ca-certificates/pinata/",
      "ARG PINATA_PACKAGES",
      "ARG PINATA_NPM_GLOBAL",
      "COPY trust-jdk.sh jdk-net.properties /usr/local/lib/pinata/",
      MARKER,
    ].map((start) => stepIndex(steps, start));

    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(steps[stepIndex(steps, "ARG PINATA_PACKAGES") + 1]).toMatch(
      /^RUN if \[ -n "\$\{PINATA_PACKAGES\}" \]; then[\s\S]*apt-get install -y --no-install-recommends \$\{PINATA_PACKAGES\}/,
    );
    expect(steps[stepIndex(steps, "ARG PINATA_NPM_GLOBAL") + 1]).toMatch(
      /^RUN if \[ -n "\$\{PINATA_NPM_GLOBAL\}" \]; then[\s\S]*npm install --global \$\{PINATA_NPM_GLOBAL\}/,
    );
    expect(steps.slice(0, order[1]).some((step) => step.includes("PINATA_"))).toBe(false);
  });

  it("trusts the extra CAs after apt installs the CA store and before pi is downloaded", async () => {
    const steps = stepsOf(await staticDockerfile());
    const apt = stepIndex(steps, "RUN apt-get update");
    const extra = stepIndex(steps, "COPY extra-ca/ /usr/local/share/ca-certificates/pinata/");
    const pi = stepIndex(steps, "ARG PI_VERSION");

    expect(extra).toBeGreaterThan(apt);
    expect(steps[extra + 1]).toMatch(/update-ca-certificates$/);
    expect(pi).toBeGreaterThan(extra);
    expect(steps.join("\n")).not.toContain("glab");
    expect(steps.join("\n")).not.toContain("--fresh");
  });

  it("names the guest CA bundle for node through a build argument, not the image env", async () => {
    const text = await staticDockerfile();

    expect(text).toContain(`ARG NODE_EXTRA_CA_CERTS=${GUEST_PATHS.caBundle}`);
    expect(text).not.toMatch(/^ENV[^\n]*NODE_EXTRA_CA_CERTS/m);
  });

  it("sets the C.UTF-8 locale that bookworm's glibc ships", async () => {
    expect(await staticDockerfile()).toMatch(/^ {4}LANG=C\.UTF-8 \\$/m);
  });

  it("installs the base tools, a pinata command that points back to the host and the self-update command", async () => {
    const text = await staticDockerfile();
    const packages =
      /apt-get install -y --no-install-recommends ([^\\\n]+)/.exec(text)?.[1]?.split(" ") ?? [];

    expect(packages).toEqual(
      expect.arrayContaining([
        "curl",
        "jq",
        "python3",
        "python3-venv",
        "make",
        "unzip",
        "less",
        "procps",
        "xz-utils",
      ]),
    );
    expect(text).toContain("pinata commands run on the host; ask the user to run pinata $* there");
    expect(text).toContain("> /usr/local/bin/pinata");
    expect(text).not.toContain("ln -s pinata");
    expect(text).toContain("exit 2");
    expect(text).toContain("PI_SELF_UPDATE_COMMAND=/usr/local/bin/pinata-self-update");
    expect(text).toContain("is managed by the sandbox and follows pinata");
    expect(text).toContain("install -d -o pi -g pi /home/pi/.pi /home/pi/.pi/agent");
  });

  it("bakes no pi auth, models or offline mode into the image", async () => {
    const text = await staticDockerfile();

    expect(text).not.toContain("PI_OFFLINE");
    expect(text).not.toMatch(/auth\.json|models\.json/);
  });
});

describe("sandboxDockerfile", () => {
  it("drops the marker when image.dockerfile is not set", async () => {
    const text = await sandboxDockerfile(undefined, undefined);
    const steps = stepsOf(text);

    expect(text).not.toContain(MARKER);
    expect(text).not.toMatch(/\n\n\n/);
    expect(steps[steps.indexOf("USER root") - 1]).toBe(
      "RUN chmod 0755 /usr/local/lib/pinata/trust-jdk.sh \\\n && chmod 0644 /usr/local/lib/pinata/jdk-net.properties",
    );
  });

  it("puts the image.dockerfile lines at the marker, after pinata's steps and before the tail", async () => {
    const path = await userFile("RUN echo extra > /opt/extra\nENV EXTRA=1\n\n\n");
    const steps = stepsOf(await sandboxDockerfile(path, undefined));
    const custom = steps.indexOf("RUN echo extra > /opt/extra\nENV EXTRA=1");

    expect(custom).toBeGreaterThan(stepIndex(steps, "COPY trust-jdk.sh"));
    expect(steps[custom + 1]).toBe("USER root");
    expect(steps).not.toContain(MARKER);
  });

  it("reads an image.dockerfile path that starts with ~/ from the home", async () => {
    const home = tempDir("dockerfile-home");

    await writeFile(join(home, "extra.Dockerfile"), "RUN echo from-home > /opt/home\n");

    expect(await sandboxDockerfile("~/extra.Dockerfile", home)).toContain("RUN echo from-home > /opt/home");
  });

  it("fails with the path when image.dockerfile cannot be read", async () => {
    const path = join(tempDir("dockerfile-missing"), "missing.Dockerfile");

    await expect(sandboxDockerfile(path, undefined)).rejects.toThrow(
      `image.dockerfile: cannot read ${path}:`,
    );
  });

  it("inserts the user's text verbatim and once, even with replacement patterns or the marker in it", async () => {
    const lines = `RUN echo '$& $' $$ $1' > /opt/dollars\n${MARKER}\nRUN true`;
    const text = await sandboxDockerfile(await userFile(lines), undefined);

    expect(text.split(lines)).toHaveLength(2);
    expect(text.split(MARKER)).toHaveLength(2);
    expect(text.indexOf(lines)).toBeLessThan(text.indexOf("USER root"));
  });
});

describe("withUserSteps", () => {
  it("finds the marker with its following blank line exactly once in the static Dockerfile", async () => {
    expect((await staticDockerfile()).split(`${MARKER}\n\n`)).toHaveLength(2);
  });

  it.each([
    ["without the marker", "FROM scratch\n\nUSER root\n"],
    ["with CRLF line ends", `FROM scratch\r\n\r\n${MARKER}\r\n\r\nUSER root\r\n`],
    ["with the marker twice", `FROM scratch\n\n${MARKER}\n\n${MARKER}\n\nUSER root\n`],
  ])("refuses a static Dockerfile %s, naming the file and the marker", (_, text) => {
    const spliced = () => withUserSteps({ path: "/opt/pinata/image/Dockerfile", text }, "RUN true");

    expect(spliced).toThrow(LauncherError);
    expect(spliced).toThrow(`/opt/pinata/image/Dockerfile does not have the line "${MARKER}"`);
    expect(spliced).toThrow(expect.objectContaining({ hint: "reinstall pinata" }));
  });
});

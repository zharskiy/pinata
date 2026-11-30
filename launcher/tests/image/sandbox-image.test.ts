import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectImages, ensureSandboxImage, recordedImage } from "../../image/index.ts";
import type { SandboxImageInput } from "../../image/sandbox-image.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { sandboxConfig } from "../support/sandbox-config.ts";
import { tempDir, writeText } from "../support/temp-dir.ts";

const TWO_HOURS = 2 * 60 * 60;

const inputOf = async (
  fake: ReturnType<typeof createFakeBackend>,
  overrides: Partial<SandboxImageInput> = {},
) => {
  const asked: string[] = [];
  const input: SandboxImageInput = {
    backend: fake.backend,
    config: sandboxConfig(),
    stateDir: await tempDir("sandbox-image"),
    piVersion: "1.5.0",
    preparing: () => asked.push("preparing"),
    ...overrides,
  };

  return { input, asked };
};

const withNpm = (input: SandboxImageInput, spec: string) =>
  ensureSandboxImage({
    ...input,
    config: sandboxConfig({ image: { npmGlobal: [spec] } }),
  });

const listedIds = async (fake: ReturnType<typeof createFakeBackend>) =>
  (await fake.backend.listImages()).map((image) => image.id).sort();

describe("ensureSandboxImage", () => {
  it("builds the image once, announcing it, and then reuses it while its inputs stay the same", async () => {
    const fake = createFakeBackend();
    const { input, asked } = await inputOf(fake);
    const first = await ensureSandboxImage(input);

    expect(asked).toEqual(["preparing"]);
    expect(fake.builds).toHaveLength(1);
    expect(first).toEqual({
      reference: expect.stringMatching(/^pinata-sandbox:[0-9a-f]{12}$/),
      digest: "sha256:built-1",
      id: "sha256:image-built-1",
    });
    expect(fake.builds[0]?.tag).toBe(first.reference);

    asked.length = 0;

    const second = await ensureSandboxImage(input);

    expect(second).toEqual(first);
    expect(asked).toEqual([]);
    expect(fake.builds).toHaveLength(1);
  });

  it("records the tag and id in image.json, the only file it leaves besides its locks, and rewrites it only on change", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const image = await ensureSandboxImage(input);
    const recordPath = join(input.stateDir, "image.json");
    const written = await readFile(recordPath, "utf8");

    expect(JSON.parse(written)).toEqual({ tag: image.reference, id: image.id });
    expect((await readdir(input.stateDir)).sort()).toEqual(["image.json", "locks"]);

    await writeText(recordPath, JSON.stringify({ id: image.id, tag: image.reference }));

    await ensureSandboxImage(input);

    expect(JSON.parse(await readFile(recordPath, "utf8"))).toEqual({ tag: image.reference, id: image.id });
    expect(await readFile(recordPath, "utf8")).not.toBe(written);

    const changed = await ensureSandboxImage({ ...input, piVersion: "1.6.0" });

    expect(await recordedImage(input.stateDir)).toEqual({ tag: changed.reference, id: changed.id });
  });

  it("rebuilds when the recorded image is gone from the engine", async () => {
    const fake = createFakeBackend();
    const { input, asked } = await inputOf(fake);
    const first = await ensureSandboxImage(input);

    fake.localImages.clear();

    const again = await ensureSandboxImage(input);

    expect(asked).toEqual(["preparing", "preparing"]);
    expect(fake.builds).toHaveLength(2);
    expect(again.reference).toBe(first.reference);
    expect(again.id).not.toBe(first.id);
    expect(await recordedImage(input.stateDir)).toEqual({ tag: again.reference, id: again.id });
  });

  it("keeps the last image current when a build fails", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const first = await ensureSandboxImage(input);
    const failing = {
      ...input,
      piVersion: "1.6.0",
      backend: { ...fake.backend, buildImage: async () => Promise.reject(new Error("build failed")) },
    };

    await expect(ensureSandboxImage(failing)).rejects.toThrow("build failed");
    expect(await recordedImage(input.stateDir)).toEqual({ tag: first.reference, id: first.id });
  });

  it("builds the current image even while a container runs the previous one", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const first = await ensureSandboxImage(input);

    fake.addContainer({ name: "running", labels: {}, state: "running", image: first.id });

    const second = await ensureSandboxImage({ ...input, piVersion: "1.6.0" });

    expect(second.id).not.toBe(first.id);
    expect(second.reference).not.toBe(first.reference);
    expect(fake.builds).toHaveLength(2);
    expect(await listedIds(fake)).toContain(first.id);
  });

  it("builds once when two launches prepare the image at the same time, and the second says it waits", async () => {
    const fake = createFakeBackend();
    const { input, asked } = await inputOf(fake, { waiting: () => asked.push("waiting") });
    const [first, second] = await Promise.all([ensureSandboxImage(input), ensureSandboxImage(input)]);

    expect(second).toEqual(first);
    expect(fake.builds).toHaveLength(1);
    expect(asked.filter((step) => step === "waiting")).toEqual(["waiting"]);
  });

  it("puts the extra CAs into the build only when tls.extraCa is configured", async () => {
    const fake = createFakeBackend();
    const trustPem = join(await tempDir("sandbox-image-trust"), "extra.pem");

    await writeText(trustPem, "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----\n");

    const plain = await inputOf(fake, { trustPem });

    await ensureSandboxImage(plain.input);

    const extra = await inputOf(fake, {
      trustPem,
      config: sandboxConfig({ tls: { extraCa: [{ file: trustPem }] } }),
    });

    await ensureSandboxImage(extra.input);

    const extraFiles = fake.builds.map((build) =>
      Object.keys(build.files).filter((name) => name.startsWith("extra-ca/")),
    );

    expect(extraFiles).toEqual([[], [expect.stringMatching(/^extra-ca\/extra-[0-9a-f]{12}\.crt$/)]]);
  });

  it("after a rebuild removes the previous image unless a container uses it", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const first = await ensureSandboxImage(input);

    fake.ageImages(TWO_HOURS);

    const rebuilt = await ensureSandboxImage({ ...input, piVersion: "1.6.0" });

    expect(await listedIds(fake)).toEqual([rebuilt.id]);
    expect(fake.imageRemovals).toEqual([first.reference]);

    fake.addContainer({ name: "running", labels: {}, state: "running", image: rebuilt.id });

    fake.ageImages(TWO_HOURS);

    const third = await ensureSandboxImage({ ...input, piVersion: "1.7.0" });

    expect(await listedIds(fake)).toEqual([rebuilt.id, third.id].sort());
  });

  it("collects a previous image later when it was in use or too young at the rebuild", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const first = await ensureSandboxImage(input);
    const running = fake.addContainer({ name: "running", labels: {}, state: "running", image: first.id });

    fake.ageImages(TWO_HOURS);

    const second = await ensureSandboxImage({ ...input, piVersion: "1.6.0" });
    const third = await ensureSandboxImage({ ...input, piVersion: "1.7.0" });

    expect(await listedIds(fake)).toEqual([first.id, second.id, third.id].sort());

    await fake.backend.removeContainer(running);

    fake.ageImages(TWO_HOURS);

    expect(await collectImages(fake.backend, input.stateDir)).toHaveLength(2);
    expect(await listedIds(fake)).toEqual([third.id]);
  });

  it("keeps an image built in the last hour that no container uses yet and removes an older one", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const old = await withNpm(input, "old@1.0.0");

    fake.ageImages(TWO_HOURS);

    const fresh = await withNpm(input, "fresh@1.0.0");
    const current = await withNpm(input, "current@1.0.0");
    const ids = await listedIds(fake);

    expect(ids).toContain(fresh.id);
    expect(ids).toContain(current.id);
    expect(ids).not.toContain(old.id);
  });

  it("keeps the current image however old and unused, and collects an earlier one", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const earlier = await withNpm(input, "earlier@1.0.0");
    const current = await withNpm(input, "current@1.0.0");

    fake.ageImages(TWO_HOURS);

    await collectImages(fake.backend, input.stateDir);

    expect(await listedIds(fake)).toEqual([current.id]);
    expect(earlier.id).not.toBe(current.id);
  });

  it("switches back to an image still in the engine without building it, and collects the one it leaves", async () => {
    const fake = createFakeBackend();
    const { input } = await inputOf(fake);
    const first = await ensureSandboxImage(input);
    const second = await ensureSandboxImage({ ...input, piVersion: "1.6.0" });

    fake.ageImages(TWO_HOURS);

    const back = await ensureSandboxImage(input);

    expect(back).toEqual(first);
    expect(fake.builds).toHaveLength(2);
    expect(await listedIds(fake)).toEqual([first.id]);
    expect(second.id).not.toBe(first.id);
  });
});

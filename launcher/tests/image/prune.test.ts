import { describe, expect, it } from "vitest";
import { installIdOf, LABELS } from "../../backend/index.ts";
import { collectImages } from "../../image/index.ts";
import { stateLayout, withFileLock, writeJsonFile } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { tempDir } from "../support/temp-dir.ts";

const HOUR_AND_MORE = 2 * 60 * 60;

const MANAGED = { [LABELS.managed]: "true" };

const setup = async () => {
  const fake = createFakeBackend();
  const stateDir = await tempDir("prune-state");
  const own = { ...MANAGED, [LABELS.install]: installIdOf(stateDir) };

  return { fake, stateDir, own };
};

const tagsLeft = async (fake: ReturnType<typeof createFakeBackend>) =>
  (await fake.backend.listImages()).flatMap((image) => image.tags).sort();

const idsLeft = async (fake: ReturnType<typeof createFakeBackend>) =>
  (await fake.backend.listImages()).map((image) => image.id);

const short = (id: string) => id.replace(/^sha256:/, "").slice(0, 12);

describe("collectImages", () => {
  it("removes this install's idle sandbox image older than an hour by its tag", async () => {
    const { fake, stateDir, own } = await setup();

    fake.plantImage(["pinata-sandbox:old"], own);

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual(["pinata-sandbox:old"]);
    expect(await tagsLeft(fake)).toEqual([]);
  });

  it("keeps an idle image younger than an hour", async () => {
    const { fake, stateDir, own } = await setup();
    const young = fake.plantImage([], own);

    expect(await collectImages(fake.backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toEqual([young]);
  });

  it("removes this install's untagged image by id", async () => {
    const { fake, stateDir, own } = await setup();
    const dangling = fake.plantImage([], own);

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual([short(dangling)]);
    expect(fake.imageRemovals).toEqual([dangling]);
  });

  it("removes what earlier pinata versions left, which carries no install label, and never a pulled image", async () => {
    const { fake, stateDir } = await setup();
    const dangling = fake.plantImage([], MANAGED);

    fake.plantImage(["pinata-base:local"], MANAGED);
    fake.plantImage(["pinata-layer:x"], MANAGED);
    fake.plantImage(["postgres:16"], {});

    fake.ageImages(HOUR_AND_MORE);

    expect((await collectImages(fake.backend, stateDir)).sort()).toEqual(
      ["pinata-base:local", "pinata-layer:x", short(dangling)].sort(),
    );
    expect(await tagsLeft(fake)).toEqual(["postgres:16"]);
  });

  it("never touches another install's images", async () => {
    const { fake, stateDir } = await setup();
    const other = { ...MANAGED, [LABELS.install]: "otherinstall" };
    const dangling = fake.plantImage([], other);

    fake.plantImage(["pinata-sandbox:theirs"], other);

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toContain(dangling);
    expect(await tagsLeft(fake)).toEqual(["pinata-sandbox:theirs"]);
  });

  it("removes only pinata's tags from a labelled image and keeps a tag the user gave it", async () => {
    const { fake, stateDir, own } = await setup();
    const derived = fake.plantImage(["pinata-sandbox:old", "my-tools:1"], own);

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual(["pinata-sandbox:old"]);
    expect(await tagsLeft(fake)).toEqual(["my-tools:1"]);
    expect(await idsLeft(fake)).toEqual([derived]);
  });

  it("removes an image with two pinata tags tag by tag", async () => {
    const { fake, stateDir, own } = await setup();

    fake.plantImage(["pinata-layer:a", "pinata-sandbox:b"], own);

    fake.ageImages(HOUR_AND_MORE);

    expect((await collectImages(fake.backend, stateDir)).sort()).toEqual([
      "pinata-layer:a",
      "pinata-sandbox:b",
    ]);
    expect(await idsLeft(fake)).toEqual([]);
  });

  it("never removes an image a container uses or the current image, however old", async () => {
    const { fake, stateDir, own } = await setup();
    const used = fake.plantImage(["pinata-sandbox:used"], own);
    const current = fake.plantImage(["pinata-sandbox:current"], own);
    const retagged = fake.plantImage([], own);

    fake.plantImage(["pinata-sandbox:earlier"], own);

    fake.addContainer({ name: "running", labels: {}, state: "running", image: used });

    await writeJsonFile(stateLayout(stateDir).imageRecord, { tag: "pinata-sandbox:current", id: retagged });

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual(["pinata-sandbox:earlier"]);
    expect(await idsLeft(fake)).toEqual(expect.arrayContaining([used, current, retagged]));
  });

  it.each([
    ["no image record", undefined],
    [
      "an image record from an earlier pinata",
      { base: { tag: "pinata-base:old", id: "sha256:base" }, layer: "pinata-layer:old" },
    ],
  ])("collects idle owned and earlier images and keeps used ones with %s", async (_, record) => {
    const { fake, stateDir, own } = await setup();
    const used = fake.plantImage(["pinata-sandbox:used"], own);
    const usedEarlier = fake.plantImage(["pinata-base:used"], MANAGED);

    fake.plantImage(["pinata-sandbox:idle"], own);

    fake.plantImage(["pinata-layer:idle"], MANAGED);

    fake.addContainer({ name: "running", labels: {}, state: "running", image: used });

    fake.addContainer({ name: "earlier", labels: {}, state: "running", image: usedEarlier });

    if (record !== undefined) {
      await writeJsonFile(stateLayout(stateDir).imageRecord, record);
    }

    fake.ageImages(HOUR_AND_MORE);

    expect((await collectImages(fake.backend, stateDir)).sort()).toEqual([
      "pinata-layer:idle",
      "pinata-sandbox:idle",
    ]);
    expect(await tagsLeft(fake)).toEqual(["pinata-base:used", "pinata-sandbox:used"]);
  });

  it("removes an untagged image of an earlier pinata, which has no install label, by id", async () => {
    const { fake, stateDir } = await setup();
    const dangling = fake.plantImage([], MANAGED);

    fake.ageImages(HOUR_AND_MORE);

    expect(await collectImages(fake.backend, stateDir)).toEqual([short(dangling)]);
    expect(fake.imageRemovals).toEqual([dangling]);
    expect(await idsLeft(fake)).toEqual([]);
  });

  it("removes the tags of one image one after another", async () => {
    const { fake, stateDir, own } = await setup();
    const pending: string[] = [];
    const overlaps: string[][] = [];
    const backend = {
      ...fake.backend,
      removeImage: async (reference: string) => {
        pending.push(reference);

        if (pending.length > 1) {
          overlaps.push([...pending]);
        }

        await new Promise((resolve) => setTimeout(resolve, 5));

        pending.splice(pending.indexOf(reference), 1);

        return fake.backend.removeImage(reference);
      },
    };

    fake.plantImage(["pinata-layer:a", "pinata-sandbox:b", "pinata-base:c"], own);

    fake.ageImages(HOUR_AND_MORE);

    expect((await collectImages(backend, stateDir)).sort()).toEqual([
      "pinata-base:c",
      "pinata-layer:a",
      "pinata-sandbox:b",
    ]);
    expect(overlaps).toEqual([]);
    expect(await idsLeft(fake)).toEqual([]);
  });

  it("removes nothing while an image build holds the build lock", async () => {
    const { fake, stateDir, own } = await setup();

    fake.plantImage([], own);

    fake.ageImages(HOUR_AND_MORE);

    const collected = await withFileLock(stateLayout(stateDir).buildLock, () =>
      collectImages(fake.backend, stateDir),
    );

    expect(collected).toEqual([]);
    expect(fake.imageRemovals).toEqual([]);
  });
});

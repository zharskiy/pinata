import { describe, expect, it } from "vitest";
import { LABELS } from "../../engine/index.ts";
import { collectDanglingImages } from "../../image/index.ts";
import { stateLayout, withFileLock } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { tempDir } from "../support/temp-dir.ts";

const THREE_DAYS = 3 * 24 * 60 * 60;

const FOREIGN = { [LABELS.install]: "otherinstall" };

const setup = () => ({ fake: createFakeBackend(), stateDir: tempDir("dangling-state") });

const idsLeft = async (fake: ReturnType<typeof createFakeBackend>) =>
  (await fake.backend.listImageTree()).map((image) => image.id).sort();

describe("collectDanglingImages", () => {
  it("removes an untagged image of any install once it is three days old", async () => {
    const { fake, stateDir } = setup();
    const leftover = fake.plantImage([], FOREIGN);

    fake.ageImages(THREE_DAYS);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([leftover]);
    expect(await idsLeft(fake)).toEqual([]);
  });

  it("keeps an untagged image a minute short of three days", async () => {
    const { fake, stateDir } = setup();
    const young = fake.plantImage([], {});

    fake.ageImages(THREE_DAYS - 60);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toEqual([young]);
  });

  it("never removes a tagged image, nor the untagged parents it builds on", async () => {
    const { fake, stateDir } = setup();
    const parent = fake.plantImage([], {});
    const tagged = fake.plantImage(["example:latest"], {}, parent);

    fake.ageImages(THREE_DAYS * 10);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([]);
    expect(fake.imageRemovals).toEqual([]);
    expect(await idsLeft(fake)).toEqual([parent, tagged].sort());
  });

  it("keeps an untagged image a container uses", async () => {
    const { fake, stateDir } = setup();
    const used = fake.plantImage([], {});

    fake.addContainer({ name: "stopped", labels: {}, state: "stopped", image: used });

    fake.ageImages(THREE_DAYS);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toEqual([used]);
  });

  it("removes children before their parent, and keeps a parent while one child is young", async () => {
    const { fake, stateDir } = setup();
    const base = fake.plantImage([], {});
    const child = fake.plantImage([], {}, base);

    fake.ageImages(THREE_DAYS);

    const shared = fake.plantImage([], {});
    const oldChild = fake.plantImage([], {}, shared);

    fake.ageImages(THREE_DAYS);

    const youngChild = fake.plantImage([], {}, shared);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([child, base, oldChild]);
    expect(await idsLeft(fake)).toEqual([shared, youngChild].sort());
  });

  it("keeps an image the engine refuses, and its parent, without a warning", async () => {
    const { fake, stateDir } = setup();
    const parent = fake.plantImage([], {});
    const refused = fake.plantImage([], {}, parent);

    fake.imageRefusals.add(refused);

    fake.ageImages(THREE_DAYS);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toEqual([parent, refused].sort());
  });

  it("removes nothing while a build holds the build lock", async () => {
    const { fake, stateDir } = setup();
    const leftover = fake.plantImage([], {});

    fake.ageImages(THREE_DAYS);

    const removed = await withFileLock(stateLayout(stateDir).buildLock, () =>
      collectDanglingImages(fake.backend, stateDir),
    );

    expect(removed).toEqual([]);
    expect(await idsLeft(fake)).toEqual([leftover]);
  });
});

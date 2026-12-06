import { describe, expect, it } from "vitest";
import { LABELS } from "../../engine/index.ts";
import { collectDanglingImages } from "../../image/index.ts";
import { LauncherError, stateLayout, withFileLock } from "../../shared/index.ts";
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

  it("keeps an image the engine refuses, and its parent", async () => {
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

  it("keeps an image whose removal fails, and its parent, and goes on with the other images", async () => {
    const { fake, stateDir } = setup();
    const parent = fake.plantImage([], {});
    const failing = fake.plantImage([], {}, parent);
    const other = fake.plantImage([], {});

    fake.imageFailures.add(failing);

    fake.ageImages(THREE_DAYS);

    expect(await collectDanglingImages(fake.backend, stateDir)).toEqual([other]);
    expect(await idsLeft(fake)).toEqual([parent, failing].sort());
  });

  it("removes nothing when the listing fails", async () => {
    const { fake, stateDir } = setup();
    const backend = {
      ...fake.backend,
      listImageTree: async () => {
        throw new LauncherError("engine: timed out");
      },
    };

    expect(await collectDanglingImages(backend, stateDir)).toEqual([]);
  });

  it("keeps an image tagged after the listing, and its parent", async () => {
    const { fake, stateDir } = setup();
    const parent = fake.plantImage([], {});
    const late = fake.plantImage([], {}, parent);
    const backend = {
      ...fake.backend,
      listImageTree: async () => {
        const listed = await fake.backend.listImageTree();

        fake.localImages.set("late:1", late.replace("image-", ""));

        return listed;
      },
    };

    fake.ageImages(THREE_DAYS);

    expect(await collectDanglingImages(backend, stateDir)).toEqual([]);
    expect(await idsLeft(fake)).toEqual([parent, late].sort());
  });

  it("keeps images whose parents form a loop, and ends", async () => {
    const { fake, stateDir } = setup();
    const node = (id: string, parent: string) => ({ id, parent, named: false, inUse: false, created: 0 });
    const backend = {
      ...fake.backend,
      listImageTree: async () => [
        node("sha256:a", "sha256:b"),
        node("sha256:b", "sha256:a"),
        node("sha256:c", "sha256:c"),
      ],
    };

    expect(await collectDanglingImages(backend, stateDir)).toEqual([]);
    expect(fake.imageRemovals).toEqual([]);
  });

  it("counts an image listed twice as named when one entry names it", async () => {
    const { fake, stateDir } = setup();
    const backend = {
      ...fake.backend,
      listImageTree: async () => [
        { id: "sha256:twice", named: false, inUse: false, created: 0 },
        { id: "sha256:twice", named: true, inUse: false, created: 0 },
      ],
      removeUntaggedImage: async (id: string) => {
        fake.imageRemovals.push(id);

        return true;
      },
    };

    expect(await collectDanglingImages(backend, stateDir)).toEqual([]);
    expect(fake.imageRemovals).toEqual([]);
  });
});

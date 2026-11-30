import { type Backend, type ImageSummary, installIdOf, LABELS } from "../backend/index.ts";
import { shortHash, stateLayout, withFileLockIfFree } from "../shared/index.ts";
import { recordedImage } from "./record.ts";

const SETTLE_SECONDS = 60 * 60;

const PINATA_TAG_PREFIXES = ["pinata-sandbox:", "pinata-base:", "pinata-layer:"];

const nowSeconds = () => Math.floor(Date.now() / 1000);

const idle = (image: ImageSummary, now: number) => !image.inUse && now - image.created >= SETTLE_SECONDS;

const ownedBy = (image: ImageSummary, install: string) => {
  const owner = image.labels[LABELS.install];

  return image.labels[LABELS.managed] === "true" && (owner === undefined || owner === install);
};

const isPinataTag = (tag: string) => PINATA_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix));

const removalsOf = (image: ImageSummary) =>
  image.tags.length === 0 ? [image.id] : image.tags.filter(isPinataTag);

const removeInTurn = (backend: Backend, references: string[]) =>
  references.reduce(async (previous, reference) => {
    const removed = await previous;

    return (await backend.removeImage(reference)) ? [...removed, reference] : removed;
  }, Promise.resolve<string[]>([]));

const removedName = (reference: string) =>
  reference.startsWith("sha256:") ? shortHash(reference.replace(/^sha256:/, "")) : reference;

export const removeStaleImages = async (backend: Backend, stateDir: string) => {
  const [images, current] = await Promise.all([backend.listImages(), recordedImage(stateDir)]);
  const install = installIdOf(stateDir);
  const now = nowSeconds();
  const stale = images.filter(
    (image) =>
      idle(image, now) &&
      ownedBy(image, install) &&
      image.id !== current?.id &&
      !image.tags.includes(current?.tag ?? ""),
  );
  const removed = await Promise.all(stale.map((image) => removeInTurn(backend, removalsOf(image))));

  return removed.flat().map(removedName);
};

export const collectImages = async (backend: Backend, stateDir: string) => {
  const collected = await withFileLockIfFree(stateLayout(stateDir).buildLock, () =>
    removeStaleImages(backend, stateDir),
  );

  return collected.busy ? [] : collected.value;
};

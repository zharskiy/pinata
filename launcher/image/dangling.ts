import type { Engine, ImageNode } from "../engine/index.ts";
import { stateLayout, withFileLockIfFree } from "../shared/index.ts";

interface Branch {
  removed: string[];
  gone: boolean;
}

const LEFTOVER_SECONDS = 3 * 24 * 60 * 60;

const nowSeconds = () => Math.floor(Date.now() / 1000);

const isLeftover = (image: ImageNode, now: number) =>
  !image.named && !image.inUse && now - image.created >= LEFTOVER_SECONDS;

const mergedById = (images: ImageNode[]) =>
  images.reduce((byId, image) => {
    const seen = byId.get(image.id);

    byId.set(
      image.id,
      seen === undefined
        ? image
        : { ...seen, named: seen.named || image.named, inUse: seen.inUse || image.inUse },
    );

    return byId;
  }, new Map<string, ImageNode>());

const childrenOf = (images: ImageNode[]) =>
  images.reduce((children, image) => {
    if (image.parent !== undefined) {
      children.set(image.parent, [...(children.get(image.parent) ?? []), image]);
    }

    return children;
  }, new Map<string, ImageNode[]>());

const leftoverTree = (listed: ImageNode[], now: number) => {
  const byId = mergedById(listed);
  const images = [...byId.values()];
  const children = childrenOf(images);
  const decided = new Map<string, boolean>();
  const childrenOfImage = (image: ImageNode) => children.get(image.id) ?? [];

  const removable = (image: ImageNode): boolean => {
    const known = decided.get(image.id);

    if (known !== undefined) {
      return known;
    }

    decided.set(image.id, false);

    const verdict = isLeftover(image, now) && childrenOfImage(image).every(removable);

    decided.set(image.id, verdict);

    return verdict;
  };

  const hasRemovableParent = (image: ImageNode) => {
    const parent = image.parent === undefined ? undefined : byId.get(image.parent);

    return parent !== undefined && removable(parent);
  };

  return {
    roots: images.filter((image) => removable(image) && !hasRemovableParent(image)),
    childrenOf: childrenOfImage,
  };
};

const inTurn = <T, R>(items: T[], step: (item: T) => Promise<R>) =>
  items.reduce<Promise<R[]>>(async (done, item) => [...(await done), await step(item)], Promise.resolve([]));

const removeDanglingImages = async (backend: Engine) => {
  const listed = await backend.listImageTree().catch(() => []);
  const tree = leftoverTree(listed, nowSeconds());

  const removeBranch = async (image: ImageNode): Promise<Branch> => {
    const branches = await inTurn(tree.childrenOf(image), removeBranch);
    const removed = branches.flatMap((branch) => branch.removed);

    if (!branches.every((branch) => branch.gone)) {
      return { removed, gone: false };
    }

    const gone = await backend.removeUntaggedImage(image.id).catch(() => false);

    return { removed: gone ? [...removed, image.id] : removed, gone };
  };

  const branches = await inTurn(tree.roots, removeBranch);

  return branches.flatMap((branch) => branch.removed);
};

export const collectDanglingImages = async (backend: Engine, stateDir: string) => {
  const collected = await withFileLockIfFree(stateLayout(stateDir).buildLock, () =>
    removeDanglingImages(backend),
  );

  return collected.busy ? [] : collected.value;
};

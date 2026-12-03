import { isAbsolute, relative, sep } from "node:path";

export const isWithin = (path: string, parent: string) => {
  const rest = relative(parent, path);

  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
};

export const pathsOverlap = (one: string, other: string) => isWithin(one, other) || isWithin(other, one);

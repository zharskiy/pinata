import { pathKey } from "./path-key.ts";

export type Own = { id?: string; file?: string; parentSession?: string };

export type Held = { ids: Set<string>; files: Set<string> };

export const heldOf = (own: Own | undefined): Held => ({
  ids: new Set(own?.id === undefined ? [] : [own.id]),
  files: new Set(
    [own?.file, own?.parentSession].filter((path): path is string => path !== undefined).map(pathKey),
  ),
});

export const isHeld = (held: Held, id: string | undefined, file: string) =>
  (id !== undefined && held.ids.has(id)) || held.files.has(pathKey(file));

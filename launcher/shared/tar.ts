export const TAR_BLOCK = 512;

const NAME_FIELD = 100;

const OWNER_ID = 1000;

const OWNER_NAME = "pi";

const LONG_NAME = Buffer.from("././@LongLink");

const GNU_MAGIC = "ustar  \0";

const FILE_MODE = 0o644;

const FOLDER_MODE = 0o755;

type EntryType = "0" | "2" | "5" | "K" | "L";

interface TarHeader {
  name: Buffer;
  type: EntryType;
  size: number;
  mode: number;
  mtime: number;
  link?: Buffer;
}

export interface TarContents {
  files: Record<string, string>;
  folders?: string[];
}

export const numericField = (value: number, length: number) => {
  const field = Buffer.alloc(length);
  const whole = Math.max(0, Math.trunc(value));
  const octal = whole.toString(8);

  if (octal.length < length) {
    field.write(octal.padStart(length - 1, "0"), "ascii");

    return field;
  }

  const big = BigInt(whole);

  field[0] = 0x80;

  Array.from({ length: length - 1 }).forEach((_, index) => {
    field[length - 1 - index] = Number((big >> BigInt(8 * index)) & 0xffn);
  });

  return field;
};

const headerBlock = (header: TarHeader) => {
  const block = Buffer.alloc(TAR_BLOCK);

  header.name.copy(block, 0, 0, NAME_FIELD);

  numericField(header.mode, 8).copy(block, 100);

  numericField(OWNER_ID, 8).copy(block, 108);

  numericField(OWNER_ID, 8).copy(block, 116);

  numericField(header.size, 12).copy(block, 124);

  numericField(header.mtime, 12).copy(block, 136);

  block.fill(0x20, 148, 156);

  block.write(header.type, 156, "ascii");

  header.link?.copy(block, 157, 0, NAME_FIELD);

  block.write(GNU_MAGIC, 257, "binary");

  block.write(OWNER_NAME, 265, "ascii");

  block.write(OWNER_NAME, 297, "ascii");

  const sum = block.reduce((total, byte) => total + byte, 0);

  block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");

  return block;
};

export const paddingOf = (size: number) => Buffer.alloc((TAR_BLOCK - (size % TAR_BLOCK)) % TAR_BLOCK);

const longEntry = (type: "K" | "L", value: Buffer) => {
  const data = Buffer.concat([value, Buffer.alloc(1)]);
  const header = headerBlock({ name: LONG_NAME, type, size: data.length, mode: 0, mtime: 0 });

  return [header, data, paddingOf(data.length)];
};

export const entryBlocks = (header: TarHeader) => {
  const longName = header.name.length > NAME_FIELD ? longEntry("L", header.name) : [];
  const longLink =
    header.link !== undefined && header.link.length > NAME_FIELD ? longEntry("K", header.link) : [];

  return Buffer.concat([...longLink, ...longName, headerBlock(header)]);
};

const parentFolders = (name: string) =>
  name
    .split("/")
    .slice(0, -1)
    .map((_, index, parts) => parts.slice(0, index + 1).join("/"));

const folderBlocks = (folder: string) =>
  entryBlocks({ name: Buffer.from(`${folder}/`), type: "5", size: 0, mode: FOLDER_MODE, mtime: 0 });

const fileBlocks = (name: string, text: string) => {
  const data = Buffer.from(text);
  const header = entryBlocks({
    name: Buffer.from(name),
    type: "0",
    size: data.length,
    mode: FILE_MODE,
    mtime: 0,
  });

  return [header, data, paddingOf(data.length)];
};

export const tarOf = ({ files, folders = [] }: TarContents) => {
  const names = Object.keys(files).sort();
  const declared = folders.flatMap((folder) => [...parentFolders(folder), folder]);
  const allFolders = [...new Set([...declared, ...names.flatMap(parentFolders)])].sort();

  return Buffer.concat([
    ...allFolders.map(folderBlocks),
    ...names.flatMap((name) => fileBlocks(name, files[name] ?? "")),
    Buffer.alloc(TAR_BLOCK * 2),
  ]);
};

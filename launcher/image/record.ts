import { readJsonObject, stateLayout, writeJsonFile } from "../shared/index.ts";

interface ImageRecord {
  tag: string;
  id: string;
}

const recordFileOf = (stateDir: string) => stateLayout(stateDir).imageRecord;

export const recordedImage = async (stateDir: string): Promise<ImageRecord | undefined> => {
  const record = await readJsonObject(recordFileOf(stateDir));

  return typeof record?.tag === "string" && typeof record.id === "string"
    ? { tag: record.tag, id: record.id }
    : undefined;
};

export const recordImage = async (stateDir: string, record: ImageRecord) => {
  const previous = await recordedImage(stateDir);

  if (previous?.tag === record.tag && previous.id === record.id) {
    return;
  }

  await writeJsonFile(recordFileOf(stateDir), record);
};

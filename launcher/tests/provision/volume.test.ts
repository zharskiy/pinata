import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { execCapture } from "../../engine/index.ts";
import { readVolumeFile } from "../../provision/index.ts";
import { VolumeUnchangedError, writeVolumeFile } from "../../provision/volume.ts";
import { GUEST_PATHS } from "../../shared/index.ts";
import { createFakeBackend } from "../support/fake-backend.ts";
import { runningContainer, tempDir } from "./fixtures.ts";

const setup = async () => {
  const guestAgentDir = tempDir("volume-read");
  const fake = createFakeBackend({ guestAgentDir });
  const containerId = await runningContainer(fake.backend);
  const read = (name: string, timeoutMs?: number) =>
    readVolumeFile(fake.backend, containerId, name, timeoutMs);
  const guestShell = (script: string, name: string) =>
    execCapture(fake.backend, {
      containerId,
      command: ["sh", "-c", script, "sh", join(GUEST_PATHS.agentDir, name)],
      env: {},
      workdir: "/",
    });

  const write = (name: string, value: Record<string, unknown>) =>
    writeVolumeFile(fake.backend, containerId, name, value);

  return { fake, read, write, guestShell, guestAgentDir };
};

describe("readVolumeFile", () => {
  it("reads a JSON object, and a missing file as no value", async () => {
    const env = await setup();

    await env.fake.writeGuestFile("settings.json", JSON.stringify({ theme: "a" }));

    expect(await env.read("settings.json")).toEqual({ value: { theme: "a" }, invalid: false });
    expect(await env.read("mcp-auth.json")).toEqual({ invalid: false });
  });

  it("refuses a FIFO without opening it", async () => {
    const env = await setup();

    await env.guestShell('mkfifo "$1"', "mcp-auth.json");

    await expect(env.read("mcp-auth.json")).rejects.toThrow("mcp-auth.json: it is not a regular file");
  });

  it("gives up on a read that does not finish", async () => {
    const env = await setup();
    const exec = env.fake.backend.exec;

    env.fake.backend.exec = (spec, io) =>
      spec.command.some((part) => part.endsWith("settings.json"))
        ? new Promise<number>(() => undefined)
        : exec(spec, io);

    await expect(env.read("settings.json", 50)).rejects.toThrow("settings.json: could not read it");
  });
});

describe("writeVolumeFile", () => {
  it("refuses a folder in the file's place, leaves it as it was and keeps no temporary file", async () => {
    const env = await setup();

    await mkdir(join(env.guestAgentDir, "settings.json"));

    const written = env.write("settings.json", { theme: "b" });

    await expect(written).rejects.toThrow("settings.json: it is not a regular file in the sandbox volume");
    await expect(written).rejects.toBeInstanceOf(VolumeUnchangedError);
    expect(await readdir(env.guestAgentDir)).toEqual(["settings.json"]);
    expect(await readdir(join(env.guestAgentDir, "settings.json"))).toEqual([]);
  });
});

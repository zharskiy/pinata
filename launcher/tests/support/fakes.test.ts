import { existsSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { containerSpec } from "./container-spec.ts";
import { createFakeBackend } from "./fake-backend.ts";
import { tempDir } from "./temp-dir.ts";

describe("createFakeBackend exec", () => {
  it("never runs a pi session exec in a real shell, even when its command names a bind path", async () => {
    const root = tempDir("fake-guest");
    const marker = join(root, "ran");
    const out = new PassThrough();
    const fake = createFakeBackend({ guestAgentDir: join(root, "agent") });
    const { id } = await fake.backend.createContainer(
      containerSpec({
        name: "pinata-test-0000000000000001",
        mounts: [{ kind: "bind", source: root, target: root, readOnly: false }],
        workdir: root,
      }),
    );

    await fake.backend.startContainer(id);

    const code = await fake.backend.exec(
      {
        containerId: id,
        env: { PINATA_LAUNCH_ID: "0000000000000001" },
        workdir: root,
        command: ["sh", "-c", `touch ${marker}; cd "$1"; shift; exec "$@"`, "sh", root, "pi"],
      },
      { stdout: out, stderr: out, tty: false },
    );
    const ran = existsSync(marker);

    expect(code).toBe(0);
    expect(ran).toBe(false);
  });
});

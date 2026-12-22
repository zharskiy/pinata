import { describe, expect, it } from "vitest";
import { validateConfig } from "../../config/validate.ts";

const service = (fields: Record<string, unknown> = {}) => ({
  name: "db",
  command: ["db", "--serve"],
  ...fields,
});

const problemOf = (config: unknown) => {
  try {
    validateConfig(config);

    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
};

describe("services config", () => {
  it("accepts a full entry and returns it unchanged", () => {
    const entry = service({
      volumes: [{ name: "pgdata", target: "/var/lib/postgresql/data" }],
      ready: { command: ["pg_isready"], timeoutSeconds: 120 },
      memoryGiB: 2,
      ports: [5432],
    });

    expect(validateConfig({ services: [entry] })).toEqual({ services: [entry] });
  });

  it("takes only absolute normalised paths other than / and names each refused one", () => {
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/" }] })] })).toBe(
      "config: services[0].volumes[0].target / must be an absolute path other than /",
    );
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/run/" }] })] })).toContain(
      "must be a normalised path",
    );
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/a/../b" }] })] })).toBe(
      "config: services[0].volumes[0].target /a/../b must be a normalised path: no trailing slash and no empty, . or .. segments",
    );
  });

  it("keeps volume targets apart from each other and from /tmp", () => {
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/tmp" }] })] })).toBe(
      "config: services[0] lists /tmp twice (/tmp is always a tmpfs)",
    );
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/tmp/data" }] })] })).toBe(
      "config: services[0] lists /tmp/data inside another volume target or /tmp",
    );
    const nested = [
      { name: "d", target: "/data" },
      { name: "e", target: "/data/run" },
    ];

    expect(problemOf({ services: [service({ volumes: nested })] })).toBe(
      "config: services[0] lists /data/run inside another volume target or /tmp",
    );
  });

  it("does not apply the agent's reserved paths to a service", () => {
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/usr/local/data" }] })] })).toBe(
      undefined,
    );
  });

  it("takes ports from 1 to 65535 and refuses one port listed twice across the services", () => {
    expect(problemOf({ services: [service({ ports: [1, 5432, 65535] })] })).toBe(undefined);
    expect(problemOf({ services: [service({ ports: [0] })] })).toContain("services[0].ports[0]");
    expect(problemOf({ services: [service({ ports: [65536] })] })).toContain("services[0].ports[0]");
    expect(problemOf({ services: [service({ ports: [5432, 5432] })] })).toBe(
      "config: services lists the port 5432 twice",
    );
    expect(
      problemOf({ services: [service({ ports: [6379] }), service({ name: "cache", ports: [6379] })] }),
    ).toBe("config: services lists the port 6379 twice");
  });

  it("refuses : and , in service paths, which the engine reads as separators", () => {
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/run/a,b" }] })] })).toBe(
      "config: services[0].volumes[0].target /run/a,b must not hold : or , (the container engine reads them as separators)",
    );
    expect(problemOf({ services: [service({ volumes: [{ name: "d", target: "/data:ro" }] })] })).toContain(
      "services[0].volumes[0].target /data:ro must not hold : or ,",
    );
  });

  it("counts the services' memory against the VM", () => {
    const config = (memoryGiB: number) => ({
      vm: { memoryGiB },
      services: [service({ memoryGiB: 2 }), service({ name: "cache", memoryGiB: 1.5 })],
    });

    expect(problemOf(config(4))).toBe(undefined);
    expect(problemOf(config(3))).toBe(
      "config: the services' memoryGiB 3.5 is larger than vm.memoryGiB 3; the agent and every service share the VM",
    );
  });
});

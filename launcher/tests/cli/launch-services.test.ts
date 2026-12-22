import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run, runPinata } from "../../cli/index.ts";
import { LABELS, roleOf } from "../../engine/index.ts";
import { FAKE_NETWORK } from "../support/fake-backend.ts";
import { fakeHarness, holdLaunch, renderDirOf } from "./harness.ts";

const SERVICES = [
  { name: "db", command: ["db", "--serve"], ready: { command: ["db-ready"] } },
  { name: "cache", command: ["cache"] },
];

describe("a launch with services", () => {
  it("starts the pod on the install network and the services before the agent, then stops them at the end", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, { services: SERVICES });

    expect(await run([], harness.deps)).toBe(0);

    const roles = fake.created.map((entry) => roleOf(entry.summary.labels));
    const agent = fake.created.find((entry) => roleOf(entry.summary.labels) === "agent");

    expect(roles).toEqual(["pod", "service", "service", "agent"]);
    expect(agent?.spec?.network).toEqual({ kind: "internal", name: FAKE_NETWORK });
    expect([...fake.containers.values()].map((entry) => roleOf(entry.summary.labels))).toEqual([]);
    expect(fake.networks.has(FAKE_NETWORK)).toBe(false);
  });

  it("keeps the services running while another pi session of this install is live", async () => {
    const { fake, harness } = await fakeHarness();

    await holdLaunch(harness);

    await harness.writeJson(harness.userConfigFile, { services: SERVICES });

    expect(await run([], harness.deps)).toBe(0);

    const left = [...fake.containers.values()].map((entry) => roleOf(entry.summary.labels)).sort();

    expect(left).toEqual(["pod", "service", "service"]);
  });

  it("hands the agent the ports of every service for its forwarder", async () => {
    const { fake, harness } = await fakeHarness();
    const services = [
      { ...SERVICES[0], ports: [5432] },
      { ...SERVICES[1], ports: [6379, 6380] },
    ];

    await harness.writeJson(harness.userConfigFile, { services });

    await run([], harness.deps);

    const agent = fake.created.find((entry) => roleOf(entry.summary.labels) === "agent");

    expect(agent?.spec?.env.PINATA_SERVICE_PORTS).toBe("5432 6379 6380");
  });

  it("tells the agent the services and their ports in the status file", async () => {
    const { harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, {
      services: [{ ...SERVICES[0], ports: [5432] }, SERVICES[1]],
    });

    await run([], harness.deps);

    const status = JSON.parse(await readFile(join(renderDirOf(harness), "tools", "status.json"), "utf8"));

    expect(status.services).toEqual([
      { name: "db", command: ["db", "--serve"], ready: ["db-ready"], ports: [5432] },
      { name: "cache", command: ["cache"], ports: [] },
    ]);
  });

  it("lists the install services and their state in pinata status", async () => {
    const { fake, harness } = await fakeHarness();

    await harness.writeJson(harness.userConfigFile, { services: SERVICES });

    const db = fake.addContainer({
      name: "pinata-service-db",
      labels: {
        [LABELS.managed]: "true",
        [LABELS.role]: "service",
        [LABELS.serviceName]: "db",
      },
      state: "running",
      image: "x",
    });

    expect(await runPinata(["status"], harness.deps)).toBe(0);

    const lines = harness.stdout().split("\n");

    expect(lines.slice(2, 4)).toEqual([
      `  Services:    db, running (${db})`,
      "               cache, not started",
    ]);
  });
});

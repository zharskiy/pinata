import { describe, expect, it } from "vitest";
import { isToolConfigKey, toolConfigValue } from "../../shared/index.ts";

const b64 = (text: string) => Buffer.from(text).toString("base64");

const NPMRC = [
  "; comment",
  "registry=https://registry.npmjs.org/",
  "//npm.corp.test/repo/:_authToken = corp-token",
  `//basic.corp.test/:_auth="${b64("me:basic-secret")}"`,
  "//pw.corp.test/:username=me",
  `//pw.corp.test/:_password=${b64("pw-secret")}`,
  "@corp:registry=https://npm.corp.test/repo/",
].join("\n");

const PIP = [
  "[global]",
  "index-url = https://me:pip%40secret@pypi.corp.test/simple",
  "extra-index-url =",
  "    https://pypi.org/simple",
  "    https://bot:second@extra.corp.test/simple",
  "# comment",
  "[install]",
  "timeout: 30",
].join("\n");

const SETTINGS = `<?xml version="1.0"?>
<!-- host settings -->
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">
  <servers>
    <server>
      <id>corp</id>
      <username>me</username>
      <password>a&amp;b&lt;c</password>
    </server>
    <server><id>enc</id><username>me</username><password>{COQLCE6DU6GtcS5P=}</password></server>
    <server><id>cdata</id><password><![CDATA[x<y]]></password></server>
    <server>
      <id>headed</id>
      <configuration><httpHeaders><property><name>Private-Token</name><value>head-secret</value></property></httpHeaders></configuration>
    </server>
  </servers>
  <mirrors>
    <mirror><id>corp</id><mirrorOf>*</mirrorOf><url>https://maven.corp.test/repo</url></mirror>
  </mirrors>
  <profiles>
    <profile>
      <repositories><repository><id>extra</id><url>https://extra.corp.test/m2</url></repository></repositories>
      <pluginRepositories><pluginRepository><id>plugins</id><url>https://plugins.corp.test/</url></pluginRepository></pluginRepositories>
    </profile>
  </profiles>
</settings>
`;

describe("npmrc", () => {
  it("gives a token as written and the password of _auth and _password decoded", () => {
    const value = (key: string) => toolConfigValue(NPMRC, { format: "npmrc", key });

    expect(value("//npm.corp.test/repo/:_authToken")).toBe("corp-token");
    expect(value("//basic.corp.test/:_auth")).toBe("basic-secret");
    expect(value("//pw.corp.test/:_password")).toBe("pw-secret");
    expect(value("//missing.test/:_authToken")).toBeUndefined();
    expect(value("@corp:registry")).toBe("https://npm.corp.test/repo/");
  });
});

describe("ini", () => {
  it("gives a value, a word of it, or the decoded password of a URL", () => {
    expect(toolConfigValue(PIP, { format: "ini", key: "install.timeout" })).toBe("30");
    expect(toolConfigValue(PIP, { format: "ini", key: "global.extra-index-url[0]" })).toBe(
      "https://pypi.org/simple",
    );
    expect(toolConfigValue(PIP, { format: "ini", key: "global.index-url", url: "password" })).toBe(
      "pip@secret",
    );
    expect(toolConfigValue(PIP, { format: "ini", key: "global.extra-index-url[1]", url: "password" })).toBe(
      "second",
    );
    expect(
      toolConfigValue(PIP, { format: "ini", key: "global.extra-index-url[0]", url: "password" }),
    ).toBeUndefined();
  });
});

describe("Maven settings", () => {
  it("gives a server password or header value with entities and CDATA decoded", () => {
    const value = (key: string) => toolConfigValue(SETTINGS, { format: "maven-servers", key });

    expect(value("corp")).toBe("a&b<c");
    expect(value("cdata")).toBe("x<y");
    expect(value("headed/httpHeaders/Private-Token")).toBe("head-secret");
    expect(value("headed/httpHeaders/Other")).toBeUndefined();
    expect(value("missing")).toBeUndefined();
  });

  it("gives nothing for a document that is not well formed", () => {
    const value = (text: string) => toolConfigValue(text, { format: "maven-servers", key: "corp" });

    expect(
      value("<settings><servers><server><id>corp</id><password>x</password></server></settings>"),
    ).toBeUndefined();
    expect(
      value("<other><servers><server><id>corp</id><password>x</password></server></servers></other>"),
    ).toBeUndefined();
  });
});

describe("json select", () => {
  const models = JSON.stringify({
    providers: {
      corp: {
        models: [
          { id: "first", headers: { "x-api-key": "one" } },
          { id: "a/b", headers: { "x-api-key": "two" } },
        ],
      },
    },
  });

  it("picks an array element by a field, whatever its position", () => {
    expect(
      toolConfigValue(models, { format: "json", key: "/providers/corp/models/[id=a~1b]/headers/x-api-key" }),
    ).toBe("two");
    expect(
      toolConfigValue(models, { format: "json", key: "/providers/corp/models/[id=gone]/headers/x-api-key" }),
    ).toBeUndefined();
    expect(toolConfigValue("not json", { format: "json", key: "/a" })).toBeUndefined();
  });

  it("reads a secret from a file with a BOM and comments", () => {
    expect(toolConfigValue('\uFEFF{ // note\n "a": "http://x", }', { key: "/a" })).toBe("http://x");
  });
});

describe("isToolConfigKey", () => {
  it("accepts each format's key shape only", () => {
    expect(isToolConfigKey("json", "/a/[id=x]/b")).toBe(true);
    expect(isToolConfigKey("json", "a")).toBe(false);
    expect(isToolConfigKey("ini", "global.index-url[2]")).toBe(true);
    expect(isToolConfigKey("ini", "index-url")).toBe(false);
    expect(isToolConfigKey("npmrc", "//host/:_authToken")).toBe(true);
    expect(isToolConfigKey("maven-servers", "two words")).toBe(false);
  });
});

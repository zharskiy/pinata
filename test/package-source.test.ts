import { describe, expect, it } from "vitest";
import { parsePackageSource } from "../launcher/provision/index.ts";
import { piPackageSource } from "../pi-extensions/test/framework/pi/index.ts";

const SOURCES = [
  "npm:tool",
  "npm:@scope/tool@^1.2",
  "npm:tool@beta_1",
  "npm:@scope/tool@>=2 <3",
  "npm:foo bar",
  "npm:x@npm:other@2.0.0",
  "npm:x@github:user/repo",
  "npm:x@https://example.com/x.tgz",
  "npm:./ext",
  "npm:file:../ext",
  "npm:@scope",
  "npm:",
  " npm:tool",
  "git:github.com/owner/repo",
  "git:github.com/owner/repo@v1",
  "git:github.com/owner/repo#v1",
  "git:github.com/owner/repo@v1+build",
  "git:github.com/owner/repo#v1~1",
  "git:github.com/owner/repo@refs/tags/v1:x",
  "git:github.com/owner/repo/tree/main",
  "git:GitHub.com/owner/repo",
  "git:www.github.com/owner/repo.git",
  "git:gitlab.com/group/sub/repo@v2",
  "git:bitbucket.org/owner/repo#v3",
  "git:git.sr.ht/~owner/repo",
  "git:owner/repo",
  "git:github:owner/repo#v1",
  "git:gitlab:group/repo",
  "git:gist:abc123",
  "git:localhost/owner/repo",
  "git:localhost/owner/repo@v1~2",
  "git:localhost:8080/owner/repo",
  "git:example.org/team/ext",
  "git:example.org/team/ext@v1+x",
  "git:example.org/team/ext#v1",
  "git:EXAMPLE.org/team/ext",
  "git:example.org/team/sub/ext.git",
  "git:example.org/owner//repo",
  "git:example.org/own er/repo",
  "git:example.org/repo",
  "git:git@github.com:owner/repo",
  "git:git@github.com:owner/repo#v1",
  "git:git@example.org:team/ext@v1:x",
  "git:git@example.org:/abs/path",
  "git:git+ssh://git@github.com/owner/repo",
  "git:https://user:token@github.com/owner/repo",
  "git: github.com/owner/repo",
  "git:x",
  "git:",
  "git://github.com/owner/repo",
  "git://example.org/team/ext",
  "https://github.com/owner/repo",
  "https://github.com/owner/repo/",
  "https://github.com/owner/repo.git@v1",
  "https://github.com/owner/repo#v1:x",
  "https://github.com/owner/repo.git#semver:^1",
  "https://github.com/owner/repo?x=1",
  "https://www.github.com/owner/repo",
  "https://example.org/team/ext",
  "https://example.org/team/ext@v1~1",
  "https://example.org/team/ext#v1",
  "https://example.org/repo",
  "https://example.org/owner/%2e%2e/x",
  "http://example.org/team/ext",
  "ssh://git@example.org/team/ext.git",
  "ssh://git@example.org:2222/team/ext@v1",
  "HTTPS://github.com/owner/repo",
  "git+ssh://git@github.com/owner/repo",
  "git@github.com:owner/repo",
  "git:github.com/../../sessions",
  "git:github.com/owner/../../../auth",
  "git:example.org/%zz/repo",
  "github:owner/repo",
  "builtin:tool",
  "./local/ext",
  "../ext",
  "~/ext",
  "/opt/ext",
  "file:///opt/ext",
  "ext",
  "",
];

const FORMS = [
  ["git:", "/"],
  ["https://", "/"],
  ["ssh://git@", "/"],
  ["git://", "/"],
  ["git:git@", ":"],
  ["", "/"],
];

const HOSTS = [
  "github.com",
  "www.github.com",
  "gitlab.com",
  "localhost",
  "localhost:8080",
  "example.org",
  "host",
];

const PATHS = [
  "owner/repo",
  "owner/repo.git",
  "group/sub/repo",
  "repo",
  "owner/repo/",
  "~owner/repo",
  "../x/y",
];

const REFS = ["", "@v1", "#v1", "@v1+build", "#v1~1", "@refs/tags/v1:x", "@-x", "/tree/main", "?x=1"];

describe("parsePackageSource", () => {
  it("reads every source as pi's own parser does", () => {
    expect(SOURCES.map(parsePackageSource)).toEqual(SOURCES.map(piPackageSource));
  });

  it("reads every combination of git prefix, host, path and ref as pi does", () => {
    const sources = FORMS.flatMap(([prefix, separator]) =>
      HOSTS.flatMap((host) =>
        PATHS.flatMap((path) => REFS.map((ref) => `${prefix}${host}${separator}${path}${ref}`)),
      ),
    );

    expect(sources.map(parsePackageSource)).toEqual(sources.map(piPackageSource));
  });
});

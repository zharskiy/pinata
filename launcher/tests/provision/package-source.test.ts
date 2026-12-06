import { describe, expect, it } from "vitest";
import {
  hostInstallRefusal,
  parsePackageSource,
  withGitRef,
  withoutSourceCredential,
} from "../../provision/package-source.ts";

describe("withoutSourceCredential", () => {
  it("strips a password, or a web user, from a URL source and keeps a bare ssh user and the git: prefix", () => {
    const cases: Array<[string, { source: string; host: string } | undefined]> = [
      [
        "https://user:pass@example.test/path?q=1#f",
        { source: "https://example.test/path?q=1#f", host: "example.test" },
      ],
      ["https://user@example.test/", { source: "https://example.test/", host: "example.test" }],
      ["https://:pass@example.test", { source: "https://example.test/", host: "example.test" }],
      [
        "http://user:pa%40ss@example.test:8080/a/b",
        { source: "http://example.test:8080/a/b", host: "example.test:8080" },
      ],
      ["HTTPS://User:Pass@Example.TEST/A", { source: "https://example.test/A", host: "example.test" }],
      ["https://example.test/plain", undefined],
      ["ssh://git@example.test/owner/repo.git", undefined],
      [
        "ssh://git:secret@example.test/owner/repo.git",
        { source: "ssh://example.test/owner/repo.git", host: "example.test" },
      ],
      ["git+ssh://user:pw@example.test/r", { source: "git+ssh://example.test/r", host: "example.test" }],
      ["file:///tmp/x", undefined],
      ["mailto:user@example.test", undefined],
      ["https://user:pass@[::1]:8443/x", { source: "https://[::1]:8443/x", host: "[::1]:8443" }],
      ["not a url", undefined],
      ["", undefined],
      ["npm:@scope/pkg", undefined],
      ["git:github.com/owner/repo", undefined],
      [
        "git:https://user:token@github.com/owner/repo",
        { source: "git:https://github.com/owner/repo", host: "github.com" },
      ],
      ["git:ssh://git@github.com/owner/repo", undefined],
      [
        "git:ssh://git:token@github.com/owner/repo",
        { source: "git:ssh://github.com/owner/repo", host: "github.com" },
      ],
      ["GIT:https://u:p@example.test/r", { source: "GIT:https://example.test/r", host: "example.test" }],
      ["https://u:p@example.test/r@v1", { source: "https://example.test/r@v1", host: "example.test" }],
      ["https://exa mple.test/", undefined],
      ["custom+scheme://u:p@host/x", { source: "custom+scheme://host/x", host: "host" }],
      [" https://u:p@example.test/", undefined],
    ];

    expect(cases.map(([source]) => withoutSourceCredential(source))).toEqual(
      cases.map(([, stripped]) => stripped),
    );
  });
});

describe("hostInstallRefusal", () => {
  it("lets through only npm specs npm reads as a registry package, an alias or a remote address", () => {
    const refused = [
      "npm:x@a/../../../../../../Users/me/ws/evil",
      "npm:a/../../../../Users/me/ws/evil",
      "npm:x@ ./evil",
      "npm:x@git@h:../../../../Users/me/ws/evil",
      "npm:./ext",
      "npm:/opt/ext",
      "npm:~/ext",
      "npm:file:../ext",
      "npm:link:../ext",
      "npm:git+file:///repo",
      "npm:foo@../ext",
      "npm:foo@..",
      "npm:ext.tgz",
      "npm:x@ext.tgz",
      "npm:x@npm:y@../evil",
      "npm:user/repo",
      "npm:x@user/repo",
      "npm:x@git+ssh://-oProxyCommand=x/a",
      "npm:x@ssh://-oProxyCommand=x@host/a",
      "git:github.com/owner/repo@--upload-pack=touch /tmp/x",
      "git:github.com/owner/repo#-x",
    ];
    const allowed = [
      "npm:pkg",
      "npm:@scope/pkg@1.2.3",
      "npm:pkg@^1",
      "npm:pkg@latest",
      "npm:pkg@beta_1",
      "npm:pkg@>=2 <3",
      "npm:x@npm:other@2.0.0",
      "npm:x@github:user/repo",
      "npm:x@https://example.com/x.tgz",
      "npm:x@git+ssh://git@example.com/team/x.git",
      "git:github.com/owner/repo@v1+x",
      "./ext",
    ];

    expect(refused.filter((source) => hostInstallRefusal(parsePackageSource(source)) === undefined)).toEqual(
      [],
    );
    expect(allowed.filter((source) => hostInstallRefusal(parsePackageSource(source)) !== undefined)).toEqual(
      [],
    );
  });
});

describe("withGitRef", () => {
  it("pins a git source as written, or gives nothing when pi would read the pin as another repo", () => {
    const ref = "a".repeat(40);
    const cases: Array<[string, string | undefined]> = [
      ["git:github.com/owner/repo", `git:github.com/owner/repo@${ref}`],
      ["git:github.com/owner/repo@v1+x", `git:github.com/owner/repo@${ref}`],
      ["git:github.com/owner/repo#v1~1", `git:github.com/owner/repo@${ref}`],
      ["https://github.com/owner/repo/", `https://github.com/owner/repo@${ref}`],
      ["git:git@example.org:team/ext@v1:x", `git:git@example.org:team/ext@${ref}`],
      ["git:localhost/owner/repo", `git:localhost/owner/repo@${ref}`],
      ["git://github.com/owner/repo", `git://github.com/owner/repo@${ref}`],
      ["https://github.com/owner/repo?x=1", undefined],
      ["npm:tool", undefined],
    ];

    expect(cases.map(([source]) => withGitRef(source, ref))).toEqual(cases.map(([, pinned]) => pinned));
  });
});

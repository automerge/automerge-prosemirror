import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import {
  distTagForVersion,
  extractChangelogSection,
  parseTag,
  parseVersion,
} from "./release.mjs"

const SCRIPT_PATH = fileURLToPath(new URL("./release.mjs", import.meta.url))

function runScript(args, env = {}) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  })
}

describe("parseVersion & distTagForVersion", () => {
  it("parses stable versions as latest", () => {
    const v = parseVersion("0.3.0")
    assert.equal(v.text, "0.3.0")
    assert.equal(v.prerelease, undefined)
    assert.equal(distTagForVersion(v), "latest")
  })

  it("maps alpha, beta, and rc prereleases to next", () => {
    for (const text of ["1.0.0-alpha.0", "1.0.0-beta.1", "1.0.0-rc.2"]) {
      assert.equal(distTagForVersion(parseVersion(text)), "next")
    }
  })

  it("maps other prerelease channels to their channel name", () => {
    assert.equal(
      distTagForVersion(parseVersion("1.0.0-experimental.3")),
      "experimental",
    )
    assert.equal(distTagForVersion(parseVersion("0.3.0-canary.0")), "canary")
  })

  it("rejects malformed versions and reserved or version-like channels", () => {
    for (const bad of [
      "0.3",
      "v0.3.0",
      "01.0.0",
      "1.0.0-rc.01",
      "1.0.0-rc",
      "1.0.0-latest.1",
      "1.0.0-v1.0",
      "1.0.0-Alpha.1",
    ]) {
      assert.throws(() => parseVersion(bad), `expected ${bad} to throw`)
    }
  })
})

describe("parseTag", () => {
  it("parses v-prefixed release tags", () => {
    const { tag, version } = parseTag("v0.3.0-rc.1")
    assert.equal(tag, "v0.3.0-rc.1")
    assert.equal(version.text, "0.3.0-rc.1")
  })

  it("rejects tags without v prefix", () => {
    assert.throws(() => parseTag("0.3.0"))
    assert.throws(() => parseTag("release-0.3.0"))
  })
})

describe("extractChangelogSection", () => {
  const sample = `# Changelog

## Unreleased

- Upcoming change

## [0.3.0] - 2026-05-01

- Added feature

\`\`\`md
## 0.2.0
Not a real heading
\`\`\`

- Another item

## 0.2.0

- Update the automerge dependency to 3.1.1

[Unreleased]: https://github.com/automerge/automerge-prosemirror/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/automerge/automerge-prosemirror/compare/v0.2.0...v0.3.0
`

  it("extracts bracketed heading with date and ignores headings inside code fences", () => {
    assert.equal(
      extractChangelogSection(sample, "0.3.0"),
      `- Added feature

\`\`\`md
## 0.2.0
Not a real heading
\`\`\`

- Another item`,
    )
  })

  it("extracts plain heading and strips trailing reference links", () => {
    assert.equal(
      extractChangelogSection(sample, "0.2.0"),
      "- Update the automerge dependency to 3.1.1",
    )
  })

  it("returns empty string when version is not present", () => {
    assert.equal(extractChangelogSection(sample, "9.9.9"), "")
  })
})

describe("CLI commands", () => {
  it("validates current package.json and matching tag", () => {
    const pkg = JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../package.json", import.meta.url)),
        "utf8",
      ),
    )
    const ok = runScript(["check", "--tag", `v${pkg.version}`])
    assert.equal(ok.status, 0, ok.stderr)

    const bad = runScript(["check", "--tag", "v99.99.99"])
    assert.notEqual(bad.status, 0)
  })

  it("prints dist-tag from CLI", () => {
    const stable = runScript(["dist-tag", "v0.3.0"])
    assert.equal(stable.status, 0)
    assert.equal(stable.stdout.trim(), "latest")

    const rc = runScript(["dist-tag", "v0.3.0-rc.1"])
    assert.equal(rc.status, 0)
    assert.equal(rc.stdout.trim(), "next")
  })

  it("extracts notes from CHANGELOG.md", () => {
    const res = runScript(["notes", "v0.1.0"])
    assert.equal(res.status, 0)
    assert.match(res.stdout, /updates to automerge 3\.1\.1/)
  })

  it("detects version change between commits and writes GITHUB_OUTPUT", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "release-test-"))
    const repoDir = path.join(dir, "repo")
    const outputFile = path.join(dir, "github_output")
    const outputFile2 = path.join(dir, "github_output_2")
    const git = args => {
      const res = spawnSync("git", args, { cwd: repoDir, encoding: "utf8" })
      assert.equal(res.status, 0, res.stderr)
      return res.stdout.trim()
    }
    try {
      spawnSync("git", ["init", repoDir], { encoding: "utf8" })
      git(["config", "user.name", "Test User"])
      git(["config", "user.email", "test@example.com"])

      writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "pkg", version: "0.1.0" }) + "\n",
      )
      git(["add", "package.json"])
      git(["commit", "-m", "v0.1.0"])
      const c1 = git(["rev-parse", "HEAD"])

      writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "pkg", version: "0.2.0" }) + "\n",
      )
      git(["add", "package.json"])
      git(["commit", "-m", "v0.2.0"])
      const c2 = git(["rev-parse", "HEAD"])

      const changed = runScript(["changed", "--github-output", c1, c2], {
        RELEASE_REPO_ROOT: repoDir,
        GITHUB_OUTPUT: outputFile,
      })
      assert.equal(changed.status, 0, changed.stderr)
      assert.equal(
        readFileSync(outputFile, "utf8"),
        "changed=true\ntag=v0.2.0\n",
      )

      const unchanged = runScript(["changed", "--github-output", c2, c2], {
        RELEASE_REPO_ROOT: repoDir,
        GITHUB_OUTPUT: outputFile2,
      })
      assert.equal(unchanged.status, 0, unchanged.stderr)
      assert.equal(readFileSync(outputFile2, "utf8"), "changed=false\ntag=\n")

      const tagRes = runScript(["tag", c2], { RELEASE_REPO_ROOT: repoDir })
      assert.equal(tagRes.status, 0, tagRes.stderr)
      assert.equal(tagRes.stdout.trim(), "v0.2.0")

      // Idempotent when tag already points to the same commit
      const tagAgain = runScript(["tag", c2], { RELEASE_REPO_ROOT: repoDir })
      assert.equal(tagAgain.status, 0, tagAgain.stderr)
      assert.equal(tagAgain.stdout.trim(), "v0.2.0")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import path, { dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const REPO_ROOT = process.env.RELEASE_REPO_ROOT
  ? path.resolve(process.env.RELEASE_REPO_ROOT)
  : dirname(dirname(fileURLToPath(import.meta.url)))
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, "package.json")
const CHANGELOG_PATH = path.join(REPO_ROOT, "CHANGELOG.md")

const VERSION_PATTERN =
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-([a-z][a-z0-9-]*)\.(0|[1-9][0-9]*))?$/

const USAGE = `Usage:
  node scripts/release.mjs check [--tag <tag>]
  node scripts/release.mjs dist-tag <tag>
  node scripts/release.mjs changed [--github-output] [<before>] [<after>]
  node scripts/release.mjs tag [<commitish>]
  node scripts/release.mjs notes <tag> [--file <path>]
  node scripts/release.mjs help`

export function parseVersion(text) {
  if (typeof text !== "string") {
    throw new Error(`Expected version string, got: ${String(text)}`)
  }
  const match = VERSION_PATTERN.exec(text)
  if (!match) {
    throw new Error(
      `Invalid version ${JSON.stringify(
        text,
      )}; expected X.Y.Z or X.Y.Z-<channel>.n`,
    )
  }
  const [, channel, n] = match
  if (channel !== undefined) {
    if (channel === "latest" || /^v[0-9]/.test(channel)) {
      throw new Error(`Invalid prerelease channel: ${channel}`)
    }
    return { text, prerelease: { channel, n: Number(n) } }
  }
  return { text, prerelease: undefined }
}

export function parseTag(tag) {
  if (typeof tag !== "string" || !tag.startsWith("v")) {
    throw new Error(
      `Expected release tag vX.Y.Z or vX.Y.Z-<channel>.n, got: ${String(tag)}`,
    )
  }
  const version = parseVersion(tag.slice(1))
  return { tag, version }
}

export function distTagForVersion(version) {
  const channel = version.prerelease?.channel
  if (channel === undefined) return "latest"
  return ["alpha", "beta", "rc"].includes(channel) ? "next" : channel
}

export function extractChangelogSection(contents, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const targetHeading = new RegExp(
    `^##\\s+(?:\\[${escaped}\\]|${escaped})(?:\\s|$)`,
  )
  const lines = contents.replace(/\r\n/g, "\n").split("\n")

  let fence = null
  let collecting = false
  const body = []

  for (const line of lines) {
    const fenceMatch = /^(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      if (fence === null) {
        fence = fenceMatch[1]
      } else {
        const trimmed = line.trimEnd()
        if (
          trimmed.length >= fence.length &&
          trimmed === fence[0].repeat(trimmed.length)
        ) {
          fence = null
        }
      }
    }

    if (fence === null && /^##\s+/.test(line)) {
      if (collecting) break
      if (targetHeading.test(line)) {
        collecting = true
        continue
      }
    }

    if (collecting) body.push(line)
  }

  if (!collecting) return ""

  // Drop trailing reference-link definitions (e.g. `[Unreleased]: https://...`)
  // and surrounding blank lines.
  let end = body.length
  while (end > 0) {
    const line = body[end - 1]
    if (line.trim() === "" || /^\[[^\]]+\]:\s+\S+/.test(line)) {
      end -= 1
    } else {
      break
    }
  }

  let start = 0
  while (start < end && body[start].trim() === "") start += 1

  return body.slice(start, end).join("\n")
}

function readPackageVersion(contents, source) {
  let pkg
  try {
    pkg = JSON.parse(contents)
  } catch (error) {
    throw new Error(`Could not parse ${source}: ${error.message}`, {
      cause: error,
    })
  }
  return parseVersion(pkg?.version)
}

function readWorkingTreeVersion() {
  return readPackageVersion(
    readFileSync(PACKAGE_JSON_PATH, "utf8"),
    "package.json",
  )
}

function readVersionAtCommit(commitish) {
  if (/^0+$/.test(commitish)) return undefined
  const res = git(["show", `${commitish}:package.json`], { allowFailure: true })
  if (res.status !== 0) return undefined
  return readPackageVersion(res.stdout, `${commitish}:package.json`)
}

function resolveCommit(commitish) {
  return git(["rev-parse", "--verify", `${commitish}^{commit}`]).stdout.trim()
}

function git(args, { allowFailure = false } = {}) {
  const result = spawnSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" })
  if (result.status === null && result.error) {
    throw new Error(`Could not run git: ${result.error.message}`)
  }
  if (result.status !== 0 && !allowFailure) {
    const detail = result.stderr.trim() || result.stdout.trim()
    throw new Error(detail || `git ${args.join(" ")} failed`)
  }
  return result
}

function cmdCheck(args) {
  let tag
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--tag") {
      tag = args[++i]
      if (!tag) throw new Error("--tag requires a value")
    } else {
      throw new Error(`Unknown argument to check: ${args[i]}`)
    }
  }

  const pkgVersion = readWorkingTreeVersion()
  if (tag !== undefined) {
    const parsed = parseTag(tag)
    if (parsed.version.text !== pkgVersion.text) {
      throw new Error(
        `Tag ${tag} does not match package.json version ${pkgVersion.text}`,
      )
    }
  }
  console.log(`package.json version ${pkgVersion.text} is valid`)
}

function cmdDistTag(args) {
  if (args.length !== 1) {
    throw new Error("dist-tag requires exactly one <tag> argument")
  }
  const { version } = parseTag(args[0])
  process.stdout.write(`${distTagForVersion(version)}\n`)
}

function cmdChanged(args) {
  let githubOutput = false
  const positional = []
  for (const arg of args) {
    if (arg === "--github-output") {
      githubOutput = true
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option to changed: ${arg}`)
    } else {
      positional.push(arg)
    }
  }
  if (positional.length > 2) {
    throw new Error("changed accepts at most <before> and <after>")
  }

  const before = positional[0] ?? "HEAD~1"
  const after = positional[1] ?? "HEAD"
  const afterCommit = resolveCommit(after)
  const afterVersion = readVersionAtCommit(afterCommit)
  if (!afterVersion) {
    throw new Error(`Could not read package.json at ${after}`)
  }

  const beforeVersion = readVersionAtCommit(before)
  const changed = beforeVersion?.text !== afterVersion.text
  const tag = changed ? `v${afterVersion.text}` : ""

  if (githubOutput) {
    const outputPath = process.env.GITHUB_OUTPUT
    if (!outputPath) {
      throw new Error("GITHUB_OUTPUT environment variable is not set")
    }
    appendFileSync(outputPath, `changed=${changed}\ntag=${tag}\n`)
    console.log(
      changed
        ? `package.json version changed to ${afterVersion.text} (${tag})`
        : `package.json version unchanged (${afterVersion.text})`,
    )
    return
  }

  if (changed) process.stdout.write(`${tag}\n`)
}

function cmdTag(args) {
  if (args.length > 1) {
    throw new Error("tag accepts at most one <commitish> argument")
  }
  const commit = resolveCommit(args[0] ?? "HEAD")
  const version = readVersionAtCommit(commit)
  if (!version) {
    throw new Error(`Could not read package.json at ${commit}`)
  }
  const tag = `v${version.text}`
  const existing = git(
    ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`],
    { allowFailure: true },
  )
  if (existing.status === 0) {
    const existingCommit = existing.stdout.trim()
    if (existingCommit !== commit) {
      throw new Error(
        `Tag ${tag} already points to ${existingCommit}, not ${commit}`,
      )
    }
  } else {
    git(["tag", "--annotate", tag, "--message", `Release ${tag}`, commit])
  }
  process.stdout.write(`${tag}\n`)
}

function cmdNotes(args) {
  let file
  let tag
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--file") {
      file = args[++i]
      if (!file) throw new Error("--file requires a value")
    } else if (args[i].startsWith("-")) {
      throw new Error(`Unknown option to notes: ${args[i]}`)
    } else if (tag === undefined) {
      tag = args[i]
    } else {
      throw new Error(`Unexpected argument to notes: ${args[i]}`)
    }
  }
  if (!tag) throw new Error("notes requires a <tag> argument")

  const { version } = parseTag(tag)
  const changelogPath = file ?? CHANGELOG_PATH
  if (file === undefined && !existsSync(changelogPath)) return

  const contents = readFileSync(changelogPath, "utf8")
  const notes = extractChangelogSection(contents, version.text)
  if (notes.length > 0) process.stdout.write(`${notes}\n`)
}

function main(argv) {
  const [command, ...rest] = argv
  switch (command) {
    case "check":
      cmdCheck(rest)
      break
    case "dist-tag":
      cmdDistTag(rest)
      break
    case "changed":
      cmdChanged(rest)
      break
    case "tag":
      cmdTag(rest)
      break
    case "notes":
      cmdNotes(rest)
      break
    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(USAGE)
      break
    default:
      throw new Error(`Unknown command: ${command}\n\n${USAGE}`)
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

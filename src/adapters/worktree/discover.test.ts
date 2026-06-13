import { Effect } from "effect"
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import * as Discover from "./discover.js"

describe("repo discovery", () => {
  let tmpDir = ""

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "iris-discover-"))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it("finds nested git repos", async () => {
    await fs.mkdir(path.join(tmpDir, "api", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "web", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "docs"), { recursive: true })

    const repos = await Effect.runPromise(Discover.discover(tmpDir))
    expect(repos.map((r) => r.name).sort()).toEqual(["api", "web"])
  })

  it("finds root repo when project is itself a git repo", async () => {
    await fs.mkdir(path.join(tmpDir, ".git"), { recursive: true })
    const repos = await Effect.runPromise(Discover.discover(tmpDir))
    expect(repos).toHaveLength(1)
    expect(repos[0]?.relativePath).toBe(".")
  })

  it("picks specified repo", async () => {
    await fs.mkdir(path.join(tmpDir, "api", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "web", ".git"), { recursive: true })
    const repos = await Effect.runPromise(Discover.discover(tmpDir))
    const picked = Discover.pickRepo(repos, "api")
    expect(picked?.name).toBe("api")
  })

  it("picks shallowest nested repo by default", async () => {
    await fs.mkdir(path.join(tmpDir, "packages", "core", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "apps", "web", ".git"), { recursive: true })
    const repos = await Effect.runPromise(Discover.discover(tmpDir, { maxDepth: 3 }))
    const picked = Discover.pickRepo(repos)
    expect(picked?.name).toBe("web")
  })
})

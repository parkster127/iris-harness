import { Effect } from "effect"
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import * as Layout from "./layout.js"

describe("workspace layout", () => {
  let tmpDir = ""

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "iris-layout-"))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it("detects workspace with nested repos", async () => {
    await fs.mkdir(path.join(tmpDir, "api", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "web", ".git"), { recursive: true })

    const layout = await Effect.runPromise(Layout.detectLayout(tmpDir))
    expect(layout.mode).toBe("workspace")
    expect(layout.repos.map((r) => r.name).sort()).toEqual(["api", "web"])
  })

  it("detects single-repo project", async () => {
    await fs.mkdir(path.join(tmpDir, ".git"), { recursive: true })

    const layout = await Effect.runPromise(Layout.detectLayout(tmpDir))
    expect(layout.mode).toBe("single-repo")
    expect(layout.repos).toHaveLength(1)
    expect(layout.repos[0]?.relativePath).toBe(".")
  })

  it("detects empty project", async () => {
    const layout = await Effect.runPromise(Layout.detectLayout(tmpDir))
    expect(layout.mode).toBe("empty")
    expect(layout.repos).toHaveLength(0)
  })

  it("picks default repo in workspace", async () => {
    await fs.mkdir(path.join(tmpDir, "api", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "web", ".git"), { recursive: true })

    const layout = await Effect.runPromise(Layout.detectLayout(tmpDir))
    const picked = Layout.defaultRepo(layout)
    expect(picked).toBeDefined()
    expect(picked!.name).toBe("api")
  })

  it("picks preferred repo", async () => {
    await fs.mkdir(path.join(tmpDir, "api", ".git"), { recursive: true })
    await fs.mkdir(path.join(tmpDir, "web", ".git"), { recursive: true })

    const layout = await Effect.runPromise(Layout.detectLayout(tmpDir))
    const picked = Layout.defaultRepo(layout, "web")
    expect(picked).toBeDefined()
    expect(picked!.name).toBe("web")
  })
})

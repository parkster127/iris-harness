import { Effect } from "effect"
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as os from "node:os"
import * as Registry from "./registry.js"

describe("skill registry", () => {
  let tmpDir = ""

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "iris-registry-"))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it("discovers a project skill and writes registry", async () => {
    const skillDir = path.join(tmpDir, ".opencode", "skills", "test-skill")
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: test-skill\ndescription: A test skill\n---\n\nbody\n",
      "utf-8",
    )

    const result = await Effect.runPromise(Registry.refresh({ cwd: tmpDir, includeSdd: true }))

    expect(result.entries.some((e) => e.name === "test-skill")).toBe(true)
    expect(result.regenerated).toBe(true)
    expect(result.registryPath).toBe(path.join(tmpDir, ".atl", "skill-registry.md"))

    const registryMd = await fs.readFile(result.registryPath, "utf-8")
    expect(registryMd).toContain("test-skill")
    expect(registryMd).toContain("A test skill")
  })

  it("excludes sdd skills when includeSdd is false", async () => {
    const skillDir = path.join(tmpDir, "skills", "sdd-apply")
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: sdd-apply\ndescription: apply phase\n---\n",
      "utf-8",
    )

    const without = await Effect.runPromise(Registry.refresh({ cwd: tmpDir, includeSdd: false }))
    expect(without.entries.some((e) => e.name === "sdd-apply")).toBe(false)

    const withSdd = await Effect.runPromise(Registry.refresh({ cwd: tmpDir, includeSdd: true }))
    expect(withSdd.entries.some((e) => e.name === "sdd-apply")).toBe(true)
  })

  it("selects skills for phase", async () => {
    const skillDir = path.join(tmpDir, "skills", "sdd-spec")
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, "SKILL.md"),
      "---\nname: sdd-spec\ndescription: spec phase\n---\n",
      "utf-8",
    )

    const result = await Effect.runPromise(Registry.refresh({ cwd: tmpDir, includeSdd: true }))
    const planning = Registry.skillsForPhase(result.entries, "planning")
    expect(planning.some((e) => e.name === "sdd-spec")).toBe(true)
  })
})

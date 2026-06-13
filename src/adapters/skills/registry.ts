// src/adapters/skills/registry.ts
// Native skill registry scanner — no external CLI calls.
// Mirrors Gentle-AI scan rules but keeps SDD skills available for harness use.

import { Effect } from "effect"
import * as fs from "node:fs/promises"
import * as fsSync from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import { createHash } from "node:crypto"
import type { HarnessError } from "../../core/types.js"

export interface SkillEntry {
  readonly name: string
  readonly description: string
  readonly path: string
  readonly scope: "project" | "user" | "global"
  readonly source: string
}

export interface RegistryResult {
  readonly entries: ReadonlyArray<SkillEntry>
  readonly sources: ReadonlyArray<string>
  readonly registryPath: string
  readonly cachePath: string
  readonly regenerated: boolean
  readonly reason: string
}

const EXCLUDE_NAMES = new Set(["_shared", "skill-registry", "_archived"])

const projectSkillDirs = (cwd: string): ReadonlyArray<string> => [
  path.join(cwd, "skills"),
  path.join(cwd, ".opencode", "skills"),
  path.join(cwd, ".claude", "skills"),
  path.join(cwd, ".gemini", "skills"),
  path.join(cwd, ".cursor", "skills"),
  path.join(cwd, ".github", "skills"),
  path.join(cwd, ".codex", "skills"),
  path.join(cwd, ".qwen", "skills"),
  path.join(cwd, ".kiro", "skills"),
  path.join(cwd, ".openclaw", "skills"),
  path.join(cwd, ".pi", "skills"),
  path.join(cwd, ".agent", "skills"),
  path.join(cwd, ".agents", "skills"),
  path.join(cwd, ".atl", "skills"),
  path.join(cwd, ".hermes", "skills"),
]

const userSkillDirs = (home: string): ReadonlyArray<string> => [
  path.join(home, ".pi", "agent", "skills"),
  path.join(home, ".config", "agents", "skills"),
  path.join(home, ".agents", "skills"),
  path.join(home, ".kimi", "skills"),
  path.join(home, ".config", "opencode", "skills"),
  path.join(home, ".config", "kilo", "skills"),
  path.join(home, ".claude", "skills"),
  path.join(home, ".gemini", "skills"),
  path.join(home, ".gemini", "antigravity", "skills"),
  path.join(home, ".cursor", "skills"),
  path.join(home, ".copilot", "skills"),
  path.join(home, ".codex", "skills"),
  path.join(home, ".codeium", "windsurf", "skills"),
  path.join(home, ".qwen", "skills"),
  path.join(home, ".kiro", "skills"),
  path.join(home, ".openclaw", "skills"),
  path.join(home, ".hermes", "skills"),
]

const parseFrontmatter = (
  content: string,
): { readonly name: string; readonly description: string } => {
  const trimmed = content.trimStart()
  if (!trimmed.startsWith("---\n")) {
    return { name: "", description: "" }
  }
  const end = trimmed.indexOf("\n---", 4)
  if (end === -1) {
    return { name: "", description: "" }
  }
  const fm = trimmed.slice(4, end)
  const lines = fm.split("\n")
  let name = ""
  let description = ""
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "")
    const m = line.match(/^(\w+):\s*(.*)$/)
    if (!m) continue
    const key = m[1] as string
    let value = (m[2] as string).trim()
    value = value.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1")
    if (key === "name") name = value
    if (key === "description") description = value
  }
  return { name, description }
}

const dirExists = async (dir: string): Promise<boolean> => {
  try {
    const stat = await fs.stat(dir)
    return stat.isDirectory()
  } catch {
    return false
  }
}

const resolveRealPath = async (p: string): Promise<string | null> => {
  try {
    return await fs.realpath(p)
  } catch {
    return null
  }
}

interface SkillFile {
  readonly file: string
  readonly source: string
}

const listSkillFiles = async (
  dirs: ReadonlyArray<string>,
): Promise<ReadonlyArray<SkillFile>> => {
  const out: SkillFile[] = []
  for (const dir of dirs) {
    if (!(await dirExists(dir))) continue
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const skillDir = path.join(dir, entry.name)
      const skillFile = path.join(skillDir, "SKILL.md")
      try {
        const stat = await fs.stat(skillFile)
        if (stat.isFile()) {
          out.push({ file: skillFile, source: dir })
        }
      } catch {
        // ignore
      }
    }
  }
  return out
}

const loadSkill = async (
  file: string,
  source: string,
  cwd: string,
): Promise<SkillEntry | null> => {
  const content = await fs.readFile(file, "utf-8")
  const { name, description } = parseFrontmatter(content)
  const displayName = name || path.basename(path.dirname(file))
  if (EXCLUDE_NAMES.has(displayName)) return null

  const realCwd = await resolveRealPath(cwd)
  const realSource = await resolveRealPath(source)
  const scope: SkillEntry["scope"] =
    realSource && realCwd && realSource.startsWith(realCwd) ? "project" : "user"

  return {
    name: displayName,
    description,
    path: file,
    scope,
    source,
  }
}

const fingerprint = (files: ReadonlyArray<SkillFile>): string => {
  const h = createHash("sha1")
  h.update("schema:iris:4\n")
  for (const { file } of files) {
    try {
      const stat = fsSync.statSync(file)
      h.update(`${file}:${stat.mtime.getTime()}:${stat.size}\n`)
    } catch {
      h.update(`${file}:missing\n`)
    }
  }
  return h.digest("hex")
}

const readCachedFingerprint = async (cachePath: string): Promise<string | null> => {
  try {
    const raw = await fs.readFile(cachePath, "utf-8")
    const parsed = JSON.parse(raw) as { fingerprint?: string }
    return parsed.fingerprint ?? null
  } catch {
    return null
  }
}

const renderRegistry = (
  cwd: string,
  sources: ReadonlyArray<string>,
  entries: ReadonlyArray<SkillEntry>,
): string => {
  const projectName = path.basename(cwd)
  const lines: string[] = [
    `# Skill Registry — ${projectName}`,
    "",
    "<!-- Auto-generated by iris-harness. Run `iris_skill_registry_refresh` to regenerate. -->",
    "",
    "## Sources scanned",
    "",
  ]
  for (const src of sources) {
    lines.push(`- ${src}`)
  }
  lines.push(
    "",
    "## Skills",
    "",
    "| Skill | Trigger / description | Scope | Path |",
    "| --- | --- | --- | --- |",
  )
  for (const entry of entries) {
    const desc = entry.description.replace(/\|/g, "\\|")
    lines.push(
      `| \`${entry.name}\` | ${desc} | ${entry.scope} | \`${entry.path}\` |`,
    )
  }
  lines.push("")
  return lines.join("\n")
}

const ensureGitignore = async (cwd: string): Promise<void> => {
  const gitignorePath = path.join(cwd, ".gitignore")
  let existing = ""
  try {
    existing = await fs.readFile(gitignorePath, "utf-8")
  } catch {
    // no gitignore
  }
  for (const line of existing.split("\n")) {
    const trimmed = line.trim()
    if (trimmed === ".atl" || trimmed === ".atl/") return
  }
  const prefix = existing.length > 0 && !existing.endsWith("\n") ? "\n" : ""
  const header = existing.includes("# Local AI runtime state") ? "" : "# Local AI runtime state\n"
  await fs.writeFile(gitignorePath, `${existing}${prefix}${header}.atl/\n`, "utf-8")
}

export interface RefreshOptions {
  readonly cwd: string
  readonly force?: boolean
  readonly includeSdd?: boolean
  readonly writeFile?: boolean
}

const tryCatchHarness = <A>(
  promise: () => Promise<A>,
): Effect.Effect<A, HarnessError> =>
  Effect.tryPromise({
    try: promise,
    catch: (e) => ({
      _tag: "GentleAiUnavailable" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

const filterExistingDirs = async (
  dirs: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> => {
  const out: string[] = []
  for (const dir of dirs) {
    if (await dirExists(dir)) out.push(dir)
  }
  return out
}

export const refresh = (
  options: RefreshOptions,
): Effect.Effect<RegistryResult, HarnessError> =>
  Effect.gen(function* () {
    const cwd = path.resolve(options.cwd)
    const home = os.homedir()
    const dirs = [...projectSkillDirs(cwd), ...userSkillDirs(home)]
    const existingDirs = yield* tryCatchHarness(() => filterExistingDirs(dirs))

    const files = yield* tryCatchHarness(() => listSkillFiles(existingDirs))

    const entries: SkillEntry[] = []
    const seen = new Set<string>()
    for (const { file, source } of files) {
      const skill = yield* tryCatchHarness(() => loadSkill(file, source, cwd)).pipe(
        Effect.orElseSucceed(() => null as SkillEntry | null),
      )
      if (!skill) continue
      if (seen.has(skill.name)) continue
      if (!options.includeSdd && skill.name.startsWith("sdd-")) continue
      seen.add(skill.name)
      entries.push(skill)
    }

    const registryPath = path.join(cwd, ".atl", "skill-registry.md")
    const cachePath = path.join(cwd, ".atl", ".skill-registry.cache.json")

    const fp = fingerprint(files)
    const cached = yield* tryCatchHarness(() => readCachedFingerprint(cachePath)).pipe(
      Effect.orElseSucceed(() => null as string | null),
    )

    const cacheHit = !options.force && cached === fp
    const regenerated = !cacheHit

    if (regenerated) {
      yield* tryCatchHarness(async () => {
        await fs.mkdir(path.join(cwd, ".atl"), { recursive: true })
        if (options.writeFile !== false) {
          await fs.writeFile(registryPath, renderRegistry(cwd, existingDirs, entries), "utf-8")
        }
        await fs.writeFile(
          cachePath,
          JSON.stringify({ fingerprint: fp }, null, 2) + "\n",
          "utf-8",
        )
        await ensureGitignore(cwd)
      })
    }

    return {
      entries,
      sources: existingDirs,
      registryPath,
      cachePath,
      regenerated,
      reason: cacheHit ? "cache-hit" : options.force ? "forced" : "fingerprint-changed",
    }
  })

export const skillsForPhase = (
  entries: ReadonlyArray<SkillEntry>,
  phase: string,
): ReadonlyArray<SkillEntry> => {
  const sddMap: Record<string, ReadonlyArray<string>> = {
    discovery: ["sdd-init", "sdd-explore"],
    research: ["sdd-explore"],
    planning: ["sdd-propose", "sdd-spec", "sdd-design", "sdd-tasks"],
    coding: ["sdd-apply"],
    verify: ["sdd-verify"],
    review: [],
    fix: ["sdd-apply"],
    archive: ["sdd-archive"],
    complete: [],
  }
  const names = sddMap[phase] ?? []
  return entries.filter((e) => names.includes(e.name))
}

export const findSkill = (
  entries: ReadonlyArray<SkillEntry>,
  name: string,
): SkillEntry | undefined => entries.find((e) => e.name === name)

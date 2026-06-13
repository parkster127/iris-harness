// src/adapters/workspace/layout.ts
// Detect whether projectRoot is a git repo itself or a workspace containing
// nested git repos. No hardcoded repo names.

import { Effect } from "effect"
import * as fs from "node:fs/promises"
import type { Dirent } from "node:fs"
import * as path from "node:path"
import type { HarnessError } from "../../core/types.js"

export type WorkspaceMode = "single-repo" | "workspace" | "empty"

export interface WorkspaceLayout {
  readonly mode: WorkspaceMode
  readonly projectRoot: string
  readonly repos: ReadonlyArray<{
    readonly name: string
    readonly relativePath: string
    readonly absolutePath: string
    readonly depth: number
  }>
  readonly hasOpenSpec: boolean
  readonly hasGitIgnore: boolean
}

const isGitRepo = async (dir: string): Promise<boolean> => {
  try {
    const stat = await fs.stat(path.join(dir, ".git"))
    return stat.isDirectory()
  } catch {
    return false
  }
}

const findRepos = async (
  root: string,
  maxDepth: number,
): Promise<ReadonlyArray<WorkspaceLayout["repos"][number]>> => {
  const results: WorkspaceLayout["repos"][number][] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > maxDepth) return
    let entries: Dirent[] = []
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name === ".git") continue
      const fullPath = path.join(dir, entry.name)
      if (await isGitRepo(fullPath)) {
        results.push({
          name: entry.name,
          relativePath: path.relative(root, fullPath),
          absolutePath: fullPath,
          depth,
        })
      } else {
        await walk(fullPath, depth + 1)
      }
    }
  }

  if (await isGitRepo(root)) {
    results.push({
      name: path.basename(root),
      relativePath: ".",
      absolutePath: root,
      depth: 0,
    })
  } else {
    await walk(root, 1)
  }

  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}

const fileExists = async (p: string): Promise<boolean> => {
  try {
    const stat = await fs.stat(p)
    return stat.isFile() || stat.isDirectory()
  } catch {
    return false
  }
}

export const detectLayout = (
  projectRoot: string,
): Effect.Effect<WorkspaceLayout, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const root = path.resolve(projectRoot)
      const repos = await findRepos(root, 2)
      const firstRepo = repos[0]
      const mode: WorkspaceMode =
        repos.length === 0
          ? "empty"
          : repos.length === 1 && firstRepo !== undefined && firstRepo.relativePath === "."
            ? "single-repo"
            : "workspace"
      return {
        mode,
        projectRoot: root,
        repos,
        hasOpenSpec: await fileExists(path.join(root, "openspec")),
        hasGitIgnore: await fileExists(path.join(root, ".gitignore")),
      }
    },
    catch: (e) => ({
      _tag: "WorktreeError" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

export const defaultRepo = (
  layout: WorkspaceLayout,
  preferred?: string,
): WorkspaceLayout["repos"][number] | undefined => {
  if (preferred) {
    return layout.repos.find(
      (r) => r.name === preferred || r.relativePath === preferred || r.absolutePath === preferred,
    )
  }
  if (layout.mode === "single-repo") return layout.repos[0]
  // Workspace: prefer shallowest repo, alphabetical tie-break.
  const nested = layout.repos.filter((r) => r.relativePath !== ".")
  return nested.sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name))[0]
}

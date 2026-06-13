// src/adapters/worktree/discover.ts
// Discover nested git repositories under a project root.
// No hardcoded repo names — works for any workspace layout.

import { Effect } from "effect"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import type { HarnessError } from "../../core/types.js"

export interface RepoEntry {
  readonly name: string
  readonly path: string
  readonly relativePath: string
  readonly depth: number
}

const isGitRepo = async (dir: string): Promise<boolean> => {
  try {
    const stat = await fs.stat(path.join(dir, ".git"))
    return stat.isDirectory()
  } catch {
    return false
  }
}

const discoverRepos = async (
  root: string,
  options: { readonly maxDepth?: number } = {},
): Promise<ReadonlyArray<RepoEntry>> => {
  const maxDepth = options.maxDepth ?? 2
  const results: RepoEntry[] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > maxDepth) return
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const fullPath = path.join(dir, entry.name)
      if (await isGitRepo(fullPath)) {
        results.push({
          name: entry.name,
          path: fullPath,
          relativePath: path.relative(root, fullPath),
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
      path: root,
      relativePath: ".",
      depth: 0,
    })
  } else {
    await walk(root, 1)
  }

  return results.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
}

export const discover = (
  projectRoot: string,
  options?: { readonly maxDepth?: number },
): Effect.Effect<ReadonlyArray<RepoEntry>, HarnessError> =>
  Effect.tryPromise({
    try: () => discoverRepos(path.resolve(projectRoot), options),
    catch: (e) => ({
      _tag: "WorktreeError" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

export const pickRepo = (
  repos: ReadonlyArray<RepoEntry>,
  repoName?: string,
): RepoEntry | undefined => {
  if (repoName) return repos.find((r) => r.name === repoName || r.relativePath === repoName)
  // Prefer the only repo, or the shallowest repo that is not the root itself.
  if (repos.length === 1) return repos[0]
  const nested = repos.filter((r) => r.relativePath !== ".")
  if (nested.length === 1) return nested[0]
  return nested.sort((a, b) => a.depth - b.depth)[0]
}

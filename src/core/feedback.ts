// src/core/feedback.ts
// Parse termctrl snapshots to detect agent state: working, completed, error, idle

export type AgentState = "working" | "completed" | "error" | "idle" | "starting"

export interface FeedbackResult {
  readonly state: AgentState
  readonly confidence: number
  readonly indicators: ReadonlyArray<string>
  readonly excerpt: string
  readonly recommendation: string
}

const MAX_EXCERPT_LINES = 5

// Patterns that indicate completion
const COMPLETION_PATTERNS: ReadonlyArray<{ pattern: RegExp; indicator: string }> = [
  { pattern: /git commit/i, indicator: "git commit detected" },
  { pattern: /committed/i, indicator: "commit message found" },
  { pattern: /\[x\].*task/i, indicator: "task checkbox checked" },
  { pattern: /all tasks? complete/i, indicator: "all tasks complete" },
  { pattern: /apply-progress\.md.*complete/i, indicator: "apply-progress complete" },
  { pattern: /verify-report\.md/i, indicator: "verify report created" },
  { pattern: /done|finished|complete/i, indicator: "completion keyword" },
]

// Patterns that indicate errors
const ERROR_PATTERNS: ReadonlyArray<{ pattern: RegExp; indicator: string }> = [
  { pattern: /error TS\d+:/i, indicator: "TypeScript error" },
  { pattern: /Error:\s.+/i, indicator: "runtime error" },
  { pattern: /FAILED/i, indicator: "FAILED keyword" },
  { pattern: /pnpm.*type-check.*exit/i, indicator: "type-check failed" },
  { pattern: /Cannot find module/i, indicator: "missing module" },
  { pattern: /SyntaxError/i, indicator: "syntax error" },
  { pattern: /Module not found/i, indicator: "module not found" },
]

// Patterns that indicate active work
const WORKING_PATTERNS: ReadonlyArray<{ pattern: RegExp; indicator: string }> = [
  { pattern: /Reading|Editing|Writing/i, indicator: "file operation in progress" },
  { pattern: /Running command/i, indicator: "command execution" },
  { pattern: /pnpm|npm|npx/i, indicator: "package manager active" },
  { pattern: /git (add|status|diff)/i, indicator: "git operation" },
]

// Patterns that indicate idle
const IDLE_PATTERNS: ReadonlyArray<{ pattern: RegExp; indicator: string }> = [
  { pattern: /^\s*>\s*$/m, indicator: "empty prompt" },
  { pattern: /opencode.*session/i, indicator: "session prompt only" },
]

const matchPatterns = (
  text: string,
  patterns: ReadonlyArray<{ pattern: RegExp; indicator: string }>,
): ReadonlyArray<string> => {
  const found: string[] = []
  for (const { pattern, indicator } of patterns) {
    if (pattern.test(text)) {
      found.push(indicator)
    }
  }
  return found
}

const extractExcerpt = (snapshot: string): string => {
  const lines = snapshot.split("\n").filter((l) => l.trim())
  if (lines.length === 0) return ""
  const start = Math.max(0, lines.length - MAX_EXCERPT_LINES)
  return lines.slice(start).join("\n")
}

export const parseSnapshot = (snapshot: string): FeedbackResult => {
  if (!snapshot || snapshot.trim().length === 0) {
    return {
      state: "starting",
      confidence: 0.5,
      indicators: ["empty snapshot"],
      excerpt: "",
      recommendation: "Agent may still be starting. Poll again in 30s.",
    }
  }

  const errors = matchPatterns(snapshot, ERROR_PATTERNS)
  const completions = matchPatterns(snapshot, COMPLETION_PATTERNS)
  const working = matchPatterns(snapshot, WORKING_PATTERNS)
  const idle = matchPatterns(snapshot, IDLE_PATTERNS)
  const excerpt = extractExcerpt(snapshot)

  // Priority: error > completed > working > idle > starting
  if (errors.length > 0) {
    return {
      state: "error",
      confidence: Math.min(0.9, 0.5 + errors.length * 0.15),
      indicators: errors,
      excerpt,
      recommendation: "Errors detected. Consider retry with iris_run_phase or fix manually.",
    }
  }

  if (completions.length >= 2) {
    return {
      state: "completed",
      confidence: Math.min(0.9, 0.5 + completions.length * 0.15),
      indicators: completions,
      excerpt,
      recommendation: "Phase appears complete. Commit with iris_worktree_commit.",
    }
  }

  if (working.length > 0) {
    return {
      state: "working",
      confidence: 0.7,
      indicators: working,
      excerpt,
      recommendation: "Agent is actively working. Poll again in 60s.",
    }
  }

  if (idle.length > 0 && completions.length === 0 && errors.length === 0) {
    return {
      state: "idle",
      confidence: 0.4,
      indicators: idle,
      excerpt,
      recommendation: "Agent appears idle. Check if it finished or is waiting for input.",
    }
  }

  return {
    state: "working",
    confidence: 0.3,
    indicators: ["no clear patterns"],
    excerpt,
    recommendation: "Activity unclear. Poll again in 60s.",
  }
}

// Build retry prompt that includes error context from previous attempt
export const buildRetryTask = (
  originalTask: string,
  feedback: FeedbackResult,
  attempt: number,
): string => {
  return `${originalTask}

## RETRY ATTEMPT ${attempt}

Your previous attempt encountered issues. Fix these before continuing:

### Detected Issues
${feedback.indicators.map((i) => `- ${i}`).join("\n")}

### Last Screen Output
\`\`\`
${feedback.excerpt}
\`\`\`

Read the error messages above carefully. Fix the root cause, not just the symptom.
After fixing, re-run type-check to confirm the fix.`
}

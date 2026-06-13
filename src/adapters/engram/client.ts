// src/adapters/engram/client.ts
// Real HTTP client for Engram local server

import { Effect } from "effect"
import type { HarnessError } from "../../core/types.js"

const ENGRAM_PORT = parseInt(process.env.ENGRAM_PORT ?? "7437", 10)
const ENGRAM_URL = `http://127.0.0.1:${ENGRAM_PORT}`

let sessionId: string | null = null

const ensureSession = (project: string): Effect.Effect<string, HarnessError> =>
  Effect.gen(function* () {
    if (sessionId) return sessionId
    const id = `iris-harness-${Date.now()}`
    yield* engramFetch("/sessions", {
      method: "POST",
      body: JSON.stringify({ id, project }),
    })
    sessionId = id
    return id
  })

export interface EngramObservation {
  readonly id?: number
  readonly title: string
  readonly content: string
  readonly project: string
  readonly type: string
  readonly topic_key?: string
}

export interface EngramContext {
  readonly project: string
  readonly sessions: ReadonlyArray<{ readonly id: string; readonly summary?: string }>
  readonly observations: ReadonlyArray<EngramObservation>
}

const engramFetch = (
  path: string,
  init?: RequestInit,
): Effect.Effect<unknown, HarnessError> =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${ENGRAM_URL}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers ?? {}),
        },
      })
      if (!res.ok) {
        throw new Error(`Engram ${init?.method ?? "GET"} ${path} -> ${res.status}`)
      }
      return res.status === 204 ? null : await res.json()
    },
    catch: (e) => ({
      _tag: "EngramUnavailable" as const,
      message: e instanceof Error ? e.message : String(e),
    }),
  })

export const engramHealth = (): Effect.Effect<boolean, never> =>
  Effect.tryPromise({
    try: async () => {
      const res = await fetch(`${ENGRAM_URL}/health`, { signal: AbortSignal.timeout(1000) })
      return res.ok
    },
    catch: () => false,
  }).pipe(Effect.orElseSucceed(() => false))

export const saveObservation = (
  observation: EngramObservation,
): Effect.Effect<EngramObservation, HarnessError> =>
  Effect.gen(function* () {
    const sid = yield* ensureSession(observation.project)
    return yield* engramFetch("/observations", {
      method: "POST",
      body: JSON.stringify({ ...observation, session_id: sid }),
    }).pipe(Effect.map((res) => (res as EngramObservation | null) ?? observation))
  })

export const getContext = (
  project: string,
): Effect.Effect<ReadonlyArray<string>, HarnessError> =>
  engramFetch(`/context?project=${encodeURIComponent(project)}`).pipe(
    Effect.map((res) => {
      const ctx = res as EngramContext | null
      if (!ctx?.observations) return []
      return ctx.observations.map((o) => `${o.title}\n${o.content}`)
    }),
  )

export const searchObservations = (
  project: string,
  query: string,
): Effect.Effect<ReadonlyArray<EngramObservation>, HarnessError> =>
  engramFetch(
    `/observations/search?project=${encodeURIComponent(project)}&q=${encodeURIComponent(query)}`,
  ).pipe(Effect.map((res) => (res as ReadonlyArray<EngramObservation> | null) ?? []))

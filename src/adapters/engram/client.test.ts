import { describe, it, expect } from "vitest"
import { Effect } from "effect"
import { engramHealth } from "./client.js"

describe("Engram adapter", () => {
  it("returns a boolean for health", async () => {
    const result = await Effect.runPromise(engramHealth())
    expect(typeof result).toBe("boolean")
  })
})

// src/core/utils.ts

import * as crypto from "node:crypto"

export const generateId = (): string =>
  crypto.randomUUID().replace(/-/g, "").slice(0, 16)

export const now = (): string => new Date().toISOString()

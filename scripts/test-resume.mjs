#!/usr/bin/env node
// The saved online match a reload reads back: well formed and fresh, or
// nothing.
//
// Run: node scripts/test-resume.mjs

import assert from "node:assert/strict";
import { packSavedMatch, readSavedMatch, MATCH_RESUME_MS } from "../main-site/js/matchmaking.js";
import { isValidCode, generateCode } from "../main-site/js/net.js";

const now = 1_000_000_000_000;
const code = generateCode();
const base = { role: "host", code, size: 4, players: [{ name: "A", host: true }], settings: { difficulty: "Medium" } };

const saved = readSavedMatch(packSavedMatch(base, now), isValidCode, now + 1000);
assert.equal(saved.role, "host");
assert.equal(saved.code, code);
assert.equal(saved.size, 4);
assert.deepEqual(saved.settings, base.settings);
assert.equal(readSavedMatch(packSavedMatch({ ...base, role: "guest" }, now), isValidCode, now).role, "guest");

assert.equal(readSavedMatch(packSavedMatch(base, now), isValidCode, now + MATCH_RESUME_MS + 1), null, "older than 15 minutes");
assert.ok(readSavedMatch(packSavedMatch(base, now), isValidCode, now + MATCH_RESUME_MS - 1));
assert.equal(readSavedMatch(packSavedMatch({ ...base, code: "abc" }, now), isValidCode, now), null, "bad code");
assert.equal(readSavedMatch(packSavedMatch({ ...base, role: "admin" }, now), isValidCode, now), null, "bad role");
assert.equal(readSavedMatch(packSavedMatch(base, now + 3_600_000), isValidCode, now), null, "from the future");
for (const junk of [null, "", "{", "[]", "7", '{"role":"host"}']) assert.equal(readSavedMatch(junk, isValidCode, now), null);
assert.equal(readSavedMatch(packSavedMatch({ ...base, size: 99 }, now), isValidCode, now).size, 8);

console.log("resume ok: fresh saved matches read back, stale or malformed ones do not.");

// A hosted game's reload record.
import { packReload, readReload, RELOAD_MAX_AGE_MS } from "../main-site/js/matchmaking.js";
const okCode = (c) => /^[A-Z0-9]{6}$/.test(c);
const t0 = 1_000_000;
if (readReload(packReload("ABC123", t0), okCode, t0 + 1000) !== "ABC123") throw new Error("fresh reload record not read");
if (readReload(packReload("ABC123", t0), okCode, t0 + RELOAD_MAX_AGE_MS + 1) !== null) throw new Error("stale reload record read");
if (readReload("{", okCode, t0) !== null || readReload(packReload("no", t0), okCode, t0) !== null || readReload(null, okCode, t0) !== null) throw new Error("bad reload record read");
console.log("reload record ok");

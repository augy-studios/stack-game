#!/usr/bin/env node
// Live chat, the parts that need no DOM: the shared filter, the host's relay
// path (clean, rate limit) and the kicked-guest refusal list.
//
// Run: node scripts/test-chat.mjs

import assert from "node:assert/strict";
import { cleanChat, makeRateLimit, CHAT_MAX, QUICK_CHAT } from "../main-site/js/chat-core.js";
import { makeChatRelay } from "../main-site/js/chat-host.js";
import { makeBanList } from "../main-site/js/net.js";

// The filter.
assert.equal(cleanChat("hello there"), "hello there");
assert.equal(cleanChat(""), null);
assert.equal(cleanChat("   "), null);
assert.equal(cleanChat(42), null);
assert.equal(cleanChat("classic assessment"), "classic assessment");
assert.notEqual(cleanChat("fuuuuck you"), "fuuuuck you");
assert.ok(!/fuck/i.test(cleanChat("what the fuck")));
assert.equal(cleanChat("x".repeat(500)).length, CHAT_MAX);
assert.ok(!/evil\.com/.test(cleanChat("visit www.evil.com now")));
for (const q of QUICK_CHAT) assert.equal(cleanChat(q), q, `quick chat ${q} survives the filter`);

// The rate limit: 3 messages in 5 seconds, per sender.
const rate = makeRateLimit();
assert.deepEqual([0, 1, 2, 3].map((i) => rate.allow("a", 1000 + i)), [true, true, true, false]);
assert.equal(rate.allow("b", 1004), true);
assert.equal(rate.allow("a", 7000), true);

// The host's relay: clean first, then limit, then deliver the cleaned text.
const relay = makeChatRelay();
assert.deepEqual(relay.receive("g1", 7, 0), { drop: true });
assert.deepEqual(relay.receive("g1", "   ", 0), { drop: true });
assert.deepEqual(relay.receive("g1", "  GG  ", 0), { text: "GG" });
assert.ok(!/shit/i.test(relay.receive("g1", "shit", 1).text));
assert.deepEqual(relay.receive("g1", "three", 2), { text: "three" });
assert.deepEqual(relay.receive("g1", "four", 3), { slow: true });
assert.deepEqual(relay.receive("g2", "hi", 3), { text: "hi" }, "limits are per sender");
relay.forget("g1");
assert.deepEqual(relay.receive("g1", "again", 4), { text: "again" });

// Kicked guests stay out, by peer id and by client key.
const bans = makeBanList();
assert.equal(bans.refuses("p1", "client1"), false);
bans.add("p1", "client1");
assert.equal(bans.refuses("p1", undefined), true);
assert.equal(bans.refuses("p2", "client1"), true, "a new peer id from the same browser");
assert.equal(bans.refuses("p2", "client2"), false);
assert.equal(bans.refuses("p3", undefined), false);

console.log("chat ok: filter, rate limit, host relay and kick refusal.");

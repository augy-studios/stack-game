#!/usr/bin/env node
// Live chat, the parts that need no DOM: the shared filter, the host's relay
// path (clean, rate limit) and the kicked-guest refusal list.
//
// Run: node scripts/test-chat.mjs

import assert from "node:assert/strict";
import { cleanChat, makeRateLimit, CHAT_MAX, QUICK_CHAT } from "../main-site/js/chat-core.js";
import { makeChatRelay } from "../main-site/js/chat-host.js";
import { makeBanList, Host, Guest, PROTOCOL_VERSION } from "../main-site/js/net.js";
import { getPlayerId, validPlayerId } from "../main-site/js/player-id.js";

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

// The hidden player id: stable, repaired when junk, and strictly validated.
{
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const id = getPlayerId();
  assert.ok(validPlayerId(id));
  assert.equal(getPlayerId(), id, "stable across calls");
  assert.equal(store.get("uwugames.playerId"), id);
  assert.notEqual(id, store.get("uwustack.clientKey"), "not the leaderboard key");
  store.set("uwugames.playerId", "!!junk!!");
  const { getPlayerId: fresh } = await import("../main-site/js/player-id.js?second");
  const repaired = fresh();
  assert.ok(validPlayerId(repaired) && repaired !== "!!junk!!", "junk is replaced");
  assert.equal(store.get("uwugames.playerId"), repaired);
  for (const bad of [null, undefined, 42, {}, "short", "x".repeat(65), "has space 12345", "bad/chars-1234"]) {
    assert.equal(validPlayerId(bad), null, `rejects ${String(bad)}`);
  }
  assert.equal(validPlayerId("a".repeat(8)), "a".repeat(8));
  assert.equal(validPlayerId("a".repeat(64)), "a".repeat(64));
  delete globalThis.localStorage;
}

// Ban list by pid, and its cap.
{
  const b = makeBanList(["pid-aaaaaaaa", "junk"]);
  assert.deepEqual(b.pids(), ["pid-aaaaaaaa"]);
  assert.equal(b.refuses("new-peer", "new-client", "pid-aaaaaaaa"), true);
  assert.equal(b.refuses("new-peer", "new-client", "pid-bbbbbbbb"), false);
  for (let i = 0; i < 60; i++) b.add(null, null, `pid-${String(i).padStart(8, "0")}`);
  assert.equal(b.pids().length, 50);
}

// The real Host with a fake PeerJS: a kicked pid is refused with a new peer id
// and a new client key, before it takes a seat, and survives a host reload.
{
  const peers = [];
  globalThis.window = {
    Peer: class {
      constructor() {
        this.h = {};
        peers.push(this);
      }
      on(e, f) {
        this.h[e] = f;
      }
      once(e, f) {
        this.h[e] = f;
      }
      destroy() {
        this.destroyed = true;
      }
    },
  };
  const fakeLink = (peer, client) => {
    const l = { peer, metadata: { client }, sent: [], open: false, closed: false, h: {} };
    l.on = (e, f) => (l.h[e] = f);
    l.send = (m) => l.sent.push(m);
    l.close = () => {
      l.closed = true;
      l.h.close?.();
    };
    return l;
  };
  const arrive = (host, peerObj, link, hello) => {
    peerObj.h.connection(link);
    link.h.open();
    if (hello) link.h.data(hello);
  };
  const run = async (bannedPids) => {
    const host = new Host({ maxGuests: 7, bannedPids });
    const joins = [];
    host.addEventListener("join", (e) => joins.push(e.detail.id));
    await host.start("ABCDEF");
    return { host, joins, peer: peers.at(-1) };
  };
  const pid = "pid-kicked-1234";
  let { host, joins, peer } = await run([]);
  const g = fakeLink("peer1", "client1");
  arrive(host, peer, g);
  assert.deepEqual(joins, [], "no seat before the hello");
  g.h.data({ type: "hello", v: PROTOCOL_VERSION, pid });
  assert.deepEqual(joins, ["peer1"]);
  assert.equal(host.kick("peer1"), true);
  assert.deepEqual(host.bans.pids(), [pid]);
  const saved = JSON.stringify(host.bans.pids());

  const back = fakeLink("peer2", "client2");
  arrive(host, peer, back, { type: "hello", v: PROTOCOL_VERSION, pid });
  assert.deepEqual(back.sent, [{ type: "kicked" }]);
  assert.ok(back.closed);
  assert.equal(host.links.size, 0);
  assert.deepEqual(joins, ["peer1"], "refused before taking a seat");
  const other = fakeLink("peer3", "client3");
  arrive(host, peer, other, { type: "hello", v: PROTOCOL_VERSION, pid: "pid-someone-else" });
  assert.deepEqual(joins, ["peer1", "peer3"]);
  const noPid = fakeLink("peer4", "client4");
  arrive(host, peer, noPid, { type: "hello", v: PROTOCOL_VERSION });
  assert.deepEqual(joins.at(-1), "peer4", "an old or missing pid is just not banned");

  // The host reloads and hosts the same code again with the saved list.
  host.close();
  ({ host, joins, peer } = await run(JSON.parse(saved)));
  const again = fakeLink("peer9", "client9");
  arrive(host, peer, again, { type: "hello", v: PROTOCOL_VERSION, pid });
  assert.deepEqual(again.sent, [{ type: "kicked" }]);
  assert.deepEqual(joins, []);
  // ...but a brand new game starts clean.
  host.close();
  ({ host, joins, peer } = await run([]));
  const fresh = fakeLink("peer10", "client10");
  arrive(host, peer, fresh, { type: "hello", v: PROTOCOL_VERSION, pid });
  assert.deepEqual(joins, ["peer10"]);
  host.close();
  delete globalThis.window;
}

// The guest's hello carries the pid.
{
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const g = new Guest();
  const sent = [];
  g.link = { open: true, send: (m) => sent.push(m) };
  g.onLinkOpen(g.link);
  assert.equal(sent[0].type, "hello");
  assert.equal(sent[0].v, PROTOCOL_VERSION);
  assert.ok(validPlayerId(sent[0].pid));
  delete globalThis.localStorage;
}

console.log("chat ok: filter, rate limit, host relay and kick refusal.");

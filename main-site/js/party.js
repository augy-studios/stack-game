// Races, per STUN-p2p-spec.md with the relay fallback from
// CFTURN-p2p-spec.md, over js/net.js.
//
// A guest tries the direct path first. If that reports unreachable, it tries
// once more through a Cloudflare TURN relay, and remembers for this tab that
// the code needed it, so a reconnect goes straight to the relay.
//
// One device hosts with a six character code, a link or a QR code; up to
// seven others join. When the host starts a race, every device builds its
// own tower from the same seed and settings, at the same moment, after a
// three second count. Taps never cross the network, so nobody's game waits
// on the wifi. Each device reports its height and score as it goes; the
// host keeps everyone's and sends the whole table to every guest 20 times a
// second, which is also how a guest knows the link is alive. The highest
// score when the last tower falls wins.
//
// Each player's tower is an ordinary game of their own: started online, it
// gets its own start ticket with the race's seed and can go on the
// leaderboard like any other.
//
// Online matches: "Find a match" queues this device with strangers who chose
// the same size (js/matchmaking.js). The server names one of them the host
// and hands everyone the host's code; from there it is an ordinary race, and
// ranked the same way, since each tower is started and submitted as always.
// The host starts the race when the table is full, or after 30 seconds with
// at least one guest.
//
// Messages, all small and all checked on arrival:
//   guest to host   hello { v, name }, progress { round, layers, score,
//                   alive, outcome }, chat { text }, bye
//   host to guest   state { v, phase, race, startIn, players, you },
//                   chat { from, name, text }, chatSlow, kicked, full, old
//
// Live chat rides the same connection and is relayed by the host, which
// cleans, rate limits and names every message (js/chat-host.js). It is never
// sent to or kept on a server.

import {
  Host, Guest, generateCode, normaliseCode, isValidCode, CODE_LENGTH, PROTOCOL_VERSION,
  getRelayIceServers, RELAY_TIMEOUT_MS,
} from "./net.js";
import { qrToSvg } from "./qr.js";
import { newSeed, cleanSeed } from "./seed.js";
import { cleanDifficulty, cleanTurn, cleanGameLimit, difficultyOf, describeTurn, describeGame } from "./rules.js";
import { getSettings } from "./settings.js";
import { MatchSearch, formatWait, packSavedMatch, readSavedMatch, packReload, readReload } from "./matchmaking.js";
import { clientKey } from "./api.js";
import { copyText, escapeHtml, store } from "./ui.js";
import { initChat, setChatActive, setChatPeople, showChat, chatNote, resetChat } from "./chat.js";
import { cleanChat, chatEnabled } from "./chat-core.js";
import { makeChatRelay } from "./chat-host.js";
import { startRace, setRaceHooks, menuSettings, showMenu, enterParty, busy, toast } from "./game.js";

const HOST_CODE_KEY = "uwustack.hostCode";
const LAST_CODE_KEY = "uwustack.lastCode";
const CLIENT_KEY = "uwustack.partyClient";
const BANNED_KEY = "uwustack.bannedPids"; // sessionStorage: this host's kicked player ids (JSON array)
const BANNED_CODE_KEY = "uwustack.bannedCode"; // sessionStorage: the code those bans belong to
const RELAY_KEY = "uwustack.relayCode"; // sessionStorage: the code that last needed the relay
const RELOAD_KEY = "uwustack.hostReload"; // sessionStorage: this tab's hosted code, to host it again after a reload
const ONLINE_KEY = "uwustack.onlineMatch"; // sessionStorage: the match this tab is in, for a reload
const PREFETCH_AFTER_MS = 5000;
const MAX_GUESTS = 7;
const MAX_MATCH = MAX_GUESTS + 1;
const MATCH_SIZE_KEY = "uwustack.matchSize";
const MATCH_HOST_WAIT_MS = 30000; // the host waits this long for the others
const MATCH_JOIN_RETRY_MS = 2000; // a guest that finds nobody yet tries again
const MATCH_JOIN_FOR_MS = 20000; // ...for this long
const MATCH_START_DELAY_MS = 800; // a full table starts once the last name arrives
const COUNTDOWN_MS = 3500;
const STALE_MS = 2000;
const HOST_SILENT_MS = 6000; // no state this long: the host is gone
const REJOIN_DELAYS = [1500, 3000, 5000]; // then every 5 s
const REJOIN_FOR_MS = 120000;
const TAKEN_TRIES = 10; // a reloaded host asking for its old code again
const TAKEN_RETRY_MS = 2000;
const OUTCOMES = new Set(["miss", "water", "time", "quit"]);

const $ = (id) => document.getElementById(id);

const P = {
  role: null, // null | host | guest
  host: null,
  guest: null,
  code: "",
  status: "idle",
  message: "",
  players: new Map(), // id -> { id, name, layers, score, alive, outcome, round, gone }
  phase: "lobby", // lobby | countdown | racing | done
  race: null, // { seed, settings, round }
  raceAt: 0, // host: when the countdown ends
  me: "host",
  joined: 0, // guest: the round this device is playing
  lastState: 0,
  takenTries: 0,
  relay: false, // guest: this attempt goes through the relay
  online: false, // this session came from "Find a match"
  reopened: false, // host: an online match's code, hosted again after a reload
  resumed: false, // guest: rejoining an online match after a reload
  note: "", // the host's "Reopened your online match" line
  onlineSince: 0, // guest: when the first attempt began
  match: null, // { size, players, settings }, from the server
  searching: false,
  searchText: "",
};

let search = null; // the running MatchSearch
let matchTimer = null; // host: the 30 second wait for guests
let matchStartTimer = null;
let matchRetryTimer = null; // guest: the next try while the host registers
let matchAutoStarted = false;
let reopenSince = 0;

// The guest's relay fallback.
let attemptSeq = 0; // bumped by every attempt and by leaving, to spot stale ones
let prefetch = null; // a getRelayIceServers() promise started early
let prefetchTimer = null;

const session = {
  get(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch {}
  },
  remove(key) {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  },
};

const relay = makeChatRelay(); // host: cleans and rate limits chat

let beat = null;
let wakeLock = null;

/* ---- names and the table ---- */

function cleanName(value, fallback) {
  const text = typeof value === "string" ? value.normalize("NFKC").replace(/\p{C}/gu, "").replace(/\s+/gu, " ").trim() : "";
  const cut = Array.from(text).slice(0, 20).join("").trim();
  return cut || fallback;
}

const myName = () => getSettings().name ?? (P.role === "host" ? "Host" : "Guest");

function int(value, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
}

function freshPlayer(id, name) {
  return { id, name, layers: 0, score: 0, alive: true, outcome: null, round: 0, gone: false };
}

function ranked() {
  return [...P.players.values()]
    .filter((p) => !p.gone || p.round === P.race?.round)
    .sort((a, b) => b.score - a.score || b.layers - a.layers || a.name.localeCompare(b.name));
}

function snapshot(to) {
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    phase: P.phase,
    race: P.race,
    startIn: P.phase === "countdown" ? Math.max(0, Math.round(P.raceAt - performance.now())) : 0,
    players: ranked().map(({ id, name, layers, score, alive, outcome, round, gone }) => ({ id, name, layers, score, alive, outcome, round, gone })),
    you: to,
  };
}

function broadcast() {
  if (!P.host) return;
  for (const id of P.host.links.keys()) P.host.send(snapshot(id), id);
}

// Host only: moves the race on as players finish.
function settlePhase() {
  if (P.phase === "countdown" && performance.now() >= P.raceAt) P.phase = "racing";
  if (P.phase === "racing") {
    const racers = [...P.players.values()].filter((p) => p.round === P.race.round && !p.gone);
    if (racers.length && racers.every((p) => !p.alive)) P.phase = "done";
  }
}

/* ---- drawing ---- */

function describeRace(race) {
  if (!race) return "";
  const s = race.settings;
  return `${difficultyOf(s.difficulty).label}, ${describeTurn(s.turn).toLowerCase()}, ${describeGame(s.game).toLowerCase()}.`;
}

const ENDED = { miss: "missed", water: "washed away", time: "time up", quit: "left" };

function playerLine(p, { live }) {
  const kick = P.role === "host" && p.id !== "host" && !p.gone
    ? `<button class="seat-kick" type="button" data-kick="${escapeHtml(p.id)}" aria-label="Remove ${escapeHtml(p.name)} from the game">Remove</button>`
    : "";
  const you = p.id === P.me ? " (you)" : "";
  const state = p.gone ? "gone" : live ? (p.alive ? `${p.layers} high` : `${ENDED[p.outcome] ?? "out"}, ${p.layers} high`) : "ready";
  return `<li class="seat${p.id === P.me ? " me" : ""}${live && !p.alive ? " out" : ""}">
    <span class="seat-name">${escapeHtml(p.name)}${you}</span>
    <span class="seat-state">${escapeHtml(state)}</span>
    ${live ? `<span class="seat-score">${p.score}</span>` : ""}
    ${kick}
  </li>`;
}

function render() {
  const inParty = P.role !== null;
  $("partyChoose").classList.toggle("hidden", inParty || P.searching);
  $("partySearch").classList.toggle("hidden", !P.searching);
  $("searchStatus").textContent = P.searchText;
  $("wifiNote").classList.toggle("hidden", P.online || P.searching);
  $("partyTitle").textContent = P.online || P.searching ? "Online match" : "Race";
  renderMatch();
  $("partyHost").classList.toggle("hidden", P.role !== "host");
  $("newCodeBtn").classList.toggle("hidden", P.role !== "host" || P.online || P.reopened);
  $("partyRetryBtn").classList.toggle("hidden", !(P.role === "guest" && ["unreachable", "error", "dropped"].includes(P.status)));
  $("partyRetryLabel").textContent = P.online ? "Search again" : "Try again";
  $("partyLeaveLabel").textContent = inParty ? "Leave" : "Cancel";

  const live = P.phase !== "lobby";
  const list = ranked();
  $("seatList").classList.toggle("hidden", !inParty || list.length === 0);
  $("seatList").innerHTML = list.map((p) => playerLine(p, { live })).join("");

  const settingsText = P.role === "host" ? `Next race: ${describeRace({ settings: menuSettings() })} Change these on the start panel.` : P.race ? `This race: ${describeRace(P.race)}` : "";
  $("partySettings").textContent = settingsText;
  $("partySettings").classList.toggle("hidden", !settingsText);

  const guests = P.host ? P.host.links.size : 0;
  const canStart = P.role === "host" && (P.phase === "lobby" || P.phase === "done") && guests > 0;
  $("raceStartBtn").classList.toggle("hidden", !canStart);

  $("partyStatus").textContent = statusText();
  $("partyStatus").classList.toggle("error", ["error", "unreachable", "dropped"].includes(P.status));

  renderBoards();
  renderChat();
}

// Chat shows while connected, and lists the others for mute and remove.
function renderChat() {
  const guests = P.host ? P.host.links.size : 0;
  const connected = P.role === "host" ? guests > 0 : P.role === "guest" && (P.status === "connected" || P.status === "stale");
  setChatActive(connected);
  setChatPeople(
    connected
      ? ranked().filter((p) => p.id !== P.me && !p.gone).map((p) => ({ id: p.id, name: p.name }))
      : []
  );
}

// The kicked player ids live in this tab's sessionStorage, so a host reload
// that hosts the same code again keeps them. Never sent anywhere.
function savedBans(code) {
  if (session.get(BANNED_CODE_KEY) !== code) return [];
  try {
    const list = JSON.parse(session.get(BANNED_KEY));
    return Array.isArray(list) ? list.slice(-50) : [];
  } catch {
    return [];
  }
}

function saveBans() {
  if (!P.host) return;
  session.set(BANNED_KEY, JSON.stringify(P.host.bans.pids()));
  session.set(BANNED_CODE_KEY, P.code);
}

function clearBans() {
  session.remove(BANNED_KEY);
  session.remove(BANNED_CODE_KEY);
}

// Host: remove a guest for the rest of this session.
function kickPlayer(id) {
  const p = P.players.get(id);
  if (P.role !== "host" || !p || !P.host) return;
  const name = p.name;
  if (!window.confirm(`Remove ${name}?`)) return;
  if (P.host.kick(id)) {
    saveBans();
    chatNote(`${name} was removed.`);
  }
}

// Host: a message from a guest, or the host's own, through the one path.
function relayChat(fromId, raw) {
  const out = relay.receive(fromId, raw);
  if (out.slow) {
    if (fromId === "host") chatNote("Slow down a little.");
    else P.host.send({ type: "chatSlow" }, fromId);
    return;
  }
  if (out.drop) return;
  const name = P.players.get(fromId)?.name ?? "Player";
  P.host.send({ type: "chat", from: fromId, name, text: out.text });
  showChat({ from: fromId, name, text: out.text, me: fromId === "host" });
}

// What the chat panel asks of the party.
function sendChat(text) {
  if (P.role === "host" && P.host) relayChat("host", text);
  else if (P.role === "guest") P.guest?.send({ type: "chat", text });
}

// "Match found": who is in, and the host's options.
function renderMatch() {
  const box = $("matchFound");
  if (P.note && P.role === "host") {
    box.textContent = P.note;
    box.classList.remove("hidden");
    return;
  }
  box.classList.toggle("hidden", !P.online || !P.match);
  if (!P.online || !P.match) return;
  const names = P.match.players.map((p, i) => `${escapeHtml(p.name || "Player")}${p.host ? " (host)" : ""}`).join(", ");
  const options = Object.values(P.match.settings).map((v) => escapeHtml(String(v))).join(", ");
  box.innerHTML = `<strong>Match found.</strong> ${names}.${options ? ` The host's rules: ${options}.` : ""}`;
}

function statusText() {
  if (P.message) return P.message;
  const guests = P.host ? P.host.links.size : 0;
  switch (P.status) {
    case "connecting":
      if (P.role === "host") return "Getting a code.";
      return P.relay ? "Trying another route..." : "Connecting.";
    case "waiting":
      if (P.online) return `Waiting for the others to join (${(P.host?.links.size ?? 0) + 1} of ${P.match?.size ?? 2}).`;
      return "Waiting for players to join.";
    case "connected":
      if (P.role === "host") {
        if (P.phase === "racing" || P.phase === "countdown") return "Race under way.";
        if (P.online && !matchAutoStarted) return `${guests + 1} of ${P.match?.size ?? 2} players are in. The race starts when everyone is in.`;
        return `${guests} ${guests === 1 ? "player has" : "players have"} joined. Start when everyone is in.`;
      }
      if (P.phase === "racing" && P.joined !== P.race?.round) return "A race is under way. You are in the next one.";
      if (P.phase === "done") return "Race over. Waiting for the host to start the next one.";
      return "Connected. Waiting for the host to start the race.";
    case "reconnecting":
      return "Host disconnected. Reconnecting.";
    case "dropped":
      return "The connection to the host dropped.";
    case "unreachable":
      return "Could not reach the other device. Try joining the same wifi, or turn on a hotspot on one and join it from the other. Check the code is still the one on screen.";
    case "stale":
      return "The connection looks stale. Waiting to hear from the host.";
    default:
      return "";
  }
}

// The table during a race, top left, and in the result panel after it.
function renderBoards() {
  const racing = P.role !== null && P.race && P.joined === P.race.round && P.phase !== "lobby";
  const list = ranked().filter((p) => p.round === P.race?.round);
  const rows = list
    .map((p, i) => `<li class="race-row${p.id === P.me ? " me" : ""}${p.alive ? "" : " out"}"><span class="race-rank">${i + 1}</span><span class="race-name">${escapeHtml(p.name)}</span><span class="race-num">${p.layers}</span><span class="race-num">${p.score}</span></li>`)
    .join("");
  $("raceList").classList.toggle("hidden", !racing || list.length < 2);
  $("raceList").innerHTML = rows;

  const done = P.phase === "done";
  $("raceStandings").classList.toggle("hidden", !racing);
  $("raceStandings").innerHTML = racing
    ? `<li class="race-head">${done ? `Race over. ${escapeHtml(list[0]?.name ?? "")} wins.` : "Race standings, still going"}</li>${rows}`
    : "";
}

/* ---- wake lock: the screen stays on while in a race ---- */

async function holdScreen() {
  try {
    if (!wakeLock && "wakeLock" in navigator && document.visibilityState === "visible") {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    }
  } catch {
    // Refused or unsupported: the screen may sleep.
  }
}

function releaseScreen() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}

/* ---- hosting ---- */

function joinLink(code) {
  return `${location.origin}/join?id=${code}`;
}

// `online` is a match's own code: used as given and never stored, so the
// player's own host code stays theirs. `reopen` is the same code again after a
// reload: an ordinary party that the host starts by hand.
async function startHosting({ online = null, reopen = null } = {}) {
  if (P.host) return;
  if (!online && !reopen) cancelSearch();
  online = online || reopen;
  let code;
  if (online) code = online;
  else {
    const stored = store.get(HOST_CODE_KEY);
    code = isValidCode(stored) ? normaliseCode(stored) : generateCode();
    store.set(HOST_CODE_KEY, code);
  }
  if (session.get(BANNED_CODE_KEY) !== code) clearBans(); // a different code is a new game
  P.role = "host";
  P.code = code;
  P.me = "host";
  P.message = "";
  P.phase = P.phase === "lobby" ? "lobby" : "done";
  if (!P.players.has("host")) P.players.set("host", freshPlayer("host", myName()));
  $("hostCode").textContent = code;
  $("hostQr").innerHTML = qrToSvg(joinLink(code));

  const host = new Host({ maxGuests: MAX_GUESTS, bannedPids: savedBans(code) });
  P.host = host;
  host.addEventListener("status", ({ detail }) => {
    if (detail.taken && P.reopened) {
      // The broker may still hold the old registration for a moment.
      if (performance.now() - reopenSince < MATCH_JOIN_FOR_MS) {
        clearTimeout(matchRetryTimer);
        matchRetryTimer = setTimeout(() => {
          if (P.reopened && P.role === "host") {
            stopHosting();
            startHosting({ reopen: P.code });
          }
        }, MATCH_JOIN_RETRY_MS);
      } else {
        matchFailed("That match's code could not be reopened. Host or join a new race.");
      }
      return;
    }
    if (detail.taken && P.online) {
      matchFailed("That match's code was taken. Search again.");
      return;
    }
    if (detail.taken && P.takenTries < TAKEN_TRIES) {
      // The broker may still hold the code of the page that was reloaded.
      P.takenTries++;
      const again = P.code;
      stopHosting(null);
      P.status = "connecting";
      P.message = "Reopening your code.";
      render();
      setTimeout(() => {
        if (!P.host && P.role === "host" && P.code === again) startHosting();
      }, TAKEN_RETRY_MS);
      return;
    }
    if (detail.taken) {
      P.takenTries = 0;
      newCode();
      return;
    }
    if (detail.status === "waiting") P.takenTries = 0;
    P.status = detail.status;
    P.message = detail.status === "error" ? detail.message : "";
    render();
  });
  host.addEventListener("join", ({ detail }) => {
    const id = detail.id;
    const existing = P.players.get(id);
    P.players.set(id, existing ? { ...existing, gone: false } : freshPlayer(id, cleanName(detail.metadata?.name, "Guest")));
    render();
    broadcast();
    checkMatchFull();
  });
  host.addEventListener("leave", ({ detail }) => {
    relay.forget(detail.id);
    const p = P.players.get(detail.id);
    if (!p) return;
    // Mid race, their line stays with what they had.
    if (p.round === P.race?.round && P.phase !== "lobby") p.gone = true;
    else P.players.delete(detail.id);
    settlePhase();
    render();
    broadcast();
  });
  host.addEventListener("message", ({ detail: { message, from } }) => onHostMessage(message, from));

  render();
  holdScreen();
  if (P.online) {
    matchAutoStarted = false;
    matchTimer = setTimeout(matchHostTimeout, MATCH_HOST_WAIT_MS);
  }
  try {
    await host.start(code);
  } catch {
    P.host = null;
    P.status = "error";
    P.message = "Could not load pairing. Check your connection.";
    render();
  }
}

function onHostMessage(message, from) {
  const p = P.players.get(from);
  switch (message.type) {
    case "hello": {
      if (message.v !== PROTOCOL_VERSION) {
        P.host.send({ type: "old" }, from);
        return;
      }
      if (p) p.name = cleanName(message.name, p.name);
      P.host.send(snapshot(from), from);
      render();
      break;
    }
    case "progress": {
      if (!p || !P.race || message.round !== P.race.round) return;
      p.round = P.race.round;
      p.layers = int(message.layers, 100000);
      p.score = int(message.score, 1e9);
      p.alive = message.alive === true;
      p.outcome = OUTCOMES.has(message.outcome) ? message.outcome : null;
      settlePhase();
      render();
      break;
    }
    case "chat": {
      if (p) relayChat(from, message.text);
      break;
    }
    case "bye": {
      // Leaving on purpose frees the seat; the code stays, since the
      // others are still on it.
      P.host.dropPeer(from);
      break;
    }
    default:
      break; // Unknown types are ignored, never thrown on.
  }
}

function newCode() {
  if (P.online) return;
  session.remove(RELOAD_KEY);
  const players = P.players;
  stopHosting();
  clearBans();
  store.remove(HOST_CODE_KEY);
  P.players = new Map([...players].filter(([id]) => id === "host"));
  startHosting();
}

// `farewell` is what the guests are told as the host goes.
function stopHosting(farewell = { type: "bye" }) {
  P.host?.close(farewell);
  P.host = null;
}

function startRaceAsHost() {
  if (!P.host || P.host.links.size === 0) return;
  matchAutoStarted = true;
  clearTimeout(matchTimer);
  clearTimeout(matchStartTimer);
  const round = (P.race?.round ?? 0) + 1;
  P.race = { seed: newSeed(), settings: menuSettings(), round };
  P.raceAt = performance.now() + COUNTDOWN_MS;
  P.phase = "countdown";
  for (const p of P.players.values()) Object.assign(p, { layers: 0, score: 0, alive: true, outcome: null, round, gone: p.gone });
  [...P.players].forEach(([id, p]) => p.gone && P.players.delete(id));
  P.players.get("host").name = myName();
  broadcast();
  P.joined = round;
  startRace({ ...P.race, startIn: COUNTDOWN_MS });
  render();
}

/* ---- joining ---- */

function clientId() {
  let id = store.get(CLIENT_KEY);
  if (!/^[A-Za-z0-9]{12}$/.test(id ?? "")) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
    store.set(CLIENT_KEY, id);
  }
  return id;
}

// `forceRelay` skips the direct attempt. For testing the relay on purpose:
// open a join link with &relay=1, as in /join?id=CODE&relay=1.
async function join(input, { forceRelay = false, online = false, resumed = false } = {}) {
  if (!online && !resumed) cancelSearch();
  P.resumed = resumed;
  clearTimeout(matchRetryTimer);
  stopRejoin();
  const code = normaliseCode(input);
  if (!isValidCode(code)) {
    P.status = "error";
    P.message = `A code is ${CODE_LENGTH} characters.`;
    render();
    $("joinInput").classList.add("shake");
    setTimeout(() => $("joinInput").classList.remove("shake"), 320);
    return;
  }
  P.role = "guest";
  P.code = code;
  P.onlineSince = performance.now();
  P.me = null;
  P.message = "";
  P.players = new Map();
  P.phase = "lobby";
  P.race = null;
  holdScreen();
  // Skip the direct attempt if this code needed the relay last time.
  const relayFirst = forceRelay || session.get(RELAY_KEY) === code;
  await attempt(relayFirst ? "relay" : "direct");
}

async function attempt(mode) {
  const seq = ++attemptSeq;
  clearTimeout(prefetchTimer);
  const old = P.guest;
  P.guest = null; // first, so the old one's closing status is ignored
  old?.close();
  P.relay = mode === "relay";
  P.message = "";

  if (!P.relay) prefetch = null; // only this attempt's own warm-up counts

  let iceServers; // undefined means STUN only
  if (P.relay) {
    P.status = "connecting";
    render();
    iceServers = await (prefetch || getRelayIceServers());
    prefetch = null;
    if (seq !== attemptSeq) return; // left, or joined again, meanwhile
    if (!iceServers) {
      // Relay unavailable: report it as the STUN-only build does.
      P.status = "unreachable";
      render();
      return;
    }
  }

  const code = P.code;
  const guest = new Guest();
  P.guest = guest;
  guest.addEventListener("status", ({ detail }) => {
    if (guest !== P.guest) return; // a stale attempt
    onGuestStatus(detail);
  });
  guest.addEventListener("message", ({ detail: { message } }) => {
    if (guest !== P.guest) return;
    onGuestMessage(message);
  });
  render();
  try {
    await guest.connect(code, { client: clientId(), name: myName() }, {
      iceServers,
      timeoutMs: P.relay ? RELAY_TIMEOUT_MS : undefined,
    });
    store.set(LAST_CODE_KEY, code);
  } catch {
    if (guest !== P.guest) return;
    P.status = "error";
    P.message = "Could not load pairing. Check your connection.";
    render();
  }
}

/* ---- the host went away: keep asking for the same code ---- */

let rejoin = null; // { until, n, timer } while a guest is trying to get back

function stopRejoin() {
  if (rejoin) clearTimeout(rejoin.timer);
  rejoin = null;
}

// The host is gone, for a reload or a dead link: hang up and retry the code.
function hostGone() {
  if (P.role !== "guest") return;
  const guest = P.guest;
  P.guest = null; // first, so its closing status is ignored
  guest?.close();
  if (!rejoin) {
    rejoin = { until: Date.now() + REJOIN_FOR_MS, n: 0, timer: null };
    if (busy()) toast("Host disconnected. Reconnecting.");
  }
  P.status = "reconnecting";
  P.message = "";
  render();
  scheduleRejoin();
}

function scheduleRejoin() {
  if (!rejoin) return;
  clearTimeout(rejoin.timer);
  if (Date.now() >= rejoin.until) {
    // Given up: the retry button shows, never a frozen table.
    stopRejoin();
    P.status = "dropped";
    P.message = "";
    if (busy()) toast("The connection to the host dropped.");
    render();
    return;
  }
  const delay = REJOIN_DELAYS[Math.min(rejoin.n++, REJOIN_DELAYS.length - 1)];
  const code = P.code;
  rejoin.timer = setTimeout(() => {
    if (!rejoin || P.role !== "guest" || P.code !== code) return;
    attempt(session.get(RELAY_KEY) === code ? "relay" : "direct");
  }, delay);
}

function onGuestStatus(detail) {
  if (rejoin) {
    if (detail.status === "connected") stopRejoin();
    else if (detail.status === "connecting") return; // the status text stays
    else if (detail.status === "unreachable" && !P.relay) {
      attempt("relay");
      return;
    } else if (["dropped", "unreachable", "error"].includes(detail.status)) {
      // peer-unavailable here is a host that has not registered yet.
      scheduleRejoin();
      return;
    }
  } else if (detail.status === "dropped" && P.role === "guest") {
    hostGone();
    return;
  }

  // A match's host may not have reached the broker yet: try again for a while.
  if ((P.online || P.resumed) && detail.status === "error" && detail.type === "peer-unavailable" && performance.now() - P.onlineSince < MATCH_JOIN_FOR_MS) {
    const guest = P.guest;
    P.status = "connecting";
    P.message = "";
    render();
    clearTimeout(matchRetryTimer);
    matchRetryTimer = setTimeout(() => {
      if (P.role === "guest" && P.guest === guest) attempt("direct");
    }, MATCH_JOIN_RETRY_MS);
    return;
  }

  // Warm the relay credentials while a slow direct attempt is still going.
  if (detail.status === "connecting" && !P.relay) {
    clearTimeout(prefetchTimer);
    const guest = P.guest;
    prefetchTimer = setTimeout(() => {
      if (!P.relay && P.guest === guest && guest.status === "connecting") prefetch = getRelayIceServers();
    }, PREFETCH_AFTER_MS);
  }

  // One retry through the relay, never more. The user stays on
  // "connecting" throughout; this unreachable is never shown.
  if (detail.status === "unreachable" && !P.relay) {
    attempt("relay");
    return;
  }

  if (detail.status !== "connecting") clearTimeout(prefetchTimer);
  // A match this tab could not get back into is forgotten.
  if ((P.online || P.resumed) && (detail.status === "error" || (detail.status === "unreachable" && P.relay))) session.remove(ONLINE_KEY);
  if (detail.status === "connected") {
    if (P.relay) session.set(RELAY_KEY, P.code);
    else session.remove(RELAY_KEY);
  }

  P.status = detail.status;
  P.message = detail.status === "error" ? detail.message : "";
  if (detail.status === "connected") P.lastState = performance.now();
  render();
}

function onGuestMessage(message) {
  if (message.type === "host-reload") {
    hostGone();
    return;
  }
  if (message.type === "bye") {
    stopRejoin();
    session.remove(ONLINE_KEY);
    P.status = "error";
    P.message = "The host left the game.";
    const guest = P.guest;
    P.guest = null; // first, so its closing status does not clear the message
    guest?.close();
    if (busy()) toast("The host left the game.");
    render();
    return;
  }
  if (message.type === "full") {
    stopRejoin();
    session.remove(ONLINE_KEY);
    P.status = "error";
    P.message = "This race is full.";
    const guest = P.guest;
    P.guest = null; // first, so its closing status does not clear the message
    guest?.close();
    render();
    return;
  }
  if (message.type === "kicked") {
    stopRejoin();
    P.status = "error";
    P.message = "The host removed you from the game.";
    const guest = P.guest;
    P.guest = null; // first, so its closing status does not clear the message
    attemptSeq++;
    clearTimeout(matchRetryTimer);
    clearTimeout(prefetchTimer);
    guest?.close();
    store.remove(LAST_CODE_KEY);
    session.remove(RELAY_KEY);
    session.remove(ONLINE_KEY);
    render();
    return;
  }
  if (message.type === "chat") {
    if (!chatEnabled() || typeof message.text !== "string" || typeof message.from !== "string") return;
    const text = cleanChat(message.text);
    if (!text) return;
    showChat({ from: message.from.slice(0, 64), name: cleanName(message.name, "Player"), text, me: message.from === P.me });
    return;
  }
  if (message.type === "chatSlow") {
    chatNote("Slow down a little.");
    return;
  }
  if (message.type === "old") {
    P.status = "error";
    P.message = "The host is on a different version. Reload the page on both devices.";
    render();
    return;
  }
  if (message.type !== "state" || message.v !== PROTOCOL_VERSION) return;
  P.lastState = performance.now();
  if (P.status === "stale") P.status = "connected";

  const phases = ["lobby", "countdown", "racing", "done"];
  P.phase = phases.includes(message.phase) ? message.phase : "lobby";
  P.me = typeof message.you === "string" ? message.you : P.me;
  P.players = new Map();
  for (const p of Array.isArray(message.players) ? message.players.slice(0, MAX_GUESTS + 1) : []) {
    if (!p || typeof p.id !== "string") continue;
    P.players.set(p.id, {
      id: p.id.slice(0, 64),
      name: cleanName(p.name, "Player"),
      layers: int(p.layers, 100000),
      score: int(p.score, 1e9),
      alive: p.alive === true,
      outcome: OUTCOMES.has(p.outcome) ? p.outcome : null,
      round: int(p.round, 1e6),
      gone: p.gone === true,
    });
  }
  const race = cleanRace(message.race);
  P.race = race;
  // A new race counting down: join it.
  if (race && P.phase === "countdown" && P.joined !== race.round && !busy()) {
    P.joined = race.round;
    startRace({ ...race, startIn: int(message.startIn, COUNTDOWN_MS) });
  }
  render();
}

function cleanRace(value) {
  if (!value || typeof value !== "object") return null;
  const seed = cleanSeed(value.seed);
  if (!seed) return null;
  const s = value.settings ?? {};
  return {
    seed,
    settings: { difficulty: cleanDifficulty(s.difficulty), turn: cleanTurn(s.turn), game: cleanGameLimit(s.game) },
    round: int(value.round, 1e6),
  };
}

/* ---- leaving ---- */

function leave() {
  session.remove(RELOAD_KEY);
  cancelSearch();
  clearTimeout(matchTimer);
  clearTimeout(matchStartTimer);
  clearTimeout(matchRetryTimer);
  P.online = false;
  P.reopened = false;
  P.resumed = false;
  P.note = "";
  P.match = null;
  session.remove(ONLINE_KEY);
  matchAutoStarted = false;
  stopRejoin();
  if (P.role === "guest") {
    attemptSeq++;
    clearTimeout(prefetchTimer);
    prefetch = null;
    P.guest?.leave();
    store.remove(LAST_CODE_KEY);
    session.remove(RELAY_KEY);
  }
  if (P.role === "host") stopHosting();
  clearBans();
  P.guest = null;
  P.role = null;
  P.status = "idle";
  P.message = "";
  P.relay = false;
  P.players = new Map();
  P.phase = "lobby";
  P.race = null;
  P.joined = 0;
  releaseScreen();
  resetChat();
  render();
}

/* ---- online matches ---- */


function matchOptions() {
  const s = menuSettings();
  return {
    difficulty: difficultyOf(s.difficulty).label,
    turn: describeTurn(s.turn),
    game: describeGame(s.game),
  };
}

function cancelSearch() {
  search?.cancel();
  search = null;
  if (P.searching) {
    P.searching = false;
    P.searchText = "";
    render();
  }
}

function startSearch() {
  if (busy() && !P.role) {
    toast("Finish this game first.");
    return;
  }
  if (P.role) return;
  cancelSearch();
  const size = Math.max(2, Math.min(MAX_MATCH, Number($("matchSize").value) || 2));
  store.set(MATCH_SIZE_KEY, String(size));
  P.message = "";
  P.searching = true;
  P.searchText = "Searching for players... 0:00";
  const s = new MatchSearch({
    clientKey: clientKey(),
    size,
    code: generateCode(), // fresh: the player's own host code is left alone
    name: getSettings().name ?? "",
    settings: matchOptions(),
  });
  search = s;
  s.addEventListener("status", ({ detail }) => {
    if (s !== search) return;
    const others = Math.max(0, detail.searching - 1);
    P.searchText = `Searching for players... ${formatWait(detail.waitedMs)}${detail.searching > 0 ? ` (${others} other${others === 1 ? "" : "s"} searching)` : ""}`;
    render();
  });
  s.addEventListener("matched", ({ detail }) => {
    if (s !== search) return;
    search = null;
    P.searching = false;
    P.searchText = "";
    onMatched(detail);
  });
  s.addEventListener("error", ({ detail }) => {
    if (s !== search) return;
    search = null;
    P.searching = false;
    P.searchText = "";
    P.message = detail.message;
    render();
  });
  holdScreen();
  render();
  s.start();
}

function onMatched(detail) {
  P.online = true;
  P.match = { size: Math.min(MAX_MATCH, detail.size), players: detail.players, settings: cleanMatchSettings(detail.settings) };
  session.set(ONLINE_KEY, packSavedMatch({ role: detail.role === "host" ? "host" : "guest", code: detail.code, size: P.match.size, players: P.match.players, settings: P.match.settings }));
  if (detail.role === "host") startHosting({ online: detail.code });
  else join(detail.code, { online: true });
}

// The host's options, as short text.
function cleanMatchSettings(value) {
  const out = {};
  for (const [k, v] of Object.entries(value ?? {}).slice(0, 8)) {
    if (typeof v === "string") out[k] = v.slice(0, 40);
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

function matchFailed(message) {
  leave();
  P.message = message;
  render();
}

// Host: everyone the match promised is in.
function checkMatchFull() {
  if (!P.online || P.role !== "host" || matchAutoStarted || !P.match) return;
  if (P.host && P.host.links.size + 1 >= P.match.size) {
    clearTimeout(matchStartTimer);
    matchStartTimer = setTimeout(() => P.phase === "lobby" && startRaceAsHost(), MATCH_START_DELAY_MS);
  }
}

function matchHostTimeout() {
  if (!P.online || P.role !== "host" || matchAutoStarted) return;
  if (P.host && P.host.links.size > 0) startRaceAsHost();
  else matchFailed("Nobody joined this match. Press Find a match to search again.");
}

// After a reload: this tab's online match, as an ordinary party. The host
// hosts the same code again and starts by hand; a guest rejoins it. Never a
// new search, and the player's own stored host code is left alone.
function resumeOnlineMatch() {
  const saved = readSavedMatch(session.get(ONLINE_KEY), isValidCode);
  if (!saved) {
    session.remove(ONLINE_KEY);
    return false;
  }
  openParty();
  if (saved.role === "host") {
    P.reopened = true;
    P.note = `Reopened your online match: players can rejoin with code ${saved.code}.`;
    reopenSince = performance.now();
    startHosting({ reopen: saved.code });
  } else {
    join(saved.code, { resumed: true });
  }
  return true;
}

// A reload while hosting: host the same code again, no tap needed.
function reopenHosting() {
  const code = readReload(session.get(RELOAD_KEY), isValidCode);
  session.remove(RELOAD_KEY);
  if (!code) return;
  openParty();
  store.set(HOST_CODE_KEY, code);
  startHosting();
  toast(`Reopened your game. Players can rejoin with code ${code}.`);
}

/* ---- this device's own race ---- */

function progress(info) {
  if (P.role === "host") {
    const me = P.players.get("host");
    if (!me || info.round !== P.race?.round) return;
    Object.assign(me, { round: info.round, layers: info.layers, score: info.score, alive: info.alive, outcome: info.outcome });
    settlePhase();
    renderBoards();
  } else if (P.role === "guest") {
    P.guest?.send({ type: "progress", ...info });
    // Show it here straight away; the host's next table confirms it.
    const me = P.players.get(P.me);
    if (me) Object.assign(me, info);
    renderBoards();
  }
}

export function openParty() {
  if (busy() && !P.role) {
    toast("Finish this game first.");
    return;
  }
  enterParty();
  render();
}

export function initParty({ joinCode = null } = {}) {
  setRaceHooks({
    progress,
    ended: renderBoards,
    back: () => openParty(),
    leave,
  });

  initChat({ send: sendChat, kick: kickPlayer, isHost: () => P.role === "host" });
  $("seatList").addEventListener("click", (e) => {
    const id = e.target.closest?.("[data-kick]")?.dataset.kick;
    if (id) kickPlayer(id);
  });
  $("hostBtn").addEventListener("click", () => startHosting());
  const sizes = $("matchSize");
  for (let n = 2; n <= MAX_MATCH; n++) sizes.append(new Option(`${n} players`, String(n)));
  const savedSize = Number(store.get(MATCH_SIZE_KEY));
  sizes.value = savedSize >= 2 && savedSize <= MAX_MATCH ? String(savedSize) : "2";
  $("matchBtn").addEventListener("click", startSearch);
  $("searchCancelBtn").addEventListener("click", cancelSearch);
  $("joinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    join($("joinInput").value);
  });
  $("raceStartBtn").addEventListener("click", startRaceAsHost);
  $("newCodeBtn").addEventListener("click", newCode);
  $("partyRetryBtn").addEventListener("click", () => {
    if (P.online) {
      leave();
      startSearch();
    } else join(P.code, { resumed: P.resumed });
  });
  $("partyLeaveBtn").addEventListener("click", () => {
    leave();
    showMenu();
  });
  $("copyLinkBtn").addEventListener("click", async () => {
    const ok = await copyText(joinLink(P.code));
    $("copyLinkLabel").textContent = ok ? "Link copied" : "Could not copy";
    setTimeout(() => ($("copyLinkLabel").textContent = "Copy link"), 2200);
  });

  // The host's beat: the whole table 20 times a second, which doubles as
  // the heartbeat. Guests watch for it going quiet.
  beat = setInterval(() => {
    if (P.role === "host") {
      const before = P.phase;
      settlePhase();
      if (before !== P.phase) render();
      broadcast();
    } else if (P.role === "guest") {
      const quiet = performance.now() - P.lastState;
      if (P.status === "connected" && quiet > STALE_MS) {
        P.status = "stale";
        render();
      }
      if (P.status === "stale" && quiet > HOST_SILENT_MS) hostGone();
    }
  }, 50);

  // A reload or close: tell the guests, who then keep asking for this code.
  window.addEventListener("pagehide", (e) => {
    if (P.role !== "host" || e.persisted) return;
    if (!P.online && !P.reopened && (P.host?.links.size || P.phase === "racing" || P.phase === "countdown")) session.set(RELOAD_KEY, packReload(P.code));
    P.host?.send({ type: "host-reload" });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !P.role) return;
    holdScreen();
    // Back from the background with a channel that died meanwhile.
    if (P.role === "guest" && P.status === "dropped") join(P.code, { online: P.online, resumed: P.resumed });
  });

  // Fill the code in from the link, or from last time.
  const initial = normaliseCode(joinCode) || normaliseCode(store.get(LAST_CODE_KEY));
  if (initial) $("joinInput").value = initial;
  if (joinCode && isValidCode(joinCode)) {
    openParty();
    join(joinCode, { forceRelay: new URLSearchParams(location.search).get("relay") === "1" });
  } else if (!joinCode) {
    if (!resumeOnlineMatch()) reopenHosting();
  }
}

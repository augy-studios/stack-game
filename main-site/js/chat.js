// Live chat panel. Peer to peer only: the party code (js/party.js) carries the
// messages over the race's own connection, relayed by the host. Nothing here
// touches a server and nothing is kept once the session ends. Every message is
// drawn with textContent, never innerHTML.

import { CHAT_MAX, CHAT_KEEP, QUICK_CHAT, cleanChat, chatEnabled, setChatEnabled } from "./chat-core.js";
import { icon } from "./icons.js";

const $ = (id) => document.getElementById(id);

const C = {
  active: false, // connected in a multiplayer session
  open: false,
  unread: 0,
  people: [], // others: { id, name }
  muted: new Set(),
  messages: [], // { me, name, text, system }
  hooks: { send: () => {}, kick: () => {}, isHost: () => false },
};

let built = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function build() {
  if (built) return;
  built = true;

  const btn = el("button", "glass-btn chat-btn hidden");
  btn.id = "chatBtn";
  btn.type = "button";
  btn.setAttribute("aria-label", "Open chat");
  btn.title = "Chat";
  const ico = el("span");
  ico.innerHTML = icon("chat"); // a static icon, not message text
  const badge = el("span", "chat-badge hidden");
  badge.id = "chatBadge";
  btn.append(ico, badge);

  const panel = el("section", "chat-panel glass hidden");
  panel.id = "chatPanel";
  panel.setAttribute("aria-label", "Chat");

  const head = el("div", "chat-head");
  head.append(el("h2", "chat-title", "Chat"));
  const close = el("button", "icon-btn small");
  close.type = "button";
  close.id = "chatClose";
  close.setAttribute("aria-label", "Close chat");
  close.innerHTML = icon("close");
  head.append(close);

  const people = el("div", "chat-people");
  people.id = "chatPeople";

  const log = el("ol", "chat-log");
  log.id = "chatLog";
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");

  const quick = el("div", "chat-quick");
  for (const q of QUICK_CHAT) {
    const chip = el("button", "chat-chip", q);
    chip.type = "button";
    chip.addEventListener("click", () => send(q));
    quick.append(chip);
  }

  const form = el("form", "chat-form");
  form.id = "chatForm";
  form.autocomplete = "off";
  const input = el("input", "field chat-input");
  input.id = "chatInput";
  input.type = "text";
  input.maxLength = CHAT_MAX;
  input.placeholder = "Say something";
  input.setAttribute("aria-label", "Message");
  input.enterKeyHint = "send";
  const count = el("span", "chat-count");
  count.id = "chatCount";
  const sendBtn = el("button", "btn btn-primary", "Send");
  sendBtn.type = "submit";
  form.append(input, count, sendBtn);

  const off = el("button", "chat-off", "Turn chat off");
  off.type = "button";
  off.id = "chatOffBtn";

  panel.append(head, people, log, quick, form, off);
  document.body.append(btn, panel);

  btn.addEventListener("click", () => setOpen(!C.open));
  close.addEventListener("click", () => setOpen(false));
  off.addEventListener("click", () => setChatOn(false));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (send(input.value)) input.value = "";
    updateCount();
    input.focus();
  });
  input.addEventListener("input", updateCount);
  // Typing here is never a game key.
  for (const type of ["keydown", "keyup", "keypress"]) {
    input.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "keydown" && e.key === "Escape") setOpen(false);
    });
  }
  log.addEventListener("scroll", () => {
    C.stuck = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
  });
  C.stuck = true;
  syncSwitch();
}

function send(raw) {
  if (!chatEnabled() || !C.active) return false;
  const text = cleanChat(raw);
  if (!text) return false;
  C.hooks.send(text);
  return true;
}

function updateCount() {
  const input = $("chatInput");
  const left = CHAT_MAX - [...input.value].length;
  $("chatCount").textContent = left <= 30 ? String(left) : "";
}

function setOpen(open) {
  C.open = open && C.active && chatEnabled();
  $("chatPanel").classList.toggle("hidden", !C.open);
  $("chatBtn").setAttribute("aria-expanded", String(C.open));
  if (C.open) {
    C.unread = 0;
    const log = $("chatLog");
    log.scrollTop = log.scrollHeight;
    $("chatInput").focus();
  }
  renderBadge();
}

function renderBadge() {
  const badge = $("chatBadge");
  badge.textContent = C.unread > 9 ? "9+" : String(C.unread);
  badge.classList.toggle("hidden", C.unread === 0);
  $("chatBtn").setAttribute("aria-label", C.unread ? `Open chat, ${C.unread} unread` : "Open chat");
}

function renderVisibility() {
  const show = C.active && chatEnabled();
  $("chatBtn").classList.toggle("hidden", !show);
  if (!show) {
    C.open = false;
    $("chatPanel").classList.add("hidden");
  }
}

function renderPeople() {
  const box = $("chatPeople");
  box.replaceChildren();
  for (const p of C.people) {
    const row = el("div", "chat-person");
    row.append(el("span", "chat-person-name", p.name));
    const muted = C.muted.has(p.id);
    const mute = el("button", "chat-chip", muted ? "Unmute" : "Mute");
    mute.type = "button";
    mute.setAttribute("aria-pressed", String(muted));
    mute.setAttribute("aria-label", `${muted ? "Unmute" : "Mute"} ${p.name}`);
    mute.addEventListener("click", () => {
      if (C.muted.has(p.id)) C.muted.delete(p.id);
      else C.muted.add(p.id);
      renderPeople();
      renderLog();
    });
    row.append(mute);
    if (C.hooks.isHost()) {
      const kick = el("button", "chat-chip danger", "Remove");
      kick.type = "button";
      kick.setAttribute("aria-label", `Remove ${p.name} from the game`);
      kick.addEventListener("click", () => C.hooks.kick(p.id, p.name));
      row.append(kick);
    }
    box.append(row);
  }
  box.classList.toggle("hidden", C.people.length === 0);
}

function renderLog() {
  const log = $("chatLog");
  log.replaceChildren();
  for (const m of C.messages) {
    if (m.from && C.muted.has(m.from)) continue;
    const li = el("li", `chat-line${m.me ? " me" : ""}${m.system ? " system" : ""}`);
    if (m.system) li.textContent = m.text;
    else {
      li.append(el("strong", "chat-name", `${m.name}: `), el("span", "chat-text", m.text));
    }
    log.append(li);
  }
  if (C.stuck) log.scrollTop = log.scrollHeight;
}

function push(m) {
  C.messages.push(m);
  if (C.messages.length > CHAT_KEEP) C.messages.splice(0, C.messages.length - CHAT_KEEP);
  if (!built) return;
  renderLog();
  if (!m.me && !C.open && !(m.from && C.muted.has(m.from))) {
    C.unread++;
    renderBadge();
  }
}

function syncSwitch() {
  const sw = $("chatSwitch");
  if (!sw) return;
  const on = chatEnabled();
  sw.setAttribute("aria-checked", String(on));
  sw.querySelector(".switch-state").textContent = on ? "On" : "Off";
}

function setChatOn(on) {
  setChatEnabled(on);
  syncSwitch();
  renderVisibility();
}

/* ---- for party.js ---- */

export function initChat(hooks) {
  Object.assign(C.hooks, hooks);
  build();
  $("chatSwitch")?.addEventListener("click", () => setChatOn(!chatEnabled()));
  syncSwitch();
}

// Chat shows only while a multiplayer session is connected.
export function setChatActive(active) {
  if (!built) return;
  C.active = active;
  renderVisibility();
}

export function setChatPeople(people) {
  if (!built) return;
  C.people = people;
  for (const id of [...C.muted]) if (!people.some((p) => p.id === id)) C.muted.delete(id);
  renderPeople();
}

// A cleaned message to show. Dropped when chat is off on this device.
export function showChat({ from, name, text, me }) {
  if (!chatEnabled()) return;
  push({ from: me ? null : from, name, text, me });
}

export function chatNote(text) {
  if (!chatEnabled()) return;
  push({ text, system: true });
}

// The session ended.
export function resetChat() {
  C.messages = [];
  C.people = [];
  C.muted.clear();
  C.unread = 0;
  C.active = false;
  C.stuck = true;
  if (!built) return;
  renderLog();
  renderPeople();
  renderBadge();
  renderVisibility();
}

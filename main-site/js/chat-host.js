// The host's side of live chat, with no DOM so node can test it. A guest sends
// raw text; the host cleans it, rate limits the sender and only then relays.
// Chat is peer to peer and never stored.

import { cleanChat, makeRateLimit } from "./chat-core.js";

export function makeChatRelay() {
  const rate = makeRateLimit();
  return {
    // -> { drop: true } | { slow: true } | { text }
    receive(fromId, raw, now) {
      if (typeof raw !== "string") return { drop: true };
      const text = cleanChat(raw);
      if (text === null) return { drop: true };
      if (!rate.allow(fromId, now)) return { slow: true };
      return { text };
    },
    forget: (id) => rate.forget(id),
  };
}

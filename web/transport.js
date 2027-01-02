// Talks to the app around this page. Messages before the page is ready are
// dropped there and replayed once it says "ready".
const Transport = (() => {
  const waiting = new Map();
  let next = 1, listener = null;
  const post = message => window.ipc.postMessage(JSON.stringify(message));
  return {
    start(onMessage) { listener = onMessage; post({ do: "ready" }); },
    receive(message) { if (listener) listener(message); },
    edit: ops => new Promise(done => { waiting.set(next, done); post({ do: "edit", id: next++, ops }); }),
    reply(id, result) { waiting.get(id)?.(result); waiting.delete(id); },
    ask: what => post({ do: what }),
    answer: (id, ok, text) => post({ do: "claude", id, ok, text }),
    chat: (what, more) => post({ do: "chat-" + what, ...more }),
    print: () => post({ do: "print" })
  };
})();
window.Transport = Transport;

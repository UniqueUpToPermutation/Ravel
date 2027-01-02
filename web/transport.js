// Talks to the app around this page. Messages before the page is ready are
// dropped there and replayed once it says "ready".
const Transport = (() => {
  const waiting = new Map();
  let next = 1, listener = null, standing = null;
  const post = message => window.ipc.postMessage(JSON.stringify(message));
  const request = message => new Promise(done => { waiting.set(next, done); post({ ...message, id: next++ }); });
  return {
    start(onMessage) { listener = onMessage; post({ do: "ready" }); },
    receive(message) { if (listener) listener(message); },
    request,
    edit: ops => standing ? standing(ops) : request({ do: "edit", ops }),
    stand(answer) { standing = answer; }, // what answers edits in place of the host, or null; see sketch.js
    reply(id, result) { waiting.get(id)?.(result); waiting.delete(id); },
    ask: what => post({ do: what }),
    answer: (id, ok, text) => post({ do: "claude", id, ok, text }),
    chat: (what, more) => post({ do: "chat-" + what, ...more }),
    piano: (what, more) => post({ do: "piano", what, ...more }),
    print: () => post({ do: "print" }),
    exportFile: (name, text) => request({ do: "export", name, text })
  };
})();
window.Transport = Transport;

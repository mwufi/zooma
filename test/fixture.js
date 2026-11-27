// A tiny site to check against: good pages, a real 404, a soft 404, a page
// that throws, and a page whose look we can change between runs.
import { createServer } from "node:http";

export async function startFixture() {
  const state = { color: "#ffffff" };
  const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body style="margin:0;font:20px sans-serif">${body}</body></html>`;
  const server = createServer((req, res) => {
    const send = (status, html) => {
      res.writeHead(status, { "content-type": "text/html" });
      res.end(html);
    };
    if (req.url === "/") return send(200, page("Home", `<h1>Welcome</h1><a href="/next">Next</a>`));
    if (req.url === "/next") return send(200, page("Next", `<h1>Second page</h1>`));
    if (req.url === "/soft") return send(200, page("Page not found | Site", `<h1>Sorry</h1>`));
    if (req.url === "/throws") return send(200, page("Throws", `<h1>Hi</h1><script>throw new Error("boom")</script>`));
    if (req.url === "/look") return send(200, page("Look", `<div style="background:${state.color};height:100vh">Look</div>`));
    return send(404, page("Not found", "nope"));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state, close: () => new Promise((r) => server.close(r)) };
}

export function fixtureConfig(url) {
  return {
    app: { name: "Fixture", baseUrl: url },
    viewport: { width: 800, height: 600 },
    changeThreshold: 0.01,
    boards: [
      {
        id: "main",
        name: "Main",
        flows: [
          { id: "home", name: "Home", steps: [{ name: "Open", path: "/", expectText: "Welcome" }] },
          { id: "missing", name: "Missing", steps: [{ name: "Open", path: "/gone" }] },
          { id: "soft", name: "Soft 404", steps: [{ name: "Open", path: "/soft" }] },
          { id: "throws", name: "Throws", steps: [{ name: "Open", path: "/throws" }] },
          { id: "look", name: "Look", steps: [{ name: "Open", path: "/look" }] },
          { id: "click", name: "Click through", steps: [{ name: "Home", path: "/" }, { name: "Next", click: "Next", expectText: "Second page" }] },
        ],
      },
    ],
  };
}

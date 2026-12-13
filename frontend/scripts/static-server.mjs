import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const port = Number(process.argv[2] ?? 4173);
const root = resolve(process.argv[3] ?? "out");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};

const server = createServer((request, response) => {
  const miss = (status) => {
    response.writeHead(status, { "Content-Length": 0, Connection: "keep-alive" });
    response.end();
  };
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? "/", "http://127.0.0.1").pathname);
  } catch {
    miss(400);
    return;
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const file = resolve(root, pathname.replace(/^[/\\]+/, ""));
  if (file !== root && !file.startsWith(root + sep)) {
    miss(404);
    return;
  }
  let stat;
  try {
    stat = statSync(file);
  } catch {
    miss(404);
    return;
  }
  if (!stat.isFile()) {
    miss(404);
    return;
  }
  response.writeHead(200, {
    "Content-Type": types[extname(file)] ?? "application/octet-stream",
    "Content-Length": stat.size,
    Connection: "keep-alive",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(file);
  let closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    stream.destroy();
    if (!response.writableEnded) response.destroy();
  };
  stream.on("error", stop);
  response.on("error", stop);
  stream.pipe(response);
});

server.keepAliveTimeout = 60_000;
server.headersTimeout = 65_000;
server.on("clientError", (_error, socket) => {
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
});
server.listen(port, "127.0.0.1");

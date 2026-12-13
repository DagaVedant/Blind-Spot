import { fileURLToPath } from "node:url";

// the root is one level up so the app can import the route network from ../neural-network
export default { output: "export", trailingSlash: true, turbopack: { root: fileURLToPath(new URL("..", import.meta.url)) } };

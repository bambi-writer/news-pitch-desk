// npm run dev:mock: start the mock upstream server (tests/mocks/server.mjs), then `netlify dev` with tests/mocks/dev.env.
// Only fake values are loaded. Never prints env.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { startMockServer } from "../tests/mocks/server.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function parseEnvFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (m && !line.trimStart().startsWith("#")) out[m[1]] = m[2];
  }
  return out;
}

const env = { ...process.env, ...parseEnvFile(readFileSync(path.join(root, "tests/mocks/dev.env"), "utf8")) };
const port = Number(new URL(env.MOCK_UPSTREAM_BASE).port || 9999);
env.MOCK_PORT = String(port);

const mock = await startMockServer({ port });
console.log(`mock upstreams on 127.0.0.1:${port}`);

const bin = path.join(root, "node_modules/.bin/netlify");
const child = spawn(bin, ["dev", "--offline", "--no-open"], { cwd: root, env, stdio: "inherit" });
const stop = (code) => { mock.stop().finally(() => process.exit(code ?? 0)); };
child.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));

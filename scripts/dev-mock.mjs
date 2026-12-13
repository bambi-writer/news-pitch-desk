// npm run dev:mock: start the mock upstream server (tests/mocks/server.mjs), then `netlify dev` with tests/mocks/dev.env.
// Only fake values are loaded. Never prints env.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseEnvFile } from "./parse-env.mjs";
import { makeShadowSite } from "./dev-config.mjs";
import { startMockServer } from "../tests/mocks/server.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const env = { ...process.env, ...parseEnvFile(readFileSync(path.join(root, "tests/mocks/dev.env"), "utf8")) };
const port = Number(new URL(env.MOCK_UPSTREAM_BASE).port || 9999);
env.MOCK_PORT = String(port);

const mock = await startMockServer({ port });
console.log(`mock upstreams on 127.0.0.1:${port}`);

const bin = path.join(root, "node_modules/.bin/netlify");
const site = makeShadowSite(root); // CSP host swapped to the placeholder for mocks; netlify.toml itself untouched
const child = spawn(bin, ["dev", "--offline", "--no-open"], { cwd: site, env, stdio: "inherit" });
const stop = (code) => { mock.stop().finally(() => process.exit(code ?? 0)); };
child.on("exit", stop);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));

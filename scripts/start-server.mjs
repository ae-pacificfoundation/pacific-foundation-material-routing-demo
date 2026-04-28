import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = path.join(root, ".server");
const pidPath = path.join(runtimeDir, "server.pid");
const logPath = path.join(runtimeDir, "server.log");
const port = Number(process.env.PORT || 4173);
const url = `http://127.0.0.1:${port}`;

await fsp.mkdir(runtimeDir, { recursive: true });

const existingPid = await readPid();
if (existingPid && isRunning(existingPid)) {
  console.log(`Material routing server already running at ${url} (pid ${existingPid}).`);
  process.exit(0);
}
if (existingPid) {
  await fsp.rm(pidPath, { force: true });
}

const logFd = fs.openSync(logPath, "a");
fs.writeSync(logFd, `\n--- start ${new Date().toISOString()} ---\n`);

const child = spawn(process.execPath, [path.join(root, "scripts", "serve.mjs")], {
  cwd: root,
  detached: true,
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
  stdio: ["ignore", logFd, logFd],
});

child.unref();
fs.closeSync(logFd);
await fsp.writeFile(pidPath, `${child.pid}\n`);

await waitForHealth(url);
console.log(`Material routing server running at ${url} (pid ${child.pid}).`);
console.log(`Log: ${logPath}`);

async function readPid() {
  try {
    return Number((await fsp.readFile(pidPath, "utf8")).trim());
  } catch {
    return 0;
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForHealth(baseUrl) {
  const deadline = Date.now() + 5000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/healthz`);
      if (response.ok) return;
      lastError = new Error(`Health check returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Server did not become healthy: ${lastError?.message ?? "unknown error"}`);
}

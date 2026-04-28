import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pidPath = path.join(root, ".server", "server.pid");
const logPath = path.join(root, ".server", "server.log");
const port = Number(process.env.PORT || 4173);
const url = `http://127.0.0.1:${port}`;

const pid = await readPid();
const pidRunning = pid ? isRunning(pid) : false;
let health = "unreachable";
try {
  const response = await fetch(`${url}/healthz`);
  health = response.ok ? "healthy" : `http ${response.status}`;
} catch {
  health = "unreachable";
}

console.log(JSON.stringify({
  url,
  pid: pid || null,
  pidRunning,
  health,
  logPath,
}, null, 2));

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

import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pidPath = path.join(root, ".server", "server.pid");

const pid = await readPid();
if (!pid) {
  console.log("Material routing server is not running.");
  process.exit(0);
}

try {
  process.kill(pid, "SIGTERM");
  await waitUntilStopped(pid);
  console.log(`Stopped material routing server (pid ${pid}).`);
} catch (error) {
  if (error.code === "ESRCH") {
    console.log("Material routing server was not running; removing stale pid file.");
  } else {
    throw error;
  }
} finally {
  await fsp.rm(pidPath, { force: true });
}

async function readPid() {
  try {
    return Number((await fsp.readFile(pidPath, "utf8")).trim());
  } catch {
    return 0;
  }
}

async function waitUntilStopped(pid) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

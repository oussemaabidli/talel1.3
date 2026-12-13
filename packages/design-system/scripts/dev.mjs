import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const viteBin = resolve(packageRoot, "node_modules/vite/bin/vite.js");
const tscBin = resolve(packageRoot, "node_modules/typescript/bin/tsc");
const children = [];
let stopping = false;

function stopAll(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode === null) child.kill("SIGINT");
  }
}

function start(name, args) {
  const child = spawn(process.execPath, args, {
    cwd: packageRoot,
    stdio: "inherit",
    windowsHide: true,
  });
  children.push(child);
  child.once("error", (error) => {
    console.error(name + " failed to start: " + error.message);
    stopAll(1);
  });
  child.once("exit", (code, signal) => {
    if (!stopping) {
      console.error(name + " stopped unexpectedly (" + (signal ?? code ?? "unknown") + ").");
      stopAll(code && code !== 0 ? code : 1);
    }
  });
}

process.on("SIGINT", () => stopAll(130));
process.on("SIGTERM", () => stopAll(143));

start("Design-system JavaScript and CSS watcher", [viteBin, "build", "--watch"]);
start("Design-system declaration watcher", [tscBin, "-p", "tsconfig.build.json", "--watch", "--preserveWatchOutput"]);

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const frontend = join(root, "frontend");
const vite = join(frontend, "node_modules", "vite", "bin", "vite.js");
const windows = process.platform === "win32";
const virtualPython = join(root, ".venv", ...(windows ? ["Scripts", "python.exe"] : ["bin", "python"]));
const python = existsSync(virtualPython) ? virtualPython : windows ? "python" : "python3";

if (!existsSync(vite)) {
  console.error("Install the frontend dependencies with npm --prefix frontend ci.");
  process.exit(1);
}

const processes = [];
const terminal = process.stdin.isTTY ? createInterface({ input: process.stdin, terminal: true }) : null;
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  terminal?.close();
  for (const child of processes) child.kill();
  setTimeout(() => {
    for (const child of processes) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    }
  }, 5000).unref();
}

function start(name, command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  processes.push(child);
  child.on("error", (error) => {
    console.error(`Could not start ${name}. ${error.message}`);
    stop(1);
  });
  child.on("exit", (code, signal) => {
    if (!stopping) {
      if (code || signal) console.error(`${name} stopped (${signal ?? `exit code ${code}`}).`);
      stop(code ?? (signal === "SIGINT" ? 130 : 1));
    }
  });
}

process.once("SIGINT", () => stop(130));
process.once("SIGTERM", () => stop(143));
terminal?.once("SIGINT", () => stop(130));
start("FastAPI", python, ["-m", "backend"], root);
start("Vite", process.execPath, [vite], frontend);

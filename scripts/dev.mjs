// Starts the site and the worker together; stopping one stops both.
import { spawn } from "node:child_process";

const procs = [["run", "dev"], ["run", "worker"]].map((args) => spawn("npm", args, { stdio: "inherit" }));
const stop = () => procs.forEach((p) => p.kill("SIGTERM"));
procs.forEach((p) => p.on("exit", stop));
process.on("SIGINT", stop);

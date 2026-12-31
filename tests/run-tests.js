#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

process.env.PYTHONDONTWRITEBYTECODE = "1";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requested = new Set(process.argv.slice(2));
const all = requested.size === 0;

let failures = 0;

async function run(name, fn) {
  try {
    await fn();
    process.stdout.write(`ok - ${name}\n`);
  } catch (error) {
    failures += 1;
    process.stderr.write(`not ok - ${name}\n${error.stack ?? error.message}\n`);
  }
}

if (all || requested.has("--skills-pack")) {
  const module = await import("./test-skills-pack.js");
  await module.run(run);
}

if (all || requested.has("--environment-profile-vault")) {
  const module = await import("./test-environment-profile-vault.js");
  await module.run(run);
}

if (all || requested.has("--python")) {
  await run("python unittest suite (tests/test_*.py)", () => {
    const result = spawnSync(
      "python3",
      ["-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"],
      {
        cwd: packageRoot,
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
        timeout: 120000
      }
    );
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || `python3 unittest exited with ${result.status}`);
    }
  });
}

if (failures > 0) {
  process.stderr.write(`${failures} test(s) failed\n`);
  process.exit(1);
}

process.stdout.write("all requested tests passed\n");

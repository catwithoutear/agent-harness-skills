import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPECTED_CLIENTS = ["codex", "antigravity", "dsh", "pi", "omp"];
const USER_SKILLS = new Set(["find-skills", "teach"]);
const REMOVED_PROPRIETARY_SKILLS = ["docx", "pdf", "pptx", "xlsx"];

function stripOuterQuotes(value) {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function parseFrontMatter(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  assert(match, `${filePath} is missing YAML frontmatter`);
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#") || !line.includes(":")) {
      continue;
    }
    const index = line.indexOf(":");
    const key = line.slice(0, index).trim();
    const raw = stripOuterQuotes(line.slice(index + 1).trim());
    if (raw === "true") data[key] = true;
    else if (raw === "false") data[key] = false;
    else data[key] = raw;
  }
  return data;
}

function walkEntries(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    out.push({ fullPath, entry });
    if (entry.isDirectory()) {
      out.push(...walkEntries(fullPath));
    }
  }
  return out;
}

function extractMarkdownLinks(markdownText) {
  const stripped = markdownText
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "");
  const links = [];
  const patterns = [
    /\[!\[[^\]]*\]\([^)]*\)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  ];
  for (const pattern of patterns) {
    for (const match of stripped.matchAll(pattern)) {
      links.push(match[1]);
    }
  }
  return links;
}

export async function run(test) {
  await test("package.json and .gitignore satisfy standalone public pack contract without pi entry", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"));
    assert.equal(pkg.name, "@catwithoutear/agent-harness-skills");
    assert.equal(pkg.version, "1.0.0");
    assert.equal(pkg.license, "MIT");
    assert.equal(pkg.type, "module");
    assert.deepEqual(pkg.repository, {
      type: "git",
      url: "git+https://github.com/catwithoutear/agent-harness-skills.git"
    });
    assert.deepEqual(pkg.publishConfig, { access: "public" });
    assert.deepEqual(pkg.engines, { node: ">=20" });
    assert.deepEqual(pkg.scripts, { test: "node tests/run-tests.js" });
    assert.deepEqual(pkg.files, ["harness-skills.manifest.json", "skills/"]);
    assert.equal(pkg.dependencies, undefined, "package.json must have zero runtime dependencies");
    assert.equal("pi" in pkg, false, "package.json must not declare a pi field");
    const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
    assert.equal(keywords.includes("pi-package"), false, "package.json must not include pi-package keyword");
    assert.equal(fs.existsSync(path.join(packageRoot, "LICENSE")), true, "LICENSE must exist");

    const gitignorePath = path.join(packageRoot, ".gitignore");
    assert.equal(fs.existsSync(gitignorePath), true, ".gitignore must exist");
    const gitignoreLines = new Set(
      fs
        .readFileSync(gitignorePath, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
    );
    for (const requiredRule of [
      "__pycache__/",
      "*.pyc",
      "*.pyo",
      "node_modules/",
      ".env",
      ".env.*",
      "!.env.example",
      "*.tgz"
    ]) {
      assert.equal(gitignoreLines.has(requiredRule), true, `.gitignore must contain ${requiredRule}`);
    }
  });

  await test("harness-skills.manifest.json declares all 21 skills accurately with zero proprietary document skills", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "harness-skills.manifest.json"), "utf8"));
    assert.equal(manifest.name, "@catwithoutear/agent-harness-skills");
    assert.equal(manifest.version, "1.0.0");
    assert(Array.isArray(manifest.skills), "manifest.skills must be an array");
    assert.equal(manifest.skills.length, 21, "manifest must declare exactly 21 skills");

    const actualDirs = fs
      .readdirSync(path.join(packageRoot, "skills"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const declaredNames = manifest.skills.map((skill) => skill.runtimeName).sort();
    assert.deepEqual(declaredNames, actualDirs, "manifest skills must match skills/ directories 1:1");

    for (const removed of REMOVED_PROPRIETARY_SKILLS) {
      assert.equal(declaredNames.includes(removed), false, `manifest must not include proprietary skill ${removed}`);
      assert.equal(
        fs.existsSync(path.join(packageRoot, "skills", removed)),
        false,
        `skills/${removed} must not exist`
      );
    }

    const seenIds = new Set();
    for (const skill of manifest.skills) {
      assert(!seenIds.has(skill.id), `duplicate skill id: ${skill.id}`);
      seenIds.add(skill.id);
      assert.match(skill.runtimeName, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `invalid runtimeName: ${skill.runtimeName}`);
      assert.equal(skill.source, `skills/${skill.runtimeName}`);
      assert.equal(skill.enabledByDefault, false, `${skill.id} must have enabledByDefault: false`);
      assert.deepEqual(skill.clients, EXPECTED_CLIENTS, `${skill.id} must declare all 5 clients`);
      assert.match(skill.description, /^Use when /, `${skill.id} description must start with Use when`);
      assert(skill.description.length <= 240, `${skill.id} description exceeds 240 chars`);
      const expectedAudience = USER_SKILLS.has(skill.id) ? "user" : "model";
      assert.equal(skill.audience, expectedAudience, `${skill.id} audience mismatch`);
    }
  });

  await test("all 21 skills have valid frontmatter, openai.yaml parity, and resolving relative markdown links", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, "harness-skills.manifest.json"), "utf8"));

    for (const skill of manifest.skills) {
      const skillRoot = path.join(packageRoot, skill.source);
      const skillFile = path.join(skillRoot, "SKILL.md");
      assert.equal(fs.existsSync(skillFile), true, `${skill.id} missing SKILL.md`);

      const meta = parseFrontMatter(skillFile);
      assert.equal(meta.name, skill.runtimeName, `${skill.id} SKILL.md name mismatch`);
      assert.equal(meta.description, skill.description, `${skill.id} SKILL.md description mismatch`);

      const openaiYamlPath = path.join(skillRoot, "agents", "openai.yaml");
      if (skill.audience === "user") {
        assert.deepEqual(
          Object.keys(meta).sort(),
          ["description", "disable-model-invocation", "name"],
          `${skill.id} user skill frontmatter mismatch`
        );
        assert.equal(meta["disable-model-invocation"], true, `${skill.id} must set disable-model-invocation: true`);
        assert.equal(fs.existsSync(openaiYamlPath), true, `${skill.id} missing agents/openai.yaml`);
        const openaiYaml = fs.readFileSync(openaiYamlPath, "utf8");
        assert.match(
          openaiYaml,
          /^policy:\s*\r?\n(?:[ \t]+[^\r\n]+\r?\n)*?[ \t]+allow_implicit_invocation:\s*false\b/m,
          `${skill.id} agents/openai.yaml must set policy.allow_implicit_invocation: false`
        );
      } else {
        assert.deepEqual(
          Object.keys(meta).sort(),
          ["description", "name"],
          `${skill.id} model skill frontmatter mismatch`
        );
      }

      const markdownFiles = [
        skillFile,
        ...walkEntries(skillRoot)
          .filter(({ entry }) => entry.isFile() && entry.name.endsWith(".md"))
          .map(({ fullPath }) => fullPath)
      ];
      for (const mdFile of new Set(markdownFiles)) {
        const mdRel = path.relative(packageRoot, mdFile);
        for (const raw of extractMarkdownLinks(fs.readFileSync(mdFile, "utf8"))) {
          if (/^(https?:|mailto:|#|<|data:)/.test(raw)) {
            continue;
          }
          const target = raw.split("#")[0].split("?")[0];
          if (!target) {
            continue;
          }
          const resolved = path.resolve(path.dirname(mdFile), target);
          const rel = path.relative(skillRoot, resolved);
          assert(!rel.startsWith("..") && !path.isAbsolute(rel), `${mdRel} link escapes skill root: ${raw}`);
          assert.equal(fs.existsSync(resolved), true, `${mdRel} has broken relative link: ${raw}`);
        }
      }
    }
  });

  await test("skills/ contains zero embedded test files and repository contains zero Python bytecode artifacts", () => {
    const embeddedTests = [];
    for (const { fullPath, entry } of walkEntries(path.join(packageRoot, "skills"))) {
      if (!entry.isFile()) {
        continue;
      }
      if (
        /^test_.*\.py$/.test(entry.name) ||
        /^.*_test\.py$/.test(entry.name) ||
        /^test-.*\.(?:c|m)?js$/.test(entry.name) ||
        /\.(?:test|spec)\.(?:c|m)?js$/.test(entry.name)
      ) {
        embeddedTests.push(path.relative(packageRoot, fullPath));
      }
    }
    assert.deepEqual(embeddedTests, [], `unexpected test files inside skills/: ${embeddedTests.join(", ")}`);

    const offenders = [];
    for (const { fullPath, entry } of walkEntries(packageRoot)) {
      if (entry.name === ".git") {
        continue;
      }
      if (entry.name === "__pycache__" || entry.name.endsWith(".pyc") || entry.name.endsWith(".pyo")) {
        offenders.push(path.relative(packageRoot, fullPath));
      }
    }
    assert.deepEqual(offenders, [], `unexpected Python bytecode artifacts: ${offenders.join(", ")}`);
  });

  await test("mermaid-diagrams scripts fail closed without mutating projected skill directories", () => {
    const skillSrc = path.join(packageRoot, "skills", "mermaid-diagrams");
    const scriptsDir = path.join(skillSrc, "scripts");
    for (const scriptName of ["render.mjs", "batch.mjs", "themes.mjs"]) {
      const source = fs.readFileSync(path.join(scriptsDir, scriptName), "utf8");
      assert(!source.includes("execSync"), `${scriptName} must not use execSync`);
      assert(!/npm\s+install\s+--no-fund/.test(source), `${scriptName} must not auto-run npm install`);
    }

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mermaid-diagrams-projected-"));
    try {
      const projectedSkill = path.join(tempRoot, "mermaid-diagrams");
      fs.cpSync(skillSrc, projectedSkill, { recursive: true });
      const beforeEntries = fs.readdirSync(projectedSkill).sort();
      const result = spawnSync(
        process.execPath,
        [path.join(projectedSkill, "scripts", "themes.mjs")],
        {
          cwd: tempRoot,
          env: { PATH: process.env.PATH, HOME: tempRoot },
          encoding: "utf8",
          timeout: 15000
        }
      );
      assert.equal(result.status, 1, "themes.mjs must exit 1 when beautiful-mermaid is unavailable");
      assert.match(result.stderr, /beautiful-mermaid/);
      assert.match(result.stderr, /NODE_PATH/);
      assert.deepEqual(
        fs.readdirSync(projectedSkill).sort(),
        beforeEntries,
        "projected mermaid-diagrams directory must not be mutated"
      );
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  await test("archify bundle is self-contained and vendored with its runtime", () => {
    const skillRoot = path.join(packageRoot, "skills", "archify");
    for (const required of [
      "SKILL.md",
      "bin/archify.mjs",
      "schemas/architecture.schema.json",
      "schemas/workflow.schema.json",
      "examples/web-app.architecture.json",
      "LICENSE"
    ]) {
      assert.equal(fs.existsSync(path.join(skillRoot, required)), true, `archify missing ${required}`);
    }
    assert.equal(fs.existsSync(path.join(skillRoot, "scripts", "check-update.mjs")), false, "archify must stay offline-safe");
    const archify = fs.readFileSync(path.join(skillRoot, "SKILL.md"), "utf8").replace(/\s+/g, " ");
    assert.match(archify, /never reuse the old receipt for changed bytes/);
    assert.match(archify, /stop repeating the same repair strategy/);
  });

  await test("glab-mr-discuss, glab-mr-description, and pve-vm-operations preserve safety and behavioral contracts", () => {
    const normalize = (text) => text.replace(/\s+/g, " ");
    const discuss = fs.readFileSync(path.join(packageRoot, "skills", "glab-mr-discuss", "SKILL.md"), "utf8");
    assert.match(discuss, /discussions\/<discussion-id>\/notes/);
    assert.match(discuss, /"resolved":true/);
    assert.match(discuss, /explicit mutation authorization/);
    const normDiscuss = normalize(discuss);
    assert(normDiscuss.includes("### Reply Style And Draft Approval"));
    assert(normDiscuss.includes("natural engineer's voice"));
    assert(normDiscuss.includes("present it for user approval before posting"));

    const mrDescription = normalize(
      fs.readFileSync(path.join(packageRoot, "skills", "glab-mr-description", "SKILL.md"), "utf8")
    );
    for (const marker of [
      "Verify any claimed mechanism or failure behavior",
      "actual callee implementation",
      "per-case unit-test listings",
      "unsubmitted local test suites as MR test coverage",
      "Compare the existing MR description against the current MR diff and commit messages",
      "Keep MR title language separate from description body language",
      "writing a Chinese description body does not authorize a Chinese MR title",
      "target repository's MR/commit title language and format rules"
    ]) {
      assert(mrDescription.includes(marker), `glab-mr-description missing marker: ${marker}`);
    }

    const pve = normalize(fs.readFileSync(path.join(packageRoot, "skills", "pve-vm-operations", "SKILL.md"), "utf8"));
    assert.match(pve, /Ask for explicit user confirmation immediately before execution/);
  });

  await test("redmine client tries the raw upload body before multipart", () => {
    const result = spawnSync("python3", ["-m", "unittest", "test_redmine_upload", "-q"], {
      cwd: path.join(packageRoot, "tests"),
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
      encoding: "utf8",
      timeout: 120000
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  });
}

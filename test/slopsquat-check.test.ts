import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  checkRegistryPackage,
  extractJsImports,
  extractPythonImports,
  formatReport,
  scanDirectory,
} from "../src/index.js";

test("extracts third-party JS and Python imports while skipping built-ins and relative paths", () => {
  const js = extractJsImports(`
import fs from "node:fs";
import path from "path";
import helper from "./helper.js";
import { z } from "zod";
import { H3 } from "h3/utils";
const pkg = require("@scope/my-pkg/subpath");
`);
  assert.deepEqual(
    js.map((i) => i.pkg),
    ["zod", "h3", "@scope/my-pkg"]
  );

  const py = extractPythonImports(
    `
import os
import json
from pathlib import Path
from PIL import Image
import yaml
import my_local_mod
import fake_ai_helper
`,
    new Set(["my_local_mod"])
  );
  assert.deepEqual(
    py.map((i) => i.pkg),
    ["pillow", "pyyaml", "fake-ai-helper"]
  );
});

test("flags undeclared npm and PyPI imports statically without false positives", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slopsquat-static-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "package.json"),
      JSON.stringify({ name: "demo", dependencies: { zod: "^3.0.0" } }),
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmp, "pyproject.toml"),
      `[project]\nname = "demo"\ndependencies = ["httpx>=0.27"]\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmp, "index.ts"),
      `import { z } from "zod";\nimport x from "hallucinated-gpt-helper";\n`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmp, "app.py"),
      `import httpx\nimport nonexistent_toolkit_pro\n`,
      "utf8"
    );

    const rep = await scanDirectory(tmp, { strict: true });
    assert.equal(rep.ok, false);
    assert.equal(rep.errorCount, 2);
    assert.ok(
      rep.findings.some(
        (f) => f.ruleId === "UNDECLARED_NPM_IMPORT" && f.packageName === "hallucinated-gpt-helper"
      )
    );
    assert.ok(
      rep.findings.some(
        (f) => f.ruleId === "UNDECLARED_PYPI_IMPORT" && f.packageName === "nonexistent-toolkit-pro"
      )
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("online registry check flags 404 hallucinated packages and <30d registrations", async () => {
  const recentIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const oldIso = new Date(Date.now() - 365 * 86_400_000).toISOString();

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("ghost-ai-pkg")) {
      return new Response("Not Found", { status: 404 });
    }
    if (url.includes("fresh-squat-pkg")) {
      return new Response(JSON.stringify({ time: { created: recentIso } }), { status: 200 });
    }
    if (url.includes("pypi.org/pypi/fresh-py-pkg")) {
      return new Response(
        JSON.stringify({ releases: { "0.1.0": [{ upload_time_iso_8601: recentIso }] } }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ time: { created: oldIso } }), { status: 200 });
  };

  const ghost = await checkRegistryPackage("npm", "ghost-ai-pkg", 30, mockFetch);
  assert.equal(ghost?.ruleId, "HALLUCINATED_PACKAGE_404");

  const freshNpm = await checkRegistryPackage("npm", "fresh-squat-pkg", 30, mockFetch);
  assert.equal(freshNpm?.ruleId, "NEWLY_REGISTERED_PACKAGE");

  const freshPy = await checkRegistryPackage("pypi", "fresh-py-pkg", 30, mockFetch);
  assert.equal(freshPy?.ruleId, "NEWLY_REGISTERED_PACKAGE");

  const oldNpm = await checkRegistryPackage("npm", "zod", 30, mockFetch);
  assert.equal(oldNpm, null);
});

test("CLI formats github/markdown output and exits 1 under --strict", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slopsquat-cli-"));
  try {
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "app", dependencies: {} }));
    fs.writeFileSync(path.join(tmp, "app.ts"), `import foo from "fake-ai-sdk";\n`);
    const cli = path.join(process.cwd(), "dist", "esm", "cli.js");
    const res = spawnSync(process.execPath, [cli, tmp, "--strict", "--format", "github"], { encoding: "utf8" });
    assert.equal(res.status, 1);
    assert.match(res.stdout, /::error file=app\.ts,line=1::\[UNDECLARED_NPM_IMPORT\]/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("clean project passes with 0 findings and valid markdown report", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "slopsquat-clean-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "package.json"),
      JSON.stringify({ name: "clean-app", dependencies: { zod: "^3.23.0" } })
    );
    fs.writeFileSync(path.join(tmp, "index.ts"), `import { z } from "zod";\nconsole.log(z);\n`);
    const rep = await scanDirectory(tmp);
    assert.equal(rep.ok, true);
    assert.equal(rep.findings.length, 0);
    assert.match(formatReport(rep, "markdown"), /0 issues found/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

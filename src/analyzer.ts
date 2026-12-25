import fs from "node:fs";
import path from "node:path";
import {
  checkRegistryPackage,
  extractJsImports,
  extractPythonImports,
  readDeclaredDependencies,
} from "./scanner.js";
import { Ecosystem, ScanOptions, ScanReport, SlopFinding } from "./types.js";

const JS_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".mts", ".cjs"]);
const PY_EXTS = new Set([".py"]);
const DEFAULT_IGNORE = new Set(["node_modules", ".git", "dist", "dist-test", "build", ".venv", "venv", "__pycache__"]);

function walk(dir: string, ignore: Set<string>, jsFiles: string[], pyFiles: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (ignore.has(entry)) continue;
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      walk(full, ignore, jsFiles, pyFiles);
    } else if (stat.isFile()) {
      const ext = path.extname(entry);
      if (JS_EXTS.has(ext)) jsFiles.push(full);
      else if (PY_EXTS.has(ext)) pyFiles.push(full);
    }
  }
}

export async function scanDirectory(rootDir = ".", options: ScanOptions = {}): Promise<ScanReport> {
  const absRoot = path.resolve(rootDir);
  const ignore = new Set([...DEFAULT_IGNORE, ...(options.ignore || [])]);
  const jsFiles: string[] = [];
  const pyFiles: string[] = [];
  walk(absRoot, ignore, jsFiles, pyFiles);

  const declared = readDeclaredDependencies(absRoot);
  const localTopModules = new Set<string>();
  for (const entry of fs.existsSync(absRoot) ? fs.readdirSync(absRoot) : []) {
    localTopModules.add(path.basename(entry, ".py").toLowerCase());
  }
  for (const sub of ["src", "tests", "test", "app"]) {
    const subDir = path.join(absRoot, sub);
    if (fs.existsSync(subDir) && fs.statSync(subDir).isDirectory()) {
      for (const entry of fs.readdirSync(subDir)) {
        localTopModules.add(path.basename(entry, ".py").toLowerCase());
      }
    }
  }

  const findings: SlopFinding[] = [];
  const importedToCheck = new Map<string, { ecosystem: Ecosystem; pkg: string; file: string; line?: number }>();

  for (const abs of jsFiles) {
    const rel = path.relative(absRoot, abs).replace(/\\/g, "/");
    const content = fs.readFileSync(abs, "utf8");
    for (const imp of extractJsImports(content)) {
      importedToCheck.set(`npm:${imp.pkg}`, { ecosystem: "npm", pkg: imp.pkg, file: rel, line: imp.line });
      if (declared.npm.size > 0 && !declared.npm.has(imp.pkg)) {
        findings.push({
          ruleId: "UNDECLARED_NPM_IMPORT",
          severity: options.strict ? "error" : "warning",
          ecosystem: "npm",
          packageName: imp.pkg,
          file: rel,
          line: imp.line,
          message: `Imported npm package '${imp.pkg}' is not declared in package.json.`,
        });
      }
    }
  }

  for (const abs of pyFiles) {
    const rel = path.relative(absRoot, abs).replace(/\\/g, "/");
    const content = fs.readFileSync(abs, "utf8");
    for (const imp of extractPythonImports(content, localTopModules)) {
      importedToCheck.set(`pypi:${imp.pkg}`, { ecosystem: "pypi", pkg: imp.pkg, file: rel, line: imp.line });
      if (declared.pypi.size > 0 && !declared.pypi.has(imp.pkg)) {
        findings.push({
          ruleId: "UNDECLARED_PYPI_IMPORT",
          severity: options.strict ? "error" : "warning",
          ecosystem: "pypi",
          packageName: imp.pkg,
          file: rel,
          line: imp.line,
          message: `Imported Python package '${imp.pkg}' is not declared in pyproject.toml or requirements*.txt.`,
        });
      }
    }
  }

  for (const pkg of declared.npm) {
    if (!importedToCheck.has(`npm:${pkg}`)) {
      importedToCheck.set(`npm:${pkg}`, { ecosystem: "npm", pkg, file: "package.json" });
    }
  }
  for (const pkg of declared.pypi) {
    if (!importedToCheck.has(`pypi:${pkg}`)) {
      importedToCheck.set(`pypi:${pkg}`, { ecosystem: "pypi", pkg, file: "pyproject.toml" });
    }
  }

  if (options.online) {
    const minAgeDays = options.minAgeDays ?? 30;
    const checks = Array.from(importedToCheck.values()).map(async (target) => {
      const hit = await checkRegistryPackage(target.ecosystem, target.pkg, minAgeDays, options.fetchImpl);
      if (hit) {
        findings.push({
          ...hit,
          severity: options.strict && hit.severity === "warning" ? "error" : hit.severity,
          file: target.file,
          line: target.line,
        });
      }
    });
    await Promise.all(checks);
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;

  return {
    rootDir: absRoot,
    filesScanned: jsFiles.length + pyFiles.length,
    declaredNpm: declared.npm.size,
    declaredPypi: declared.pypi.size,
    importedPackages: importedToCheck.size,
    errorCount,
    warningCount,
    ok: errorCount === 0,
    findings,
  };
}

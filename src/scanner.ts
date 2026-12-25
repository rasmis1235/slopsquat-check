import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";
import { Ecosystem, SlopFinding } from "./types.js";

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith("node:") ? m.slice(5) : `node:${m}`)),
]);

const PYTHON_STDLIB = new Set([
  "__future__", "abc", "argparse", "array", "ast", "asyncio", "base64", "binascii",
  "bisect", "builtins", "calendar", "cmath", "cmd", "code", "codecs", "collections",
  "concurrent", "configparser", "contextlib", "copy", "copyreg", "csv", "ctypes",
  "curses", "dataclasses", "datetime", "decimal", "difflib", "dis", "email", "enum",
  "errno", "faulthandler", "fcntl", "filecmp", "fileinput", "fnmatch", "fractions",
  "ftplib", "functools", "gc", "getopt", "getpass", "gettext", "glob", "gzip",
  "hashlib", "heapq", "hmac", "html", "http", "imaplib", "importlib", "inspect",
  "io", "ipaddress", "itertools", "json", "keyword", "linecache", "locale",
  "logging", "lzma", "math", "mimetypes", "mmap", "multiprocessing", "netrc",
  "numbers", "operator", "os", "pathlib", "pickle", "pkgutil", "platform", "plistlib",
  "poplib", "posixpath", "pprint", "profile", "pstats", "pty", "pwd", "queue",
  "quopri", "random", "re", "readline", "reprlib", "resource", "rlcompleter",
  "runpy", "sched", "secrets", "select", "selectors", "shelve", "shlex", "shutil",
  "signal", "site", "smtplib", "socket", "socketserver", "sqlite3", "ssl", "stat",
  "statistics", "string", "stringprep", "struct", "subprocess", "sys", "sysconfig",
  "syslog", "tarfile", "tempfile", "termios", "textwrap", "threading", "time",
  "timeit", "tkinter", "token", "tokenize", "tomllib", "trace", "traceback",
  "tracemalloc", "tty", "turtle", "types", "typing", "unicodedata", "unittest",
  "urllib", "uuid", "venv", "warnings", "wave", "weakref", "webbrowser", "winreg",
  "winsound", "wsgiref", "xml", "xmlrpc", "zipapp", "zipfile", "zipimport", "zlib",
  "zoneinfo",
]);

const PYTHON_IMPORT_TO_DIST: Record<string, string> = {
  pil: "pillow",
  cv2: "opencv-python",
  yaml: "pyyaml",
  bs4: "beautifulsoup4",
  sklearn: "scikit-learn",
  dotenv: "python-dotenv",
  dateutil: "python-dateutil",
  jwt: "pyjwt",
  fitz: "pymupdf",
  pydantic_settings: "pydantic-settings",
  crypto: "pycryptodome",
  serial: "pyserial",
  usb: "pyusb",
  git: "gitpython",
  magic: "python-magic",
  wx: "wxpython",
  gi: "pygobject",
};

export function normalizeNpmName(specifier: string): string | null {
  if (!specifier || specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#")) {
    return null;
  }
  if (specifier.startsWith("@/") || specifier.startsWith("~/") || specifier.startsWith("$")) {
    return null;
  }
  if (specifier.startsWith("node:") || NODE_BUILTINS.has(specifier)) {
    return null;
  }
  if (/^[a-zA-Z]+:/.test(specifier)) {
    return null;
  }
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0];
}

export function normalizePypiName(name: string): string {
  return name.trim().toLowerCase().replace(/[-_.]+/g, "-");
}

export function extractJsImports(source: string): Array<{ pkg: string; line: number }> {
  const results: Array<{ pkg: string; line: number }> = [];
  const seen = new Set<string>();
  const lines = source.split(/\r?\n/);

  const patterns = [
    /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    if (/^\s*\/\//.test(lineText)) continue;
    for (const re of patterns) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(lineText)) !== null) {
        const pkg = normalizeNpmName(m[1]);
        if (pkg && !seen.has(`${i}:${pkg}`)) {
          seen.add(`${i}:${pkg}`);
          results.push({ pkg, line: i + 1 });
        }
      }
    }
  }
  return results;
}

export function extractPythonImports(
  source: string,
  localTopModules: Set<string> = new Set()
): Array<{ pkg: string; line: number }> {
  const results: Array<{ pkg: string; line: number }> = [];
  const seen = new Set<string>();
  const lines = source.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    let rawMod: string | null = null;
    const fromMatch = trimmed.match(/^from\s+([A-Za-z_][A-Za-z0-9_.]*)\s+import\b/);
    if (fromMatch && !trimmed.startsWith("from .")) {
      rawMod = fromMatch[1].split(".")[0];
    } else {
      const impMatch = trimmed.match(/^import\s+([A-Za-z_][A-Za-z0-9_.]*)/);
      if (impMatch) rawMod = impMatch[1].split(".")[0];
    }

    if (!rawMod) continue;
    const lower = rawMod.toLowerCase();
    if (PYTHON_STDLIB.has(lower) || localTopModules.has(lower)) continue;

    const mapped = PYTHON_IMPORT_TO_DIST[lower] ?? normalizePypiName(lower);
    if (!seen.has(`${i}:${mapped}`)) {
      seen.add(`${i}:${mapped}`);
      results.push({ pkg: mapped, line: i + 1 });
    }
  }
  return results;
}

export function readDeclaredDependencies(rootDir: string): {
  npm: Set<string>;
  pypi: Set<string>;
  npmLock: Set<string>;
} {
  const npm = new Set<string>();
  const pypi = new Set<string>();
  const npmLock = new Set<string>();

  const pkgJsonPath = path.join(rootDir, "package.json");
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
      if (pkg.name) npm.add(pkg.name);
      for (const sec of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
        if (pkg[sec] && typeof pkg[sec] === "object") {
          for (const k of Object.keys(pkg[sec])) npm.add(k);
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const lockPath = path.join(rootDir, "package-lock.json");
  if (fs.existsSync(lockPath)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      if (lock.packages && typeof lock.packages === "object") {
        for (const p of Object.keys(lock.packages)) {
          const idx = p.lastIndexOf("node_modules/");
          if (idx !== -1) {
            npmLock.add(p.slice(idx + "node_modules/".length));
          }
        }
      }
    } catch {
      // ignore invalid lockfile
    }
  }

  const pyprojectPath = path.join(rootDir, "pyproject.toml");
  if (fs.existsSync(pyprojectPath)) {
    const raw = fs.readFileSync(pyprojectPath, "utf8");
    const nameM = raw.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
    if (nameM) pypi.add(normalizePypiName(nameM[1]));

    const depMatches = raw.matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]+\])?(\s*(?:[<>=!~]=?|===)[^"']*)?["']/g);
    for (const m of depMatches) {
      if (m[1]) pypi.add(normalizePypiName(m[1]));
    }
  }

  for (const entry of fs.existsSync(rootDir) ? fs.readdirSync(rootDir) : []) {
    if (/^requirements.*\.txt$/i.test(entry)) {
      const raw = fs.readFileSync(path.join(rootDir, entry), "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const clean = line.split("#")[0].trim();
        if (!clean || clean.startsWith("-")) continue;
        const m = clean.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/);
        if (m) pypi.add(normalizePypiName(m[1]));
      }
    }
  }

  return { npm, pypi, npmLock };
}

export async function checkRegistryPackage(
  ecosystem: Ecosystem,
  pkg: string,
  minAgeDays: number,
  fetchImpl: typeof fetch = fetch
): Promise<Omit<SlopFinding, "file" | "line"> | null> {
  if (ecosystem === "npm") {
    const url = `https://registry.npmjs.org/${encodeURIComponent(pkg)}`;
    const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
    if (res.status === 404) {
      return {
        ruleId: "HALLUCINATED_PACKAGE_404",
        severity: "error",
        ecosystem,
        packageName: pkg,
        message: `npm package '${pkg}' does not exist (HTTP 404) — possible AI hallucination / slopsquatting target.`,
      };
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { time?: { created?: string } };
    const created = data.time?.created ? Date.parse(data.time.created) : NaN;
    if (!Number.isNaN(created)) {
      const ageDays = (Date.now() - created) / 86_400_000;
      if (ageDays < minAgeDays) {
        return {
          ruleId: "NEWLY_REGISTERED_PACKAGE",
          severity: "warning",
          ecosystem,
          packageName: pkg,
          message: `npm package '${pkg}' was registered ${ageDays.toFixed(1)} days ago (< ${minAgeDays} days).`,
        };
      }
    }
    return null;
  }

  const url = `https://pypi.org/pypi/${encodeURIComponent(pkg)}/json`;
  const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (res.status === 404) {
    return {
      ruleId: "HALLUCINATED_PACKAGE_404",
      severity: "error",
      ecosystem,
      packageName: pkg,
      message: `PyPI package '${pkg}' does not exist (HTTP 404) — possible AI hallucination / slopsquatting target.`,
    };
  }
  if (!res.ok) return null;
  const data = (await res.json()) as {
    urls?: Array<{ upload_time_iso_8601?: string }>;
    releases?: Record<string, Array<{ upload_time_iso_8601?: string }>>;
  };
  const timestamps: number[] = [];
  if (data.releases) {
    for (const rel of Object.values(data.releases)) {
      for (const item of rel) {
        if (item.upload_time_iso_8601) {
          const ts = Date.parse(item.upload_time_iso_8601);
          if (!Number.isNaN(ts)) timestamps.push(ts);
        }
      }
    }
  }
  if (timestamps.length > 0) {
    const earliest = Math.min(...timestamps);
    const ageDays = (Date.now() - earliest) / 86_400_000;
    if (ageDays < minAgeDays) {
      return {
        ruleId: "NEWLY_REGISTERED_PACKAGE",
        severity: "warning",
        ecosystem,
        packageName: pkg,
        message: `PyPI package '${pkg}' was first uploaded ${ageDays.toFixed(1)} days ago (< ${minAgeDays} days).`,
      };
    }
  }
  return null;
}

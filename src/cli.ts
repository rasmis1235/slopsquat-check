import { scanDirectory } from "./analyzer.js";
import { formatReport, OutputFormat } from "./formatter.js";

function printHelp(): void {
  console.log(`slopsquat-check - Catch AI-hallucinated npm and PyPI dependencies

Usage:
  slopsquat-check [dir] [options]

Options:
  --online                              Verify packages exist on npm/PyPI and check age
  --min-age <days>                      Flag packages newer than N days (default: 30)
  --strict                              Treat warnings as errors (exit 1)
  --format <pretty|json|github|markdown> Output format (default: pretty)
  -h, --help                            Show help
`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    process.exit(0);
  }

  let dir = ".";
  let online = false;
  let strict = false;
  let minAgeDays = 30;
  let format: OutputFormat = "pretty";

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--online") online = true;
    else if (a === "--strict") strict = true;
    else if (a === "--min-age" && args[i + 1]) minAgeDays = Number(args[++i]) || 30;
    else if (a === "--format" && args[i + 1]) format = args[++i] as OutputFormat;
    else if (!a.startsWith("-")) dir = a;
  }

  const report = await scanDirectory(dir, { online, minAgeDays, strict });
  console.log(formatReport(report, format));
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
});

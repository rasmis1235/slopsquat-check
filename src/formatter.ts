import { ScanReport } from "./types.js";

export type OutputFormat = "pretty" | "json" | "github" | "markdown";

export function formatReport(report: ScanReport, format: OutputFormat): string {
  if (format === "json") {
    return JSON.stringify(report, null, 2);
  }

  if (format === "github") {
    return report.findings
      .map((f) => {
        const loc = f.line ? `,line=${f.line}` : "";
        return `::${f.severity} file=${f.file}${loc}::[${f.ruleId}] (${f.ecosystem}) ${f.message}`;
      })
      .join("\n");
  }

  if (format === "markdown") {
    if (report.findings.length === 0) {
      return `Scanned ${report.filesScanned} file(s) and ${report.importedPackages} package reference(s): 0 issues found.`;
    }
    return [
      "| File | Line | Rule | Ecosystem | Package | Message |",
      "|---|---:|---|---|---|---|",
      ...report.findings.map(
        (f) => `| ${f.file} | ${f.line ?? "-"} | ${f.ruleId} | ${f.ecosystem} | ${f.packageName} | ${f.message} |`
      ),
    ].join("\n");
  }

  if (report.findings.length === 0) {
    return `OK: scanned ${report.filesScanned} file(s) (${report.importedPackages} package refs), 0 issues found.`;
  }

  const lines = report.findings.map(
    (f) =>
      `${f.file}${f.line ? `:${f.line}` : ""}  ${f.severity.toUpperCase()}  ${f.ruleId}  [${f.ecosystem}:${f.packageName}] ${f.message}`
  );
  lines.push(
    `\nScanned ${report.filesScanned} file(s): ${report.errorCount} error(s), ${report.warningCount} warning(s).`
  );
  return lines.join("\n");
}

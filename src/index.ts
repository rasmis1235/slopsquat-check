export { scanDirectory } from "./analyzer.js";
export {
  checkRegistryPackage,
  extractJsImports,
  extractPythonImports,
  normalizeNpmName,
  normalizePypiName,
  readDeclaredDependencies,
} from "./scanner.js";
export { formatReport, type OutputFormat } from "./formatter.js";
export type { Ecosystem, FindingSeverity, ScanOptions, ScanReport, SlopFinding, SlopRuleId } from "./types.js";

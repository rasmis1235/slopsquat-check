export type Ecosystem = "npm" | "pypi";

export type FindingSeverity = "error" | "warning" | "info";

export type SlopRuleId =
  | "UNDECLARED_NPM_IMPORT"
  | "UNDECLARED_PYPI_IMPORT"
  | "HALLUCINATED_PACKAGE_404"
  | "NEWLY_REGISTERED_PACKAGE"
  | "MISSING_FROM_LOCKFILE";

export interface SlopFinding {
  ruleId: SlopRuleId;
  severity: FindingSeverity;
  ecosystem: Ecosystem;
  packageName: string;
  file: string;
  line?: number;
  message: string;
}

export interface ScanOptions {
  online?: boolean;
  minAgeDays?: number;
  strict?: boolean;
  ignore?: string[];
  fetchImpl?: typeof fetch;
}

export interface ScanReport {
  rootDir: string;
  filesScanned: number;
  declaredNpm: number;
  declaredPypi: number;
  importedPackages: number;
  errorCount: number;
  warningCount: number;
  ok: boolean;
  findings: SlopFinding[];
}

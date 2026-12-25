# slopsquat-check

Catch AI-hallucinated ("slopsquatted") npm and PyPI packages, undeclared imports, and newly registered (<30 day) dependencies in code and manifests before `npm install` or `pip install`. Zero runtime dependencies.

## Quick Start

```bash
# Offline check: flag third-party imports missing from package.json / pyproject.toml / requirements*.txt
npx slopsquat-check . --strict

# Online registry verification: flag 404 phantom packages and newly created (<30d) packages
npx slopsquat-check . --online --min-age 30 --strict
```

## Rules Checked

| Rule ID | Severity | Meaning |
|---|---|---|
| `HALLUCINATED_PACKAGE_404` | `error` | Package imported or declared returns HTTP 404 on npm or PyPI (`--online`) |
| `NEWLY_REGISTERED_PACKAGE` | `warning` | Package registered fewer than `--min-age` days ago (`--online`, default `30`) |
| `UNDECLARED_NPM_IMPORT` | `warning` | Third-party JS/TS import not listed in `package.json` |
| `UNDECLARED_PYPI_IMPORT` | `warning` | Third-party Python import not listed in `pyproject.toml` or `requirements*.txt` |

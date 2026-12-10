# cdisc-xpt-lint

Zero-dependency Node.js CLI & ES module library for inspecting **SAS V5 `.xpt` transport files** and **CDISC Dataset-JSON (v1.0 / v1.1)** datasets while validating FDA eCTD submission limits.

**Online Zero-Upload Browser Tools (Alcovra Clinical):**
- [SAS V5 .xpt FDA Compliance Linter](https://www.alcovra.com/tools/xpt-compliance-linter)
- [CDISC Dataset-JSON & .xpt Browser Inspector](https://www.alcovra.com/tools/dataset-inspector)
- [Technical Deep-Dive: Dataset-JSON vs. SAS V5 XPT](https://www.alcovra.com/blog/cdisc-dataset-json-vs-sas-v5-xpt)

## Why This Exists

SAS V5 XPORT remains required for legacy regulatory pipelines, yet imposes strict binary format ceilings that silently truncate clinical metadata if missed during closeout:

| Rule ID | Severity | SAS V5 / FDA Check |
| :--- | :--- | :--- |
| `XPT-DS-01` | `ERROR` | Dataset / Member name exceeds `8` bytes |
| `XPT-VAR-01` | `ERROR` | Variable identifier exceeds `8` bytes |
| `XPT-LBL-01` | `ERROR` | Variable label exceeds `40` bytes |
| `XPT-STR-01` / `02` | `ERROR` | Character width or observed cell value exceeds `200` bytes |
| `XPT-DUP-01` | `ERROR` | Duplicate case-insensitive variable names |
| `FDA-DS-03` / `VAR-03` | `WARN` | Lowercase dataset or variable names |

## Installation & CLI Usage

```bash
npx cdisc-xpt-lint path/to/lb.xpt
npx cdisc-xpt-lint path/to/dataset.json --json --strict
```

## Programmatic Usage (ESM + TypeScript Types)

```js
import fs from 'node:fs';
import { lintClinicalDataset, parseSasXptBuffer, parseDatasetJson } from 'cdisc-xpt-lint';

const buffer = fs.readFileSync('lb.xpt');
const dataset = parseSasXptBuffer(buffer);
const report = lintClinicalDataset(dataset);

console.log(report.overallStatus, report.findings);
```

Built by [Alcovra Clinical](https://www.alcovra.com/) (`hello@alcovra.com`). MIT Licensed.

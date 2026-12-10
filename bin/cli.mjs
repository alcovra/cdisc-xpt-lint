#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import {
  lintClinicalDataset,
  parseDatasetJson,
  parseSasXptBuffer,
} from '../src/index.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('-')));
const targets = args.filter((a) => !a.startsWith('-'));

if (flags.has('--version') || flags.has('-v')) {
  console.log('1.0.0');
  process.exit(0);
}

if (flags.has('--help') || flags.has('-h') || targets.length === 0) {
  console.log(`cdisc-xpt-lint — Inspect SAS V5 .xpt & CDISC Dataset-JSON and check FDA limits

Usage:
  cdisc-xpt-lint <file.xpt|file.json> [--json] [--strict]

Options:
  --json     Emit structured JSON lint report
  --strict   Exit code 1 on warnings as well as errors
  --version  Show package version
  --help     Show this help message

Browser UI (zero server uploads):
  https://www.alcovra.com/tools/xpt-compliance-linter`);
  process.exit(targets.length === 0 && !flags.has('--help') && !flags.has('-h') ? 1 : 0);
}

const filePath = path.resolve(targets[0]);
if (!fs.existsSync(filePath)) {
  console.error(`File not found: ${filePath}`);
  process.exit(1);
}

let dataset;
if (filePath.toLowerCase().endsWith('.xpt')) {
  const bytes = fs.readFileSync(filePath);
  dataset = parseSasXptBuffer(bytes);
} else {
  const text = fs.readFileSync(filePath, 'utf8');
  dataset = parseDatasetJson(text);
}

const report = lintClinicalDataset(dataset);

if (flags.has('--json')) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Dataset:   ${report.datasetName} (${report.format})`);
  console.log(`Variables: ${report.variableCount} | Records: ${report.recordCount}`);
  console.log(`Result:    ${report.overallStatus} (${report.findings.length} finding${report.findings.length === 1 ? '' : 's'})`);
  for (const f of report.findings) {
    console.log(`  [${f.severity}] ${f.ruleId} (${f.target}): ${f.message}`);
  }
}

if (report.overallStatus === 'ERROR' || (flags.has('--strict') && report.overallStatus === 'WARN')) {
  process.exit(1);
}

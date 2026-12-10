import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildSyntheticXptBuffer,
  lintClinicalDataset,
  parseDatasetJson,
  parseSasXptBuffer,
} from '../src/index.mjs';

test('parses synthetic SAS V5 binary .xpt and passes FDA limits cleanly', () => {
  const buf = buildSyntheticXptBuffer();
  const parsed = parseSasXptBuffer(buf);
  assert.equal(parsed.format, 'SAS V5 XPT');
  assert.equal(parsed.datasetName, 'LB');
  assert.equal(parsed.recordCount, 2);
  assert.equal(parsed.rows[0][0], 'ALV-001-004');
  assert.equal(parsed.rows[0][2], 13.4);

  const report = lintClinicalDataset(parsed);
  assert.equal(report.overallStatus, 'PASS');
  assert.equal(report.findings.length, 0);
});

test('flags 8-byte variable name, 40-byte label, and 200-byte char violations in Dataset-JSON', () => {
  const ds = parseDatasetJson({
    studyOID: 'STUDY-01',
    name: 'LONGDATASET',
    label: 'Too Long Test',
    columns: [
      {
        name: 'LONG_VAR_NAME',
        label: 'This Variable Label Clearly Exceeds Forty Characters For SAS V5 XPT',
        dataType: 'string',
        length: 250,
      },
    ],
    rows: [['short']],
  });

  const report = lintClinicalDataset(ds);
  assert.equal(report.overallStatus, 'ERROR');
  const ruleIds = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has('XPT-DS-01'));
  assert.ok(ruleIds.has('XPT-VAR-01'));
  assert.ok(ruleIds.has('XPT-LBL-01'));
  assert.ok(ruleIds.has('XPT-STR-01'));
});

test('CLI outputs JSON report and exits cleanly on valid .xpt file', () => {
  const tmpFile = path.join(os.tmpdir(), `cdisc-xpt-lint-test-${Date.now()}.xpt`);
  fs.writeFileSync(tmpFile, Buffer.from(buildSyntheticXptBuffer()));
  try {
    const out = execFileSync(process.execPath, ['bin/cli.mjs', tmpFile, '--json'], {
      cwd: path.resolve('.'),
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.overallStatus, 'PASS');
    assert.equal(parsed.datasetName, 'LB');
  } finally {
    fs.unlinkSync(tmpFile);
  }
});

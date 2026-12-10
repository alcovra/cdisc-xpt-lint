export interface ClinicalColumn {
  name: string;
  label: string;
  type: string;
  length?: number;
}

export interface ParsedClinicalDataset {
  format: 'SAS V5 XPT' | 'CDISC Dataset-JSON';
  datasetName: string;
  datasetLabel: string;
  studyOid?: string;
  recordCount: number;
  columns: ClinicalColumn[];
  rows: Array<Array<string | number | null>>;
}

export interface LintFinding {
  ruleId: string;
  severity: 'WARN' | 'ERROR';
  target: string;
  message: string;
}

export interface ClinicalLintReport {
  datasetName: string;
  format: string;
  overallStatus: 'PASS' | 'WARN' | 'ERROR';
  variableCount: number;
  recordCount: number;
  findings: LintFinding[];
  metrics: Array<{
    name: string;
    label: string;
    type: string;
    declaredLength: number | null;
    maxObservedBytes: number | null;
    nameBytes: number;
    labelBytes: number;
    status: 'PASS' | 'WARN' | 'ERROR';
  }>;
}

export function parseSasXptBuffer(input: ArrayBuffer | Uint8Array): ParsedClinicalDataset;
export function parseDatasetJson(textOrObject: string | Record<string, unknown>): ParsedClinicalDataset;
export function lintClinicalDataset(dataset: ParsedClinicalDataset): ClinicalLintReport;
export function encodeIbmFloat64(val: number | null | undefined): Uint8Array;
export function decodeIbmFloat64(view: DataView, offset: number, length: number): number | null;
export function buildSyntheticXptBuffer(options?: {
  datasetName?: string;
  columns?: Array<{ name: string; label: string; type: 'Char' | 'Numeric'; length: number }>;
  rows?: Array<Array<string | number | null>>;
}): ArrayBuffer;

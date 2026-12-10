const utf8Encoder = new TextEncoder();

function byteLength(str) {
  return utf8Encoder.encode(String(str)).length;
}

function readAscii(bytes, start, len) {
  let out = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    const code = bytes[start + i];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.replace(/\0+$/, '').trim();
}

function writeAsciiPadded(target, offset, width, value, padByte = 0x20) {
  for (let i = 0; i < width; i++) {
    target[offset + i] = i < value.length ? value.charCodeAt(i) & 0x7f : padByte;
  }
}

export function encodeIbmFloat64(val) {
  const out = new Uint8Array(8);
  if (val === null || val === undefined || Number.isNaN(val)) {
    out[0] = 0x2e;
    return out;
  }
  if (val === 0) return out;

  const sign = val < 0 ? 0x80 : 0;
  let mantissa = Math.abs(val);
  let exp = 0;
  while (mantissa >= 1) {
    mantissa /= 16;
    exp += 1;
  }
  while (mantissa < 1 / 16) {
    mantissa *= 16;
    exp -= 1;
  }

  out[0] = sign | ((exp + 64) & 0x7f);
  let frac = mantissa;
  for (let i = 1; i < 8; i++) {
    frac *= 256;
    const byteVal = i === 7 ? Math.min(255, Math.round(frac)) : Math.floor(frac);
    out[i] = byteVal;
    frac -= byteVal;
    if (frac < 0) frac = 0;
  }
  return out;
}

export function decodeIbmFloat64(view, offset, length) {
  if (length < 2 || offset + length > view.byteLength) return null;
  const firstByte = view.getUint8(offset);
  let allZero = true;
  for (let i = 0; i < length; i++) {
    if (view.getUint8(offset + i) !== 0) {
      allZero = false;
      break;
    }
  }
  if (allZero) return 0;

  let mantissaZero = true;
  for (let i = 1; i < length; i++) {
    if (view.getUint8(offset + i) !== 0) {
      mantissaZero = false;
      break;
    }
  }
  if (mantissaZero && (firstByte & 0x7f) === 0x2e) return null;
  if (mantissaZero && firstByte !== 0 && (firstByte & 0x7f) >= 0x41) return null;

  const sign = (firstByte & 0x80) !== 0 ? -1 : 1;
  const exp = (firstByte & 0x7f) - 64;
  let mantissa = 0;
  let factor = 1 / 256;
  for (let i = 1; i < length; i++) {
    mantissa += view.getUint8(offset + i) * factor;
    factor /= 256;
  }
  if (mantissa === 0) return null;
  const val = sign * mantissa * Math.pow(16, exp);
  return Number.isFinite(val) ? Math.round(val * 1e9) / 1e9 : null;
}

export function parseSasXptBuffer(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder('ascii');
  const head = dec.decode(bytes.subarray(0, Math.min(80, bytes.length)));
  if (!head.startsWith('HEADER RECORD*******LIBRARY HEADER RECORD')) {
    throw new Error('Not a valid SAS V5 XPT binary transport file (missing LIBRARY HEADER RECORD).');
  }

  let cursor = 0;
  let datasetName = 'DATASET';
  let namestrCount = 0;
  const columns = [];
  let obsOffset = -1;

  while (cursor + 80 <= bytes.length) {
    const rec = dec.decode(bytes.subarray(cursor, cursor + 80));
    if (rec.startsWith('HEADER RECORD*******MEMBER  HEADER RECORD') && cursor + 160 <= bytes.length) {
      const dsHeader = dec.decode(bytes.subarray(cursor + 80, cursor + 160));
      if (dsHeader.startsWith('HEADER RECORD*******DSCRPTR HEADER RECORD') && cursor + 240 <= bytes.length) {
        datasetName = readAscii(bytes, cursor + 168, 8) || datasetName;
      }
    }
    if (rec.startsWith('HEADER RECORD*******NAMESTR HEADER RECORD')) {
      const countStr = rec.slice(54, 58).trim();
      namestrCount = Number.parseInt(countStr, 10) || 0;
      let varOffset = cursor + 80;
      for (let i = 0; i < namestrCount && varOffset + 140 <= bytes.length; i++) {
        const ntype = view.getInt16(varOffset, false);
        const nlng = view.getInt16(varOffset + 4, false);
        const nname = readAscii(bytes, varOffset + 8, 8) || `VAR_${i + 1}`;
        const nlabel = readAscii(bytes, varOffset + 16, 40) || nname;
        columns.push({
          name: nname,
          label: nlabel,
          type: ntype === 2 ? 'Char' : 'Numeric',
          length: nlng > 0 ? nlng : 8,
        });
        varOffset += 140;
      }
    }
    if (rec.startsWith('HEADER RECORD*******OBS     HEADER RECORD')) {
      obsOffset = cursor + 80;
      break;
    }
    cursor += 80;
  }

  if (!columns.length || obsOffset < 0) {
    throw new Error('No NAMESTR or OBS data records found in SAS V5 XPT file.');
  }

  const rowStride = columns.reduce((sum, c) => sum + c.length, 0);
  const rows = [];
  if (rowStride > 0) {
    let pos = obsOffset;
    while (pos + rowStride <= bytes.length) {
      const slice = bytes.subarray(pos, pos + rowStride);
      if (slice.every((b) => b === 0x20 || b === 0x00)) break;

      const row = [];
      let colPos = 0;
      for (const col of columns) {
        if (col.type === 'Char') {
          row.push(readAscii(bytes, pos + colPos, col.length));
        } else {
          row.push(decodeIbmFloat64(view, pos + colPos, col.length));
        }
        colPos += col.length;
      }
      rows.push(row);
      pos += rowStride;
    }
  }

  return {
    format: 'SAS V5 XPT',
    datasetName,
    datasetLabel: `SAS V5 Transport (${datasetName})`,
    recordCount: rows.length,
    columns,
    rows,
  };
}

export function parseDatasetJson(textOrObject) {
  const raw = typeof textOrObject === 'string' ? JSON.parse(textOrObject) : textOrObject;

  if (raw?.itemGroupData && typeof raw.itemGroupData === 'object') {
    const firstKey = Object.keys(raw.itemGroupData)[0];
    const group = raw.itemGroupData[firstKey];
    if (group && Array.isArray(group.items) && Array.isArray(group.itemData)) {
      return {
        format: 'CDISC Dataset-JSON',
        datasetName: String(group.name ?? firstKey),
        datasetLabel: String(group.label ?? group.name ?? firstKey),
        studyOid: raw.studyOID ? String(raw.studyOID) : undefined,
        recordCount: Number(group.records ?? group.itemData.length),
        columns: group.items.map((item) => ({
          name: String(item.name ?? item.OID ?? 'COL'),
          label: String(item.label ?? item.name ?? ''),
          type: String(item.type ?? item.dataType ?? 'string'),
          length: typeof item.length === 'number' ? item.length : undefined,
        })),
        rows: group.itemData,
      };
    }
  }

  if (Array.isArray(raw?.columns) && Array.isArray(raw?.rows)) {
    return {
      format: 'CDISC Dataset-JSON',
      datasetName: String(raw.name ?? 'DATASET'),
      datasetLabel: String(raw.label ?? raw.name ?? 'Dataset-JSON'),
      studyOid: raw.studyOID ? String(raw.studyOID) : undefined,
      recordCount: Number(raw.records ?? raw.rows.length),
      columns: raw.columns.map((col) => ({
        name: String(col.name ?? col.itemOID ?? 'COL'),
        label: String(col.label ?? col.name ?? ''),
        type: String(col.dataType ?? col.type ?? 'string'),
        length: typeof col.length === 'number' ? col.length : undefined,
      })),
      rows: raw.rows,
    };
  }

  throw new Error('Expected CDISC Dataset-JSON v1.0/v1.1 (itemGroupData or columns/rows).');
}

export function lintClinicalDataset(dataset) {
  const findings = [];
  const seenNames = new Map();

  const dsNameBytes = byteLength(dataset.datasetName);
  if (dsNameBytes > 8) {
    findings.push({
      ruleId: 'XPT-DS-01',
      severity: 'ERROR',
      target: dataset.datasetName,
      message: `Dataset name "${dataset.datasetName}" is ${dsNameBytes} bytes; SAS V5 XPT member names cannot exceed 8 bytes.`,
    });
  }
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(dataset.datasetName)) {
    findings.push({
      ruleId: 'XPT-DS-02',
      severity: 'ERROR',
      target: dataset.datasetName,
      message: 'Dataset name must start with an ASCII letter and use only letters, digits, or underscores.',
    });
  } else if (dataset.datasetName !== dataset.datasetName.toUpperCase()) {
    findings.push({
      ruleId: 'FDA-DS-03',
      severity: 'WARN',
      target: dataset.datasetName,
      message: 'FDA SDTM/ADaM submissions recommend uppercase dataset names.',
    });
  }

  const metrics = [];

  for (let colIdx = 0; colIdx < dataset.columns.length; colIdx++) {
    const col = dataset.columns[colIdx];
    const upper = col.name.toUpperCase();
    seenNames.set(upper, (seenNames.get(upper) ?? 0) + 1);

    const nBytes = byteLength(col.name);
    const lBytes = byteLength(col.label ?? '');
    const declared = typeof col.length === 'number' ? col.length : Number.parseInt(String(col.length ?? ''), 10) || null;
    const isChar = /char|string/i.test(col.type);

    let maxObserved = null;
    if (isChar || dataset.rows.length > 0) {
      let maxB = 0;
      let anyStr = false;
      for (const row of dataset.rows) {
        const cell = row[colIdx];
        if (typeof cell === 'string') {
          anyStr = true;
          maxB = Math.max(maxB, byteLength(cell));
        }
      }
      if (anyStr || isChar) maxObserved = maxB;
    }

    let colStatus = 'PASS';
    const flagCol = (ruleId, severity, message) => {
      findings.push({ ruleId, severity, target: col.name, message });
      if (severity === 'ERROR' || colStatus === 'PASS') colStatus = severity;
    };

    if (nBytes > 8) {
      flagCol('XPT-VAR-01', 'ERROR', `Variable name exceeds 8-byte SAS V5 XPT limit (${nBytes} bytes).`);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(col.name)) {
      flagCol('XPT-VAR-02', 'ERROR', 'Variable name contains invalid characters or starts with a digit.');
    } else if (col.name !== upper) {
      flagCol('FDA-VAR-03', 'WARN', 'FDA submissions recommend uppercase variable identifiers.');
    }
    if (lBytes > 40) {
      flagCol('XPT-LBL-01', 'ERROR', `Variable label is ${lBytes} bytes; SAS V5 XPT truncates labels past 40 bytes.`);
    }
    if (isChar && declared !== null && declared > 200) {
      flagCol('XPT-STR-01', 'ERROR', `Character width ${declared} exceeds 200-byte SAS V5 XPT ceiling.`);
    }
    if (maxObserved !== null && maxObserved > 200) {
      flagCol('XPT-STR-02', 'ERROR', `Observed string value reaches ${maxObserved} bytes (>200-byte V5 limit).`);
    }
    if (isChar && declared !== null && maxObserved !== null && maxObserved > declared) {
      flagCol('XPT-STR-03', 'ERROR', `Observed value (${maxObserved} bytes) overflows declared width (${declared}).`);
    }

    metrics.push({
      name: col.name,
      label: col.label,
      type: col.type,
      declaredLength: declared,
      maxObservedBytes: maxObserved,
      nameBytes: nBytes,
      labelBytes: lBytes,
      status: colStatus,
    });
  }

  for (const [name, count] of seenNames.entries()) {
    if (count > 1) {
      findings.push({
        ruleId: 'XPT-DUP-01',
        severity: 'ERROR',
        target: name,
        message: `Duplicate case-insensitive variable name "${name}" (${count} columns).`,
      });
    }
  }

  const hasError = findings.some((f) => f.severity === 'ERROR');
  const hasWarn = findings.some((f) => f.severity === 'WARN');

  return {
    datasetName: dataset.datasetName,
    format: dataset.format,
    overallStatus: hasError ? 'ERROR' : hasWarn ? 'WARN' : 'PASS',
    variableCount: dataset.columns.length,
    recordCount: dataset.recordCount,
    findings,
    metrics,
  };
}

export function buildSyntheticXptBuffer({
  datasetName = 'LB',
  columns = [
    { name: 'USUBJID', label: 'Unique Subject Identifier', type: 'Char', length: 12 },
    { name: 'LBTESTCD', label: 'Lab Test or Examination Short Name', type: 'Char', length: 8 },
    { name: 'LBORRES', label: 'Result or Finding in Original Units', type: 'Numeric', length: 8 },
  ],
  rows = [
    ['ALV-001-004', 'HGB', 13.4],
    ['ALV-001-009', 'HGB', 9.6],
  ],
} = {}) {
  const namestrPadded = Math.ceil((columns.length * 140) / 80) * 80;
  const rowStride = columns.reduce((s, c) => s + c.length, 0);
  const obsPadded = Math.ceil((rows.length * rowStride) / 80) * 80;
  const buf = new Uint8Array(80 * 9 + namestrPadded + obsPadded).fill(0x20);
  const view = new DataView(buf.buffer);
  let pos = 0;

  const pushHeader = (text) => {
    writeAsciiPadded(buf, pos, 80, text, 0x20);
    pos += 80;
  };

  pushHeader('HEADER RECORD*******LIBRARY HEADER RECORD!!!!!!!000000000000000000000000000000  ');
  pushHeader('SAS     SAS     SASLIB  9.4     X64_LIN                         10DEC26:14:00:00');
  pushHeader('10DEC26:14:00:00                                                                ');
  pushHeader('HEADER RECORD*******MEMBER  HEADER RECORD!!!!!!!000000000000000001600000000140  ');
  pushHeader('HEADER RECORD*******DSCRPTR HEADER RECORD!!!!!!!000000000000000000000000000000  ');
  pushHeader(`SAS     ${datasetName.slice(0, 8).padEnd(8, ' ')}SASDATA 9.4     X64_LIN                         10DEC26:14:00:00`);
  pushHeader('10DEC26:14:00:00                Synthetic Clinical Dataset                      ');
  pushHeader(`HEADER RECORD*******NAMESTR HEADER RECORD!!!!!!!000000${String(columns.length).padStart(4, '0').slice(-4)}00000000000000000000  `);

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const base = pos + i * 140;
    buf.fill(0, base, base + 140);
    view.setInt16(base, col.type === 'Char' ? 2 : 1, false);
    view.setInt16(base + 4, col.length, false);
    view.setInt16(base + 6, i + 1, false);
    writeAsciiPadded(buf, base + 8, 8, col.name, 0x20);
    writeAsciiPadded(buf, base + 16, 40, col.label, 0x20);
  }
  pos += namestrPadded;

  pushHeader('HEADER RECORD*******OBS     HEADER RECORD!!!!!!!000000000000000000000000000000  ');

  for (const row of rows) {
    let colOffset = 0;
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      const val = row[i];
      if (col.type === 'Char') {
        writeAsciiPadded(buf, pos + colOffset, col.length, val ? String(val) : '', 0x20);
      } else {
        buf.set(encodeIbmFloat64(typeof val === 'number' ? val : null), pos + colOffset);
      }
      colOffset += col.length;
    }
    pos += rowStride;
  }

  return buf.buffer;
}

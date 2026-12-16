import fs from 'node:fs';
import path from 'node:path';

function escapePdfText(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

export function buildSamplePdfBuffer(lines: string[]): Buffer {
  const safeLines = lines.slice(0, 26).map(escapePdfText);
  const textCommands: string[] = [
    'BT',
    '/F1 14 Tf',
    '54 750 Td',
    `(${safeLines[0] ?? 'IUO ECE Academic Document'}) Tj`,
    '/F2 10 Tf',
    '0 -22 Td',
  ];

  for (let i = 1; i < safeLines.length; i += 1) {
    textCommands.push(`(${safeLines[i]}) Tj`);
    textCommands.push('0 -16 Td');
  }
  textCommands.push('ET');

  const contentStream = textCommands.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(contentStream, 'utf8')} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export function ensureSeedPrivateFiles(
  privateRoot: string,
  entries: Array<{ storageKey: string; lines: string[] }>,
): Map<string, number> {
  fs.mkdirSync(privateRoot, { recursive: true });
  const sizeMap = new Map<string, number>();

  for (const entry of entries) {
    const resolved = path.resolve(privateRoot, entry.storageKey);
    if (!resolved.startsWith(privateRoot + path.sep)) {
      throw new Error(`Invalid seed storageKey: ${entry.storageKey}`);
    }
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    if (!fs.existsSync(resolved)) {
      const pdfBuffer = buildSamplePdfBuffer(entry.lines);
      fs.writeFileSync(resolved, pdfBuffer);
      sizeMap.set(entry.storageKey, pdfBuffer.length);
    } else {
      const stat = fs.statSync(resolved);
      sizeMap.set(entry.storageKey, stat.size);
    }
  }

  return sizeMap;
}

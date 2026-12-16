import path from 'node:path';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export type AllowedFormat = 'pdf' | 'epub' | 'pptx' | 'docx' | 'xls' | 'xlsx';

export interface ValidatedFileResult {
  valid: boolean;
  error?: string;
  format?: AllowedFormat;
  mimeType?: string;
  safeFileName?: string;
}

const FORMAT_MIME: Record<AllowedFormat, string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

function extractZipEntryNames(buffer: Buffer): string[] | null {
  if (buffer.length < 22 || !buffer.subarray(0, 4).equals(ZIP_MAGIC)) {
    return null;
  }

  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    return null;
  }

  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset + cdSize > buffer.length) {
    return null;
  }

  const names: string[] = [];
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;

  while (pos + 46 <= cdEnd) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) {
      break;
    }
    const fileNameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const nameStart = pos + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > cdEnd) {
      break;
    }
    names.push(buffer.toString('utf8', nameStart, nameEnd));
    pos = nameEnd + extraLen + commentLen;
  }

  return names;
}

function detectFormatFromContent(buffer: Buffer): AllowedFormat | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf';
  }

  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE2_MAGIC)) {
    return 'xls';
  }

  const zipEntries = extractZipEntryNames(buffer);
  if (zipEntries && zipEntries.length > 0) {
    const hasContentTypes = zipEntries.includes('[Content_Types].xml');
    if (hasContentTypes) {
      if (zipEntries.some((n) => n.startsWith('word/'))) {
        return 'docx';
      }
      if (zipEntries.some((n) => n.startsWith('ppt/'))) {
        return 'pptx';
      }
      if (zipEntries.some((n) => n.startsWith('xl/'))) {
        return 'xlsx';
      }
    }

    if (
      zipEntries.includes('mimetype') &&
      (zipEntries.includes('META-INF/container.xml') ||
        buffer.subarray(0, 256).includes(Buffer.from('application/epub+zip')))
    ) {
      return 'epub';
    }
  }

  return null;
}

export function validateUploadedFile(
  originalName: string,
  buffer: Buffer,
): ValidatedFileResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }

  if (buffer.length > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: 'File exceeds the maximum allowed size of 25 MB.',
    };
  }

  const safeFileName = path
    .basename(originalName || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(safeFileName).toLowerCase().replace(/^\./, '');

  const allowedFormats = new Set<string>(['pdf', 'epub', 'pptx', 'docx', 'xls', 'xlsx']);
  if (!allowedFormats.has(ext)) {
    return {
      valid: false,
      error:
        'Unsupported file format. Only PDF, EPUB, PPTX, DOCX, XLS, and XLSX files are accepted.',
    };
  }

  const detected = detectFormatFromContent(buffer);
  if (!detected) {
    return {
      valid: false,
      error:
        'File contents do not match a valid PDF, EPUB, PPTX, DOCX, XLS, or XLSX document.',
    };
  }

  if (detected !== ext) {
    return {
      valid: false,
      error: `File signature (${detected.toUpperCase()}) does not match its .${ext} extension.`,
    };
  }

  return {
    valid: true,
    format: detected,
    mimeType: FORMAT_MIME[detected],
    safeFileName,
  };
}

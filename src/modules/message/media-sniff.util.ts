export type MediaKind = 'image' | 'video' | 'audio' | 'document';
export interface SniffedMedia {
  mimetype: string;
  /** The natural kind of the file. Any file may still be sent as a document. */
  kind: MediaKind;
}

const BLOCKED_EXT = new Set(['exe', 'dll', 'msi', 'bat', 'cmd', 'com', 'scr', 'vbs', 'ps1', 'sh', 'jar', 'apk']);
const TEXT_TYPES: Record<string, string> = {
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  md: 'text/markdown',
  vcf: 'text/vcard',
  rtf: 'application/rtf',
};
const ZIP_TYPES: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
};
const OLE_TYPES: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

/**
 * Identify a file from its first bytes (and its extension where the bytes cannot say: zip-based Office
 * files, old Office files, plain text). Returns null for anything unrecognised or refused.
 */
export function sniffMedia(header: Buffer, filename: string): SniffedMedia | null {
  const h = header;
  const ext = extOf(filename);
  if (h.length === 0 || BLOCKED_EXT.has(ext)) return null;
  const ascii = (a: number, b: number): string => h.toString('latin1', a, b);
  if (ascii(0, 2) === 'MZ' || (h[0] === 0x7f && ascii(1, 4) === 'ELF')) return null;

  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return { mimetype: 'image/jpeg', kind: 'image' };
  if (h.length >= 8 && h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimetype: 'image/png', kind: 'image' };
  }
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return { mimetype: 'image/gif', kind: 'image' };
  if (ascii(0, 4) === 'RIFF') {
    const form = ascii(8, 12);
    if (form === 'WEBP') return { mimetype: 'image/webp', kind: 'image' };
    if (form === 'WAVE') return { mimetype: 'audio/wav', kind: 'audio' };
    if (form === 'AVI ') return { mimetype: 'video/x-msvideo', kind: 'document' };
  }
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') return { mimetype: 'audio/mp4', kind: 'audio' };
    if (brand === 'qt  ') return { mimetype: 'video/quicktime', kind: 'video' };
    if (brand.startsWith('3g')) return { mimetype: 'video/3gpp', kind: 'video' };
    if (['heic', 'heix', 'hevc', 'mif1', 'avif'].includes(brand)) return { mimetype: 'image/heic', kind: 'document' };
    return { mimetype: 'video/mp4', kind: 'video' };
  }
  if (ascii(0, 4) === 'OggS') return { mimetype: 'audio/ogg', kind: 'audio' };
  if (ascii(0, 3) === 'ID3') return { mimetype: 'audio/mpeg', kind: 'audio' };
  if (h[0] === 0xff && (h[1] & 0xe0) === 0xe0) {
    return (h[1] & 0xf6) === 0xf0 ? { mimetype: 'audio/aac', kind: 'audio' } : { mimetype: 'audio/mpeg', kind: 'audio' };
  }
  if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) {
    return ext === 'mkv' ? { mimetype: 'video/x-matroska', kind: 'document' } : { mimetype: 'video/webm', kind: 'video' };
  }
  if (ascii(0, 5) === '%PDF-') return { mimetype: 'application/pdf', kind: 'document' };
  if (h[0] === 0x50 && h[1] === 0x4b && h[2] === 0x03 && h[3] === 0x04) {
    return { mimetype: ZIP_TYPES[ext] ?? 'application/zip', kind: 'document' };
  }
  if (h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0) {
    return OLE_TYPES[ext] ? { mimetype: OLE_TYPES[ext], kind: 'document' } : null;
  }
  if (TEXT_TYPES[ext] && h.indexOf(0) === -1) return { mimetype: TEXT_TYPES[ext], kind: 'document' };
  return null;
}
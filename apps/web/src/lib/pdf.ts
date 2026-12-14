/**
 * Just enough PDF for the Emergency Kit: one A4 page of text in the fonts that every
 * reader has. Written by hand, because a PDF library would be larger than the whole app.
 */
type Font = 'Helvetica' | 'Helvetica-Bold' | 'Courier-Bold';
const FONTS: Font[] = ['Helvetica', 'Helvetica-Bold', 'Courier-Bold'];
/** `y` counts from the bottom of the page, in points. A4 is 595 by 842. */
export type Line = { text: string; x: number; y: number; size: number; font?: Font };

const literal = (text: string) =>
  `(${text.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&')})`;

export function pdf(lines: Line[]): string {
  const content = lines
    .map(
      ({ text, x, y, size, font = 'Helvetica' }) =>
        `BT /F${FONTS.indexOf(font)} ${size} Tf ${x} ${y} Td ${literal(text)} Tj ET`,
    )
    .join('\n');
  const fonts = FONTS.map((_, i) => `/F${i} ${i + 5} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << ${fonts} >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ...FONTS.map((font) => `<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`),
  ];
  let file = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = file.length; // everything is ASCII, so characters are bytes
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = file.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries.join('')}`;
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

const PER_ROW = 4;

export function emergencyKit(groups: string[], email: string, address: string): string {
  const day = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long' }).format(new Date());
  return pdf([
    { text: 'MyCredVault Emergency Kit', x: 60, y: 760, size: 24, font: 'Helvetica-Bold' },
    { text: `Made on ${day}`, x: 60, y: 736, size: 11 },
    { text: 'Address', x: 60, y: 690, size: 11, font: 'Helvetica-Bold' },
    { text: address, x: 160, y: 690, size: 11 },
    { text: 'Email', x: 60, y: 670, size: 11, font: 'Helvetica-Bold' },
    { text: email, x: 160, y: 670, size: 11 },
    { text: 'Recovery Key', x: 60, y: 620, size: 14, font: 'Helvetica-Bold' },
    ...groups.flatMap((text, i): Line[] => {
      const x = 60 + (i % PER_ROW) * 120;
      const y = 586 - Math.floor(i / PER_ROW) * 36;
      return [
        { text: `${i + 1}`, x, y, size: 9 },
        { text, x: x + 18, y, size: 20, font: 'Courier-Bold' },
      ];
    }),
    { text: 'If you forget your master password', x: 60, y: 410, size: 14, font: 'Helvetica-Bold' },
    ...[
      '1. Open the address above and choose "Forgot your master password?".',
      '2. Type the Recovery Key and choose a new master password.',
      '3. Confirm with one of your passkeys. If you have lost them all, ask for a reset there.',
      '    You can then register a new passkey after 24 hours.',
    ].map((text, i) => ({ text, x: 60, y: 384 - i * 20, size: 11 })),
    { text: 'Keep this page safe', x: 60, y: 280, size: 14, font: 'Helvetica-Bold' },
    ...[
      'Anyone who has this key and one of your passkeys can open your vault.',
      'Print it, keep it away from your devices, and then delete the file.',
      'Never photograph it and never store it online.',
    ].map((text, i) => ({ text, x: 60, y: 254 - i * 20, size: 11 })),
  ]);
}

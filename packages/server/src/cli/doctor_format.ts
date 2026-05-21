export type SectionStatus = 'ok' | 'warn' | 'fail' | 'n/a';

export type SectionLine = {
  label: string;
  value: string;
  ok?: boolean;
};

export type Section = {
  name: string;
  status: SectionStatus;
  lines: SectionLine[];
};

const RULE = '─'.repeat(62);

function renderLine(line: SectionLine): string {
  const padded = `${line.label}:`.padEnd(16);
  const glyph = line.ok === true ? ' ✓' : line.ok === false ? ' ✗' : '';

  return `  ${padded}${line.value}${glyph}`;
}

function renderSection(section: Section): string {
  const header = section.name;
  const body = section.lines.map(renderLine).join('\n');

  return body ? `${header}\n${body}` : header;
}

export function formatReport(sections: Section[]): string {
  const healthy = sections.filter((s) => s.status === 'ok').length;
  const total = sections.length;
  const blocks = sections.map(renderSection).join('\n\n');
  const footer = `${healthy} of ${total} systems healthy. See above for details.`;

  return `Cadence doctor\n${RULE}\n${blocks}\n\n${RULE}\n${footer}\n`;
}

import { describe, expect, it } from 'vitest';
import { formatReport, type Section } from '../src/cli/doctor_format.js';

describe('formatReport', () => {
  it('renders a section with label/value/ok pairs', () => {
    const sections: Section[] = [
      {
        name: 'Environment',
        status: 'ok',
        lines: [
          { label: 'Node', value: 'v20.10.0', ok: true },
          { label: 'Cadence', value: '@ofrusch/cadence@0.5.0', ok: true },
        ],
      },
    ];

    const out = formatReport(sections);

    expect(out).toContain('Cadence doctor');
    expect(out).toContain('Environment');
    expect(out).toContain('Node:');
    expect(out).toContain('v20.10.0');
    expect(out).toContain('✓');
  });

  it('renders fail glyphs and a footer summary', () => {
    const sections: Section[] = [
      {
        name: 'Integrations',
        status: 'fail',
        lines: [
          { label: 'Jira', value: '401 Unauthorized', ok: false },
        ],
      },
    ];

    const out = formatReport(sections);

    expect(out).toContain('✗');
    expect(out).toContain('0 of 1 systems healthy');
  });

  it('counts ok status as healthy', () => {
    const sections: Section[] = [
      { name: 'A', status: 'ok', lines: [] },
      { name: 'B', status: 'fail', lines: [] },
      { name: 'C', status: 'warn', lines: [] },
    ];

    const out = formatReport(sections);

    expect(out).toContain('1 of 3 systems healthy');
  });
});

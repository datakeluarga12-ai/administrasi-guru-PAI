import { escapeHtml } from './exportUtils';

function formatInline(text: string): string {
  let s = escapeHtml(text);
  // Bold (**text** or __text__)
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__(.+?)__/g, '<strong>$1</strong>');
  // Italic (*text*)
  s = s.replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, '<em>$1</em>');
  // Inline code (`text`)
  s = s.replace(/`([^`]+?)`/g, '<code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;">$1</code>');
  return s;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function markdownToOfficialHtml(markdown: string): string {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Blank line
    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      htmlParts.push('<hr style="border:0;border-top:1px solid #cbd5e1;margin:12px 0;" />');
      i++;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = formatInline(headingMatch[2]);
      const sizes: Record<number, string> = {
        1: 'font-size:13pt;font-weight:700;color:#0f294a;margin:14px 0 6px;',
        2: 'font-size:11.5pt;font-weight:700;color:#0f294a;margin:12px 0 6px;border-bottom:1px solid #e2e8f0;padding-bottom:3px;',
        3: 'font-size:10.5pt;font-weight:700;color:#1e293b;margin:10px 0 4px;',
        4: 'font-size:10pt;font-weight:700;color:#334155;margin:8px 0 4px;',
      };
      htmlParts.push(`<div style="${sizes[level] || sizes[3]}">${text}</div>`);
      i++;
      continue;
    }

    // Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2; // skip header & separator
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparator(lines[i])) {
        bodyRows.push(parseTableRow(lines[i]));
        i++;
      }

      const thHtml = headers
        .map(
          (h) =>
            `<th style="border:1px solid #334155;padding:6px 8px;background:#e2e8f0;text-align:left;font-size:9.5pt;font-weight:700;color:#0f172a;">${formatInline(h)}</th>`
        )
        .join('');

      const tbHtml = bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map(
                (_, colIdx) =>
                  `<td style="border:1px solid #475569;padding:6px 8px;vertical-align:top;font-size:9.5pt;line-height:1.45;">${formatInline(
                    row[colIdx] ?? ''
                  )}</td>`
              )
              .join('')}</tr>`
        )
        .join('');

      htmlParts.push(
        `<table style="width:100%;border-collapse:collapse;margin:10px 0 14px;"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table>`
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      htmlParts.push(
        `<ul style="margin:6px 0 10px 20px;padding:0;font-size:10.5pt;line-height:1.55;">${items
          .map((it) => `<li style="margin-bottom:3px;">${formatInline(it)}</li>`)
          .join('')}</ul>`
      );
      continue;
    }

    // Ordered list (1. 2.)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      htmlParts.push(
        `<ol style="margin:6px 0 10px 20px;padding:0;font-size:10.5pt;line-height:1.55;">${items
          .map((it) => `<li style="margin-bottom:3px;">${formatInline(it)}</li>`)
          .join('')}</ol>`
      );
      continue;
    }

    // Blockquote (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      htmlParts.push(
        `<div style="background:#f8fafc;border:1px solid #cbd5e1;padding:8px 12px;margin:8px 0;font-size:10pt;font-style:italic;">${quoteLines
          .map(formatInline)
          .join('<br/>')}</div>`
      );
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    htmlParts.push(
      `<p style="margin:4px 0 8px;font-size:10.5pt;line-height:1.55;text-align:justify;">${paraLines
        .map(formatInline)
        .join('<br/>')}</p>`
    );
  }

  return htmlParts.join('\n');
}

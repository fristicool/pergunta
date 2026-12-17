/**
 * Tiny, zero-dependency, XSS-safe offline Markdown-to-HTML renderer.
 * All raw HTML characters are escaped BEFORE any inline or block markdown
 * transformations so untrusted input (e.g. `<script>`, `<img onerror=...>`,
 * `javascript:` links) can NEVER inject executable HTML.
 */

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeHref(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (trimmed.startsWith('#')) return true;
  return /^(https?:\/\/|mailto:)/i.test(trimmed);
}

function renderInline(rawText: string): string {
  // 1. Escape all raw HTML first
  const escaped = escapeHtml(rawText);

  // 2. Extract inline code spans into placeholders so bold/italic won't mutate code
  const codeSpans: string[] = [];
  const withCodePlaceholders = escaped.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE_${idx}\u0000`;
  });

  // 3. Safe Markdown links [label](url) — supports balanced parens; only http(s), mailto, or relative paths
  const withLinks = withCodePlaceholders.replace(
    /\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g,
    (_m, label: string, url: string) => {
      const unescapedForCheck = url
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
      if (!isSafeHref(unescapedForCheck)) {
        return label;
      }
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
  );

  // 4. Bold (**text**) then italic (*text*)
  const withBold = withLinks.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  const withItalic = withBold.replace(
    /(^|[^*])\*([^*\n]+?)\*(?!\*)/g,
    '$1<em>$2</em>'
  );

  // 5. Restore inline code spans
  return withItalic.replace(/\u0000CODE_(\d+)\u0000/g, (_m, idxStr: string) => {
    const idx = Number(idxStr);
    return codeSpans[idx] ?? '';
  });
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableAlignments(separatorLine: string): Array<'left' | 'center' | 'right' | null> {
  return splitTableRow(separatorLine).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);
}

function isUnorderedListItem(line: string): boolean {
  return /^\s*[-*]\s+/.test(line);
}

function isOrderedListItem(line: string): boolean {
  return /^\s*\d+\.\s+/.test(line);
}

function isHeading(line: string): RegExpExecArray | null {
  return /^(#{1,3})\s+(.+?)\s*#*$/.exec(line.trim());
}

export function renderSafeMarkdown(source: string): string {
  if (typeof source !== 'string' || source.trim().length === 0) {
    return '';
  }

  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      htmlParts.push('<hr />');
      i += 1;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = isHeading(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      htmlParts.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM Table: header line with '|' followed by separator line
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]);
      i += 2;

      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().length > 0 && lines[i].includes('|')) {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }

      const alignAttr = (idx: number) => {
        const align = alignments[idx];
        return align ? ` style="text-align:${align}"` : '';
      };

      const thead = `<thead><tr>${headers
        .map((h, idx) => `<th${alignAttr(idx)}>${renderInline(h)}</th>`)
        .join('')}</tr></thead>`;

      const tbody =
        bodyRows.length > 0
          ? `<tbody>${bodyRows
              .map(
                (row) =>
                  `<tr>${headers
                    .map(
                      (_h, idx) =>
                        `<td${alignAttr(idx)}>${renderInline(row[idx] ?? '')}</td>`
                    )
                    .join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';

      htmlParts.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    // Unordered list
    if (isUnorderedListItem(line)) {
      const items: string[] = [];
      while (i < lines.length && isUnorderedListItem(lines[i])) {
        const content = lines[i].replace(/^\s*[-*]\s+/, '');
        items.push(`<li>${renderInline(content)}</li>`);
        i += 1;
      }
      htmlParts.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (isOrderedListItem(line)) {
      const items: string[] = [];
      while (i < lines.length && isOrderedListItem(lines[i])) {
        const content = lines[i].replace(/^\s*\d+\.\s+/, '');
        items.push(`<li>${renderInline(content)}</li>`);
        i += 1;
      }
      htmlParts.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(renderInline(lines[i].replace(/^\s*>\s?/, '')));
        i += 1;
      }
      htmlParts.push(`<blockquote><p>${quoteLines.join('<br />')}</p></blockquote>`);
      continue;
    }

    // Paragraph (collect contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !isHorizontalRule(lines[i]) &&
      !isHeading(lines[i]) &&
      !isUnorderedListItem(lines[i]) &&
      !isOrderedListItem(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !(
        lines[i].includes('|') &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      )
    ) {
      paraLines.push(renderInline(lines[i].trim()));
      i += 1;
    }

    if (paraLines.length > 0) {
      htmlParts.push(`<p>${paraLines.join('<br />')}</p>`);
    }
  }

  return htmlParts.join('\n');
}

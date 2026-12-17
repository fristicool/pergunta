import { describe, expect, it } from 'vitest';
import { escapeHtml, renderSafeMarkdown } from '@/lib/markdown';

describe('offline safe markdown renderer (src/lib/markdown.ts)', () => {
  it('renders headings, bold, italic, inline code, lists, and horizontal rules', () => {
    const md = [
      '# Title H1',
      '## Subtitle H2',
      '### Section H3',
      '',
      'Hello **bold** and *italic* with `**not_bold**` code.',
      '',
      '---',
      '',
      '- First item',
      '- Second **strong** item',
    ].join('\n');

    const html = renderSafeMarkdown(md);
    expect(html).toContain('<h1>Title H1</h1>');
    expect(html).toContain('<h2>Subtitle H2</h2>');
    expect(html).toContain('<h3>Section H3</h3>');
    expect(html).toContain(
      '<p>Hello <strong>bold</strong> and <em>italic</em> with <code>**not_bold**</code> code.</p>'
    );
    expect(html).toContain('<hr />');
    expect(html).toContain(
      '<ul><li>First item</li><li>Second <strong>strong</strong> item</li></ul>'
    );
  });

  it('renders GFM tables with alignments and inline formatting', () => {
    const md = [
      '| Item | Qty | Price |',
      '| :--- | :---: | ---: |',
      '| **Workshop Pass** | 2 | `€398.00` |',
      '| *Lunch* | 2 | Included |',
    ].join('\n');

    const html = renderSafeMarkdown(md);
    expect(html).toContain('<table>');
    expect(html).toContain(
      '<thead><tr><th style="text-align:left">Item</th><th style="text-align:center">Qty</th><th style="text-align:right">Price</th></tr></thead>'
    );
    expect(html).toContain(
      '<tbody><tr><td style="text-align:left"><strong>Workshop Pass</strong></td><td style="text-align:center">2</td><td style="text-align:right"><code>€398.00</code></td></tr>'
    );
    expect(html).toContain(
      '<tr><td style="text-align:left"><em>Lunch</em></td><td style="text-align:center">2</td><td style="text-align:right">Included</td></tr></tbody>'
    );
  });

  it('escapes raw HTML and blocks XSS payloads including script tags, event handlers, and javascript: links', () => {
    const xss = [
      '# <script>alert("xss")</script>',
      '',
      '<img src=x onerror="alert(1)" />',
      '',
      '[Click me](javascript:alert(1)) and [Safe](https://example.com)',
      '',
      '| Col |',
      '| --- |',
      '| <svg onload=alert(1)> |',
    ].join('\n');

    const html = renderSafeMarkdown(xss);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot; /&gt;');
    expect(html).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">Safe</a>'
    );
    expect(html).toContain('Click me and ');
    expect(escapeHtml(`<&"'>`)).toBe('&lt;&amp;&quot;&#39;&gt;');
  });

  it('returns empty string for blank or whitespace input', () => {
    expect(renderSafeMarkdown('')).toBe('');
    expect(renderSafeMarkdown('   \n\t  ')).toBe('');
  });
});

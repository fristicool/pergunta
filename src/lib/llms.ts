import { COMPARISON_ROWS, COMPETITOR_PAGES } from './comparisons';
import { DOCS_PAGES, FAQ_ITEMS, type DocBlockContent } from './docs-content';
import { RECIPE_ARTICLES } from './recipes-content';
import {
  SHOWCASE_DEMO_PATH,
  SITE_DEFINITION,
  SITE_FEATURE_LIST,
  SITE_NAME,
  absoluteUrl,
} from './site';
import { FORM_TEMPLATES } from './templates';

function renderBlockAsMarkdown(block: DocBlockContent): string {
  switch (block.kind) {
    case 'p':
      return block.text;
    case 'h3':
      return `### ${block.text}`;
    case 'ul':
      return block.items.map((item) => `- ${item}`).join('\n');
    case 'ol':
      return block.items.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
    case 'note':
      return `> **${block.title}:** ${block.text}`;
    case 'code':
      return `\`\`\`${block.language}\n${block.code}\n\`\`\``;
    case 'table': {
      const head = `| ${block.headers.join(' | ')} |`;
      const sep = `| ${block.headers.map(() => '---').join(' | ')} |`;
      const rows = block.rows.map((row) => `| ${row.join(' | ')} |`);
      return [head, sep, ...rows].join('\n');
    }
    default:
      return '';
  }
}

export function buildLlmsTxt(): string {
  const templates = FORM_TEMPLATES.filter((t) => t.id !== 'blank');

  const lines: string[] = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_DEFINITION}`,
    '',
    '## Core Capabilities',
    ...SITE_FEATURE_LIST.map((item) => `- ${item}`),
    '',
    '## Documentation',
    ...DOCS_PAGES.map(
      (doc) => `- [${doc.title}](${absoluteUrl(doc.path)}): ${doc.description}`
    ),
    '',
    '## Developer Recipes',
    ...RECIPE_ARTICLES.map(
      (recipe) =>
        `- [${recipe.title}](${absoluteUrl(recipe.path)}): ${recipe.description}`
    ),
    '',
    '## Templates',
    ...templates.map(
      (template) =>
        `- [${template.name}](${absoluteUrl(`/templates/${template.id}`)}): ${template.description}`
    ),
    '',
    '## Comparisons',
    ...COMPETITOR_PAGES.map(
      (page) =>
        `- [${page.title}](${absoluteUrl(page.path)}): ${page.description}`
    ),
    '',
    '## Pricing & Trust',
    `- [Pricing](${absoluteUrl('/pricing')}): Pergunta Cloud plans (Free, Pro €29/mo, Team €79/mo hosted in the EU) plus 100% full-featured MIT self-hosting.`,
    `- [Privacy Policy](${absoluteUrl('/privacy')}): GDPR-aligned data processing and self-hosting privacy details.`,
    `- [Data Processing Agreement](${absoluteUrl('/dpa')}): GDPR Article 28 DPA for Managed EU Cloud workspaces and Team plans.`,
    `- [Terms of Service](${absoluteUrl('/terms')}): Service terms for Pergunta Cloud and commercial plans.`,
    `- [Imprint](${absoluteUrl('/imprint')}): Company and legal contact information.`,
    '',
    '## Live Demo & Full Spec',
    `- [Event Ticket & VAT Checkout Live Demo](${absoluteUrl(SHOWCASE_DEMO_PATH)}): Public runnable demo showcasing repeater rows, live 21% VAT computation, conditional EU VAT validation, and deterministic booking references.`,
    `- [Full Documentation Bundle (llms-full.txt)](${absoluteUrl('/llms-full.txt')}): Consolidated plain-markdown specification of all Pergunta blocks, scripting APIs, recipes, templates, comparisons, and FAQs.`,
    '',
  ];

  return lines.join('\n');
}

export function buildLlmsFullTxt(): string {
  const templates = FORM_TEMPLATES.filter((t) => t.id !== 'blank');

  const parts: string[] = [
    `# ${SITE_NAME} — Complete Technical Reference`,
    '',
    `> ${SITE_DEFINITION}`,
    '',
    `Canonical URL: ${absoluteUrl('/')}`,
    `Live Demo: ${absoluteUrl(SHOWCASE_DEMO_PATH)}`,
    '',
    '## Key Features',
    ...SITE_FEATURE_LIST.map((item) => `- ${item}`),
    '',
    '---',
    '',
  ];

  for (const doc of DOCS_PAGES) {
    parts.push(`# ${doc.title}`);
    parts.push(`URL: ${absoluteUrl(doc.path)}`);
    parts.push('');
    parts.push(doc.description);
    parts.push('');
    for (const section of doc.sections) {
      parts.push(`## ${section.heading}`);
      parts.push('');
      for (const block of section.blocks) {
        parts.push(renderBlockAsMarkdown(block));
        parts.push('');
      }
    }
    parts.push('---', '');
  }

  parts.push('# Developer Recipes', '');
  for (const recipe of RECIPE_ARTICLES) {
    parts.push(`## ${recipe.title}`);
    parts.push(`URL: ${absoluteUrl(recipe.path)}`);
    parts.push(`Use Case: ${recipe.useCase}`);
    parts.push('');
    parts.push(recipe.description);
    parts.push('');
    for (const section of recipe.sections) {
      parts.push(`### ${section.heading}`);
      parts.push('');
      for (const block of section.blocks) {
        parts.push(renderBlockAsMarkdown(block));
        parts.push('');
      }
    }
  }

  parts.push('---', '', '# Built-in Templates', '');
  for (const template of templates) {
    parts.push(`## ${template.name}`);
    parts.push(`URL: ${absoluteUrl(`/templates/${template.id}`)}`);
    parts.push(`Category: ${template.category}`);
    parts.push('');
    parts.push(template.description);
    parts.push('');
    if (template.form.clientScript?.trim()) {
      parts.push('```javascript', template.form.clientScript.trim(), '```', '');
    }
    if (template.form.serverScript?.trim()) {
      parts.push('```javascript', template.form.serverScript.trim(), '```', '');
    }
  }

  parts.push('---', '', '# Pergunta vs Tally vs Typeform', '');
  parts.push('| Capability | Pergunta | Tally | Typeform |');
  parts.push('| --- | --- | --- | --- |');
  for (const row of COMPARISON_ROWS) {
    parts.push(`| ${row.capability} | ${row.pergunta} | ${row.tally} | ${row.typeform} |`);
  }
  parts.push('');

  parts.push('---', '', '# Frequently Asked Questions', '');
  for (const faq of FAQ_ITEMS) {
    parts.push(`## ${faq.question}`);
    parts.push('');
    parts.push(faq.answer);
    parts.push('');
  }

  return parts.join('\n');
}

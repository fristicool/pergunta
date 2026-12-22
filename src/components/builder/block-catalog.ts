import type { Block, BlockType, SelectOption } from '@/lib/types';

export type BlockCategory =
  | 'Inputs'
  | 'Choice & Scale'
  | 'Layout'
  | 'Media & Rich'
  | 'Logic & Script';

export const BLOCK_CATEGORY_ORDER: BlockCategory[] = [
  'Inputs',
  'Choice & Scale',
  'Layout',
  'Media & Rich',
  'Logic & Script',
];

export interface BlockCatalogItem {
  type: BlockType;
  label: string;
  shortLabel: string;
  description: string;
  category: BlockCategory;
  keywords: string[];
  canBeRepeaterChild: boolean;
  canBeSectionChild: boolean;
  supportsRequired: boolean;
  supportsPlaceholder: boolean;
  supportsDefaultValue: boolean;
  defaultLabel: string;
  defaultPlaceholder?: string;
  keyPrefix: string;
}

export const FULL_WIDTH_ONLY_TYPES = new Set<BlockType>([
  'page_break',
  'section',
  'repeater',
  'divider',
]);

export function canShareRow(type: BlockType): boolean {
  return !FULL_WIDTH_ONLY_TYPES.has(type);
}

// Ordered strictly by BLOCK_CATEGORY_ORDER:
// 'Inputs' -> 'Choice & Scale' -> 'Layout' -> 'Media & Rich' -> 'Logic & Script'
// so filtered indices match rendered menu order 1:1.
export const BLOCK_CATALOG: BlockCatalogItem[] = [
  // Inputs
  {
    type: 'text',
    label: 'Short text',
    shortLabel: 'Text',
    description: 'Single-line answer field',
    category: 'Inputs',
    keywords: ['input', 'string', 'name', 'short', 'field', 'answer'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Short answer',
    defaultPlaceholder: 'Type your answer...',
    keyPrefix: 'field',
  },
  {
    type: 'textarea',
    label: 'Long text',
    shortLabel: 'Long text',
    description: 'Multi-line paragraph response',
    category: 'Inputs',
    keywords: ['long', 'multiline', 'notes', 'comment', 'bio', 'message', 'paragraph'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Long answer',
    defaultPlaceholder: 'Type your detailed answer...',
    keyPrefix: 'notes',
  },
  {
    type: 'number',
    label: 'Number',
    shortLabel: 'Number',
    description: 'Quantities, prices, or counts',
    category: 'Inputs',
    keywords: ['integer', 'float', 'amount', 'quantity', 'numeric', 'count'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Number',
    defaultPlaceholder: '0',
    keyPrefix: 'number',
  },
  {
    type: 'email',
    label: 'Email',
    shortLabel: 'Email',
    description: 'Email address with validation',
    category: 'Inputs',
    keywords: ['mail', 'contact', 'address'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Email address',
    defaultPlaceholder: 'name@example.com',
    keyPrefix: 'email',
  },
  {
    type: 'date',
    label: 'Date',
    shortLabel: 'Date',
    description: 'Calendar date picker',
    category: 'Inputs',
    keywords: ['calendar', 'day', 'schedule', 'birthday', 'time'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Date',
    defaultPlaceholder: 'YYYY-MM-DD',
    keyPrefix: 'date',
  },
  {
    type: 'file',
    label: 'File upload',
    shortLabel: 'File',
    description: 'Upload documents, PDFs, or images',
    category: 'Inputs',
    keywords: ['upload', 'attachment', 'document', 'pdf', 'photo', 'dropzone'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Upload a file',
    keyPrefix: 'file',
  },
  {
    type: 'signature',
    label: 'Signature',
    shortLabel: 'Signature',
    description: 'Hand-drawn signature capture pad',
    category: 'Inputs',
    keywords: ['sign', 'autograph', 'agreement', 'contract', 'consent'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Signature',
    keyPrefix: 'signature',
  },

  // Choice & Scale
  {
    type: 'radio',
    label: 'Option cards',
    shortLabel: 'Option cards',
    description: 'Single choice with clean A/B/C cards',
    category: 'Choice & Scale',
    keywords: ['radio', 'choice', 'single', 'cards', 'multiple choice', 'options'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Choose one option',
    keyPrefix: 'choice',
  },
  {
    type: 'multiselect',
    label: 'Multi-choice cards',
    shortLabel: 'Multi-choice',
    description: 'Select multiple options as cards',
    category: 'Choice & Scale',
    keywords: ['multi', 'checkboxes', 'tags', 'choices', 'cards', 'several'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Select all that apply',
    keyPrefix: 'choices',
  },
  {
    type: 'select',
    label: 'Dropdown',
    shortLabel: 'Dropdown',
    description: 'Single choice from a list of options',
    category: 'Choice & Scale',
    keywords: ['select', 'choice', 'menu', 'options', 'picklist'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Select an option',
    keyPrefix: 'select',
  },
  {
    type: 'combobox',
    label: 'Async combobox',
    shortLabel: 'Combobox',
    description: 'Searchable picker backed by server action',
    category: 'Choice & Scale',
    keywords: ['autocomplete', 'search', 'async', 'lookup', 'action', 'typeahead'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    supportsDefaultValue: true,
    defaultLabel: 'Search & select',
    defaultPlaceholder: 'Start typing to search...',
    keyPrefix: 'lookup',
  },
  {
    type: 'checkbox',
    label: 'Checkbox',
    shortLabel: 'Checkbox',
    description: 'Toggle for opt-ins or conditional logic',
    category: 'Choice & Scale',
    keywords: ['boolean', 'toggle', 'check', 'agree', 'switch'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'I agree to the terms',
    keyPrefix: 'checkbox',
  },
  {
    type: 'rating',
    label: 'Rating',
    shortLabel: 'Rating',
    description: '1 to 5 star rating scale',
    category: 'Choice & Scale',
    keywords: ['stars', 'score', 'review', 'feedback', 'rank'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'How would you rate your experience?',
    keyPrefix: 'rating',
  },
  {
    type: 'scale',
    label: 'Linear scale',
    shortLabel: 'Scale',
    description: '0 to 10 NPS or opinion scale',
    category: 'Choice & Scale',
    keywords: ['nps', 'opinion', 'likert', 'score', 'linear', '0-10', 'net promoter'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'How likely are you to recommend us?',
    keyPrefix: 'nps',
  },
  {
    type: 'slider',
    label: 'Range slider',
    shortLabel: 'Slider',
    description: 'Draggable numeric range selector',
    category: 'Choice & Scale',
    keywords: ['range', 'budget', 'percent', 'slider', 'scrub', 'number'],
    canBeRepeaterChild: true,
    canBeSectionChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Select a value',
    keyPrefix: 'slider',
  },

  // Layout
  {
    type: 'heading',
    label: 'Heading',
    shortLabel: 'Heading',
    description: 'Section title inside your form',
    category: 'Layout',
    keywords: ['title', 'h1', 'h2', 'header', 'section'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Section heading',
    keyPrefix: 'heading',
  },
  {
    type: 'paragraph',
    label: 'Paragraph',
    shortLabel: 'Paragraph',
    description: 'Body copy with {{ expressions }}',
    category: 'Layout',
    keywords: ['text', 'note', 'description', 'copy', 'interpolation'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: '',
    keyPrefix: 'paragraph',
  },
  {
    type: 'callout',
    label: 'Callout',
    shortLabel: 'Callout',
    description: 'Highlighted note banner with {{ expressions }}',
    category: 'Layout',
    keywords: ['banner', 'alert', 'tip', 'info', 'warning', 'notice', 'box'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Tip: You can interpolate {{ values.field }} live here.',
    keyPrefix: 'callout',
  },
  {
    type: 'divider',
    label: 'Divider',
    shortLabel: 'Divider',
    description: 'Subtle horizontal section line',
    category: 'Layout',
    keywords: ['line', 'hr', 'separator', 'rule', 'break'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: '',
    keyPrefix: 'divider',
  },
  {
    type: 'page_break',
    label: 'Step break',
    shortLabel: 'Step break',
    description: 'Split form into multi-step pages',
    category: 'Layout',
    keywords: ['page', 'step', 'wizard', 'next', 'multistep', 'pagination'],
    canBeRepeaterChild: false,
    canBeSectionChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Next step',
    keyPrefix: 'step',
  },
  {
    type: 'section',
    label: 'Grouped section',
    shortLabel: 'Section',
    description: 'Group fields with shared visibility or collapse',
    category: 'Layout',
    keywords: ['group', 'container', 'collapsible', 'accordion', 'fieldset', 'conditional'],
    canBeRepeaterChild: false,
    canBeSectionChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Section',
    keyPrefix: 'section',
  },

  // Media & Rich
  {
    type: 'markdown',
    label: 'Markdown',
    shortLabel: 'Markdown',
    description: 'Rich tables, lists & formatted copy',
    category: 'Media & Rich',
    keywords: ['md', 'table', 'rich', 'summary', 'prose', 'formatting'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: '### Summary\n\n| Item | Detail |\n| --- | --- |\n| Status | Ready |',
    keyPrefix: 'markdown',
  },
  {
    type: 'image',
    label: 'Image',
    shortLabel: 'Image',
    description: 'Display an image or diagram from URL',
    category: 'Media & Rich',
    keywords: ['photo', 'picture', 'illustration', 'media', 'banner', 'img'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Image',
    keyPrefix: 'image',
  },
  {
    type: 'embed',
    label: 'Embed',
    shortLabel: 'Embed',
    description: 'Embed video, map, calendar, or webpage',
    category: 'Media & Rich',
    keywords: ['iframe', 'video', 'youtube', 'loom', 'figma', 'map', 'url'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Embedded content',
    keyPrefix: 'embed',
  },

  // Logic & Script
  {
    type: 'repeater',
    label: 'Repeater',
    shortLabel: 'Repeater',
    description: 'Repeatable group of nested fields',
    category: 'Logic & Script',
    keywords: ['array', 'list', 'group', 'rows', 'items', 'nested', 'repeat'],
    canBeRepeaterChild: false,
    canBeSectionChild: false,
    supportsRequired: true,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Items',
    keyPrefix: 'items',
  },
  {
    type: 'computed',
    label: 'Computed',
    shortLabel: 'Computed',
    description: 'Live read-only value from JS expression',
    category: 'Logic & Script',
    keywords: ['formula', 'calc', 'expression', 'fx', 'derived', 'total', 'math'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: true,
    supportsDefaultValue: false,
    defaultLabel: 'Total',
    defaultPlaceholder: '',
    keyPrefix: 'computed',
  },
  {
    type: 'payment',
    label: 'Payment',
    shortLabel: 'Payment',
    description: 'Collect Mollie (iDEAL/SEPA/Card) or Stripe checkout payments',
    category: 'Logic & Script',
    keywords: ['pay', 'checkout', 'mollie', 'stripe', 'ideal', 'bancontact', 'sepa', 'billing', 'card'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: false,
    defaultLabel: 'Order payment',
    keyPrefix: 'payment',
  },
  {
    type: 'hidden',
    label: 'Hidden field',
    shortLabel: 'Hidden',
    description: 'Invisible value bound to URL params or scripts',
    category: 'Logic & Script',
    keywords: ['utm', 'param', 'query', 'prefill', 'secret', 'meta', 'invisible'],
    canBeRepeaterChild: false,
    canBeSectionChild: true,
    supportsRequired: false,
    supportsPlaceholder: false,
    supportsDefaultValue: true,
    defaultLabel: 'Hidden field',
    keyPrefix: 'utm_source',
  },
];

export const REPEATER_CHILD_TYPES: BlockType[] = BLOCK_CATALOG.filter(
  (item) => item.canBeRepeaterChild
).map((item) => item.type);

export const SECTION_CHILD_TYPES: BlockType[] = BLOCK_CATALOG.filter(
  (item) => item.canBeSectionChild
).map((item) => item.type);

export function getCatalogItem(type: BlockType): BlockCatalogItem {
  return (
    BLOCK_CATALOG.find((item) => item.type === type) ?? BLOCK_CATALOG[0]
  );
}

export function filterBlockCatalog(
  query: string,
  allowedTypes?: BlockType[]
): BlockCatalogItem[] {
  const base = allowedTypes
    ? BLOCK_CATALOG.filter((item) => allowedTypes.includes(item.type))
    : BLOCK_CATALOG;

  const q = query.trim().toLowerCase();
  if (!q) return base;

  return base.filter((item) => {
    if (item.type.toLowerCase().includes(q)) return true;
    if (item.label.toLowerCase().includes(q)) return true;
    if (item.description.toLowerCase().includes(q)) return true;
    if (item.category.toLowerCase().includes(q)) return true;
    return item.keywords.some((kw) => kw.includes(q));
  });
}

let idCounter = 0;

export function generateBlockId(prefix = 'blk'): string {
  idCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${idCounter}`;
}

export function collectFlatFormKeys(
  blocks: Block[],
  excludeBlockId?: string
): Set<string> {
  const taken = new Set<string>();
  for (const b of blocks) {
    if (b.id !== excludeBlockId && b.key) {
      taken.add(b.key);
    }
    if (b.type === 'section' && Array.isArray(b.children)) {
      for (const child of b.children) {
        if (child.id !== excludeBlockId && child.key) {
          taken.add(child.key);
        }
      }
    }
  }
  return taken;
}

export function generateUniqueKey(
  prefix: string,
  existingBlocks: Block[],
  excludeBlockId?: string
): string {
  const taken = collectFlatFormKeys(existingBlocks, excludeBlockId);
  if (!taken.has(prefix) && prefix === 'utm_source') {
    return prefix;
  }
  let index = 1;
  while (taken.has(`${prefix}_${index}`)) {
    index += 1;
  }
  return `${prefix}_${index}`;
}

export function createNewBlock(
  type: BlockType,
  existingBlocks: Block[],
  options?: { emptyLabel?: boolean }
): Block {
  const meta = getCatalogItem(type);
  const key = generateUniqueKey(meta.keyPrefix, existingBlocks);
  const id = generateBlockId('blk');

  const block: Block = {
    id,
    key,
    type,
    label: options?.emptyLabel ? '' : meta.defaultLabel,
  };

  if (meta.defaultPlaceholder !== undefined && meta.supportsPlaceholder) {
    block.placeholder = meta.defaultPlaceholder;
  }

  if (type === 'select') {
    block.options = ['Option 1', 'Option 2'];
  }

  if (type === 'radio' || type === 'multiselect') {
    block.options = ['Option 1', 'Option 2', 'Option 3'];
  }

  if (type === 'combobox') {
    block.debounceMs = 300;
  }

  if (type === 'scale') {
    block.min = 0;
    block.max = 10;
    block.minLabel = 'Not likely';
    block.maxLabel = 'Very likely';
  }

  if (type === 'slider') {
    block.min = 0;
    block.max = 100;
    block.step = 5;
  }

  if (type === 'file') {
    block.maxFileSizeMb = 5;
  }

  if (type === 'callout') {
    block.calloutTone = 'info';
    block.calloutIcon = '💡';
  }

  if (type === 'embed') {
    block.embedHeight = 360;
  }

  if (type === 'section') {
    const childKey = generateUniqueKey('field', [...existingBlocks, block]);
    block.children = [
      {
        id: generateBlockId('child'),
        key: childKey,
        type: 'text',
        label: 'Short answer',
        placeholder: 'Type your answer...',
      },
    ];
  }

  if (type === 'computed') {
    block.expression = '0';
    block.placeholder = `{{ values.${key} ?? '' }}`;
  }

  if (type === 'payment') {
    block.paymentProvider = 'mollie';
    block.currency = 'EUR';
    block.amountExpression = '25';
    block.paymentDescription = 'Order payment';
  }

  if (type === 'hidden') {
    block.defaultValue = '';
  }

  if (type === 'repeater') {
    block.children = [
      {
        id: generateBlockId('child'),
        key: 'name',
        type: 'text',
        label: 'Name',
        placeholder: 'Enter name...',
        required: true,
      },
    ];
  }

  return block;
}

export function duplicateBlock(block: Block, existingBlocks: Block[]): Block {
  const baseKey = block.key
    ? `${block.key}_copy`
    : getCatalogItem(block.type).keyPrefix;
  const taken = collectFlatFormKeys(existingBlocks);

  const allocKey = (seed: string): string => {
    let nextKey = seed;
    if (taken.has(nextKey)) {
      let suffix = 2;
      while (taken.has(`${seed}_${suffix}`)) {
        suffix += 1;
      }
      nextKey = `${seed}_${suffix}`;
    }
    taken.add(nextKey);
    return nextKey;
  };

  const nextKey = allocKey(baseKey);

  const cloneOption = (opt: SelectOption): SelectOption =>
    typeof opt === 'string' ? opt : { label: opt.label, value: opt.value };

  const { rowId: _discardedRowId, ...rest } = block;

  return {
    ...rest,
    id: generateBlockId('blk'),
    key: nextKey,
    options: block.options ? block.options.map(cloneOption) : undefined,
    children: block.children
      ? block.children.map((child) => ({
          ...child,
          id: generateBlockId('child'),
          key:
            block.type === 'section'
              ? allocKey(child.key ? `${child.key}_copy` : 'field')
              : child.key,
          options: child.options ? child.options.map(cloneOption) : undefined,
        }))
      : undefined,
  };
}

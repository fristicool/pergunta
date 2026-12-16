import type { Block, BlockType, SelectOption } from '@/lib/types';

export interface BlockCatalogItem {
  type: BlockType;
  label: string;
  shortLabel: string;
  description: string;
  category: 'Layout' | 'Input' | 'Logic';
  keywords: string[];
  canBeRepeaterChild: boolean;
  supportsRequired: boolean;
  supportsPlaceholder: boolean;
  defaultLabel: string;
  defaultPlaceholder?: string;
  keyPrefix: string;
}

export const BLOCK_CATALOG: BlockCatalogItem[] = [
  {
    type: 'heading',
    label: 'Heading',
    shortLabel: 'Heading',
    description: 'Large section title or document header',
    category: 'Layout',
    keywords: ['title', 'h1', 'h2', 'header', 'section'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    defaultLabel: 'Section Heading',
    keyPrefix: 'heading',
  },
  {
    type: 'paragraph',
    label: 'Paragraph',
    shortLabel: 'Paragraph',
    description: 'Descriptive text with inline {{ expressions }}',
    category: 'Layout',
    keywords: ['text', 'note', 'description', 'copy', 'markdown', 'interpolation'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: false,
    defaultLabel: '',
    keyPrefix: 'paragraph',
  },
  {
    type: 'text',
    label: 'Short Text',
    shortLabel: 'Text',
    description: 'Single-line text input field',
    category: 'Input',
    keywords: ['input', 'string', 'name', 'short', 'field'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    defaultLabel: 'Text Field',
    defaultPlaceholder: 'Type your answer...',
    keyPrefix: 'field',
  },
  {
    type: 'number',
    label: 'Number',
    shortLabel: 'Number',
    description: 'Numeric input for quantities, prices, or counts',
    category: 'Input',
    keywords: ['integer', 'float', 'amount', 'quantity', 'numeric', 'count'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    defaultLabel: 'Number',
    defaultPlaceholder: '0',
    keyPrefix: 'number',
  },
  {
    type: 'email',
    label: 'Email',
    shortLabel: 'Email',
    description: 'Email address input with validation',
    category: 'Input',
    keywords: ['mail', 'contact', 'address'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: true,
    defaultLabel: 'Email Address',
    defaultPlaceholder: 'name@example.com',
    keyPrefix: 'email',
  },
  {
    type: 'select',
    label: 'Dropdown',
    shortLabel: 'Select',
    description: 'Single choice from a customizable list of options',
    category: 'Input',
    keywords: ['dropdown', 'choice', 'menu', 'options', 'picklist'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    defaultLabel: 'Select Option',
    keyPrefix: 'select',
  },
  {
    type: 'checkbox',
    label: 'Checkbox',
    shortLabel: 'Checkbox',
    description: 'Boolean toggle for agreements or conditional branches',
    category: 'Input',
    keywords: ['boolean', 'toggle', 'check', 'agree', 'switch'],
    canBeRepeaterChild: true,
    supportsRequired: true,
    supportsPlaceholder: false,
    defaultLabel: 'I agree to the terms',
    keyPrefix: 'checkbox',
  },
  {
    type: 'repeater',
    label: 'Repeater',
    shortLabel: 'Repeater',
    description: 'Repeatable list of nested fields (e.g. attendees, line items)',
    category: 'Logic',
    keywords: ['array', 'list', 'group', 'rows', 'items', 'nested', 'repeat'],
    canBeRepeaterChild: false,
    supportsRequired: true,
    supportsPlaceholder: false,
    defaultLabel: 'Items',
    keyPrefix: 'repeater',
  },
  {
    type: 'computed',
    label: 'Computed',
    shortLabel: 'Computed',
    description: 'Read-only value calculated live from a JS expression',
    category: 'Logic',
    keywords: ['formula', 'calc', 'expression', 'fx', 'derived', 'total', 'math'],
    canBeRepeaterChild: false,
    supportsRequired: false,
    supportsPlaceholder: true,
    defaultLabel: 'Computed Total',
    defaultPlaceholder: '',
    keyPrefix: 'computed',
  },
];

export const REPEATER_CHILD_TYPES: BlockType[] = [
  'text',
  'number',
  'email',
  'select',
  'checkbox',
];

export function getCatalogItem(type: BlockType): BlockCatalogItem {
  return (
    BLOCK_CATALOG.find((item) => item.type === type) ?? BLOCK_CATALOG[2]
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

export function generateUniqueKey(
  prefix: string,
  existingBlocks: Block[],
  excludeBlockId?: string
): string {
  const taken = new Set(
    existingBlocks
      .filter((b) => b.id !== excludeBlockId)
      .map((b) => b.key)
  );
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

  if (type === 'computed') {
    block.expression = '0';
    block.placeholder = `{{ values.${key} ?? '' }}`;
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
  const baseKey = block.key ? `${block.key}_copy` : getCatalogItem(block.type).keyPrefix;
  const taken = new Set(existingBlocks.map((b) => b.key));

  let nextKey = baseKey;
  if (taken.has(nextKey)) {
    let suffix = 2;
    while (taken.has(`${baseKey}_${suffix}`)) {
      suffix += 1;
    }
    nextKey = `${baseKey}_${suffix}`;
  }

  const cloneOption = (opt: SelectOption): SelectOption =>
    typeof opt === 'string' ? opt : { label: opt.label, value: opt.value };

  return {
    ...block,
    id: generateBlockId('blk'),
    key: nextKey,
    options: block.options ? block.options.map(cloneOption) : undefined,
    children: block.children
      ? block.children.map((child) => ({
          ...child,
          id: generateBlockId('child'),
          options: child.options ? child.options.map(cloneOption) : undefined,
        }))
      : undefined,
  };
}

import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
} from 'drizzle-orm/pg-core';

export const forms = pgTable(
  'forms',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id'),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    blocksJson: text('blocks_json').notNull(),
    clientScript: text('client_script').notNull().default(''),
    serverScript: text('server_script').notNull().default(''),
    themeJson: text('theme_json').notNull().default('{}'),
    fixturesJson: text('fixtures_json').notNull().default('[]'),
    scriptConfigJson: text('script_config_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_forms_owner_id').on(table.ownerId)]
);

export const submissions = pgTable(
  'submissions',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    valuesJson: text('values_json').notNull(),
    serverOutputJson: text('server_output_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_submissions_form_id').on(table.formId)]
);

export const scriptRevisions = pgTable(
  'script_revisions',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    clientScript: text('client_script').notNull().default(''),
    serverScript: text('server_script').notNull().default(''),
    note: text('note').notNull().default(''),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_script_revisions_form_id').on(table.formId)]
);

export const formKv = pgTable(
  'form_kv',
  {
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    valueJson: text('value_json').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.formId, table.key] })]
);

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    submissionId: text('submission_id'),
    url: text('url').notNull(),
    payloadJson: text('payload_json').notNull(),
    signature: text('signature').notNull(),
    statusCode: integer('status_code'),
    ok: boolean('ok').notNull().default(false),
    attempts: integer('attempts').notNull().default(1),
    durationMs: doublePrecision('duration_ms').notNull().default(0),
    responsePreview: text('response_preview'),
    error: text('error'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_webhook_deliveries_form_id').on(table.formId)]
);

export type FormRow = typeof forms.$inferSelect;
export type NewFormRow = typeof forms.$inferInsert;
export type SubmissionRow = typeof submissions.$inferSelect;
export type NewSubmissionRow = typeof submissions.$inferInsert;
export type ScriptRevisionRow = typeof scriptRevisions.$inferSelect;
export type NewScriptRevisionRow = typeof scriptRevisions.$inferInsert;
export type FormKvRow = typeof formKv.$inferSelect;
export type NewFormKvRow = typeof formKv.$inferInsert;
export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;
export type NewWebhookDeliveryRow = typeof webhookDeliveries.$inferInsert;

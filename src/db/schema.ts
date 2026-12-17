import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const forms = sqliteTable('forms', {
  id: text('id').primaryKey(),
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
});

export const submissions = sqliteTable('submissions', {
  id: text('id').primaryKey(),
  formId: text('form_id')
    .notNull()
    .references(() => forms.id, { onDelete: 'cascade' }),
  valuesJson: text('values_json').notNull(),
  serverOutputJson: text('server_output_json'),
  createdAt: text('created_at').notNull(),
});

export const scriptRevisions = sqliteTable('script_revisions', {
  id: text('id').primaryKey(),
  formId: text('form_id')
    .notNull()
    .references(() => forms.id, { onDelete: 'cascade' }),
  clientScript: text('client_script').notNull().default(''),
  serverScript: text('server_script').notNull().default(''),
  note: text('note').notNull().default(''),
  createdAt: text('created_at').notNull(),
});

export type FormRow = typeof forms.$inferSelect;
export type NewFormRow = typeof forms.$inferInsert;
export type SubmissionRow = typeof submissions.$inferSelect;
export type NewSubmissionRow = typeof submissions.$inferInsert;
export type ScriptRevisionRow = typeof scriptRevisions.$inferSelect;
export type NewScriptRevisionRow = typeof scriptRevisions.$inferInsert;

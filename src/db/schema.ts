import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const forms = pgTable(
  'forms',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id'),
    workspaceId: text('workspace_id'),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    blocksJson: text('blocks_json').notNull(),
    clientScript: text('client_script').notNull().default(''),
    serverScript: text('server_script').notNull().default(''),
    themeJson: text('theme_json').notNull().default('{}'),
    fixturesJson: text('fixtures_json').notNull().default('[]'),
    scriptConfigJson: text('script_config_json').notNull().default('{}'),
    emailConfigJson: text('email_config_json').notNull().default('{}'),
    publishedSnapshotJson: text('published_snapshot_json'),
    publishedAt: text('published_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_forms_owner_id').on(table.ownerId),
    index('idx_forms_workspace_id').on(table.workspaceId),
  ]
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
    paymentStatus: text('payment_status'),
    paymentProvider: text('payment_provider'),
    paymentExternalId: text('payment_external_id'),
    paymentAmountCents: integer('payment_amount_cents'),
    paymentCurrency: text('payment_currency'),
    paymentCheckoutUrl: text('payment_checkout_url'),
    paymentReservationJson: text('payment_reservation_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_submissions_form_id').on(table.formId),
    index('idx_submissions_payment_external_id').on(table.paymentExternalId),
  ]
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

export const emailDeliveries = pgTable(
  'email_deliveries',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    submissionId: text('submission_id'),
    kind: text('kind').notNull(),
    provider: text('provider').notNull(),
    toAddress: text('to_address').notNull(),
    subject: text('subject').notNull(),
    bodyText: text('body_text').notNull().default(''),
    ok: boolean('ok').notNull().default(false),
    statusCode: integer('status_code'),
    providerMessageId: text('provider_message_id'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(1),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_email_deliveries_form_id').on(table.formId)]
);

// Better Auth tables (PostgreSQL & PGlite compatible)
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('idx_session_user_id').on(table.userId)]
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_account_user_id').on(table.userId)]
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)]
);

export const workspaces = pgTable(
  'workspaces',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    ownerId: text('owner_id').notNull(),
    secretsJson: text('secrets_json').notNull().default('{}'),
    plan: text('plan').notNull().default('free'),
    subscriptionStatus: text('subscription_status'),
    stripeCustomerId: text('stripe_customer_id'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    billingCurrentPeriodEnd: text('billing_current_period_end'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_workspaces_owner_id').on(table.ownerId),
    index('idx_workspaces_stripe_customer_id').on(table.stripeCustomerId),
    index('idx_workspaces_stripe_subscription_id').on(
      table.stripeSubscriptionId
    ),
  ]
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    email: text('email').notNull(),
    role: text('role').notNull().default('editor'),
    inviteToken: text('invite_token'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_workspace_members_workspace_id').on(table.workspaceId),
    index('idx_workspace_members_user_id').on(table.userId),
    index('idx_workspace_members_email').on(table.email),
    uniqueIndex('idx_workspace_members_unique_email').on(
      table.workspaceId,
      table.email
    ),
  ]
);

export const processedStripeEvents = pgTable('processed_stripe_events', {
  eventId: text('event_id').primaryKey(),
  createdAt: text('created_at').notNull(),
});

export type FormRow = typeof forms.$inferSelect;
export type NewFormRow = typeof forms.$inferInsert;
export type WorkspaceRow = typeof workspaces.$inferSelect;
export type NewWorkspaceRow = typeof workspaces.$inferInsert;
export const apiTokens = pgTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    lastUsedAt: text('last_used_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_api_tokens_user_id').on(table.userId)]
);

export const formAnalyticsEvents = pgTable(
  'form_analytics_events',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    eventType: text('event_type').notNull(),
    stepIndex: integer('step_index').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_form_analytics_form_id').on(table.formId),
    uniqueIndex('idx_form_analytics_dedup').on(
      table.formId,
      table.sessionId,
      table.eventType,
      table.stepIndex
    ),
  ]
);

export const partialSubmissions = pgTable(
  'partial_submissions',
  {
    id: text('id').primaryKey(),
    formId: text('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').notNull(),
    stepIndex: integer('step_index').notNull().default(0),
    valuesJson: text('values_json').notNull(),
    updatedAt: text('updated_at').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_partial_submissions_form_id').on(table.formId),
    uniqueIndex('idx_partial_submissions_form_session').on(
      table.formId,
      table.sessionId
    ),
  ]
);

export type WorkspaceMemberRow = typeof workspaceMembers.$inferSelect;
export type NewWorkspaceMemberRow = typeof workspaceMembers.$inferInsert;
export type ApiTokenRow = typeof apiTokens.$inferSelect;
export type NewApiTokenRow = typeof apiTokens.$inferInsert;
export type FormAnalyticsEventRow = typeof formAnalyticsEvents.$inferSelect;
export type PartialSubmissionRow = typeof partialSubmissions.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;
export type NewSubmissionRow = typeof submissions.$inferInsert;
export type ScriptRevisionRow = typeof scriptRevisions.$inferSelect;
export type NewScriptRevisionRow = typeof scriptRevisions.$inferInsert;
export type FormKvRow = typeof formKv.$inferSelect;
export type NewFormKvRow = typeof formKv.$inferInsert;
export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;
export type NewWebhookDeliveryRow = typeof webhookDeliveries.$inferInsert;
export type EmailDeliveryRow = typeof emailDeliveries.$inferSelect;
export type NewEmailDeliveryRow = typeof emailDeliveries.$inferInsert;

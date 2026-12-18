import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Tables of the grading module (docs/data-model.md). Only grading code writes them (G3).

/** One row per AI call; neurons used today come from these rows (ADR6-5). */
export const aiRequests = sqliteTable(
  'ai_requests',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    submissionId: text('submission_id'), // null for trial grading and AI drafts
    kind: text('kind').$type<'grade' | 'trial' | 'draft'>().notNull(),
    model: text('model').notNull(), // 'fake' for the AI fake
    promptVersion: integer('prompt_version').notNull(),
    attempt: integer('attempt').notNull(), // 2 for the retry with the error attached
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    neurons: real('neurons').notNull(),
    status: text('status').$type<'ok' | 'invalid' | 'error'>().notNull(),
    error: text('error'),
    latencyMs: integer('latency_ms').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('ai_requests_created_at_idx').on(t.createdAt)],
);

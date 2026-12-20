import type { LateDecision, StoredTestResult } from '@codemark/contracts';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Tables of the submissions module (docs/data-model.md). Only submissions code writes them (G3).

/** Rows are never deleted; only late_decision, late_decided_by and late_decided_at change. */
export const submissions = sqliteTable(
  'submissions',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    taskId: text('task_id').notNull(),
    studentId: text('student_id').notNull(),
    version: integer('version').notNull(), // the version the student was looking at
    code: text('code').notNull(), // at most LIMITS.codeBytes
    sha256: text('sha256').notNull(), // 64 lowercase hex characters, of the code's UTF-8 bytes
    arrivedAt: integer('arrived_at').notNull(), // the server's now when the request arrived
    late: integer('late', { mode: 'boolean' }).notNull(), // !isOnTime(exam, arrived_at)
    lateDecision: text('late_decision').$type<LateDecision>(), // null when not late
    lateDecidedBy: text('late_decided_by'),
    lateDecidedAt: integer('late_decided_at'),
    retryKey: text('retry_key').notNull(),
  },
  (t) => [
    uniqueIndex('submissions_student_id_retry_key_unique').on(t.studentId, t.retryKey),
    index('submissions_exam_id_task_id_student_id_arrived_at_idx').on(
      t.examId,
      t.taskId,
      t.studentId,
      t.arrivedAt,
    ),
  ],
);

/** One check per submission, written only by recheck.submit (S22) and sandbox.submit (S44). */
export const hiddenResults = sqliteTable('hidden_results', {
  submissionId: text('submission_id').primaryKey(),
  version: integer('version').notNull(), // the final version it ran against
  results: text('results', { mode: 'json' }).$type<StoredTestResult[]>().notNull(),
  passed: integer('passed').notNull(),
  total: integer('total').notNull(),
  checkedBy: text('checked_by'), // the professor's user ID; null when the server sandbox checked it
  createdAt: integer('created_at').notNull(),
});

/** The exams the server sandbox still has to check (S44, api.md #36). */
export const sandboxQueue = sqliteTable('sandbox_queue', {
  examId: text('exam_id').primaryKey(),
  queuedAt: integer('queued_at').notNull(), // when it closed, or late work was last accepted
  openBatches: integer('open_batches').notNull().default(0), // handed out since results came back
});

/** One row (id 1): until when the professor's browser leaves queued exams to the sandbox (S44). */
export const sandboxStatus = sqliteTable('sandbox_status', {
  id: integer('id').primaryKey(),
  seenUntil: integer('seen_until').notNull(),
});

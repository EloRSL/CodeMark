import { z } from 'zod';
import { AiQuote } from '../ai';
import { Cursor, EnrolmentNo, IsoDateTime, Uuid } from '../common';
import { CriterionKind, Task } from '../examContent';
import { LIMITS } from '../limits';
import { Receipt, StoredTestResult } from './submissions';

export const ScoreState = z.enum(['suggested', 'confirmed']);
export type ScoreState = z.infer<typeof ScoreState>;

export const SuggestionSource = z.enum(['ai', 'tests']);
export type SuggestionSource = z.infer<typeof SuggestionSource>;

export const ScoreSuggestion = z.object({
  criterionId: Uuid,
  points: z.number().min(0).multipleOf(0.5), // also <= the criterion's maxPoints, checked by the caller
  reason: z.string(),
  quotes: z.array(AiQuote),
  source: SuggestionSource,
  flagged: z.boolean(), // a quote was dropped because it didn't match the code
});
export type ScoreSuggestion = z.infer<typeof ScoreSuggestion>;

export const ScoreRecord = z.object({
  id: Uuid,
  submissionId: Uuid,
  criterionId: Uuid,
  state: ScoreState,
  points: z.number().nullable(), // confirmed points; null while suggested
  suggestion: ScoreSuggestion.omit({ criterionId: true }).nullable(), // null: grade manually
  newSuggestion: z.boolean(),
  comment: z.string().nullable(),
  confirmedAt: IsoDateTime.nullable(),
  releasedAt: IsoDateTime.nullable(),
});
export type ScoreRecord = z.infer<typeof ScoreRecord>;

export const ReviewFilter = z.enum(['needs-review', 'not-checked', 'confirmed', 'all']);
export type ReviewFilter = z.infer<typeof ReviewFilter>;

export const ReviewQuery = z.object({
  filter: ReviewFilter.default('needs-review'),
  cursor: Cursor.optional(),
});
export type ReviewQuery = z.infer<typeof ReviewQuery>;

export const ReviewQueueItem = z.object({
  submissionId: Uuid,
  taskId: Uuid,
  studentName: z.string(),
  enrolmentNo: EnrolmentNo.nullable(),
  late: z.boolean(),
  checked: z.boolean(),
  ai: z.enum(['waiting', 'done', 'manual']),
  confirmed: z.number(), // confirmed records
  criteria: z.number(), // criteria of the task in the final version
  disagrees: z.boolean(), // the AI's grading rounds disagree on an "ai" criterion (S46)
  rounds: z.int().min(0).max(LIMITS.gradingRounds), // grading rounds stored so far (S46)
  // of all the student's counted submissions, whatever the filter; graded: every criterion confirmed
  studentGraded: z.number(),
  studentTotal: z.number(),
  // other students' counted submissions of the same task with the same code: how many, and the first (S49)
  identical: z.int().min(0),
  identicalTo: z
    .array(z.object({ submissionId: Uuid, studentName: z.string() }))
    .max(LIMITS.identicalShown),
});
export type ReviewQueueItem = z.infer<typeof ReviewQueueItem>;

export const ReviewQueue = z.object({
  items: z.array(ReviewQueueItem).max(LIMITS.reviewPageSize),
  nextCursor: Cursor.nullable(),
  // counted submissions of the whole exam, whatever the filter
  notChecked: z.number(), // without a check result
  needsReview: z.number(), // in the needs-review filter
  confirmed: z.number(), // in the confirmed filter: graded, and without a new suggestion
  graded: z.number(), // with every criterion confirmed
  total: z.number(),
});
export type ReviewQueue = z.infer<typeof ReviewQueue>;

export const CheckResult = z.object({
  version: z.number(),
  passed: z.number(),
  total: z.number(),
  tests: z.array(StoredTestResult),
});
export type CheckResult = z.infer<typeof CheckResult>;

export const HistoryEntry = z.object({
  scoreRecordId: Uuid,
  oldPoints: z.number().nullable(),
  newPoints: z.number().nullable(),
  oldState: ScoreState.nullable(),
  newState: ScoreState,
  actorName: z.string(), // the professor's name, or 'AI' or 'Tests'
  at: IsoDateTime,
  note: z.string().nullable(),
});
export type HistoryEntry = z.infer<typeof HistoryEntry>;

/** One grading of a submission by the AI (S46): round 1, then the repeats. */
export const GradingRound = z.object({
  round: z.int().min(1).max(LIMITS.gradingRounds),
  // null: the answer failed the checks twice
  points: z.array(z.object({ criterionId: Uuid, points: z.number() })).nullable(),
  at: IsoDateTime,
});
export type GradingRound = z.infer<typeof GradingRound>;

export const SubmissionReview = z.object({
  submission: Receipt.extend({
    code: z.string(),
    studentName: z.string(),
    enrolmentNo: EnrolmentNo.nullable(),
  }),
  task: Task, // from the final version, with expected outputs (professor only)
  check: CheckResult.nullable(),
  scoreRecords: z.array(ScoreRecord), // in the task's criterion order
  history: z.array(HistoryEntry), // newest first
  rounds: z.array(GradingRound), // oldest first (S46)
  disagreeing: z.array(Uuid), // "ai" criteria the rounds disagree on, in the task's order (S46)
});
export type SubmissionReview = z.infer<typeof SubmissionReview>;

export const ConfirmBody = z.object({
  // 0 to the criterion's maxPoints (checked by the handler); absent keeps the suggested points
  points: z.number().min(0).multipleOf(0.5).optional(),
  comment: z.string().max(1000).optional(),
});
export type ConfirmBody = z.infer<typeof ConfirmBody>;

export const ConfirmAllResponse = z.object({ confirmed: z.number() });
export type ConfirmAllResponse = z.infer<typeof ConfirmAllResponse>;

export const ReleaseResponse = z.object({ releasedAt: IsoDateTime });
export type ReleaseResponse = z.infer<typeof ReleaseResponse>;

const Share = z.object({ count: z.int().min(0), total: z.int().min(0) });

/** The class statistics of a closed exam. Only confirmed points count. */
export const ExamStatistics = z.object({
  students: z.int().min(0), // joined the exam
  submitted: z.int().min(0), // students with a counted submission of a task not removed without bonus
  graded: z.int().min(0), // of those, the ones whose submissions of such tasks are all confirmed
  max: z.number().min(0),
  averageGrade: z.number().nullable(), // null when graded is 0, as the three below
  medianGrade: z.number().nullable(),
  averagePoints: z.number().nullable(),
  averagePercent: z.number().nullable(),
  passed: z.int().min(0), // graded students with 6 or more
  grades: z.array(z.int().min(0)).length(6), // how many got 5, 6, 7, 8, 9 and 10
  ai: Share.extend({ higher: z.int().min(0), lower: z.int().min(0) }), // AI suggestions kept
  tasks: z.array(
    z.object({
      taskId: Uuid,
      title: z.string(),
      averagePercent: z.number().nullable(), // over the graded students
      tests: Share, // hidden tests passed
      ai: Share,
    }),
  ),
});
export type ExamStatistics = z.infer<typeof ExamStatistics>;

export const MyResults = z
  .object({
    released: z.boolean(),
    // while the exam is closed and not released: the caller's counted submissions, never points (S47)
    grading: z.array(z.object({ taskId: Uuid, title: z.string(), graded: z.boolean() })),
    tasks: z.array(
      z.object({
        taskId: Uuid,
        title: z.string(),
        removed: z.boolean(),
        keepAsBonus: z.boolean(),
        check: z.object({ passed: z.number(), total: z.number() }).nullable(),
        code: z.string().nullable(), // the caller's counted submission; null if none
        criteria: z.array(
          z.object({
            criterionId: Uuid,
            name: z.string(),
            kind: CriterionKind,
            maxPoints: z.number(),
            removed: z.boolean(), // this criterion alone; the task has its own (S50)
            keepAsBonus: z.boolean(),
            points: z.number().nullable(), // released confirmed points; null if not released yet
            reason: z.string().nullable(),
            comment: z.string().nullable(),
          }),
        ),
      }),
    ),
    total: z.number(),
    max: z.number(),
    percent: z.number().multipleOf(0.01), // rounded to 2 decimals for display
    grade: z.literal([5, 6, 7, 8, 9, 10]).nullable(),
  })
  .refine((r) => (r.grade === null) === !r.released, {
    error: 'grade is null exactly when released is false',
    path: ['grade'],
  });
export type MyResults = z.infer<typeof MyResults>;

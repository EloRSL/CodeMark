import { z } from 'zod';
import { DraftPart } from '../ai';
import { boundedText, IsoDateTime } from '../common';
import { Criterion, TestCase } from '../examContent';
import { LIMITS } from '../limits';
import { ScoreSuggestion } from './review';

export const TrialGradeBody = z.object({ code: boundedText(LIMITS.codeBytes) });
export type TrialGradeBody = z.infer<typeof TrialGradeBody>;

export const TrialGradeResponse = z.object({
  suggestions: z.array(ScoreSuggestion), // one per 'ai' criterion; no 'runs' suggestion, because no tests ran
  neuronsUsed: z.number(),
  model: z.string(),
});
export type TrialGradeResponse = z.infer<typeof TrialGradeResponse>;

export const AiStatus = z.object({
  jobsQueued: z.number(), // grade.submission jobs of this exam, queued or running
  jobsFailed: z.number(),
  neuronsUsedToday: z.number(), // all exams, since 00:00 UTC
  dailyBudget: z.number(), // LIMITS.aiDailyGradingBudget
  estimatedFinish: IsoDateTime.nullable(), // see api.md for the formula
});
export type AiStatus = z.infer<typeof AiStatus>;

export const AiDraftBody = z.object({ part: DraftPart });
export type AiDraftBody = z.infer<typeof AiDraftBody>;

const between = (n: number, { min, max }: { min: number; max: number }) => n >= min && n <= max;
const countOf = (tests: TestCase[], visibility: TestCase['visibility']) =>
  tests.filter((t) => t.visibility === visibility).length;

/** A draft with new IDs. Nothing is stored: it reaches the exam only through the editor and exams.saveDraft. */
export const AiDraftResponse = z.discriminatedUnion('part', [
  z.object({
    part: z.literal('rubric'),
    criteria: z
      .array(Criterion)
      .min(LIMITS.draftCriteria.min)
      .max(LIMITS.draftCriteria.max)
      .refine((c) => c.filter((x) => x.kind === 'runs').length <= 1, {
        error: "At most one 'runs' criterion",
      }),
    neuronsUsed: z.number(),
    model: z.string(),
  }),
  z.object({
    part: z.literal('tests'),
    tests: z
      .array(TestCase)
      .refine((t) => between(countOf(t, 'public'), LIMITS.draftPublicTests), {
        error: `${LIMITS.draftPublicTests.min} to ${LIMITS.draftPublicTests.max} public tests`,
      })
      .refine((t) => between(countOf(t, 'hidden'), LIMITS.draftHiddenTests), {
        error: `${LIMITS.draftHiddenTests.min} to ${LIMITS.draftHiddenTests.max} hidden tests`,
      }),
    neuronsUsed: z.number(),
    model: z.string(),
  }),
]);
export type AiDraftResponse = z.infer<typeof AiDraftResponse>;

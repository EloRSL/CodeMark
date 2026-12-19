import { AiQuote, ScoreSuggestion, type SuggestionSource } from '@codemark/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem, Db } from '../../db/client';
import { submissions } from '../../db/schema';
import { getCountedSubmissions } from '../submissions';
import { scoreHistory, scoreRecords } from './schema';

// Score records and their history (ADR-003; internal-interfaces.md section 3, review).

export type SuggestInput = {
  submissionId: string;
  aiRequestId: string | null;
  suggestions: {
    criterionId: string;
    suggestion: Omit<ScoreSuggestion, 'criterionId'> | null; // null: grade manually
  }[];
};

const Suggestion = ScoreSuggestion.omit({ criterionId: true });
const Quotes = AiQuote.array().nullable();

/** The only columns a suggestion writes on an existing record (data-model.md, write rules). */
type SuggestionColumns = {
  suggestedPoints: number | null;
  reason: string | null;
  quotes: AiQuote[] | null;
  source: SuggestionSource | null;
  flagged: boolean;
  aiRequestId: string | null;
};

function toColumns(
  suggestion: SuggestInput['suggestions'][number]['suggestion'],
  aiRequestId: string | null,
): SuggestionColumns {
  if (suggestion === null) {
    return {
      suggestedPoints: null,
      reason: null,
      quotes: null,
      source: null,
      flagged: false,
      aiRequestId,
    };
  }
  const s = Suggestion.parse(suggestion); // DM-2: the quotes are JSON, checked on every write
  return {
    suggestedPoints: s.points,
    reason: s.reason,
    quotes: s.quotes,
    source: s.source,
    flagged: s.flagged,
    aiRequestId,
  };
}

const sameSuggestion = (a: SuggestionColumns, b: SuggestionColumns) =>
  a.suggestedPoints === b.suggestedPoints &&
  a.reason === b.reason &&
  JSON.stringify(a.quotes) === JSON.stringify(b.quotes) &&
  a.source === b.source &&
  a.flagged === b.flagged &&
  a.aiRequestId === b.aiRequestId;

/**
 * Writes all suggestions of one submission and their history rows in one db.batch()
 * (ADR3-1, ADR3-3): one read and one batch. A record that would not change gets no write and
 * no history row, so a grading job that runs twice adds nothing (G11). A confirmed record
 * keeps its points and state, and gets newSuggestion instead (ADR3-2).
 * Throws before writing anything when a suggestion fails its schema or a criterion repeats.
 * The caller keeps points within the criterion's maxPoints. `also` goes into the same batch, also
 * when no record changes, so the caller's writes and the records land together or not at all (S46).
 */
export async function suggest(
  db: Db,
  input: SuggestInput,
  now: number,
  also: BatchItem[] = [],
): Promise<void> {
  const criterionIds = new Set(input.suggestions.map((s) => s.criterionId));
  if (criterionIds.size !== input.suggestions.length) {
    throw new Error(`suggest got the same criterion twice for submission ${input.submissionId}`);
  }
  const next = input.suggestions.map(({ criterionId, suggestion }) => ({
    criterionId,
    columns: toColumns(suggestion, input.aiRequestId),
  }));
  if (next.length === 0 && also.length === 0) return;

  const rows = await db
    .select({
      id: scoreRecords.id,
      criterionId: scoreRecords.criterionId,
      state: scoreRecords.state,
      suggestedPoints: scoreRecords.suggestedPoints,
      reason: scoreRecords.reason,
      quotes: scoreRecords.quotes,
      source: scoreRecords.source,
      flagged: scoreRecords.flagged,
      aiRequestId: scoreRecords.aiRequestId,
    })
    .from(scoreRecords)
    .where(eq(scoreRecords.submissionId, input.submissionId));
  const current = new Map(
    rows.map((r) => [r.criterionId, { ...r, quotes: Quotes.parse(r.quotes) }]),
  );

  const writes: BatchItem[] = [];
  for (const { criterionId, columns } of next) {
    const record = current.get(criterionId);
    if (record && sameSuggestion(record, columns)) continue;
    const id = record?.id ?? crypto.randomUUID();
    // The record as stored when the batch runs, not as read above: a suggest that ran at the same
    // time may have made it. A scalar subquery is NULL when there is no row yet.
    const stored = (
      column:
        typeof scoreRecords.id | typeof scoreRecords.suggestedPoints | typeof scoreRecords.state,
    ) =>
      sql`(${db
        .select({ value: column })
        .from(scoreRecords)
        .where(
          and(
            eq(scoreRecords.submissionId, input.submissionId),
            eq(scoreRecords.criterionId, criterionId),
          ),
        )})`;
    writes.push(
      // For suggestions the history holds the old and new suggested points (data-model.md). It
      // comes first, so it reads the record before the upsert below changes it.
      db.insert(scoreHistory).values({
        id: crypto.randomUUID(),
        scoreRecordId: sql`coalesce(${stored(scoreRecords.id)}, ${id})`,
        oldPoints: stored(scoreRecords.suggestedPoints),
        newPoints: columns.suggestedPoints,
        oldState: stored(scoreRecords.state),
        newState: sql`coalesce(${stored(scoreRecords.state)}, 'suggested')`,
        actorId: null,
        at: now,
        note: columns.source,
      }),
      db
        .insert(scoreRecords)
        .values({
          id,
          submissionId: input.submissionId,
          criterionId,
          state: 'suggested',
          ...columns,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [scoreRecords.submissionId, scoreRecords.criterionId],
          // ADR3-2: never points or state. A confirmed record is marked instead.
          set: {
            ...columns,
            newSuggestion: sql`CASE WHEN ${scoreRecords.state} = 'confirmed' THEN 1 ELSE ${scoreRecords.newSuggestion} END`,
            updatedAt: now,
          },
        }),
    );
  }
  const [first, ...rest] = [...writes, ...also];
  if (first) await db.batch([first, ...rest]);
}

/** The scope resolver for scoreRecord routes, wired in app.ts: the record's exam, or null. */
export async function scoreRecordExamId(db: Db, scoreRecordId: string): Promise<string | null> {
  const row = await db
    .select({ examId: submissions.examId })
    .from(scoreRecords)
    .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
    .where(eq(scoreRecords.id, scoreRecordId))
    .get();
  return row?.examId ?? null;
}

/** Confirmed points of counted submissions, released or not, for the grades CSV. */
export async function getConfirmedScores(
  db: Db,
  examId: string,
): Promise<{ studentId: string; taskId: string; criterionId: string; points: number }[]> {
  const [counted, rows] = await Promise.all([
    getCountedSubmissions(db, examId),
    db
      .select({
        submissionId: scoreRecords.submissionId,
        studentId: submissions.studentId,
        taskId: submissions.taskId,
        criterionId: scoreRecords.criterionId,
        points: scoreRecords.points,
      })
      .from(scoreRecords)
      .innerJoin(submissions, eq(submissions.id, scoreRecords.submissionId))
      .where(and(eq(submissions.examId, examId), eq(scoreRecords.state, 'confirmed'))),
  ]);
  const countedIds = new Set(counted.map((c) => c.submissionId));
  return rows
    .filter((row) => countedIds.has(row.submissionId))
    .map(({ studentId, taskId, criterionId, points }) => {
      if (points === null) throw new Error(`A confirmed score of ${studentId} has no points`);
      return { studentId, taskId, criterionId, points };
    });
}

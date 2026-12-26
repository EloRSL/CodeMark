import {
  LIMITS,
  type HistoryEntry,
  type ReviewFilter,
  type ReviewQueue,
  type ReviewQueueItem,
  type SubmissionReview,
  type Task,
} from '@codemark/contracts';
import { disagreeing, sha256Hex } from '@codemark/core';
import { desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { ApiError } from '../../http/errors';
import { getMembership, getUserNames, listStudentMembers } from '../accounts';
import { getFinalVersion, getStarterCodes } from '../exams';
import { getGradingRounds } from '../grading';
import { getCheckResult, getCountedSubmissions, getSubmission } from '../submissions';
import { checkedIds, closedExam, recordStates, toScoreRecord } from './records';
import { scoreHistory, scoreRecords } from './schema';

// review.queue (api.md #28) and review.submission (#29).

/** The queue order: enrolment number, then task position in the final version, then ID (rule 4). */
type QueueKey = { t: number; e: string | null; s: string };

type Entry = {
  item: Omit<
    ReviewQueueItem,
    'disagrees' | 'rounds' | 'studentGraded' | 'studentTotal' | 'identical' | 'identicalTo'
  >;
  studentId: string;
  key: QueueKey;
  needsReview: boolean;
  confirmed: boolean;
  solution: string | null; // the same for identical solutions; null: nothing of the student's own
  aiCriteria: Task['criteria']; // disagreeing compares only these (ADR-006, bar 1)
};

function compareKeys(a: QueueKey, b: QueueKey): number {
  if (a.e !== b.e) {
    if (a.e === null) return -1; // no enrolment number first, as SQLite sorts null
    if (b.e === null) return 1;
    // Stryker disable next-line EqualityOperator: a.e and b.e differ here
    return a.e < b.e ? -1 : 1;
  }
  if (a.t !== b.t) return a.t - b.t;
  // Stryker disable next-line EqualityOperator: equal IDs mean the same key, where -1 and 0 both mean "not after"
  return a.s < b.s ? -1 : a.s > b.s ? 1 : 0;
}

/**
 * The cursor is base64url JSON of the last item's key (rule 4). A key holds only digits, hex
 * and JSON punctuation, and their base64 never has `+` or `/`, so plain base64 is base64url.
 */
function encodeCursor(key: QueueKey): string {
  return btoa(JSON.stringify(key));
}

function decodeCursor(cursor: string): QueueKey {
  const bad = () => new ApiError('BAD_REQUEST', 'The cursor is not one this endpoint returned');
  let key: unknown;
  // Stryker disable BlockStatement: an empty catch leaves the key undefined, and the check below throws the same error
  try {
    key = JSON.parse(atob(cursor));
  } catch {
    throw bad();
  }
  // Stryker restore BlockStatement
  // A number, string or array has no t, so the check below rejects it too.
  const { t, e, s } = (key ?? {}) as Record<string, unknown>;
  if (typeof t !== 'number' || !Number.isInteger(t)) throw bad();
  if ((e !== null && typeof e !== 'string') || typeof s !== 'string') throw bad();
  return { t, e, s };
}

/** Rule 3. */
const matches: Record<ReviewFilter, (entry: Entry) => boolean> = {
  'not-checked': (entry) => !entry.item.checked,
  'needs-review': (entry) => entry.needsReview,
  confirmed: (entry) => entry.confirmed,
  all: () => true,
};

/** Every counted submission of the exam with its queue fields, in queue order. */
async function loadQueue(db: Db, examId: string) {
  const [{ snapshot }, counted, members, checked, recordsOf, starterCodes] = await Promise.all([
    getFinalVersion(db, examId),
    getCountedSubmissions(db, examId),
    listStudentMembers(db, examId),
    checkedIds(db, examId),
    recordStates(db, examId),
    getStarterCodes(db, examId),
  ]);
  const memberById = new Map(members.map((member) => [member.userId, member]));
  // Everyone who hands in the starter code or nothing has the same code without copying it (S49).
  const empty = await sha256Hex('');
  const starters = new Set(
    await Promise.all(
      starterCodes.map(async ({ taskId, code }) => `${taskId} ${await sha256Hex(code)}`),
    ),
  );

  const entries = counted.map(({ submissionId, studentId, taskId, late, sha256 }): Entry => {
    const position = snapshot.tasks.findIndex((task) => task.id === taskId);
    const task = snapshot.tasks[position];
    const member = memberById.get(studentId);
    if (!task || !member) {
      throw new Error(
        `Counted submission ${submissionId} has no task or student in exam ${examId}`,
      );
    }
    const own = recordsOf.get(submissionId) ?? [];
    const aiCriteria = new Set(task.criteria.filter((c) => c.kind === 'ai').map((c) => c.id));
    const confirmedIds = new Set(
      own.filter((r) => r.state === 'confirmed').map((r) => r.criterionId),
    );
    const solution = `${taskId} ${sha256}`;
    const anyNew = own.some((r) => r.newSuggestion);
    const isChecked = checked.has(submissionId);
    return {
      item: {
        submissionId,
        taskId,
        studentName: member.name,
        enrolmentNo: member.enrolmentNo,
        late,
        checked: isChecked,
        // Rule 2.
        ai:
          own.length === 0
            ? 'waiting'
            : own.some((r) => aiCriteria.has(r.criterionId) && r.suggestedPoints === null)
              ? 'manual'
              : 'done',
        confirmed: confirmedIds.size,
        criteria: task.criteria.length,
      },
      studentId,
      key: { t: position, e: member.enrolmentNo, s: submissionId },
      needsReview: isChecked && own.some((r) => r.state !== 'confirmed' || r.newSuggestion),
      confirmed: task.criteria.every((c) => confirmedIds.has(c.id)) && !anyNew,
      solution: sha256 === empty || starters.has(solution) ? null : solution,
      aiCriteria: task.criteria.filter((c) => c.kind === 'ai'),
    };
  });
  entries.sort((a, b) => compareKeys(a.key, b.key));
  return entries;
}

const gradedIn = (entries: Entry[]) =>
  entries.filter(({ item }) => item.confirmed >= item.criteria).length;

export async function reviewQueue(
  db: Db,
  input: { examId: string; filter: ReviewFilter; cursor: string | undefined; now: number },
): Promise<ReviewQueue> {
  await closedExam(db, input.examId, input.now);
  const after = input.cursor === undefined ? null : decodeCursor(input.cursor);
  const entries = await loadQueue(db, input.examId);
  const listed = entries.filter(
    (entry) => matches[input.filter](entry) && (!after || compareKeys(entry.key, after) > 0),
  );
  const page = listed.slice(0, LIMITS.reviewPageSize);
  const last = page.at(-1);
  // Rule 6: only the page's rounds.
  const rounds = await getGradingRounds(
    db,
    page.map((entry) => entry.item.submissionId),
  );
  const byStudent = Map.groupBy(entries, (entry) => entry.studentId);
  const bySolution = Map.groupBy(entries, (entry) => entry.solution);
  const pointsOf = (submissionId: string) =>
    rounds.filter((r) => r.submissionId === submissionId).map((r) => r.points);
  return {
    items: page.map((entry) => {
      const points = pointsOf(entry.item.submissionId);
      const work = byStudent.get(entry.studentId)!;
      // one student has one counted submission of a task, so the others are other students'
      const identical =
        entry.solution === null
          ? []
          : bySolution.get(entry.solution)!.filter((other) => other !== entry);
      return {
        ...entry.item,
        disagrees: disagreeing(points, entry.aiCriteria).length > 0,
        rounds: points.length,
        studentGraded: gradedIn(work),
        studentTotal: work.length,
        identical: identical.length,
        identicalTo: identical
          .slice(0, LIMITS.identicalShown)
          .map(({ item }) => ({ submissionId: item.submissionId, studentName: item.studentName })),
      };
    }),
    nextCursor: last && listed.length > page.length ? encodeCursor(last.key) : null,
    // rule 5: the whole exam
    notChecked: entries.filter(matches['not-checked']).length,
    needsReview: entries.filter(matches['needs-review']).length,
    confirmed: entries.filter(matches.confirmed).length,
    graded: gradedIn(entries),
    total: entries.length,
  };
}

/** The professor's name, or 'Tests' for the "runs" criterion and 'AI' for the others. */
function actorName(
  row: { actorId: string | null; criterionId: string },
  task: Task,
  names: Map<string, string>,
): string {
  if (row.actorId !== null) {
    const name = names.get(row.actorId);
    if (name === undefined) throw new Error(`score_history names an unknown user ${row.actorId}`);
    return name;
  }
  // The tests suggest only the "runs" criterion, and the AI the others (ADR3-5).
  return task.criteria.find((c) => c.id === row.criterionId)?.kind === 'runs' ? 'Tests' : 'AI';
}

export async function submissionReview(
  db: Db,
  input: { examId: string; submissionId: string },
): Promise<SubmissionReview> {
  const { examId, submissionId } = input;
  const submission = await getSubmission(db, submissionId);
  if (!submission) throw new Error(`Submission ${submissionId} passed the scope check but is gone`);
  // Only this submission's rows, never the whole exam's (rule).
  const [{ snapshot }, member, check, records, history, rounds] = await Promise.all([
    getFinalVersion(db, examId),
    getMembership(db, examId, submission.studentId),
    getCheckResult(db, submissionId),
    db.select().from(scoreRecords).where(eq(scoreRecords.submissionId, submissionId)),
    db
      .select({
        scoreRecordId: scoreHistory.scoreRecordId,
        criterionId: scoreRecords.criterionId,
        oldPoints: scoreHistory.oldPoints,
        newPoints: scoreHistory.newPoints,
        oldState: scoreHistory.oldState,
        newState: scoreHistory.newState,
        actorId: scoreHistory.actorId,
        at: scoreHistory.at,
        note: scoreHistory.note,
      })
      .from(scoreHistory)
      .innerJoin(scoreRecords, eq(scoreRecords.id, scoreHistory.scoreRecordId))
      .where(eq(scoreRecords.submissionId, submissionId))
      // Newest first; rows of one batch share `at` and go by insert order.
      .orderBy(desc(scoreHistory.at), desc(sql`${scoreHistory}.rowid`)),
    getGradingRounds(db, [submissionId]),
  ]);
  const task = snapshot.tasks.find((t) => t.id === submission.taskId);
  if (!task) throw new ApiError('NOT_FOUND', "The submission's task is not in the final version");
  if (!member) throw new Error(`Submission ${submissionId} is from a student who isn't a member`);
  const names = await getUserNames(db, [
    submission.studentId,
    // Stryker disable next-line ArrayDeclaration: looking up an extra unknown ID changes nothing
    ...history.flatMap((row) => (row.actorId === null ? [] : [row.actorId])),
  ]);
  const studentName = names.get(submission.studentId);
  if (studentName === undefined) throw new Error(`Student ${submission.studentId} has no name`);

  const order = new Map(task.criteria.map((criterion, i) => [criterion.id, i]));
  const position = (record: (typeof records)[number]) => {
    const i = order.get(record.criterionId);
    // data-model.md: a record exists only for criteria of the final version.
    if (i === undefined)
      throw new Error(`Score record ${record.id} is for a criterion outside the final version`);
    return i;
  };
  return {
    submission: {
      submissionId,
      taskId: submission.taskId,
      version: submission.version,
      sha256: submission.sha256,
      arrivedAt: new Date(submission.arrivedAt).toISOString(),
      late: submission.late,
      code: submission.code,
      studentName,
      enrolmentNo: member.enrolmentNo,
    },
    task,
    check,
    scoreRecords: records.toSorted((a, b) => position(a) - position(b)).map(toScoreRecord),
    history: history.map((row): HistoryEntry => ({
      scoreRecordId: row.scoreRecordId,
      oldPoints: row.oldPoints,
      newPoints: row.newPoints,
      oldState: row.oldState,
      newState: row.newState,
      actorName: actorName(row, task, names),
      at: new Date(row.at).toISOString(),
      note: row.note,
    })),
    rounds: rounds.map((r) => ({
      round: r.round,
      points: r.points,
      at: new Date(r.createdAt).toISOString(),
    })),
    disagreeing: disagreeing(
      rounds.map((r) => r.points),
      task.criteria.filter((c) => c.kind === 'ai'), // ADR-006, bar 1: not "runs"
    ),
  };
}

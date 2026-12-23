import { DEMO_EXAM_IDS, DEMO_USERS } from '@codemark/core/demo';
import { demoSeedSql } from './sql';

/** After the hand-in on 2027-01-05, so nobody has to move it after a reset (issue #183). */
export const DEMO_EXAM_CLOSES_AT = Date.parse('2027-01-06T23:00:00Z');

/** A reset after that date keeps the seed's two hours, so the exam never closes before it opens. */
export const demoExamClosesAt = (r: number) => Math.max(DEMO_EXAM_CLOSES_AT, r + 2 * 60 * 60_000);

// Every exam the demo professor created, its submissions and their score records. The tables
// have no foreign keys, so each one that holds an exam's rows is listed (demoReset.test.ts checks).
const EXAMS = `SELECT id FROM exams WHERE created_by = '${DEMO_USERS.professor.id}'`;
const SUBMISSIONS = `SELECT id FROM submissions WHERE exam_id IN (${EXAMS})`;
const RECORDS = `SELECT id FROM score_records WHERE submission_id IN (${SUBMISSIONS})`;

/**
 * The demo reset (issue #183): delete every exam of the demo professor with everything that
 * belongs to it, then add the demo seed again with R = r. Keeps the users, their sessions and
 * the real ai_requests rows, from which today's Neurons are counted. Exams are deleted last,
 * because every other statement finds its rows through them.
 */
export function demoResetSql(r: number): string[] {
  return [
    `DELETE FROM score_history WHERE score_record_id IN (${RECORDS});`,
    `DELETE FROM score_records WHERE submission_id IN (${SUBMISSIONS});`,
    `DELETE FROM grading_rounds WHERE submission_id IN (${SUBMISSIONS});`,
    `DELETE FROM hidden_results WHERE submission_id IN (${SUBMISSIONS});`,
    `DELETE FROM jobs WHERE json_extract(payload, '$.submissionId') IN (${SUBMISSIONS});`,
    `DELETE FROM ai_requests WHERE model = 'fake' AND exam_id IN (${EXAMS});`,
    `DELETE FROM submissions WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM notices WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM sandbox_queue WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM task_adjustments WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM class_list WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM exam_members WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM exam_versions WHERE exam_id IN (${EXAMS});`,
    `DELETE FROM exams WHERE created_by = '${DEMO_USERS.professor.id}';`,
    ...demoSeedSql(r),
    `UPDATE exams SET closes_at = ${demoExamClosesAt(r)} WHERE id = '${DEMO_EXAM_IDS.demo}';`,
  ];
}

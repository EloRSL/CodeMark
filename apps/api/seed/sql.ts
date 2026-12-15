import {
  DEMO_USERS,
  DEMO_EXAM_IDS,
  DEMO_TASKS,
  DEMO_SUBMISSIONS,
  DEMO_SUBMISSION_IDS,
  DEMO_CODE,
  DEMO_CHECKS,
  demoExams,
} from '@codemark/core/demo';
import { buildStudentView, isOnTime } from '@codemark/core';
import {
  ExamContent,
  ExamSettings,
  StudentExamView,
  StoredTestResult,
  ScoreSuggestion,
  JobPayloads,
} from '@codemark/contracts';

// The demo seed as SQL statements, from the constants in packages/core/src/demo (docs/demo-data.md).
// generate.ts writes them to demo.sql; test/setup.ts runs them on every fresh test database.
const sql = (v: string | number | null) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`;
const insert = (
  table: string,
  columns: string[],
  values: (string | number | null)[],
  ignoreConflict = false,
) =>
  `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values.map(sql).join(', ')})${ignoreConflict ? ' ON CONFLICT(id) DO NOTHING' : ''};`;

/** r is the moment the seed is generated; demo times are relative to it. */
export function demoSeedSql(r: number): string[] {
  const statements = Object.values(DEMO_USERS).map((u) =>
    insert(
      'users',
      ['id', 'email', 'name', 'role', 'enrolment_no', 'locale', 'demo', 'created_at'],
      [u.id, u.email, u.name, u.role, u.enrolmentNo, 'sl', 1, r - 24 * 60 * 60_000],
      true,
    ),
  );

  for (const exam of demoExams(r)) {
    const content = ExamContent.parse(exam.draft);
    const settings = ExamSettings.parse(exam.settings);
    const studentView = StudentExamView.parse(buildStudentView(content));

    statements.push(
      insert(
        'exams',
        [
          'id',
          'title',
          'join_code',
          'opens_at',
          'closes_at',
          'phase',
          'practice',
          'settings',
          'draft',
          'current_version',
          'closed_at',
          'released_at',
          'created_by',
          'created_at',
          'updated_at',
        ],
        [
          exam.id,
          exam.title,
          exam.joinCode,
          exam.opensAt,
          exam.closesAt,
          exam.phase,
          Number(exam.practice),
          JSON.stringify(settings),
          JSON.stringify(content),
          exam.currentVersion,
          exam.closedAt,
          exam.releasedAt,
          exam.createdBy,
          exam.createdAt,
          exam.updatedAt,
        ],
      ),
    );

    statements.push(
      insert(
        'exam_versions',
        ['exam_id', 'version', 'snapshot', 'student_view', 'note', 'created_at'],
        [
          exam.id,
          exam.currentVersion,
          JSON.stringify(content),
          JSON.stringify(studentView),
          '',
          exam.createdAt,
        ],
      ),
    );

    for (const user of Object.values(DEMO_USERS)) {
      statements.push(
        insert(
          'exam_members',
          ['exam_id', 'user_id', 'role', 'enrolment_no', 'joined_at'],
          [exam.id, user.id, user.role, user.enrolmentNo, exam.opensAt],
        ),
      );
    }
    if (exam.id === DEMO_EXAM_IDS.closed) {
      for (const submission of DEMO_SUBMISSIONS) {
        const arrivedAt = r + submission.arrivedOffsetMs;
        const late = !isOnTime(exam, arrivedAt);

        statements.push(
          insert(
            'submissions',
            [
              'id',
              'exam_id',
              'task_id',
              'student_id',
              'version',
              'code',
              'sha256',
              'arrived_at',
              'late',
              'late_decision',
              'late_decided_by',
              'late_decided_at',
              'retry_key',
            ],
            [
              submission.id,
              exam.id,
              DEMO_TASKS.sumOfDigits.id,
              submission.studentId,
              exam.currentVersion,
              submission.code,
              submission.sha256,
              arrivedAt,
              Number(late),
              late ? 'pending' : null,
              null,
              null,
              submission.id,
            ],
          ),
        );
      }
    }
  }
  for (const check of DEMO_CHECKS) {
    const results = StoredTestResult.array().parse(check.results);

    statements.push(
      insert(
        'hidden_results',
        ['submission_id', 'version', 'results', 'passed', 'total', 'checked_by', 'created_at'],
        [
          check.submissionId,
          1,
          JSON.stringify(results),
          results.filter((result) => result.passed).length,
          results.length,
          DEMO_USERS.professor.id,
          r,
        ],
      ),
    );
  }
  const aiRequestId = '00000000-0000-4000-8000-000000000801';

  statements.push(
    insert(
      'ai_requests',
      [
        'id',
        'exam_id',
        'submission_id',
        'kind',
        'model',
        'prompt_version',
        'attempt',
        'input_tokens',
        'output_tokens',
        'neurons',
        'status',
        'error',
        'latency_ms',
        'created_at',
      ],
      [
        aiRequestId,
        DEMO_EXAM_IDS.closed,
        DEMO_SUBMISSION_IDS.ana,
        'grade',
        'fake',
        1,
        1,
        0,
        0,
        0,
        'ok',
        null,
        0,
        r,
      ],
    ),
  );
  for (const [index, criterion] of DEMO_TASKS.sumOfDigits.criteria.entries()) {
    const scoreId = `00000000-0000-4000-8000-00000000060${index + 1}`;
    const historyId = `00000000-0000-4000-8000-00000000070${index + 1}`;

    const suggestion = ScoreSuggestion.parse({
      criterionId: criterion.id,
      points: criterion.maxPoints,
      reason: criterion.kind === 'ai' ? 'Fake grader: all hidden tests passed.' : '',
      quotes:
        criterion.kind === 'ai' ? [{ line: 1, text: DEMO_CODE.student1.split('\n')[0]! }] : [],
      source: criterion.kind === 'ai' ? 'ai' : 'tests',
      flagged: false,
    });

    statements.push(
      insert(
        'score_records',
        [
          'id',
          'submission_id',
          'criterion_id',
          'state',
          'points',
          'suggested_points',
          'reason',
          'quotes',
          'source',
          'flagged',
          'ai_request_id',
          'new_suggestion',
          'comment',
          'confirmed_by',
          'confirmed_at',
          'released_at',
          'updated_at',
        ],
        [
          scoreId,
          DEMO_SUBMISSION_IDS.ana,
          suggestion.criterionId,
          'suggested',
          null,
          suggestion.points,
          suggestion.reason,
          JSON.stringify(suggestion.quotes),
          suggestion.source,
          Number(suggestion.flagged),
          aiRequestId,
          0,
          null,
          null,
          null,
          null,
          r,
        ],
      ),
      insert(
        'score_history',
        [
          'id',
          'score_record_id',
          'old_points',
          'new_points',
          'old_state',
          'new_state',
          'actor_id',
          'at',
          'note',
        ],
        [
          historyId,
          scoreId,
          null,
          suggestion.points,
          null,
          'suggested',
          null,
          r,
          suggestion.source,
        ],
      ),
    );
  }
  const gradingJobs = [
    {
      id: '00000000-0000-4000-8000-000000000901',
      submissionId: DEMO_SUBMISSION_IDS.ana,
      status: 'done',
      attempts: 1,
    },
    {
      id: '00000000-0000-4000-8000-000000000902',
      submissionId: DEMO_SUBMISSION_IDS.bor,
      status: 'queued',
      attempts: 0,
    },
  ];

  for (const job of gradingJobs) {
    const payload = JobPayloads['grade.submission'].parse({
      submissionId: job.submissionId,
    });

    statements.push(
      insert(
        'jobs',
        [
          'id',
          'type',
          'payload',
          'status',
          'attempts',
          'run_after',
          'locked_until',
          'last_error',
          'dedupe_key',
          'created_at',
          'updated_at',
        ],
        [
          job.id,
          'grade.submission',
          JSON.stringify(payload),
          job.status,
          job.attempts,
          r,
          null,
          null,
          `grade:${job.submissionId}`,
          r,
          r,
        ],
      ),
    );
  }
  return statements;
}

import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  AiUsage,
  AuthStartQuery,
  boundedText,
  CheckSummary,
  ClassListResponse,
  ConfirmAllResponse,
  CreateExamBody,
  DEFAULT_SETTINGS,
  ExamContent,
  ExamSettings,
  ExamVersionInfo,
  JobStatus,
  JoinExamResponse,
  LIMITS,
  MyResults,
  Receipt,
  RunnerResponse,
  safeReturnTo,
  SandboxNextQuery,
  SaveDraftQuery,
  SaveDraftResponse,
  type StoredTestResult,
  Task,
  CriterionAdjustment,
  TaskAdjustment,
  UpdateMeBody,
  UpdateSettingsBody,
  Uuid,
  VersionResponse,
} from './index';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ok = (schema: { safeParse(v: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;
/** The fields a refused value has problems in: the exam editor shows each problem next to its field. */
const badFields = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

const criterion = (n: number, kind: 'ai' | 'runs') => ({
  id: id(n),
  name: 'c',
  description: '',
  maxPoints: 1,
  kind,
});
const test = (n: number, visibility: 'public' | 'hidden') => ({
  id: id(n),
  visibility,
  input: '',
  expectedOutput: '',
});
const validTask = {
  id: id(1),
  title: 't',
  instructions: '',
  tips: '',
  starterCode: '',
  timeLimitMs: 2000,
  criteria: [criterion(2, 'ai'), criterion(3, 'runs')],
  tests: [test(4, 'hidden')],
};

describe('contracts', () => {
  it('counts UTF-8 bytes in boundedText', () => {
    expect(ok(boundedText(3), 'čš')).toBe(false); // 4 bytes
    expect(ok(boundedText(4), 'čš')).toBe(true);
  });

  it('accepts the fixed demo IDs as UUIDs', () => {
    expect(ok(Uuid, id(1))).toBe(true);
  });

  it.each([
    ['/exams/1?tab=review#top', '/exams/1?tab=review#top'],
    ['//evil.com', '/'],
    ['//evil.com/exams/1', '/'],
    ['exams/1', '/'],
    ['/\\evil.com', '/'],
    ['/\t/evil.com', '/'],
    ['/\n/evil.com', '/'],
    ['https://evil.com', '/'],
    ['//[', '/'],
    ['/.//evil.com', '/'], // the dots go away, and what is left names another site
    ['/exams/..//evil.com', '/'],
    [undefined, '/'],
  ])('safeReturnTo(%j) is %j', (value, expected) => {
    expect(safeReturnTo(value)).toBe(expected);
  });

  it('turns a returnTo longer than 2000 characters into /', () => {
    expect(safeReturnTo('/' + 'a'.repeat(1999))).toBe('/' + 'a'.repeat(1999));
    expect(safeReturnTo('/' + 'a'.repeat(2000))).toBe('/');
  });

  it('runs returnTo through safeReturnTo and never fails', () => {
    expect(AuthStartQuery.parse({})).toEqual({ returnTo: '/' });
    expect(AuthStartQuery.parse({ returnTo: '/\\evil.com' })).toEqual({ returnTo: '/' });
    expect(AuthStartQuery.parse({ returnTo: 42 })).toEqual({ returnTo: '/' });
  });

  it('needs thresholds in order, and at most 100 on the percent scale', () => {
    const settings = (t10: number, t9 = 80) => ({
      scale: 'percent',
      thresholds: { '6': 50, '7': 60, '8': 70, '9': t9, '10': t10 },
      autocomplete: true,
    });
    expect(ok(ExamSettings, settings(90))).toBe(true);
    expect(ok(ExamSettings, settings(90, 95))).toBe(false);
    expect(ok(ExamSettings, settings(101, 95))).toBe(false);
    expect(ok(ExamSettings, { ...settings(101, 95), scale: 'points' })).toBe(true);
    expect(ok(ExamSettings, settings(100))).toBe(true);
    expect(badFields(ExamSettings, settings(101))).toEqual(['thresholds.10']);
  });

  it.each(['6', '7', '8', '9'] as const)(
    'refuses a threshold for %s above the one for the next grade, and takes an equal one',
    (grade) => {
      const next = String(Number(grade) + 1) as '7' | '8' | '9' | '10';
      const { thresholds } = DEFAULT_SETTINGS;
      const withGrade = (value: number) => ({
        ...DEFAULT_SETTINGS,
        thresholds: { ...thresholds, [grade]: value },
      });
      expect(badFields(ExamSettings, withGrade(thresholds[next] + 1))).toEqual(['thresholds']);
      expect(ok(ExamSettings, withGrade(thresholds[next]))).toBe(true);
    },
  );

  it('starts an exam with the default settings of docs/types.md', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      scale: 'percent',
      thresholds: { '6': 50, '7': 60, '8': 70, '9': 80, '10': 90 },
      autocomplete: true,
    });
  });

  it('checks the task rules', () => {
    const valid = validTask;
    expect(ok(Task, valid)).toBe(true);
    expect(ok(Task, { ...valid, criteria: [criterion(2, 'runs'), criterion(3, 'runs')] })).toBe(
      false,
    );
    expect(ok(Task, { ...valid, tests: [test(4, 'public')] })).toBe(false);
    expect(ok(Task, { ...valid, tests: [test(4, 'hidden'), test(4, 'hidden')] })).toBe(false);
    expect(ok(Task, { ...valid, timeLimitMs: 999 })).toBe(false);
    expect(ok(Task, { ...valid, instructions: 'x'.repeat(10000) })).toBe(true);
    expect(ok(Task, { ...valid, instructions: 'x'.repeat(10001) })).toBe(false);
  });

  it("keeps a task's language where the editor adds it, as drafts are compared by their JSON", () => {
    const edited = { ...validTask, language: 'sql' };
    expect(JSON.stringify(Task.parse(edited))).toBe(JSON.stringify(edited));
  });

  it.each([
    ['public', LIMITS.publicTestsPerTask],
    ['hidden', LIMITS.hiddenTestsPerTask],
  ] as const)('takes as many %s tests as the limit, and not one more', (visibility, limit) => {
    const withTests = (count: number) => ({
      ...validTask,
      criteria: [criterion(2, 'ai')],
      tests: Array.from({ length: count }, (_, i) => test(10 + i, visibility)),
    });
    expect(ok(Task, withTests(limit))).toBe(true);
    expect(badFields(Task, withTests(limit + 1))).toEqual(['tests']);
  });

  it('refuses the same ID twice, and says in which list', () => {
    const twoCriteria = [criterion(2, 'ai'), criterion(2, 'ai')];
    expect(badFields(Task, { ...validTask, criteria: twoCriteria })).toEqual(['criteria']);
    const twoTests = [test(4, 'hidden'), test(4, 'hidden')];
    expect(badFields(Task, { ...validTask, tests: twoTests })).toEqual(['tests']);
    const twoTasks = { schemaVersion: 1, tasks: [validTask, validTask] };
    expect(badFields(ExamContent, twoTasks)).toEqual(['tasks']);
  });

  it('takes exam content of exactly LIMITS.versionBytes, and not one byte more', () => {
    const withCode = (sizes: number[]) => ({
      schemaVersion: 1,
      tasks: sizes.map((size, i) => ({
        ...validTask,
        id: id(100 + i),
        starterCode: 'x'.repeat(size),
      })),
    });
    const full = Array.from({ length: 5 }, () => LIMITS.codeBytes);
    const rest = LIMITS.versionBytes - JSON.stringify(withCode([...full, 0])).length;
    expect(ok(ExamContent, withCode([...full, rest]))).toBe(true);
    expect(ok(ExamContent, withCode([...full, rest + 1]))).toBe(false);
  });

  it('needs closesAt exactly for a non-practice exam, and after opensAt', () => {
    const body = { title: 'Exam', opensAt: '2026-12-01T09:00:00Z', practice: false };
    expect(ok(CreateExamBody, { ...body, closesAt: '2026-12-01T10:00:00Z' })).toBe(true);
    expect(ok(CreateExamBody, { ...body, closesAt: '2026-12-01T08:00:00Z' })).toBe(false);
    expect(badFields(CreateExamBody, { ...body, closesAt: body.opensAt })).toEqual(['closesAt']);
    expect(badFields(CreateExamBody, { ...body, closesAt: null })).toEqual(['closesAt']);
    expect(ok(CreateExamBody, { ...body, closesAt: null, practice: true })).toBe(true);
  });

  it('keeps an exam title at 1 to 200 characters when it changes', () => {
    expect(ok(UpdateSettingsBody, { title: 'a'.repeat(200) })).toBe(true);
    expect(ok(UpdateSettingsBody, { title: 'a'.repeat(201) })).toBe(false);
    expect(ok(UpdateSettingsBody, { title: '' })).toBe(false);
    expect(ok(UpdateSettingsBody, { opensAt: '2026-12-01T09:00:00Z' })).toBe(true);
  });

  // D1 refuses a row over 2,000,000 bytes. The insert would then fail with its whole batch, and one
  // student's program would keep everyone's results from being released.
  it('keeps the largest hidden_results row under what D1 allows', () => {
    const output = '\u0001'.repeat(LIMITS.storedOutputBytes); // 1 byte of output, 6 bytes in JSON
    const result: StoredTestResult = {
      testId: id(1),
      passed: false,
      timedOut: false,
      exitCode: -2147483648,
      stdout: output,
      stderr: output,
      durationMs: 10000.123456789,
    };
    const results = Array.from({ length: LIMITS.hiddenTestsPerTask }, () => result);
    const otherColumns = 1000; // two IDs, three numbers and a time: about 150 bytes, rounded up
    expect(new TextEncoder().encode(JSON.stringify(results)).length + otherColumns).toBeLessThan(
      2_000_000,
    );
  });

  it('needs at least one field in an update, and undefined is none', () => {
    expect(ok(UpdateMeBody, {})).toBe(false);
    expect(ok(UpdateMeBody, { locale: undefined })).toBe(false);
    expect(ok(UpdateSettingsBody, { title: undefined })).toBe(false);
    expect(ok(UpdateMeBody, { locale: 'en' })).toBe(true);
  });

  it('reads closing=false in a query as false, not as a text that is there', () => {
    const query = (closing: string) => SaveDraftQuery.parse({ rev: '3', page: id(1), closing });
    expect(query('true')).toEqual({ rev: 3, page: id(1), closing: true });
    expect(query('false').closing).toBe(false);
  });

  it('keeps firstFailure null exactly when every test passed', () => {
    expect(ok(CheckSummary, { passed: 3, total: 3, firstFailure: null })).toBe(true);
    expect(ok(CheckSummary, { passed: 0, total: 0, firstFailure: null })).toBe(true);
    expect(ok(CheckSummary, { passed: 2, total: 3, firstFailure: null })).toBe(false);
    expect(badFields(CheckSummary, { passed: 2, total: 3, firstFailure: null })).toEqual([
      'firstFailure',
    ]);
    const withFailure = (kind: string, errorType: string | null) => ({
      passed: 2,
      total: 3,
      firstFailure: { kind, errorType },
    });
    expect(ok(CheckSummary, withFailure('timeout', null))).toBe(true);
    expect(badFields(CheckSummary, withFailure('timeout', 'ValueError'))).toEqual([
      'firstFailure.errorType',
    ]);
    // only the exception's name: what stands around it can repeat a hidden input
    expect(ok(CheckSummary, withFailure('error', 'ValueError'))).toBe(true);
    expect(ok(CheckSummary, withFailure('error', 'ValueError: 42'))).toBe(false);
    expect(ok(CheckSummary, withFailure('error', '42 ValueError'))).toBe(false);
  });

  it('gives a grade exactly when the results are released', () => {
    const results = { grading: [], tasks: [], total: 0, max: 0, percent: 0 };
    expect(ok(MyResults, { ...results, released: true, grade: 5 })).toBe(true);
    expect(ok(MyResults, { ...results, released: false, grade: null })).toBe(true);
    expect(badFields(MyResults, { ...results, released: false, grade: 5 })).toEqual(['grade']);
    expect(badFields(MyResults, { ...results, released: true, grade: null })).toEqual(['grade']);
  });

  it('takes only a whole SHA-256 in a receipt', () => {
    const receipt = (sha256: string) => ({
      submissionId: id(1),
      taskId: id(2),
      version: 1,
      sha256,
      arrivedAt: '2026-12-01T09:00:00Z',
      late: false,
    });
    expect(ok(Receipt, receipt('a'.repeat(64)))).toBe(true);
    expect(ok(Receipt, receipt('a'.repeat(65)))).toBe(false);
    expect(ok(Receipt, receipt(`${'a'.repeat(64)} `))).toBe(false);
  });

  // The API checks its responses against these outside production, so a field that is missing here
  // would let a broken response through every test.
  it.each<[string, z.ZodType, object]>([
    ['JoinExamResponse', JoinExamResponse, { examId: id(1) }],
    ['ClassListResponse', ClassListResponse, { count: 3 }],
    ['SaveDraftResponse', SaveDraftResponse, { savedAt: '2026-12-01T09:00:00Z', rev: 1 }],
    ['VersionResponse', VersionResponse, { version: 2 }],
    [
      'ExamVersionInfo',
      ExamVersionInfo,
      { version: 2, createdAt: '2026-12-01T09:00:00Z', note: 'A note' },
    ],
    ['ConfirmAllResponse', ConfirmAllResponse, { confirmed: 4 }],
    [
      'TaskAdjustment',
      TaskAdjustment,
      { taskId: id(1), removed: true, keepAsBonus: false, decidedAt: '2026-12-01T09:00:00Z' },
    ],
    [
      'CriterionAdjustment',
      CriterionAdjustment,
      {
        taskId: id(1),
        criterionId: id(2),
        removed: true,
        keepAsBonus: false,
        decidedAt: '2026-12-01T09:00:00Z',
      },
    ],
    ['AiUsage', AiUsage, { model: 'm', inputTokens: 1, outputTokens: 2, neurons: 0.5 }],
  ])('%s needs every one of its fields', (_name, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
    for (const field of Object.keys(value)) {
      expect(badFields(schema, { ...value, [field]: undefined })).toEqual([field]);
    }
  });

  it('reads the languages the sandbox names, leaves out unknown ones, and takes none as Python', () => {
    expect(SandboxNextQuery.parse({})).toEqual({ languages: ['python'] });
    expect(SandboxNextQuery.parse({ languages: 'python,sql,cobol' })).toEqual({
      languages: ['python', 'sql'],
    });
    expect(SandboxNextQuery.parse({ languages: '' })).toEqual({ languages: [] });
  });

  it('knows the job statuses of data-model.md and both runner errors', () => {
    expect(JobStatus.options).toEqual(['queued', 'running', 'done', 'failed']);
    for (const code of ['BAD_REQUEST', 'RUNNER_CRASHED']) {
      const error = { type: 'error', requestId: null, code, message: '' };
      expect(ok(RunnerResponse, error)).toBe(true);
    }
  });
});

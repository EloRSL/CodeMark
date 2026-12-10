import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  ExamDetail,
  ExamForProfessor,
  ExamStatus,
  ExamSummary,
  JoinExamResponse,
  Me,
  MySubmissionsResponse,
  Receipt,
  SaveDraftResponse,
  TestClockResponse,
  TestRunJobsResponse,
  VersionResponse,
  type DemoUser,
  type ExamContent,
} from '@codemark/contracts';
import { DEMO_USERS, expectNoHiddenData, sha256Hex } from '@codemark/core';
import sl from '../apps/web/src/i18n/locales/sl.json' with { type: 'json' };

// The Gate 1 script (docs/gate1.md) with the AI fake and the fake clock (GT-3). The demo users'
// locale is sl, so the screens are found by their Slovenian texts.

const app = 'http://localhost:5173';
const MIN = 60_000;
const T0 = Date.parse('2026-12-01T09:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const id = () => crypto.randomUUID();

// "Sum of digits" exactly as in docs/demo-data.md, with new IDs.
const content: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      id: id(),
      title: 'Sum of digits',
      instructions:
        'Read an integer n from standard input and print the sum of its digits. For a negative number, use its absolute value.',
      tips: '`abs()` and `str()` can help.',
      starterCode: 'n = int(input())\n',
      timeLimitMs: 2000,
      criteria: [
        { id: id(), name: 'Reads the input correctly', description: '', maxPoints: 1, kind: 'ai' },
        {
          id: id(),
          name: 'Uses a loop over the digits',
          description: '',
          maxPoints: 2,
          kind: 'ai',
        },
        { id: id(), name: 'Handles negative numbers', description: '', maxPoints: 1, kind: 'ai' },
        { id: id(), name: 'Runs', description: '', maxPoints: 3, kind: 'runs' },
      ],
      tests: [
        { id: id(), visibility: 'public', input: '123\n', expectedOutput: '6\n' },
        { id: id(), visibility: 'public', input: '0\n', expectedOutput: '0\n' },
        { id: id(), visibility: 'hidden', input: '9999\n', expectedOutput: '36\n' },
        { id: id(), visibility: 'hidden', input: '-45\n', expectedOutput: '9\n' },
        { id: id(), visibility: 'hidden', input: '100000\n', expectedOutput: '1\n' },
      ],
    },
  ],
};

const students = ['student1', 'student2', 'student3'] as const satisfies DemoUser[];
// Ana's, Bor's and Cvetka's code from docs/demo-data.md.
const code: Record<(typeof students)[number], string> = {
  student1: 'n = int(input())\nprint(sum(int(d) for d in str(abs(n))))\n',
  student2: 'n = int(input())\ntotal = 0\nfor d in str(n):\n    total += int(d)\nprint(total)\n',
  student3:
    'n = int(input())\ntotal = 0\nfor d in str(abs(n))\n    total += int(d)\nprint(total)\n',
};
const contexts = {} as Record<DemoUser, BrowserContext>;
const pages = {} as Record<DemoUser, Page>;
// Every response a student receives, kept until checkStudentResponses reads it (GT-2).
const studentBodies: Promise<string>[] = [];
let examId = '';
let joinCode = '';

/** One API call with the context's session, for steps whose screen doesn't exist yet. */
async function api<T>(
  user: DemoUser,
  method: string,
  path: string,
  schema: { parse: (json: unknown) => T },
  body?: unknown,
): Promise<T> {
  const res = await contexts[user].request.fetch(`${app}/api${path}`, {
    method,
    data: body,
    headers: { Origin: app },
  });
  const text = await res.text();
  expect(res.status(), text).toBe(200);
  if (user !== 'professor') studentBodies.push(Promise.resolve(text));
  return schema.parse(JSON.parse(text));
}

/** Moves the fake clock, and every browser's clock with it, as a correct computer clock would. */
async function setClock(ms: number) {
  expect(
    await api('professor', 'POST', '/test/clock', TestClockResponse, { now: iso(ms) }),
  ).toEqual({ now: iso(ms) });
  for (const context of Object.values(contexts)) await context.clock.setFixedTime(ms);
}

async function signIn(user: DemoUser): Promise<Me> {
  const page = pages[user];
  await page.goto(`${app}/sign-in`);
  const response = page.waitForResponse(`${app}/api/auth/demo`);
  await page
    .getByRole('button', {
      name: sl.accounts.signIn.demoAs.replace('{{name}}', DEMO_USERS[user].name),
    })
    .click();
  const me = Me.parse(await (await response).json());
  await expect(page).toHaveURL(`${app}/`);
  return me;
}

/** GT-2 for everything the students' pages received so far; `content` is the only version. */
async function checkStudentResponses() {
  for (const body of await Promise.all(studentBodies.splice(0))) expectNoHiddenData(body, content);
}

test.describe.serial('Gate 1', () => {
  test.beforeAll(async ({ browser }) => {
    for (const user of ['professor', ...students] as const) {
      contexts[user] = await browser.newContext();
      pages[user] = await contexts[user].newPage();
    }
    for (const user of students) {
      pages[user].on('response', (response) => {
        if (!response.url().startsWith(`${app}/api/`)) return;
        const body = response.text();
        body.catch(() => {}); // read in checkStudentResponses, which fails on the rejection
        studentBodies.push(body);
      });
    }
  });

  test.afterAll(async () => {
    for (const context of Object.values(contexts)) await context.close();
  });

  test('0. Set up', async () => {
    // The fresh database with the demo seed comes from the webServer in playwright.config.ts.
    await setClock(T0);
  });

  test('1. Professor signs in', async () => {
    expect((await signIn('professor')).role).toBe('professor');
    await expect(pages.professor.getByText(sl.common.demoBanner)).toBeVisible();
  });

  test('2. Create the exam', async () => {
    const page = pages.professor;
    await page.getByLabel(sl.exams.fields.title, { exact: true }).fill('Gate exam');
    // T0 + 10 min and T0 + 70 min in Ljubljana time (UTC+1 in December).
    await page.getByLabel(sl.exams.fields.opensAt).fill('2026-12-01T10:10');
    await page.getByLabel(sl.exams.fields.closesAt).fill('2026-12-01T11:10');
    await expect(page.getByLabel(sl.exams.fields.practice)).not.toBeChecked();
    const response = page.waitForResponse(
      (r) => r.url() === `${app}/api/exams` && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: sl.exams.create }).click();
    const exam = ExamSummary.parse(await (await response).json());
    expect(exam).toMatchObject({
      title: 'Gate exam',
      state: 'draft',
      opensAt: iso(T0 + 10 * MIN),
      closesAt: iso(T0 + 70 * MIN),
      practice: false,
    });
    examId = exam.id;
    await expect(page.getByRole('link', { name: 'Gate exam' })).toContainText(
      sl.exams.states.draft,
    );
  });

  test('3. Write the task', async () => {
    // stand-in: the editor can't add criteria yet (a task made in it has exactly one)
    await api('professor', 'PUT', `/exams/${examId}/draft`, SaveDraftResponse, content);
  });

  test('4. Publish', async () => {
    const page = pages.professor;
    await page.getByRole('link', { name: 'Gate exam' }).click();
    await expect(page.getByRole('tab', { name: 'Sum of digits' })).toBeVisible();
    const response = page.waitForResponse(`${app}/api/exams/${examId}/publish`);
    await page.getByRole('button', { name: sl.exams.publish, exact: true }).click();
    expect(VersionResponse.parse(await (await response).json())).toEqual({ version: 1 });
    // stand-in: the exam page doesn't show the state or the join code yet
    const detail = await api('professor', 'GET', `/exams/${examId}`, ExamForProfessor);
    expect(detail.exam).toMatchObject({ state: 'scheduled', currentVersion: 1 });
    joinCode = detail.joinCode;
  });

  test('5. Students join', async () => {
    for (const user of students) {
      const page = pages[user];
      expect((await signIn(user)).role).toBe('student');
      // stand-in: the join form on the student home page isn't built yet (review task 9)
      expect(
        await api(user, 'POST', '/exams/join', JoinExamResponse, {
          joinCode,
          enrolmentNo: DEMO_USERS[user].enrolmentNo,
        }),
      ).toEqual({ examId });
      const response = page.waitForResponse(`${app}/api/exams/${examId}`);
      await page.goto(`${app}/exams/${examId}`);
      await expect(page.getByRole('heading', { name: 'Gate exam' })).toBeVisible();

      const openingTime = new Date(T0 + 10 * MIN).toLocaleString('sl', {
        timeZone: 'Europe/Ljubljana',
      });

      await expect(
        page.getByText(sl.student.opensAt.replace('{{time}}', openingTime), { exact: true }),
      ).toBeVisible();

      await expect(page.getByText(sl.student.timeLeft)).not.toBeVisible();

      const detail = ExamDetail.parse(await (await response).json());
      expect(detail.exam.opensAt).toBe(iso(T0 + 10 * MIN));
    }
    await checkStudentResponses();
  });

  test('6. The exam opens', async () => {
    test.setTimeout(120_000);

    await setClock(T0 + 11 * MIN);

    for (const user of students) {
      // The browser clock is deliberately five minutes ahead of the server.
      await contexts[user].clock.setFixedTime(T0 + 16 * MIN);
    }

    for (const user of students) {
      await expect(pages[user].getByRole('heading', { name: 'Sum of digits' })).toBeVisible({
        timeout: 75_000,
      });
      await expect(pages[user].getByText(sl.student.instructions, { exact: true })).toBeVisible();
      await expect(pages[user].getByText(sl.student.tips, { exact: true })).toBeVisible();
      await expect(pages[user].getByText(sl.student.rubric)).toBeVisible();
      await expect(pages[user].getByText(sl.student.nameWarning)).toBeVisible();
      await expect(pages[user].locator('.cm-content')).toContainText('n = int(input())');
      await expect(pages[user].getByRole('button', { name: sl.student.submit })).toBeEnabled();
      await expect(pages[user].getByText('00:59:00', { exact: true })).toBeVisible();
    }
    await checkStudentResponses();
  });

  test('7. Run public tests', () => {
    test.fixme(true, 'needs Run public tests (student-page task 9)');
  });

  test('8. Submit', async () => {
    const taskId = content.tasks[0]!.id;

    for (const user of students) {
      const page = pages[user];

      await page.locator('.cm-content').fill(code[user]);

      const submitUrl = `${app}/api/exams/${examId}/tasks/${taskId}/submissions`;
      const requests: string[] = [];

      if (user === 'student1') {
        await page.route(submitUrl, async (route) => {
          requests.push(route.request().postData() ?? '');

          if (requests.length === 1) {
            // The server stores the submission, but the browser loses the response.
            const firstResponse = await route.fetch();
            expect(firstResponse.ok()).toBe(true);
            await route.abort('failed');
          } else {
            await route.continue();
          }
        });
      }

      page.once('dialog', (dialog) => dialog.accept());

      const response = page.waitForResponse(
        (r) =>
          r.url() === `${app}/api/exams/${examId}/tasks/${taskId}/submissions` &&
          r.request().method() === 'POST',
      );

      await page.getByRole('button', { name: sl.student.submit, exact: true }).click();

      const receipt = Receipt.parse(await (await response).json());
      if (user === 'student1') {
        expect(requests).toHaveLength(2);
        expect(requests[0]).toBe(requests[1]);

        await page.unroute(submitUrl);
      }
      expect(receipt).toMatchObject({
        taskId,
        version: 1,
        late: false,
        sha256: await sha256Hex(code[user]),
        arrivedAt: iso(T0 + 11 * MIN),
      });

      await expect(
        page.getByText(sl.student.submittedAt.replace('{{time}}', '10:11'), { exact: true }),
      ).toBeVisible();

      await expect(page.getByText(receipt.submissionId, { exact: true })).toBeVisible();
      await expect(page.getByText(receipt.sha256, { exact: true })).toBeVisible();
      const mine = await api(user, 'GET', `/exams/${examId}/my-submissions`, MySubmissionsResponse);

      expect(mine.receipts).toHaveLength(1);
      expect(mine.receipts[0]).toEqual(receipt);
      await page.reload();

      await expect(
        page.getByText(sl.student.submittedAt.replace('{{time}}', '10:11'), { exact: true }),
      ).toBeVisible();

      await expect(page.getByText(receipt.submissionId, { exact: true })).toBeVisible();

      await expect(page.getByText(receipt.sha256, { exact: true })).toBeVisible();
    }

    await checkStudentResponses();
  });
  test('8a. Task changes during the exam', async () => {
    test.setTimeout(120_000);

    const professor = pages.professor;
    const student = pages.student1;

    const note = 'The instructions have been clarified.';
    const instructions = `${content.tasks[0]!.instructions} Print only the result.`;
    const studentCode = 'print(42)';

    await expect(student.getByText(sl.student.timeLeft)).toBeVisible();

    await student.locator('.cm-content').fill(studentCode);

    await professor.reload();

    await professor
      .getByRole('textbox', {
        name: sl.exams.fields.instructions,
        exact: true,
      })
      .fill(instructions, { timeout: 10_000 });
    await professor.getByPlaceholder(sl.exams.versionNote).fill(note);

    await professor.getByRole('button', { name: sl.exams.newVersion, exact: true }).click();

    await expect(professor.getByText(`2: ${note}`, { exact: true })).toBeVisible();

    await student.bringToFront();

    await expect(student.getByText(sl.student.taskChanged, { exact: true })).toBeVisible({
      timeout: 75_000,
    });

    await expect(student.getByText(note, { exact: true })).toBeVisible();

    await expect(student.getByText(instructions, { exact: true })).toBeVisible();

    await expect(student.getByText(sl.student.canSubmitAgain, { exact: true })).toBeVisible();

    await expect(student.locator('.cm-content')).toHaveText(studentCode);

    await checkStudentResponses();
  });
  test('9. Close now', async () => {
    const page = pages.professor;
    await setClock(T0 + 12 * MIN);
    await page.reload(); // the page shows "Close now" once it reads the state open
    const response = page.waitForResponse(`${app}/api/exams/${examId}/settings`);
    await page.getByRole('button', { name: sl.exams.closeNow }).click();
    expect(ExamSummary.parse(await (await response).json())).toMatchObject({
      closesAt: iso(T0 + 12 * MIN),
      state: 'open',
    });
    await expect(page.getByText(sl.exams.settingsSaveSuccess)).toBeVisible();
  });

  test('10. The exam closes', async () => {
    await setClock(T0 + 13 * MIN + 1000);
    expect(await api('professor', 'POST', '/test/run-jobs', TestRunJobsResponse)).toMatchObject({
      examsClosed: 1,
    });
    // stand-in: no professor page polls the status yet
    const status = await api('professor', 'GET', `/exams/${examId}/status?since=0`, ExamStatus);
    expect(status.state).toBe('closed');
    expect(status.notices.map((n) => n.kind)).toEqual(['exam_closed']);

    await pages.student1.reload();

    await expect(pages.student1.getByText('00:00:00', { exact: true })).toBeVisible();

    await expect(pages.student1.getByText(sl.student.timeIsUp)).toBeVisible();

    await checkStudentResponses();
  });

  test('11. Hidden-test check', () => {
    test.fixme(
      true,
      'recheck.next answers 501 until student-page task 7, recheck.submit until #46 is merged',
    );
  });

  test('12. AI grading', () => {
    test.fixme(true, 'needs the check results and grading jobs from step 11 (#46)');
  });

  test('13. Review', () => {
    test.fixme(
      true,
      'needs the scores from steps 11 and 12 and the review screen (review task 5, M3)',
    );
  });

  test('14. Release', () => {
    test.fixme(
      true,
      'needs the scores confirmed in step 13 and the Release button (review task 6, M3)',
    );
  });

  test('15. Students see results', () => {
    test.fixme(true, 'needs the release in step 14 and the results page (review task 7, M3)');
  });

  test('16. CSV', () => {
    test.fixme(true, 'from M4; needs the scores confirmed in step 13');
  });
});

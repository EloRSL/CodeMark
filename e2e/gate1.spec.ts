import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  AiStatus,
  ConfirmAllResponse,
  ExamContent,
  ExamDetail,
  ExamForProfessor,
  ExamStatus,
  ExamSummary,
  JoinExamResponse,
  LIMITS,
  Me,
  MyResults,
  MySubmissionsResponse,
  Receipt,
  RecheckSubmitResponse,
  ReleaseResponse,
  ReviewQueue,
  ScoreRecord,
  SubmissionListResponse,
  SubmissionReview,
  TestClockResponse,
  TestRunJobsResponse,
  VersionResponse,
  type DemoUser,
  type ExamSettings,
} from '@codemark/contracts';
import { DEMO_USERS, DEMO_TASKS, DEMO_CODE } from '@codemark/core/demo';
import { expectNoHiddenData, grade, sha256Hex } from '@codemark/core';
import { formatExamDateTime } from '../apps/web/src/modules/exams/dateTime';
import sl from '../apps/web/src/i18n/locales/sl.json' with { type: 'json' };

// The Gate 1 script (docs/gate1.md) with the AI fake and the fake clock (GT-3). The demo users'
// locale is sl, so the screens are found by their Slovenian texts. With GATE1_TARGET=deployed it
// runs on the live site, on the real clock, and checks shapes where the AI is real ("On the
// deployment (M5)"); playwright.config.ts then starts no local servers.

const deployed = process.env.GATE1_TARGET === 'deployed';
const app = deployed ? 'https://codemark.elorsl.workers.dev' : 'http://localhost:5173';
const MIN = 60_000;
const T0 = Date.parse('2026-12-01T09:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const id = () => crypto.randomUUID();
/** A time as a datetime-local field takes it, in Ljubljana time (G5), whatever the computer's zone. */
const ljubljanaInput = (ms: number) =>
  new Date(ms)
    .toLocaleString('sv-SE', { timeZone: 'Europe/Ljubljana' })
    .slice(0, 16)
    .replace(' ', 'T');

// "Sum of digits" from the shared demo data, with new IDs.
let content: ExamContent = {
  schemaVersion: 1,
  tasks: [
    {
      ...DEMO_TASKS.sumOfDigits,
      id: id(),
      criteria: DEMO_TASKS.sumOfDigits.criteria.map((criterion) => ({
        ...criterion,
        id: id(),
      })),
      tests: DEMO_TASKS.sumOfDigits.tests.map((test) => ({
        ...test,
        id: id(),
      })),
    },
  ],
};

const students = ['student1', 'student2', 'student3'] as const satisfies DemoUser[];
const code = DEMO_CODE;
const contexts = {} as Record<DemoUser, BrowserContext>;
const pages = {} as Record<DemoUser, Page>;
// Every response a student receives, kept until checkStudentResponses reads it (GT-2).
const studentBodies: Promise<string>[] = [];
let examId = '';
let joinCode = '';
let settings: ExamSettings;
// Set in step 2; closesAt moves to the "Close now" time in step 9.
let opensAt = 0;
let closesAt = 0;
// The points the professor confirmed in step 13, for the grade checks of steps 15 and 16.
const confirmedPoints = {} as Record<
  (typeof students)[number],
  { criterionId: string; points: number }[]
>;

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

/** The server's clock, from the exam's status: the computer that runs the script may be wrong. */
async function serverNow(user: DemoUser): Promise<number> {
  return Date.parse((await api(user, 'GET', `/exams/${examId}/status`, ExamStatus)).serverTime);
}

/** A time the server set lies between two readings of its clock, give or take `slackMs`. */
function expectBetween(time: string | number, from: number, to: number, slackMs = 1000) {
  const ms = typeof time === 'string' ? Date.parse(time) : time;
  expect(ms).toBeGreaterThanOrEqual(from - slackMs);
  expect(ms).toBeLessThanOrEqual(to + slackMs);
}

/** grade() of the points the professor confirmed in step 13 (steps 15 and 16 on the deployment). */
function gradeOf(user: (typeof students)[number]) {
  const task = content.tasks[0]!;
  const result = grade({
    tasks: [
      {
        taskId: task.id,
        criteria: task.criteria.map((c) => ({ criterionId: c.id, maxPoints: c.maxPoints })),
      },
    ],
    confirmed: confirmedPoints[user].map((score) => ({ taskId: task.id, ...score })),
    adjustments: [],
    criterionAdjustments: [],
    settings,
  });
  // MyResults rounds the percent to 2 decimals.
  return { ...result, percent: Math.round(result.percent * 100) / 100 };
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

const names = {
  student1: DEMO_USERS.student1.name,
  student2: DEMO_USERS.student2.name,
  student3: DEMO_USERS.student3.name,
};

/** Opens a student's submission from the professor's queue; returns what the screen loaded. */
async function openSubmission(user: (typeof students)[number]): Promise<SubmissionReview> {
  const page = pages.professor;
  // the student's row of the queue; its name is followed by the number and the graded count
  const link = page.getByRole('link', { name: new RegExp(`^${names[user]}`) });
  // This student's submission only: a reload of the one opened before can still arrive.
  const submissionId = (await link.getAttribute('href'))!.split('/').pop()!;
  const heading = page.getByRole('heading', { name: new RegExp(`^${names[user]}`) });
  // The screen may have stepped here by itself. A click would then load nothing, and a load still on
  // its way behind the cached submission would be taken for the new one: start from the queue again.
  if (page.url().endsWith(submissionId)) await page.goto(`${app}/exams/${examId}/review`);
  const response = page.waitForResponse((r) =>
    r.url().endsWith(`/api/submissions/${submissionId}/review`),
  );
  await link.click();
  const review = SubmissionReview.parse(await (await response).json());
  expect(review.submission.submissionId).toBe(submissionId);
  await expect(heading).toBeVisible();
  return review;
}

/** Presses the submit button and confirms in the dialog, after checking what the dialog asks. */
const submit = async (page: Page, question: string) => {
  await page.getByRole('button', { name: sl.student.submit, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(question, { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: sl.student.submit, exact: true }).click();
};
/** The professor's link to this run's exam in the exam list. */
const examLink = () => pages.professor.locator(`a[href="/exams/${examId}"]`);

/** The section of one criterion on the professor's submission screen. */
const criterionSection = (name: string) =>
  pages.professor
    .locator('section')
    .filter({ has: pages.professor.getByRole('heading', { name: new RegExp(`^${name}`) }) });

// The real AI never gets a hidden test, so a "1" or a "9" in its reasons is only a number (GT-2).
const withoutReasons = (key: string, value: unknown) => (key === 'reason' ? null : value);

/** GT-2 for everything the students' pages received so far; `content` is the only version. */
async function checkStudentResponses() {
  for (const body of await Promise.all(studentBodies.splice(0))) {
    expectNoHiddenData(deployed ? JSON.parse(body, withoutReasons) : body, content);
  }
}

test.describe.serial('Gate 1', () => {
  test.beforeAll(async ({ browser }) => {
    for (const user of ['professor', ...students] as const) {
      // On the deployment, one video for each person, for the professor (gate1.md).
      contexts[user] = await browser.newContext(
        deployed
          ? { recordVideo: { dir: 'test-results/gate1-video', size: { width: 1280, height: 720 } } }
          : {},
      );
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
    test.skip(
      deployed,
      'The script doesn\'t reset the deployed database (gate1.md, "On the deployment")',
    );
    // The fresh database with the demo seed comes from the webServer in playwright.config.ts.
    await setClock(T0);
  });

  test('1. Professor signs in', async () => {
    expect((await signIn('professor')).role).toBe('professor');
    await expect(pages.professor.getByText(sl.common.demoBanner)).toBeVisible();
  });

  test('2. Create the exam', async () => {
    const page = pages.professor;
    if (deployed) {
      // 2 minutes from the server's now, rounded up to the field's whole minute; open for an hour.
      const date = (await contexts.professor.request.get(`${app}/api/me`)).headers()['date'];
      expect(date, 'the server sends a Date header').toBeTruthy();
      opensAt = Math.ceil((Date.parse(date!) + 2 * MIN) / MIN) * MIN;
      closesAt = opensAt + 60 * MIN;
    } else {
      opensAt = T0 + 10 * MIN;
      closesAt = T0 + 70 * MIN;
    }
    await page.getByRole('button', { name: sl.exams.addExam }).click();
    await page.getByLabel(sl.exams.fields.examTitle, { exact: true }).fill('Gate exam');
    await page.getByLabel(sl.exams.fields.opensAt).fill(ljubljanaInput(opensAt));
    await page.getByLabel(sl.exams.fields.closesAt).fill(ljubljanaInput(closesAt));
    await expect(page.getByLabel(sl.exams.fields.practice)).not.toBeChecked();
    const response = page.waitForResponse(
      (r) => r.url() === `${app}/api/exams` && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: sl.exams.create }).click();
    const exam = ExamSummary.parse(await (await response).json());
    expect(exam).toMatchObject({
      title: 'Gate exam',
      state: 'draft',
      opensAt: iso(opensAt),
      closesAt: iso(closesAt),
      practice: false,
    });
    examId = exam.id;
    // For the clean-up before the hand-in (gate1.md, "On the deployment").
    if (deployed) console.log(`Gate exam ID: ${examId}`);
    // By its ID: the deployment keeps the "Gate exam" of every earlier run.
    await expect(examLink()).toHaveText(/^Gate exam/);
    // the state stands in the link's row
    await expect(pages.professor.locator('tr').filter({ has: examLink() })).toContainText(
      sl.exams.states.draft,
    );
  });

  test('3. Write the task', async () => {
    const page = pages.professor;
    const demo = DEMO_TASKS.sumOfDigits;
    await examLink().click();
    await page.getByRole('button', { name: sl.exams.addTask }).click();
    await page.getByLabel(sl.exams.fields.taskTitle, { exact: true }).fill(demo.title);
    await page.getByLabel(sl.exams.fields.instructions, { exact: true }).fill(demo.instructions);
    await page.getByLabel(sl.exams.fields.tips, { exact: true }).fill(demo.tips);
    await page.locator('.cm-content').fill(demo.starterCode.trimEnd());

    for (const test of demo.tests) {
      await page.getByRole('button', { name: sl.exams.addTest }).click();
      const row = demo.tests.indexOf(test);
      await page.getByLabel(sl.exams.fields.testInput, { exact: true }).nth(row).fill(test.input);
      await page
        .getByLabel(sl.exams.fields.testOutput, { exact: true })
        .nth(row)
        .fill(test.expectedOutput);
      if (test.visibility === 'hidden') {
        await page.getByRole('checkbox', { name: sl.exams.fields.hiddenTest }).nth(row).check();
      }
    }

    // The task starts with one criterion; the others are added.
    for (let row = 1; row < demo.criteria.length; row++) {
      await page.getByRole('button', { name: sl.exams.addCriterion }).click();
    }
    for (const [row, criterion] of demo.criteria.entries()) {
      await page
        .getByLabel(sl.exams.fields.criterionName, { exact: true })
        .nth(row)
        .fill(criterion.name);
      await page
        .getByLabel(sl.exams.fields.criterionKind, { exact: true })
        .nth(row)
        .selectOption(criterion.kind);
      await page
        .getByLabel(sl.exams.fields.criterionPoints, { exact: true })
        .nth(row)
        .fill(String(criterion.maxPoints));
    }

    const saved = page.waitForRequest(
      // with ?rev=, the draft it started from (api.md #14)
      (r) => r.url().startsWith(`${app}/api/exams/${examId}/draft?`) && r.method() === 'PUT',
    );
    await page.getByRole('button', { name: sl.exams.saveDraft }).click();
    // The IDs are the page's: what the students get is what the editor sent.
    const sent = ExamContent.parse((await saved).postDataJSON());
    await expect(page.getByText(sl.exams.saveSuccess)).toBeVisible();
    const withoutIds = (task: ExamContent['tasks'][number]) => ({
      ...task,
      id: undefined,
      criteria: task.criteria.map((criterion) => ({ ...criterion, id: undefined })),
      tests: task.tests.map((test) => ({ ...test, id: undefined })),
    });
    expect(sent.tasks.map(withoutIds)).toEqual([
      withoutIds({ ...demo, starterCode: demo.starterCode.trimEnd() }),
    ]);
    content = sent;
  });

  test('4. Publish', async () => {
    const page = pages.professor;
    const response = page.waitForResponse(`${app}/api/exams/${examId}/publish`);
    await page.getByRole('button', { name: sl.exams.publish, exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: sl.exams.publish, exact: true })
      .click();
    expect(VersionResponse.parse(await (await response).json())).toEqual({ version: 1 });
    const detail = await api('professor', 'GET', `/exams/${examId}`, ExamForProfessor);
    expect(detail.exam).toMatchObject({ state: 'scheduled', currentVersion: 1 });
    joinCode = detail.joinCode;
    settings = detail.settings;
    await expect(page.getByText(joinCode, { exact: true })).toBeVisible();
    await expect(page.getByText(sl.exams.states.scheduled, { exact: true })).toBeVisible();
  });

  test('5. Students join', async () => {
    for (const user of students) {
      const page = pages[user];
      expect((await signIn(user)).role).toBe('student');
      // The home page's join form takes the number from the account, which the seed set.
      await page.getByRole('textbox', { name: sl.accounts.home.joinCode }).fill(joinCode);
      const joined = page.waitForResponse(`${app}/api/exams/join`);
      const response = page.waitForResponse(`${app}/api/exams/${examId}`);
      await page.getByRole('button', { name: sl.accounts.home.join }).click();
      expect((await joined).request().postDataJSON()).toEqual({
        joinCode,
        enrolmentNo: DEMO_USERS[user].enrolmentNo,
      });
      expect(JoinExamResponse.parse(await (await joined).json())).toEqual({ examId });
      await expect(page).toHaveURL(`${app}/exams/${examId}`);
      await expect(page.getByRole('heading', { name: 'Gate exam' })).toBeVisible();

      const openingTime = formatExamDateTime(new Date(opensAt).toISOString(), 'sl'); // #192

      await expect(
        page.getByText(sl.student.opensAt.replace('{{time}}', openingTime), { exact: true }),
      ).toBeVisible();

      await expect(page.getByText(sl.student.timeLeft)).not.toBeVisible();

      const detail = ExamDetail.parse(await (await response).json());
      expect(detail.exam.opensAt).toBe(iso(opensAt));
    }
    await checkStudentResponses();
  });

  test('6. The exam opens', async () => {
    // Deployed: the real opening, then each page's next poll; locally a poll after the clock moves.
    const wait = deployed
      ? opensAt - (await serverNow('student1')) + LIMITS.pollIntervalMs + 15_000
      : 75_000;
    test.setTimeout(wait + 45_000);

    if (!deployed) {
      await setClock(T0 + 11 * MIN);

      for (const user of students) {
        // The browser clock is deliberately five minutes ahead of the server.
        await contexts[user].clock.setFixedTime(T0 + 16 * MIN);
      }
    }

    for (const user of students) {
      await expect(
        pages[user].getByRole('heading', { name: 'Sum of digits' }),
        'the exam opened on the page',
      ).toBeVisible({ timeout: wait });
      await expect(pages[user].getByText(sl.student.instructions, { exact: true })).toBeVisible();
      await expect(pages[user].getByText(sl.student.tips, { exact: true })).toBeVisible();
      await expect(pages[user].getByText(sl.student.rubric)).toBeVisible();
      await expect(pages[user].getByText(sl.student.nameWarning)).toBeVisible();
      await expect(pages[user].locator('.cm-content')).toContainText('n = int(input())');
      await expect(pages[user].getByRole('button', { name: sl.student.submit })).toBeEnabled();
      if (deployed) {
        // The browser keeps the computer's clock; the countdown still follows the server's.
        const before = await serverNow(user);
        // MM:SS under an hour, HH:MM:SS from an hour on
        const shown = await pages[user].getByText(/^(\d\d:)?\d\d:\d\d$/).textContent();
        const after = await serverNow(user);
        const leftMs =
          shown!.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000;
        expectBetween(closesAt - leftMs, before, after, 2000);
      } else {
        await expect(pages[user].getByText('59:00', { exact: true })).toBeVisible();
      }
    }
    await checkStudentResponses();
  });

  test('7. Run public tests', async () => {
    // Deployed, each student's page loads Pyodide from the live runner site, as long as the app allows.
    const wait = deployed ? LIMITS.runnerReadyMs + LIMITS.pyodideLoadMs + 20_000 : 40_000;
    test.setTimeout(deployed ? students.length * wait + 30_000 : 120_000);

    for (const user of students) {
      const page = pages[user];

      await page.locator('.cm-content').fill(code[user]);

      await page.getByRole('button', { name: sl.student.runPublicTests }).click();

      await expect(page.getByText(sl.student.publicTestsNote, { exact: true })).toBeVisible();

      if (user === 'student3') {
        await expect(page.getByText(sl.student.testFailed, { exact: true })).toHaveCount(2, {
          timeout: wait,
        });

        // stderr, the exit code and a timeout are in the second tab
        await page.getByRole('tab', { name: sl.student.programOutput }).click();
        await expect(page.getByText(/SyntaxError/)).toHaveCount(2);
      } else {
        await expect(page.getByText(sl.student.testPassed, { exact: true })).toHaveCount(2, {
          timeout: wait,
        });
      }
    }

    await checkStudentResponses();
  });

  test('7a. Signing out stops a pending submission retry', async ({ page }) => {
    test.skip(deployed, 'The fixed clock and aborted requests are only for local runs');
    await page.clock.setFixedTime(T0 + 16 * MIN);
    await page.goto(`${app}/exams/${examId}`);

    await page
      .getByRole('button', {
        name: sl.accounts.signIn.demoAs.replace('{{name}}', names.student1),
      })
      .click();

    await expect(page).toHaveURL(`${app}/exams/${examId}`);
    await expect(page.locator('header').getByText(names.student1)).toBeVisible();

    const taskId = content.tasks[0]!.id;
    const submitUrl = `${app}/api/exams/${examId}/tasks/${taskId}/submissions`;
    const requests: string[] = [];

    await page.route(submitUrl, async (route) => {
      requests.push(route.request().postData() ?? '');
      await route.abort('failed');
    });

    await page.locator('.cm-content').fill('print(42)');
    await submit(page, sl.student.submitConfirm);

    await expect(page.getByText(sl.student.retryingSubmission)).toBeVisible();
    expect(requests).toHaveLength(1);

    await page.getByRole('button', { name: sl.common.signOut }).click();
    // Without returnTo, so the next user starts on their own home page (#157).
    await expect(page).toHaveURL(`${app}/sign-in`);

    await page
      .getByRole('button', {
        name: sl.accounts.signIn.demoAs.replace('{{name}}', names.student2),
      })
      .click();

    await expect(page.locator('header').getByText(names.student2)).toBeVisible();
    await expect(page).toHaveURL(`${app}/`);

    // Observe the browser beyond the first scheduled submission retry.
    await page.waitForTimeout(LIMITS.submissionRetryDelaysMs[0]! + 500);

    expect(requests).toHaveLength(1);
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

      const response = page.waitForResponse(
        (r) =>
          r.url() === `${app}/api/exams/${examId}/tasks/${taskId}/submissions` &&
          r.request().method() === 'POST',
      );

      const before = deployed ? await serverNow(user) : 0;
      await submit(page, sl.student.submitConfirm);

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
      });
      if (deployed) expectBetween(receipt.arrivedAt, before, await serverNow(user));
      else expect(receipt.arrivedAt).toBe(iso(T0 + 11 * MIN));
      // The arrival time in Ljubljana, as the receipt shows it: 10:11 on the fake clock.
      const submittedAt = sl.student.submittedAt.replace(
        '{{time}}',
        deployed
          ? new Date(receipt.arrivedAt).toLocaleTimeString('sl', {
              timeZone: 'Europe/Ljubljana',
              hour: '2-digit',
              minute: '2-digit',
              hourCycle: 'h23',
            })
          : '10:11',
      );

      const receiptDialog = page.getByRole('dialog', { name: submittedAt });
      await expect(receiptDialog.getByText(receipt.submissionId, { exact: true })).toBeVisible();
      // One task, so the dialog only closes; the receipt opens again from the page.
      await receiptDialog.getByRole('button', { name: sl.student.close }).click();
      await expect(page.getByText(submittedAt, { exact: true })).toBeVisible();

      await page.getByRole('button', { name: sl.student.receipt, exact: true }).click();
      await expect(receiptDialog.getByText(receipt.submissionId, { exact: true })).toBeVisible();
      await expect(receiptDialog.getByText(receipt.sha256, { exact: true })).toBeVisible();
      await receiptDialog.getByRole('button', { name: sl.student.close }).click();
      await expect(page.getByText(sl.student.codeHashUnavailable)).toBeHidden();
      await expect(page.getByText(sl.student.unsubmittedChanges)).toBeHidden();
      await page.locator('.cm-content').fill(`${code[user]}\n# changed`);

      await expect(page.getByText(sl.student.unsubmittedChanges)).toBeVisible();

      await page.locator('.cm-content').fill(code[user]);

      await expect(page.getByText(sl.student.codeHashUnavailable)).toBeHidden();
      await expect(page.getByText(sl.student.unsubmittedChanges)).toBeHidden();
      const mine = await api(user, 'GET', `/exams/${examId}/my-submissions`, MySubmissionsResponse);

      expect(mine.receipts).toHaveLength(1);
      expect(mine.receipts[0]).toEqual(receipt);
      await page.reload();

      await expect(page.getByText(submittedAt, { exact: true })).toBeVisible();

      await page.getByRole('button', { name: sl.student.receipt, exact: true }).click();
      await expect(receiptDialog.getByText(receipt.submissionId, { exact: true })).toBeVisible();

      await expect(receiptDialog.getByText(receipt.sha256, { exact: true })).toBeVisible();
      await receiptDialog.getByRole('button', { name: sl.student.close }).click();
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
    // a published exam opens on its overview
    await professor.getByRole('tab', { name: sl.exams.tasks, exact: true }).click();

    await professor
      .getByRole('textbox', {
        name: sl.exams.fields.instructions,
        exact: true,
      })
      .fill(instructions, { timeout: 10_000 });
    await professor.getByRole('tab', { name: sl.exams.overview.tab, exact: true }).click();
    await professor.getByLabel(sl.exams.versionNote).fill(note);

    await professor.getByRole('button', { name: sl.exams.newVersion, exact: true }).click();

    await expect(professor.getByText(note, { exact: true })).toBeVisible();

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
    if (!deployed) await setClock(T0 + 12 * MIN);
    await page.reload(); // the page shows "Close now" once it reads the state open
    const response = page.waitForResponse(`${app}/api/exams/${examId}/settings`);
    const before = deployed ? await serverNow('professor') : 0;
    // Close now sends the server's time, whatever the browser's clock says.
    await page.getByRole('tab', { name: sl.exams.settings, exact: true }).click();
    await page.getByRole('button', { name: sl.exams.closeNow }).click();
    await page.getByRole('dialog').getByRole('button', { name: sl.exams.closeNow }).click();
    const exam = ExamSummary.parse(await (await response).json());
    expect(exam.state).toBe('open');
    if (deployed) expectBetween(exam.closesAt!, before, await serverNow('professor'));
    else expect(exam.closesAt).toBe(iso(T0 + 12 * MIN));
    closesAt = Date.parse(exam.closesAt!);
    await expect(page.getByText(sl.exams.closingNow_one.replace('{{count}}', '1'))).toBeVisible();
  });

  test('10. The exam closes', async () => {
    if (deployed) {
      // The grace period, then the next cron run (every minute): 2 minutes after "Close now", and a
      // minute more for a late trigger. The state reads closed from the times alone; only the cron's
      // close sends exam_closed.
      const wait = closesAt + LIMITS.graceMs + 2 * MIN - (await serverNow('professor'));
      test.setTimeout(wait + 60_000);
      await expect
        .poll(
          async () =>
            (
              await api('professor', 'GET', `/exams/${examId}/status?since=0`, ExamStatus)
            ).notices.map((n) => n.kind),
          { message: 'the cron closes the exam (exam_closed)', timeout: wait, intervals: [5_000] },
        )
        .toContain('exam_closed');
    } else {
      await setClock(T0 + 13 * MIN + 1000);
      expect(await api('professor', 'POST', '/test/run-jobs', TestRunJobsResponse)).toMatchObject({
        examsClosed: 1,
      });
    }
    // stand-in: no professor page polls the status yet
    const status = await api('professor', 'GET', `/exams/${examId}/status?since=0`, ExamStatus);
    expect(status.state).toBe('closed');
    expect(status.notices.map((n) => n.kind)).toEqual(['exam_closed']);

    await pages.student1.reload();

    await expect(pages.student1.getByText('00:00', { exact: true })).toBeVisible();

    // in the text that tells a screen reader, and after it under the countdown
    await expect(pages.student1.getByText(sl.student.timeIsUp)).toHaveCount(2);
    await expect(pages.student1.getByText(sl.student.timeIsUp).last()).toBeVisible();
    const page = pages.student1;

    const lateCode = `${code.student1}\nprint("late")`;
    const taskId = content.tasks[0]!.id;

    await page.locator('.cm-content').fill(lateCode);

    const response = page.waitForResponse(
      (r) =>
        r.url() === `${app}/api/exams/${examId}/tasks/${taskId}/submissions` &&
        r.request().method() === 'POST',
    );

    await expect(page.getByRole('button', { name: sl.student.submit })).toBeEnabled();

    const before = deployed ? await serverNow('student1') : 0;
    await submit(page, sl.student.submitLateConfirm);

    const receipt = Receipt.parse(await (await response).json());

    expect(receipt).toMatchObject({
      taskId,
      version: 2,
      late: true,
      sha256: await sha256Hex(lateCode),
    });
    if (deployed) expectBetween(receipt.arrivedAt, before, await serverNow('student1'));
    else expect(receipt.arrivedAt).toBe(iso(T0 + 13 * MIN + 1000));

    await page.getByRole('dialog').getByRole('button', { name: sl.student.close }).click();
    await expect(page.getByText(sl.student.submittedLate)).toBeVisible();
    await page.getByRole('button', { name: sl.student.receipt, exact: true }).click();
    await expect(page.getByText(receipt.submissionId, { exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: sl.student.close }).click();

    await checkStudentResponses();

    // The professor's live list has the late submission, waiting for a decision (S31).
    await pages.professor.reload();
    await expect(
      pages.professor.getByRole('row').filter({ hasText: sl.submissions.late.pending }),
    ).toContainText(DEMO_USERS.student1.name);
  });

  test('11. Hidden-test check', async () => {
    // The runner loads Pyodide (from the live runner site when deployed), then runs three submissions.
    // Deployed, the server sandbox may do it, also before this page opens. When it stops halfway,
    // this page takes over at its first poll after sandboxSeenMs (api.md #24 rule 5).
    const wait = deployed
      ? LIMITS.sandboxSeenMs + LIMITS.pollIntervalMs + LIMITS.pyodideLoadMs + 60_000
      : 60_000;
    test.setTimeout(wait + 60_000);
    const page = pages.professor;
    await page.reload(); // the page shows the review button once it reads the state closed
    const submitted = deployed
      ? undefined
      : page.waitForResponse(
          (r) =>
            r.url() === `${app}/api/exams/${examId}/recheck` && r.request().method() === 'POST',
        );
    // The queue reloads once the check is done; then nothing is left unchecked.
    const queue = page.waitForResponse(
      async (r) =>
        r.url().startsWith(`${app}/api/exams/${examId}/review`) &&
        ReviewQueue.parse(await r.json()).notChecked === 0,
    );
    await page.getByRole('button', { name: sl.review.open }).click();
    if (submitted) {
      expect(RecheckSubmitResponse.parse(await (await submitted).json())).toEqual({
        stored: 3,
        gradingJobsQueued: 3,
      });
    }
    await expect(page.getByText(sl.submissions.checkDone)).toBeVisible({ timeout: wait });
    await queue;
    const list = `/exams/${examId}/submissions`;
    const { checkedBy } = await api('professor', 'GET', list, SubmissionListResponse);
    if (deployed) console.log(`Hidden tests checked by: ${checkedBy.join(' and ')}`);
    else expect(checkedBy).toEqual(['browser']);
    // Before AI grading no submission has records, so "Needs review" is empty (api.md #28).
    await page.getByRole('tab', { name: sl.review.filters.all }).click();
    for (const user of students) {
      await expect(
        page
          .getByRole('listitem')
          .filter({ has: page.getByRole('link', { name: new RegExp(`^${names[user]}`) }) }),
      ).toContainText(sl.review.checked);
    }

    // Ana 3 of 3, Bor 2 of 3 with an error as his first failure, Cvetka 0 of 3.
    const expected = { student1: 3, student2: 2, student3: 0 };
    for (const user of students) {
      const { check } = await openSubmission(user);
      expect(check).toMatchObject({ passed: expected[user], total: 3 });
      await expect(
        page.getByText(
          sl.review.check.replace('{{passed}}', `${expected[user]}`).replace('{{total}}', '3'),
        ),
      ).toBeVisible();
      if (user === 'student2') {
        expect(check!.tests.find((t) => !t.passed)).toMatchObject({ exitCode: 1, timedOut: false });
      }
    }
  });

  test('12. AI grading', async () => {
    if (deployed) {
      // The cron grades four submissions a minute (LIMITS.cronRunsPerMinute); gate1.md allows 15 minutes.
      test.setTimeout(17 * MIN);
      // The whole status, so a failure shows why (failed jobs, the daily budget).
      await expect
        .poll(() => api('professor', 'GET', `/exams/${examId}/ai-status`, AiStatus), {
          message: 'grading.aiStatus shows jobsQueued: 0',
          timeout: 15 * MIN,
          intervals: [15_000],
        })
        .toMatchObject({ jobsQueued: 0 });
      await pages.professor.reload();
      // The real AI's points vary: only the shapes and the "runs" points (tests) are fixed.
      const runs = { student1: [3], student2: [2], student3: [1, 0] };
      let suggestedByAi = 0;
      for (const user of students) {
        const review = await openSubmission(user);
        const criteria = content.tasks[0]!.criteria;
        expect(review.scoreRecords).toHaveLength(criteria.length);
        for (const criterion of criteria) {
          const { suggestion } = review.scoreRecords.find((r) => r.criterionId === criterion.id)!;
          if (criterion.kind === 'runs') {
            expect(runs[user], `${user}'s "runs" points`).toContain(suggestion?.points);
          } else if (suggestion) {
            suggestedByAi++;
            // SubmissionReview's schema already checks that the points are at least 0.
            expect(suggestion.points).toBeLessThanOrEqual(criterion.maxPoints);
            expect(suggestion.reason.trim(), `a reason for ${criterion.name}`).not.toBe('');
          } // else it's left for manual grading (the AI's answer failed), which step 13 does
          if (suggestion) {
            await expect(criterionSection(criterion.name).getByLabel(sl.review.points)).toHaveValue(
              String(suggestion.points),
            );
          }
        }
      }
      // A valid answer names every criterion, so manual records mean the AI failed on that
      // submission; a run where it never answered isn't a run with the AI.
      expect(suggestedByAi, 'the AI suggested at least one "ai" criterion').toBeGreaterThan(0);
      return;
    }
    // each submission's first grading, then its repeats up to LIMITS.gradingRounds (S46)
    expect(await api('professor', 'POST', '/test/run-jobs', TestRunJobsResponse)).toMatchObject({
      jobsRun: 3 * LIMITS.gradingRounds,
    });
    // The suggestions of the AI fake, as the screen shows them (docs/gate1.md).
    const suggested = {
      student1: { read: '1', loop: '2', negative: '1', runs: '3' },
      student2: { read: '0.5', loop: '1', negative: '0.5', runs: '2' },
      student3: { read: '0.5', loop: '1', negative: '0.5', runs: '1' },
    };
    const criteria = {
      read: 'Reads the input correctly',
      loop: 'Uses a loop over the digits',
      negative: 'Handles negative numbers',
      runs: 'Runs',
    };
    const page = pages.professor;
    await page.reload(); // the queue shows the AI suggestions
    for (const user of students) {
      const review = await openSubmission(user);
      for (const [key, name] of Object.entries(criteria)) {
        await expect(criterionSection(name).getByLabel(sl.review.points)).toHaveValue(
          suggested[user][key as keyof typeof criteria],
        );
      }
      // Each "ai" suggestion quotes line 1, the first non-empty line.
      for (const record of review.scoreRecords.filter((r) => r.suggestion?.source === 'ai')) {
        expect(record.suggestion!.quotes.map((q) => q.line)).toEqual([1]);
      }
    }
  });

  test('13. Review', async () => {
    const page = pages.professor;
    const acceptAll = async (confirmed: number) => {
      const response = page.waitForResponse((r) => r.url().endsWith('/confirm-all'));
      const button = page.getByRole('button', {
        name: new RegExp(`^(${sl.review.acceptAll}|${sl.review.confirmAndNext})$`),
      });
      const steps = (await button.textContent()) === sl.review.confirmAndNext;
      const url = page.url();
      await button.click();
      expect(ConfirmAllResponse.parse(await (await response).json())).toEqual({ confirmed });
      // with a next submission in the queue, the screen steps on to it
      if (steps) await expect(page).not.toHaveURL(url);
    };
    const criteria = content.tasks[0]!.criteria;
    /**
     * Gives 0 to each record the AI left for manual grading (only the real AI does), then Accept all
     * confirms the rest. `changed` holds the points the professor already confirmed.
     */
    const confirmRest = async (
      user: (typeof students)[number],
      records: ScoreRecord[],
      changed: Record<string, number> = {},
    ) => {
      const open = records.filter((r) => !(r.criterionId in changed));
      const manual = open.filter((r) => r.suggestion === null);
      if (!deployed) expect(manual, 'the AI fake suggests every criterion').toEqual([]);
      for (const record of manual) {
        const section = criterionSection(criteria.find((c) => c.id === record.criterionId)!.name);
        await section.getByLabel(sl.review.points).fill('0');
        await section.getByLabel(sl.review.comment).fill('Graded manually in the gate run.');
        const response = page.waitForResponse((r) =>
          r.url().endsWith(`/score-records/${record.id}/confirm`),
        );
        // leaving the criterion stores it
        await section.getByLabel(sl.review.comment).blur();
        expect(ScoreRecord.parse(await (await response).json())).toMatchObject({
          state: 'confirmed',
          points: 0,
        });
      }
      await acceptAll(open.length - manual.length);
      confirmedPoints[user] = records.map((r) => ({
        criterionId: r.criterionId,
        points: changed[r.criterionId] ?? r.suggestion?.points ?? 0,
      }));
    };

    await confirmRest('student1', (await openSubmission('student1')).scoreRecords);

    const bor = (await openSubmission('student2')).scoreRecords;
    const loopId = criteria.find((c) => c.name === 'Uses a loop over the digits')!.id;
    const loop = criterionSection('Uses a loop over the digits');
    await loop.getByLabel(sl.review.points).fill('2');
    await loop
      .getByLabel(sl.review.comment)
      .fill('Correct loop; negative numbers are scored separately.');
    const confirmed = page.waitForResponse((r) => r.url().endsWith('/confirm'));
    await loop.getByLabel(sl.review.comment).blur();
    const record = ScoreRecord.parse(await (await confirmed).json());
    expect(record).toMatchObject({
      state: 'confirmed',
      points: 2,
      comment: 'Correct loop; negative numbers are scored separately.',
    });
    // Accept all confirms the others; the reload after it brings the history.
    const reloaded = page.waitForResponse(
      (r) => r.url().endsWith('/review') && r.url().includes('/api/submissions/'),
    );
    await confirmRest('student2', bor, { [loopId]: 2 });
    const { history } = SubmissionReview.parse(await (await reloaded).json());
    // Newest first: the AI suggested its points (1 with the fake, step 12), then the professor
    // confirmed 2 with the comment.
    const aiPoints = bor.find((r) => r.criterionId === loopId)!.suggestion?.points ?? null;
    expect(history.filter((h) => h.scoreRecordId === record.id)).toEqual([
      expect.objectContaining({
        oldState: 'suggested',
        newPoints: 2,
        newState: 'confirmed',
        actorName: DEMO_USERS.professor.name,
        note: 'Correct loop; negative numbers are scored separately.',
      }),
      expect.objectContaining({ newPoints: aiPoints, newState: 'suggested', actorName: 'AI' }),
    ]);

    await confirmRest('student3', (await openSubmission('student3')).scoreRecords);

    // Every record is confirmed: nothing needs review, and "All" shows each student graded.
    await expect(page.getByText(sl.review.empty)).toBeVisible();
    await page.getByRole('tab', { name: sl.review.filters.all }).click();
    for (const user of students) {
      await expect(
        page
          .getByRole('listitem')
          .filter({ has: page.getByRole('link', { name: new RegExp(`^${names[user]}`) }) }),
      ).toContainText(sl.review.gradedCount.replace('{{graded}}', '1').replace('{{total}}', '1'));
    }
  });

  test('14. Release', async () => {
    test.setTimeout(LIMITS.pollIntervalMs + 30_000); // it waits for the students' next poll
    const page = pages.professor;
    const response = page.waitForResponse(`${app}/api/exams/${examId}/release`);
    const before = deployed ? await serverNow('professor') : 0;
    await page.getByRole('button', { name: sl.review.release }).click();
    await page.getByRole('dialog').getByRole('button', { name: sl.review.release }).click();
    const { releasedAt } = ReleaseResponse.parse(await (await response).json());
    if (deployed) expectBetween(releasedAt, before, await serverNow('professor'));
    else expect(releasedAt).toBe(iso(T0 + 13 * MIN + 1000));
    const time = formatExamDateTime(releasedAt, 'sl');
    await expect(page.getByText(sl.review.releasedAt.replace('{{time}}', time))).toBeVisible();
    await expect(page.getByRole('button', { name: sl.review.release })).not.toBeVisible();

    // Each student's next poll (every LIMITS.pollIntervalMs, all three at once) has results_released.
    const polls = students.map((user) =>
      pages[user].waitForResponse(
        async (r) =>
          r.url().startsWith(`${app}/api/exams/${examId}/status`) &&
          ExamStatus.parse(await r.json()).state === 'released',
        { timeout: LIMITS.pollIntervalMs + 10_000 },
      ),
    );
    for (const poll of polls) {
      const status = ExamStatus.parse(await (await poll).json());
      expect(status.notices.map((n) => n.kind)).toContain('results_released');
    }
    await checkStudentResponses();
  });

  test('15. Students see results', async () => {
    // docs/gate1.md, "Expected results (step 15)": Bor has 5 after the professor's change in step 13.
    // On the deployment, grade() of the points confirmed in step 13.
    const expected = deployed
      ? {
          student1: gradeOf('student1'),
          student2: gradeOf('student2'),
          student3: gradeOf('student3'),
        }
      : ({
          student1: { total: 7, percent: 100, grade: 10 },
          student2: { total: 5, percent: 71.43, grade: 8 },
          student3: { total: 3, percent: 42.86, grade: 5 },
        } as const);
    const number = (n: number) => new Intl.NumberFormat('sl').format(n);

    for (const user of students) {
      const page = pages[user];
      const response = page.waitForResponse(`${app}/api/exams/${examId}/my-results`);
      await page.getByRole('link', { name: sl.results.open }).click();
      const text = await (await response).text();
      const { total, percent, grade } = expected[user];
      // Locally this checks gradeOf, which the deployed run relies on, against the table.
      expect(gradeOf(user)).toMatchObject({ total, percent, grade });
      const results = MyResults.parse(JSON.parse(text));
      expect(results).toMatchObject({ released: true, total, max: 7, percent, grade });
      // The released points are the ones the professor confirmed.
      expect(
        results.tasks[0]!.criteria.map(({ criterionId, points }) => ({ criterionId, points })),
      ).toEqual(expect.arrayContaining(confirmedPoints[user]));
      // Only the released points, reasons and comments: no suggestion and no quote.
      expect(text).not.toMatch(/"(suggestion|quotes)"/);

      await expect(page.getByText(sl.results.label)).toBeVisible();
      await expect(
        page.getByText(sl.results.grade.replace('{{grade}}', String(grade)), { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(
          sl.results.total
            .replace('{{total, number}}', number(total))
            .replace('{{max, number}}', number(7))
            .replace('{{percent, number}}', number(percent)),
          { exact: true },
        ),
      ).toBeVisible();
    }

    // Bor sees the professor's 2 of 2 and comment for the loop.
    const loop = pages.student2.getByRole('row').filter({ hasText: 'Uses a loop over the digits' });
    await expect(loop).toContainText(
      sl.results.points.replace('{{points, number}}', '2').replace('{{max, number}}', '2'),
    );
    await expect(loop).toContainText('Correct loop; negative numbers are scored separately.');
    await checkStudentResponses();
  });

  test('16. CSV', async () => {
    const page = pages.professor;
    await page.goto(`${app}/exams/${examId}`);
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: sl.exams.downloadCsv }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    // api.md #19: a byte order mark, ";" between values, "\r\n" after each row, a decimal comma.
    const [header, ...rows] = csv
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split('\r\n')
      .map((row) => row.split(';'));
    expect(header).toEqual([
      'Vpisna številka',
      'Ime',
      'Sum of digits',
      'Skupaj',
      'Največ',
      'Odstotek',
      'Ocena',
    ]);
    // By enrolment number: the number, the total and the grade. Deployed, the rule of step 15.
    const decimal = (n: number) => n.toFixed(2).replace('.', ',');
    expect(rows.map((row) => [row[0], row[3], row[6]])).toEqual(
      deployed
        ? students.map((user) => {
            const { total, grade } = gradeOf(user);
            return [DEMO_USERS[user].enrolmentNo, decimal(total), String(grade)];
          })
        : [
            ['63240001', '7,00', '10'],
            ['63240002', '5,00', '8'],
            ['63240003', '3,00', '5'],
          ],
    );
  });
});

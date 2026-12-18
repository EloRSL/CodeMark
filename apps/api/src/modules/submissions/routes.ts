import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { implement } from '../../http/registry';
import { decideLate } from './late';
import { listSubmissions } from './list';
import { submitRecheck } from './recheck';
import { nextRecheck } from './recheck-next';
import { createSubmission, listMyReceipts } from './service';

export function submissionRoutes(app: Hono<AppEnv>): void {
  // 6. The response is only the receipt (S20).
  implement(app, 'submissions.create', async ({ db, user, examId, params, body, now }) =>
    createSubmission(db, { examId, taskId: params.taskId, studentId: user.id, body, now }),
  );
  implement(app, 'submissions.mine', async ({ db, user, examId }) =>
    listMyReceipts(db, examId, user.id),
  );
  implement(app, 'submissions.list', async ({ db, examId }) => listSubmissions(db, examId));
  implement(app, 'submissions.lateDecision', async ({ db, user, params, body, now }) =>
    decideLate(db, { submissionId: params.submissionId, professorId: user.id, body, now }),
  );
  implement(app, 'recheck.next', async ({ db, examId, query, now }) =>
    nextRecheck(db, examId, query.limit, now),
  );
  implement(app, 'recheck.submit', async ({ db, user, examId, body, now }) =>
    submitRecheck(db, { examId, professorId: user.id, body, now }),
  );
}

import { DEMO_USERS } from '@codemark/core';
import type { Hono } from 'hono';
import type { AppEnv } from '../../http/context';
import { ApiError } from '../../http/errors';
import { implement } from '../../http/registry';
import { replaceClassList } from './classList';
import { finishSignIn, startSignIn } from './oauth';
import {
  createSession,
  endSession,
  finishExam,
  getMe,
  joinExam,
  updateMe,
  updateMember,
} from './service';

/** api.md #1 to #9 and #34. */
export function accountRoutes(app: Hono<AppEnv>): void {
  implement(app, 'auth.start', async ({ c, params, query }) =>
    startSignIn(c, params.provider, query.returnTo),
  );

  implement(app, 'auth.callback', async ({ c, params }) => finishSignIn(c, params.provider));

  implement(app, 'auth.demo', async ({ c, db, env, body }) => {
    if (env.DEMO_MODE !== 'true') throw new ApiError('DEMO_DISABLED', 'Demo sign-in is off');
    const me = await getMe(db, DEMO_USERS[body.user].id);
    if (!me) throw new ApiError('NOT_FOUND', 'The demo user is missing; run pnpm db:reset');
    await createSession(c, me.id);
    return me;
  });

  implement(app, 'auth.logout', async ({ c }) => {
    await endSession(c);
    return { ok: true as const };
  });

  implement(app, 'me.get', async ({ user }) => user);

  implement(app, 'me.update', async ({ db, user, body }) => updateMe(db, user.id, body));

  implement(app, 'exams.join', async ({ db, user, body, now }) => joinExam(db, user, body, now));

  implement(app, 'exams.classList', async ({ db, examId, body }) =>
    replaceClassList(db, examId, body),
  );

  implement(app, 'members.update', async ({ db, examId, params, body }) =>
    updateMember(db, examId, params.userId, body),
  );

  implement(app, 'exams.finish', async ({ db, membership, now }) =>
    finishExam(db, membership, now),
  );
}

import { DEFAULT_SETTINGS, type ExamContent } from '@codemark/contracts';
import { DEMO_TASKS } from './tasks';
import { DEMO_USERS } from './users';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const DEMO_EXAM_IDS = {
  demo: '00000000-0000-4000-8000-000000000101',
  practice: '00000000-0000-4000-8000-000000000102',
  closed: '00000000-0000-4000-8000-000000000103',
};

export function demoExams(r: number) {
  const shared = {
    phase: 'published' as const,
    currentVersion: 1,
    settings: DEFAULT_SETTINGS,
    createdBy: DEMO_USERS.professor.id,
    releasedAt: null,
  };

  return [
    {
      ...shared,
      id: DEMO_EXAM_IDS.demo,
      title: 'Demo exam',
      joinCode: 'DEMO-2026',
      practice: false,
      opensAt: r,
      closesAt: r + 2 * HOUR,
      closedAt: null,
      createdAt: r,
      updatedAt: r,
      draft: {
        schemaVersion: 1,
        tasks: [DEMO_TASKS.sumOfDigits, DEMO_TASKS.countVowels],
      } satisfies ExamContent,
    },
    {
      ...shared,
      id: DEMO_EXAM_IDS.practice,
      title: 'Practice',
      joinCode: 'PRACTICE',
      practice: true,
      opensAt: r - DAY,
      closesAt: null,
      closedAt: null,
      createdAt: r - DAY,
      updatedAt: r - DAY,
      draft: {
        schemaVersion: 1,
        tasks: [DEMO_TASKS.hello],
      } satisfies ExamContent,
    },
    {
      ...shared,
      id: DEMO_EXAM_IDS.closed,
      title: 'Closed exam',
      joinCode: 'CLOSED-2026',
      practice: false,
      opensAt: r - 3 * HOUR,
      closesAt: r - HOUR,
      closedAt: r - HOUR + MINUTE,
      createdAt: r - 3 * HOUR,
      updatedAt: r - HOUR + MINUTE,
      draft: {
        schemaVersion: 1,
        tasks: [DEMO_TASKS.sumOfDigits],
      } satisfies ExamContent,
    },
  ];
}

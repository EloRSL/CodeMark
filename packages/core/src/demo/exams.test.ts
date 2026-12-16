import { describe, expect, it } from 'vitest';
import { demoExams } from './exams';

const r = Date.parse('2026-12-01T09:00:00.000Z');
const minute = 60_000;
const hour = 60 * minute;

describe('demo exams', () => {
  it('assigns the documented tasks to each exam', () => {
    const exams = demoExams(r);

    expect(
      exams.map((exam) => ({
        title: exam.title,
        tasks: exam.draft.tasks.map((task) => task.title),
      })),
    ).toEqual([
      {
        title: 'Demo exam',
        tasks: ['Sum of digits', 'Count vowels'],
      },
      {
        title: 'Practice',
        tasks: ['Hello'],
      },
      {
        title: 'Closed exam',
        tasks: ['Sum of digits'],
      },
    ]);
  });

  it('sets the creation and update timestamps', () => {
    expect(
      demoExams(r).map((exam) => ({
        title: exam.title,
        createdAt: exam.createdAt,
        updatedAt: exam.updatedAt,
      })),
    ).toEqual([
      {
        title: 'Demo exam',
        createdAt: r,
        updatedAt: r,
      },
      {
        title: 'Practice',
        createdAt: r - 24 * hour,
        updatedAt: r - 24 * hour,
      },
      {
        title: 'Closed exam',
        createdAt: r - 3 * hour,
        updatedAt: r - hour + minute,
      },
    ]);
  });
});

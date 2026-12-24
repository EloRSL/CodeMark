import { expect, it } from 'vitest';
import { DEMO_USERS } from './users';

it('gives the demo accounts the addresses of docs/demo-data.md, which nobody can own', () => {
  expect(Object.values(DEMO_USERS).map((user) => user.email)).toEqual([
    'professor@demo.invalid',
    'ana@demo.invalid',
    'bor@demo.invalid',
    'cvetka@demo.invalid',
  ]);
});

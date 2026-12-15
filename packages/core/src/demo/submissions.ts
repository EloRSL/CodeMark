import { DEMO_USERS } from './users';

const MINUTE = 60_000;

export const DEMO_CODE = {
  student1: 'n = int(input())\nprint(sum(int(d) for d in str(abs(n))))\n',
  student2: 'n = int(input())\ntotal = 0\nfor d in str(n):\n    total += int(d)\nprint(total)\n',
  student3:
    'n = int(input())\ntotal = 0\nfor d in str(abs(n))\n    total += int(d)\nprint(total)\n',
  student2Fixed:
    'n = abs(int(input()))\ntotal = 0\nfor d in str(n):\n    total += int(d)\nprint(total)\n',
};

export const DEMO_SUBMISSION_IDS = {
  ana: '00000000-0000-4000-8000-000000000501',
  bor: '00000000-0000-4000-8000-000000000502',
  cvetka: '00000000-0000-4000-8000-000000000503',
  borLate: '00000000-0000-4000-8000-000000000504',
};

export const DEMO_SUBMISSIONS = [
  {
    id: DEMO_SUBMISSION_IDS.ana,
    studentId: DEMO_USERS.student1.id,
    code: DEMO_CODE.student1,
    sha256: 'bd191dbe4bc2dd7eafc1246739b3917c219b41c0f56288377205ccf7a9b12724',
    arrivedOffsetMs: -70 * MINUTE,
  },
  {
    id: DEMO_SUBMISSION_IDS.bor,
    studentId: DEMO_USERS.student2.id,
    code: DEMO_CODE.student2,
    sha256: '585dac4fbf871ad09fbba9eb0b3face8f00f5723576373481ab97bcc4c7fcba3',
    arrivedOffsetMs: -65 * MINUTE,
  },
  {
    id: DEMO_SUBMISSION_IDS.cvetka,
    studentId: DEMO_USERS.student3.id,
    code: DEMO_CODE.student3,
    sha256: '0906736c01782635b4b46cb35a078c49333828fec731381c8438481f08b4e704',
    arrivedOffsetMs: -62 * MINUTE,
  },
  {
    id: DEMO_SUBMISSION_IDS.borLate,
    studentId: DEMO_USERS.student2.id,
    code: DEMO_CODE.student2Fixed,
    sha256: 'f9c3c8aebaa3db6dea2fa3664dfae4353d465b49f5f30be5328d8d209582d613',
    arrivedOffsetMs: -55 * MINUTE,
  },
];

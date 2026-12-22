
### Enrolment number asked again after a refusal
- Where: `StudentHomePage.tsx` in `apps/web/src/modules/accounts/`.
- What: When `exams.join` answers `ENROLMENT_NOT_LISTED` or `ENROLMENT_TAKEN`, the join form shows the field again with the account's number.
- Differs from docs: `flows.md` section 3 asks for the number only while the account has none. A student with a wrong number could not join at all.
- Added: 2026-12-22, pull request #191

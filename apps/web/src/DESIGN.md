# CodeMark web design

How every screen of `apps/web` looks. Read it before you build or change a screen, together with `docs/roles/frontend.md` (what a redesign must keep) and `docs/review.md` section 4 ("Screens and texts"). Where this file and a doc disagree, the doc wins (`docs/conventions.md` section 3).

## 1. The design in Figma

**Link:** [CodeMark – frontend prototipi, page "A : NEW"](https://www.figma.com/design/tbMBlr3YADLvsnCsEmxvGE/?node-id=133-4)

- **Page "A : NEW"** is the design. The other pages ("A : MAIN", "B, C") are older drafts: don't build from them.
- **Where this file and a frame differ, this file wins.** Issue #235 changed the look (flat sections, plain status text, one type scale), and the frames aren't redrawn yet.
- **One frame per screen state.** Frame names start with the screen's code and say the state, for example `A3 · Študentski izpit (pred preverjanjem)` and `A3 · Študentski izpit (po preverjanju)`. A0 is the exam list, A1 sign-in, A2 the exam editor and the professor's live exam, A3 the student's exam, A4 review, A5 the student's home, the results and the detail of one task, A6 members, A7 the shared states (loading, empty, error, warnings).
- **Frames are 1440 wide (most 900 high) and 1 Figma pixel is 1 CSS pixel.** Read sizes, gaps and colours in Dev Mode (or select a layer and read the right panel); don't measure from a screenshot.
- **Frame A1 has a GIF.** The "Animacija (GIF)" layer in `A1 · Prijava` is only a preview of the sign-in demo, so the design shows it. Don't build the GIF: the app builds the animation itself (section 8). Keep the layer in Figma.
- **Texts in Figma are examples.** The app's texts come from `src/i18n/locales/sl.json` and `en.json`. Where the two differ, the locale files win.
- **Arrows between frames** (Prototype tab) show where each button leads.
- The link opens for everyone with view access. If it asks you for access, tell lukaazman.

## 2. Colours

Only these colours, only through the tokens in `src/index.css`. No hex value, `rgb()` or Tailwind palette colour (`blue-700`, `amber-100`) in a component.

| Token (Tailwind class)          | Hex                  | Use                                                                 |
| ------------------------------- | -------------------- | ------------------------------------------------------------------- |
| `primary`                       | `#1E7F4F`            | primary button, active tab, focus ring, check mark                  |
| `primary-hover`                 | `#17663F`            | text on `accent`, outline button, links, hover of `primary`         |
| `accent`                        | `#E3F3EA`            | selected row, hover of a row that opens a page                      |
| `secondary`                     | `#F2F9F5`            | light selection background                                          |
| `foreground`                    | `#14231C`            | text; dialog overlay at 45 %                                        |
| `muted-foreground`              | `#55655D`            | secondary text, header icons, hints                                 |
| `border`                        | `#D5DED9`            | lines between the editor's sections (`SectionCard`), button borders |
| `input`                         | `#7B8781`            | field and outline button borders, 3:1 on white (WCAG 1.4.11)        |
| `background`                    | `#F7F9F8`            | page background of professor screens                                |
| `card`, `popover`               | `#FFFFFF`            | header, fields, dialogs, the student's exam page                    |
| `destructive`, `destructive-bg` | `#B42318`, `#FEF1F0` | errors, failed test                                                 |
| `warning`, `warning-bg`         | `#8A4B00`, `#FFF1D6` | warnings, "Draft" badge, Demo banner, "late"                        |
| `muted`, `disabled-foreground`  | `#E8EDEA`, `#7B8781` | disabled button, hover of an outline button, task tab strip         |

Python syntax colours (a CodeMirror `HighlightStyle` in `src/lib/editor/CodeEditor.tsx`, which also sets `font-mono`): comment `#55655D`, string `#17663F`, keyword `#7A3E9D`, number and `True`/`False` `#8A4B00`, function call `#1D5FA7`. Each passes 4.5:1 on white and on `background`.

No dark mode.

## 3. Type

- **Figtree** for all text (`font-sans`), **IBM Plex Mono** for code, test input and output, IDs and hashes (`font-mono`). Both come from `@fontsource` packages in the build; never a font from another site.
- Weights: 400, 600 and 700 for Figtree; 400 and 500 for IBM Plex Mono.

| Role                                                     | Size / weight                      |
| -------------------------------------------------------- | ---------------------------------- |
| Page title, grade on the results page                    | 28 (`text-[28px]`) / 700; grade 48 |
| Exam header, task title, dialog and editor section title | `text-xl` (20) / 700               |
| Other section titles, instructions, body, field, button  | `text-base` or `text-sm`           |
| Table head, hint, meta text, badge, code and test input  | `text-sm` / `text-xs`              |

Only the Tailwind steps `text-xs`, `text-sm`, `text-base`, `text-xl`, `text-[28px]` and larger: no 11, 13 or 15 px.

No uppercase labels with letter spacing, no italics for emphasis.

## 4. Space, size, radius

- 4 px grid. Use only 4, 6, 8, 10, 12, 16, 20, 24, 28 and 32. The component sizes in section 5 (5, 9 and 14 in badges, buttons, fields and alerts) are exceptions.
- Header: 60 high, padding 0 24, gap 16, bottom border, white.
- A page's content starts at the left, at most 1200 wide, with 24 between its sections. Only the preview is centred (960).
- Sections are flat: 20 above the title (`PANEL`, `Card`), no box, fill, rounded frame or line (#241). The one exception is the task editor: `SectionCard` has a line between its sections.
- The exam list is one table (`ExamTable`): title, state, day, time (#241). The whole row opens the exam. The professor sorts by a click on the title or day head, and a closed exam says "Za oceniti".
- Table: no lines. The head row is `muted` with 14 / 600 `foreground`; rows are `card` and `secondary` in turn (`STRIPED` for a list that is not a table), 12 above, below and at the sides.
- Radius: 5 checkbox (`rounded-sm`), 8 buttons, fields, alerts and code (`rounded-lg`), 10 top corners of a task tab (`rounded-t-[10px]`), 16 dialogs (`rounded-2xl`).
- No shadows. Space and tint separate things; lines only as said above.

## 5. Components

All in `src/components/ui/`, one file each, shadcn style (`cva` variants, `cn`); only `DemoBanner` lives in `src/lib/` and `SectionCard` in `src/modules/exams/`. `TaskTabs` and `CodeBlock` say how those parts look; they aren't components of their own yet. Add a shadcn primitive with `npx --yes shadcn@4.23.0 add <component>` inside `apps/web`. Before you add one, check that it or a shadcn primitive doesn't exist already. A component that isn't in this table comes when two screens need it, not before.

| Component             | How it looks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`              | Variants: `default` (filled `primary`, white text), `outline` (white, `input` border), `secondary` (white, `border`), `ghost` (no background, `muted-foreground`), `link` (`primary-hover`), `destructive` (white, `destructive` border and text: the confirm button of an action that loses something); disabled is `muted` with `disabled-foreground`. One `default` button per screen: the page's main action. Default size: padding 9 14, 14 / 600, icon 16. Small: padding 6 10, icon 14. An icon always comes with a word. |
| `Badge`               | The state as plain text, no pill: draft and closed (and released) `muted-foreground`, open `primary-hover` 600, late `warning` 600.                                                                                                                                                                                                                                                                                                                                                                                              |
| `Input`, `Textarea`   | Padding 9 12, radius 8, border `input`, 14. Code in a field: mono 13 with syntax colours. Focus: 2 px `ring`.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Field`               | Label `text-sm` / 600 above the field, gap 6. The error goes under the field, `text-sm` `destructive`, linked with `aria-describedby`; the field shows a red focus ring while it is wrong.                                                                                                                                                                                                                                                                                                                                       |
| `Checkbox`            | 20 × 20, radius 5; off: `muted-foreground` border; on: `primary` with a 14 px check.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `Alert`               | Padding 10 14, radius 8, 16 icon and 14 / 600 text. Error `destructive` on `destructive-bg` with a warning icon, warning `warning` on `warning-bg`, success `primary-hover` on `accent` with a check. API errors through `t(errorKey(e))`.                                                                                                                                                                                                                                                                                       |
| `Dialog`              | Width 480, padding 28, gap 16, radius 16, white, centred. Overlay `foreground` at 45 %. Title 20 / 700, text 14. Buttons on the right, gap 12, the primary one last. Radix Dialog: focus stays inside, Esc closes.                                                                                                                                                                                                                                                                                                               |
| `Card`, `SectionCard` | As in section 4. `SectionCard` has its title without a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Tabs`                | 14, the active tab 600 with a 2 px `primary` bottom line. Radix Tabs; the content under them shows its focus with a 2 px `ring` inside its edge.                                                                                                                                                                                                                                                                                                                                                                                 |
| `TaskTabs`            | Strip `muted`; tab 38 high, padding 0 12, top corners 10, 56 to 240 wide, long names cut with an ellipsis. Active tab white, its number `primary-hover` 700. A submitted task shows a `primary` check.                                                                                                                                                                                                                                                                                                                           |
| `CodeBlock`           | Read-only code: padding 12 16, radius 8, mono 13, line numbers `muted-foreground`, gap 16. A student's code is shown only in CodeMirror (SEC-9).                                                                                                                                                                                                                                                                                                                                                                                 |
| `TestCase`            | Padding 6 12, radius 8. Passed: white, `primary` circle check. Failed: `destructive-bg`, `destructive` circle cross, the actual output in `destructive`. The input has its own line; from 640 px up the two outputs stand side by side under it. A value is shown as it is, without quotes; no output says "(brez izpisa)". Never a function call.                                                                                                                                                                               |
| `Details`             | A part that folds: a caret that turns, then the line that opens it. Never the browser's own triangle.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `AppHeader`           | Logo, "Nazaj" when there is a way back, the page or exam title 14 / 600, the page's buttons on the right, then the user's name as plain text, "SL · EN", "Odjava". Below 1024 px the title and the buttons each get a row of their own.                                                                                                                                                                                                                                                                                          |
| `DemoBanner`          | Full-width strip above the header on every screen, `warning-bg`, 13 `warning`, centred.                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Icons:** `@phosphor-icons/react`, the same icons as the design (regular weight, the default), at the size and colour the design shows, and only where the design has one. Import each icon from its own file, never from the package root, which loads every icon in every test file: `import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft';` (the name ending in `Icon` is the current one). A Figma layer `Icon/user-circle` is the file `UserCircle` and the component `UserCircleIcon`; PascalCase the name after `Icon/`: `Plus`, `MinusCircle`, `PencilSimple`, `Copy`, `Eye`, `ListBullets`, `ArrowLeft`, `CaretLeft` / `CaretRight` / `CaretDown`, `SignOut`, `Globe`, `UserCircle`, `Check`, `CheckCircle`, `XCircle`, `Warning`, `Play`, `PaperPlaneRight`, `FloppyDisk`, `DownloadSimple`, `Clock`. Never draw an icon by hand or take a look-alike from another set.

Google and GitHub sign-in are two equal `outline` buttons with the real marks, 16 px: Google's "G" in its four colours on white, as [its rules](https://developers.google.com/identity/branding-guidelines) ask, drawn in `SignInPage.tsx` because Phosphor has only an outline, and the filled `GithubLogo`.

**Logo:** the mark (a green "C" with a check, 28 px) as inline SVG, then "CodeMark" as text, 20 / 700, 8 px apart.

## 6. Screen layouts

- The app fills the window. Columns have a `max-width`, never a fixed width.
- A list whose rows open a page (the exam list) is a table: the whole row is the link, with an `accent` fill on hover. Lists and settings keep a `max-width` and start at the left.
- Exam editor: exam header (title, state, buttons on the right), tabs, task list on the left (300), sections on the right.
- Programming language of a task (S55): one card per language above the title, 112 × 84, a 32 px logo over the name; the chosen one on `accent` with a 2 px `primary` border. A note under them says that it holds for this task only, or that a published task keeps its language. The task list names it after the number of tests.
- Tests section of the editor: one row per test, the first element is the "Remove" button (small ghost, minus-circle icon), then the input, the expected output and the "hidden test" checkbox, so the remove button is not next to the checkbox. The column heads start over the fields; the checkbox and its head are centred in their column; the space over "Remove" stays empty. The fields fill the row. In the scoring section the points number is right-aligned inside its 64-wide field.
- **The exam header is sticky** on every A2 screen that has it (edit, publish, settings, closed exam, S3, S11, S44, S45): the row with the exam title, the status and the buttons (Save draft, Preview, Publish and the rest) stays at the top of the window while the page scrolls, so the professor never scrolls back up to confirm. `sticky top-0`, white `card` background with the bottom border, above the content (`z-10`). The app header above it scrolls away; the tabs scroll with the page. At 375 px the buttons wrap under the title, and the row stays sticky. Other sticky parts start below it, and the page has a `scroll-padding-top` of its height, so a focused field is never hidden behind it. The errors of the editor's requests show in this sticky part, under the buttons, and "Osnutek je shranjen." (on a published exam, that students see the changes with the next version) is a plain 14 `primary-hover` text left of the buttons, so both are seen wherever the page is scrolled and a save by itself never moves the page.
- Student's exam: white page; task column on the left (540: task navigation, title, instructions, example, hints, scoring), editor on the right under a sticky toolbar, results and program output in tabs below it. The toolbar has the two buttons and then a short text, never higher than they are, so neither a submission nor typing moves the code: first when a submission counts, later "Oddano ob …" with "Potrdilo", which opens the receipt, and "Neoddane spremembe". The editor is 200 to 384 high, as the window allows, so the results are in view on a small laptop. On a phone the toolbar sticks to the bottom.
- **Time left** is in the app header on the student's exam page, next to "Zaključi izpit", so it is seen on every task. Below 1024 px the two have a row of their own.
- **Task picker** (the "Naloga 2" button between "Nazaj" and "Naprej"): the popup is a single column of tasks (title and state under it), as wide as the button, not a grid.
- Review: students with their tasks on the left (filters "Čaka", "Novo", "Končano", "Vse" in one row; only the open task is on `accent`), code and criteria (points and reason) on the right, the tests folded under the criteria, the total and the primary button at the bottom. A line the AI quotes has the `warning-bg` background and a 3 px `warning` bar on its left, and the criterion names its lines after the reason. There is no separate "Accept all" button, and "Objavi rezultate" is `secondary`: its dialog can't be confirmed before everything is graded.
- Class statistics: on the left the class as four rows (label, value 20 / 700, share), on the right the grades as columns with the count over each and 5 to 10 under them, 5 in `destructive` and named "negativno". Under them the tasks from the hardest, each with a bar of its average points, and how the professor used the AI's points as three bars. A bar always has its number next to it. No number cards.
- Results of a student: points, reason and comment per criterion, hidden tests as "passed of total". Each task card has a small outline button "Koda in napake" at its top right that opens the detail of that task: the points of the task, the submitted code (the counted submission's) in a card, without a highlighted line, because a student never gets quotes (`api.md` #33 rule 4; lukaazman, #178), and the criteria table. The detail never shows hidden test inputs or outputs (SEC-1); "Nazaj" in the header returns to the results.

### Phone (375 px)

Every screen works at 375 px wide, with the keyboard only, and with the longer of the two languages.

- One column. Two-column screens stack: the task above the editor; the task or student list becomes a picker above the content.
- Header: logo, the user as an icon, language, sign out; the exam title moves to a second line.
- Exam rows: the dates and state stack under the title.
- Tables scroll sideways inside their card; no column is hidden.
- The page itself never scrolls sideways. Anything you tap is at least 44 px high.
- The language switch on the sign-in page shows "SL" and "EN" instead of the full names below 640 px, so it fits next to the logo with 44 px tap targets.
- The sign-in page shows only its form; the demo on the right is hidden below 1024 px. From 1024 to 1440 px the form column shrinks from 640 to 455 px (its side padding from 120 to 48) and the demo shrinks with the rest of the width.

## 7. States

Every screen has them; frame A7 shows them.

- **Loading:** `common.loading` where the content will be, 13 `muted-foreground`. No skeletons or spinners, except the progress ring of the hidden-test check in review.
- **Empty:** one short sentence from the locale files, 14 `muted-foreground`, as plain text where the list would be, with no card around it.
- **Error:** an `Alert` next to the button or field that caused it (`docs/review.md` section 4). A full-page error only when the page itself can't load or doesn't exist: `PageProblem`, an `Alert` with a button to the home page.
- **During the exam:** `warning` alerts (starts at, time is up, sending again, changes not submitted, status may be stale).
- The longest text in either language never gets cut and never breaks a button onto two lines.

## 8. Motion

- Only a dialog opening and a button changing state, 150 ms or less.
- One exception: the demo on the sign-in page (an editor that types, runs its tests and submits). It is decorative (`aria-hidden`), loops, follows `a1-v5.html` (lukaazman's reference, kept outside the repository; the GIF in frame A1 is its preview) and uses the Web Animations API or CSS (no animation library). With `prefers-reduced-motion` it shows only its final frame, so it has nothing to pause (lukaazman, #177). Otherwise, once it has run through, a small secondary button at the bottom right of its half stops it on the final frame and starts it again (WCAG 2.2.2; lukaazman, #232). The e2e browser (`navigator.webdriver`) gets the final frame too, so screenshots stay the same.
- From 1440 x 680 px up the whole sign-in page grows with the window (CSS `zoom`, `min(width / 1440, height / 680)`, at most 1.33), so it keeps the proportions of frame A1: 640 for the form, the rest for the demo. The height keeps the privacy link on the screen, the cap lets the browser's own zoom work on big screens (lukaazman, #177).
- Everything else respects `prefers-reduced-motion`.

## 9. What a screen never has

- Gradients, shadows, blur, glow, emoji, "New" badges.
- Icons or numbers the design doesn't have, illustrations in empty states.
- Exclamation marks or "Success!" in texts. A text says what happened.
- Anything that is neither in the design nor required by `docs/roles/frontend.md` or `docs/scope.md`.

## 10. Checking a screen against the design

1. Open the screen's frame in Figma.
2. `pnpm dev`, sign in with a demo account, window 1440 × 900.
3. Compare area by area: header, title, cards, spacing, rows, colours. Fix every difference over 2 px or in colour, or write in the pull request why it differs.
4. The same in English and at 375 px.
5. Keyboard only: Tab reaches every control with a visible focus ring, Esc closes a dialog.

import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause';
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play';
import { cn } from 'cn';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { PYTHON_COLOURS } from '@/lib/editor/pythonColours';

/** Each test: input, expected output, actual output. The third fails, so the demo shows both looks. */
const TESTS = [
  ['ana', 'True', 'True'],
  ['Perica reže raci rep', 'True', 'True'],
  ['Ana, na!', 'True', 'False'],
] as const;

// The highlighter of a1-v5.html: comment, string, keyword, number, function call.
const TOKEN =
  /(#.*$)|("[^"]*")|\b(def|return|if|for|in)\b|\b(\d+|True|False)\b|\b([A-Za-z_]\w*)(?=\()/g;
const COLOUR = [
  PYTHON_COLOURS.comment,
  PYTHON_COLOURS.string,
  PYTHON_COLOURS.keyword,
  PYTHON_COLOURS.number,
  PYTHON_COLOURS.function,
];

/** Python source as coloured spans; React escapes the text, so nothing is parsed as HTML (SEC-9). */
function highlight(line: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const match of line.matchAll(TOKEN)) {
    parts.push(line.slice(at, match.index));
    const group = match.slice(1, 6).findIndex((value) => value !== undefined);
    parts.push(
      <span key={match.index} style={{ color: COLOUR[group] }}>
        {match[0]}
      </span>,
    );
    at = match.index + match[0].length;
  }
  parts.push(line.slice(at));
  return parts;
}

type Look = 'off' | 'on' | 'down' | 'done';
type TestState = 'wait' | 'spin' | 'done';
type Spot = 'start' | 'check' | 'away' | 'send';
interface Frame {
  typed: number | null; // null: the whole program, without the caret
  shown: boolean;
  summary: 'results' | 'checking' | 'passed';
  ran: number; // how many tests have their result
  running: number | null; // the test whose spinner turns
  check: Look;
  send: Look;
  cursor: Spot;
}

// Frame 0 of a1-v5.html is the finished state; it is also the only one in the e2e browser.
const FINAL: Frame = {
  typed: null,
  shown: true,
  summary: 'passed',
  ran: TESTS.length,
  running: null,
  check: 'on',
  send: 'done',
  cursor: 'send',
};
const LOOP_MS = 11_600;
// The right half of frame A1 (800 wide) and its card. The sign-in page itself grows from 1440 px
// up; below that the demo shrinks with its half, and with the height where the card and caption
// (about 620) wouldn't fit.
const FRAME = { width: 800, height: 640 };
const CARD_WIDTH = 624;
const POINTER_EASE = 'cubic-bezier(0.455, 0.03, 0.515, 0.955)';

/**
 * The editor on the right of the sign-in page (Figma A1, `.claude/design/impl/a1-hero.md`): it
 * types a program, runs the public tests and submits, in a loop. Decorative, so hidden from
 * screen readers; only the button that stops it, there once it has run through, is not (WCAG 2.2.2).
 * With reduced motion, or in an automated browser, it shows only its last frame (lukaazman, #177).
 */
export function SignInDemo() {
  const { t } = useTranslation();
  const lines = [
    'niz = input()',
    t('accounts.signIn.hero.comment'),
    'cist = niz.lower().replace(" ", "")',
    'print(cist == cist[::-1])',
  ];
  const total = lines.join('').length;
  const [frame, setFrame] = useState(FINAL);
  const [spots, setSpots] = useState<Record<Spot, { x: number; y: number }> | null>(null);
  const card = useRef<HTMLElement>(null);
  const check = useRef<HTMLSpanElement>(null);
  const send = useRef<HTMLSpanElement>(null);
  const pointer = useRef<SVGSVGElement>(null);
  const ripple = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  // Below 1024 px the demo is hidden (DESIGN.md section 6): it neither runs nor can be measured.
  // In rem like Tailwind's `lg`, so both agree also when the browser's font isn't 16 px.
  const [wide, setWide] = useState(false);
  const [looped, setLooped] = useState(false);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return; // jsdom
    const query = window.matchMedia('(min-width: 64rem)');
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const area = root.current;
    if (!area || typeof ResizeObserver === 'undefined') return; // jsdom
    const observer = new ResizeObserver(() => {
      // hidden below 1024 px: nothing to measure
      if (area.clientWidth > 0)
        setScale(Math.min(1, area.clientWidth / FRAME.width, area.clientHeight / FRAME.height));
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!wide) return;
    // Reduced motion (WCAG 2.2.2) and the e2e browser, whose screenshots must not change between
    // runs, get the last frame.
    const still =
      navigator.webdriver || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const box = card.current?.getBoundingClientRect();
    // in the card's own pixels: the browser measures them zoomed
    const centre = (button: HTMLElement | null, dx = 0, dy = 0) => {
      const b = button?.getBoundingClientRect();
      if (!b || !box) throw new Error('SignInDemo: its buttons are not on the page');
      const zoom = box.width / CARD_WIDTH || 1;
      return {
        x: (b.left - box.left + b.width / 2) / zoom + dx,
        y: (b.top - box.top + b.height / 2) / zoom + dy,
      };
    };
    const where = {
      start: centre(check.current, -190, 4),
      check: centre(check.current),
      away: centre(check.current, -90, -4),
      send: centre(send.current),
    };
    setSpots(where);
    if (still || stopped) return;

    const timers: number[] = [];
    const at = (seconds: number, change: Partial<Frame>) =>
      timers.push(
        window.setTimeout(() => setFrame((now) => ({ ...now, ...change })), seconds * 1000),
      );
    const press = (seconds: number, button: HTMLElement | null, spot: Spot) =>
      timers.push(
        window.setTimeout(() => {
          button?.animate([{ scale: 1 }, { scale: 0.96 }, { scale: 1 }], 200);
          pointer.current?.animate([{ scale: 1 }, { scale: 0.82 }, { scale: 1 }], 200);
          const { x, y } = where[spot];
          ripple.current?.animate(
            [
              { left: `${x - 16}px`, top: `${y - 16}px`, scale: 0.3, opacity: 0.22 },
              { left: `${x - 16}px`, top: `${y - 16}px`, scale: 1.5, opacity: 0 },
            ],
            { duration: 450, easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
          );
        }, seconds * 1000),
      );
    const play = () => {
      timers.length = 0; // the last loop's timers have all run by now
      at(1.4, { shown: false, cursor: 'start' });
      at(1.7, {
        typed: 0,
        summary: 'results',
        ran: 0,
        running: null, // a language switch can stop the last loop in the middle of a test
        check: 'off',
        send: 'off',
      });
      at(1.75, { shown: true });
      for (let typed = 1; typed <= total; typed++) at(2 + (3 * typed) / total, { typed });
      at(4.75, { cursor: 'check' });
      at(5.05, { typed: null, check: 'on' });
      at(5.5, { check: 'down' });
      press(5.5, check.current, 'check');
      at(5.75, { check: 'off', summary: 'checking' });
      TESTS.forEach((_, i) => {
        at(5.8 + 0.7 * i, { running: i });
        at(6.35 + 0.7 * i, { running: null, ran: i + 1 });
      });
      at(6, { cursor: 'away' });
      at(8.05, { summary: 'passed', check: 'on', send: 'on' });
      at(8.6, { cursor: 'send' });
      at(9.35, { send: 'down' });
      press(9.35, send.current, 'send');
      at(9.65, { send: 'done' });
    };
    play();
    const loop = window.setInterval(() => {
      setLooped(true);
      play();
    }, LOOP_MS);
    return () => {
      window.clearInterval(loop);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [total, wide, stopped]);

  const typedLines = lines.map((line, i) => {
    if (frame.typed === null) return line;
    const before = lines.slice(0, i).join('').length;
    return line.slice(0, Math.max(0, frame.typed - before));
  });
  // the caret sits after the last character typed so far
  const caretLine =
    frame.typed === null
      ? -1
      : typedLines.reduce((last, part, i) => (part.length > 0 ? i : last), 0);
  const fade = cn('transition-opacity duration-200', !frame.shown && 'opacity-0');
  const passed = TESTS.filter(([, want, got]) => want === got).length;
  const button = (look: Look) =>
    cn(
      'flex h-10 items-center justify-center rounded-lg border bg-card text-sm font-semibold transition-colors',
      look === 'off' && 'text-disabled-foreground',
      look === 'down' && 'bg-muted',
      look === 'done' && 'text-primary-hover',
    );

  return (
    // Not translated: a browser's translator replaces the text nodes, and React then throws when the
    // next loop or the button's new icon needs them, which would put the error page in place of the
    // sign-in page. In a low window the button gets a strip of its own, else it covers the caption.
    <div translate="no" className="relative flex min-w-0 flex-1 [@media(max-height:600px)]:pb-12">
      <div ref={root} aria-hidden="true" className="flex flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-5" style={{ zoom: scale }}>
          <section ref={card} className="relative w-[624px] rounded-xl border bg-card">
            <div className="flex h-12 items-center justify-between border-b px-5 text-sm text-muted-foreground">
              <span className="font-mono">{t('accounts.signIn.hero.fileName')}</span>
              <span>{t('accounts.signIn.hero.taskTitle')}</span>
            </div>
            <pre className={cn('h-[156px] px-5 py-4 font-mono text-[15px] leading-[31px]', fade)}>
              {typedLines.map((part, i) => (
                <div key={i}>
                  <span className="inline-block w-7 text-disabled-foreground">{i + 1}</span>
                  {highlight(part)}
                  {i === caretLine && (
                    <span className="ml-px inline-block h-[18px] w-0.5 bg-foreground align-[-3px]" />
                  )}
                </div>
              ))}
            </pre>
            <div className="flex h-11 items-center justify-between border-y px-5 text-sm font-semibold">
              <span className={fade}>
                {frame.summary === 'passed'
                  ? t('accounts.signIn.hero.passed', { passed, total: TESTS.length })
                  : t(
                      frame.summary === 'checking'
                        ? 'student.runningPublicTests'
                        : 'accounts.signIn.hero.results',
                    )}
              </span>
              <span className={cn('flex gap-1.5', fade)}>
                {TESTS.map(([, want, got], i) => (
                  <span key={i} className="h-1.5 w-6 overflow-hidden rounded-full bg-border">
                    <span
                      className={cn(
                        'block h-full origin-left transition-transform duration-300',
                        want === got ? 'bg-primary' : 'bg-destructive',
                        i >= frame.ran && 'scale-x-0',
                      )}
                    />
                  </span>
                ))}
              </span>
            </div>
            <ul className={cn('p-2', fade)}>
              {TESTS.map(([input, want, got], i) => {
                const done = i < frame.ran;
                const failed = done && want !== got;
                return (
                  <li
                    key={i}
                    className={cn(
                      'flex h-19 gap-2.5 rounded-lg px-3 py-2',
                      failed && 'bg-destructive-bg',
                    )}
                  >
                    <TestMark
                      state={done ? 'done' : i === frame.running ? 'spin' : 'wait'}
                      failed={want !== got}
                    />
                    <span className="font-mono">
                      <span className="block text-[13px] leading-[18px]">
                        {t('student.testInput')}: {input}
                      </span>
                      <span
                        className={cn(
                          'mt-1 block text-xs leading-[18px] text-muted-foreground transition-opacity duration-200',
                          failed && 'text-destructive',
                          !done && 'opacity-0',
                        )}
                      >
                        <span className="block">
                          {t('student.expectedOutput')}: {want}
                        </span>
                        <span className="block">
                          {t('student.actualOutput')}: {got}
                        </span>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className={cn('flex justify-end gap-3 border-t px-5 py-3', fade)}>
              <span ref={check} className={cn(button(frame.check), 'w-36')}>
                {t('student.runPublicTests')}
              </span>
              <span ref={send} className={cn(button(frame.send), 'w-44')}>
                {t(frame.send === 'done' ? 'accounts.signIn.hero.submitted' : 'student.submit')}
              </span>
            </div>
            <span
              ref={ripple}
              className="pointer-events-none absolute top-0 left-0 size-8 rounded-full bg-foreground opacity-0"
            />
            {wide && spots && (
              <span
                className="pointer-events-none absolute transition-[left,top] duration-[650ms]"
                style={{
                  // left and top, not translate: Chrome zooms a translate inside `zoom` twice
                  left: spots[frame.cursor].x,
                  top: spots[frame.cursor].y,
                  transitionTimingFunction: POINTER_EASE,
                }}
              >
                <svg
                  ref={pointer}
                  viewBox="0 0 24 24"
                  className="size-6 origin-top-left fill-foreground stroke-card stroke-[1.5]"
                >
                  <path strokeLinejoin="round" d="M3 2l15.5 9.3-6.7 1.4 4 7-3.2 1.8-4-7L4 19z" />
                </svg>
              </span>
            )}
          </section>
          <p className="text-[15px] text-muted-foreground">{t('accounts.signIn.hero.caption')}</p>
        </div>
      </div>
      {looped && (
        <Button
          variant="secondary"
          size="sm"
          className="absolute right-4 bottom-4"
          onClick={() => {
            setStopped(!stopped);
            setFrame(FINAL);
          }}
        >
          {stopped ? <PlayIcon aria-hidden="true" /> : <PauseIcon aria-hidden="true" />}
          {t(stopped ? 'accounts.signIn.hero.play' : 'accounts.signIn.hero.stop')}
        </Button>
      )}
    </div>
  );
}

/** A test's icon: an empty circle, a spinner while it runs, then a check or a cross. */
function TestMark({ state, failed }: { state: TestState; failed: boolean }) {
  const svg =
    'absolute inset-0 fill-none stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]';
  return (
    <span className="relative size-[18px] shrink-0">
      {state !== 'done' && (
        <svg viewBox="0 0 18 18" className={cn(svg, 'stroke-border')}>
          <circle cx="9" cy="9" r="7.5" />
        </svg>
      )}
      {state === 'spin' && (
        <svg
          viewBox="0 0 18 18"
          className={cn(svg, 'animate-spin stroke-primary [animation-duration:0.55s]')}
        >
          <path d="M9 1.5a7.5 7.5 0 0 1 7.5 7.5" />
        </svg>
      )}
      {state === 'done' && (
        <svg
          viewBox="0 0 18 18"
          className={cn(
            svg,
            failed ? 'stroke-destructive' : 'stroke-primary',
            'animate-in duration-300 fade-in-0 zoom-in-[0.6]',
          )}
        >
          <circle cx="9" cy="9" r="7.5" />
          <path d={failed ? 'M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4' : 'M5.8 9.3l2.2 2.2 4.3-4.6'} />
        </svg>
      )}
    </span>
  );
}

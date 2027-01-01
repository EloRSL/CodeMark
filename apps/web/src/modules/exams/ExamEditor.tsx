import { LIMITS, Task as TaskSchema, type ExamForProfessor, type Task } from '@codemark/contracts';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { HeaderSlot } from '@/components/ui/app-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorKey } from '@/lib/api';
import { ClassListForm } from '@/modules/accounts/ClassListForm';
import { ExamHeader } from './ExamHeader';
import { ExamOverview } from './ExamOverview';
import { ExamSettingsSection } from './ExamSettingsSection';
import { ExamVersionsSection, type AdjustmentChange } from './ExamVersionsSection';
import { TaskEditor, type TimeUnit } from './TaskEditor';
import { TaskList } from './TaskList';
import type { useDraftSaving } from './useDraftSaving';
import type { useExamSettings } from './useExamSettings';
import { newCriterion } from './criteria';

function defaultTask(title: string, criterionName: string): Task {
  return {
    id: crypto.randomUUID(),
    title,
    instructions: '',
    tips: '',
    starterCode: '',
    timeLimitMs: LIMITS.timeLimitMs.default,
    criteria: [newCriterion(criterionName)],
    tests: [],
  };
}

/** The overview is there from publishing on; a draft has only its tasks and settings. */
export type ExamTab = 'overview' | 'tasks' | 'settings';

/** Tells what starts below the sticky header how high it is: the task list, and a focused field. */
function useStickyHeader() {
  const header = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = header.current;
    if (!element || typeof ResizeObserver === 'undefined') return; // jsdom
    const page = document.documentElement;
    const observer = new ResizeObserver(() => {
      page.style.setProperty('--sticky-header', `${element.offsetHeight}px`);
      page.style.scrollPaddingTop = 'var(--sticky-header)';
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      page.style.removeProperty('--sticky-header');
      page.style.scrollPaddingTop = '';
    };
  }, []);
  return header;
}

/** The professor's page of one exam: the overview, the tasks and the settings (A2). */
export function ExamEditor({
  examId,
  professor,
  tab,
  onTabChange,
  drafting,
  settings,
  closed,
  activeTaskId,
  onActiveTaskChange,
  timeUnit,
  onTimeUnitChange,
  note,
  onNoteChange,
  publishing,
  versioning,
  adjusting,
  errors,
  onPublish,
  onNewVersion,
  onAdjustTask,
}: {
  examId: string;
  professor: ExamForProfessor;
  tab: ExamTab;
  onTabChange: (tab: ExamTab) => void;
  drafting: ReturnType<typeof useDraftSaving>;
  settings: ReturnType<typeof useExamSettings>;
  closed: boolean;
  activeTaskId: string | null;
  onActiveTaskChange: (id: string | null) => void;
  timeUnit: TimeUnit;
  onTimeUnitChange: (unit: TimeUnit) => void;
  note: string;
  onNoteChange: (note: string) => void;
  publishing: boolean;
  versioning: boolean;
  /** A task's change runs: one at a time, so leaving waits for it and its error shows. */
  adjusting: boolean;
  /** Errors of the page's requests, shown in the sticky header: always on the screen, on both tabs. */
  errors: Error[];
  onPublish: () => void;
  onNewVersion: () => void;
  onAdjustTask: (values: AdjustmentChange) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const header = useStickyHeader();
  const { draft, setDraft, save, persistDraft } = drafting;
  const activeIndex = draft ? draft.tasks.findIndex((task) => task.id === activeTaskId) : -1;
  const activeTask = draft?.tasks[activeIndex];
  const brokenTask = draft?.tasks.find((task) => !TaskSchema.safeParse(task).success);
  // A closed exam refuses its draft, so the preview opens without saving it.
  const leaveFor = (path: string) =>
    draft && !closed
      ? void persistDraft(draft).then(
          () => navigate(path),
          () => undefined, // the page shows the error of the save
        )
      : void navigate(path);

  return (
    <div className="-m-4 sm:-m-6">
      <HeaderSlot back="/" />
      <div ref={header} className="sticky top-0 z-20 border-b bg-card">
        <ExamHeader
          professor={professor}
          tab={tab}
          hasDraft={draft !== null}
          saving={save.isPending}
          saved={save.isSuccess && !drafting.draftChanged}
          publishing={publishing}
          serverNow={settings.serverNow}
          onPreview={() => leaveFor('preview')}
          onStudents={() => void navigate('students')}
          onReview={() => void navigate('review')}
          onStatistics={() => void navigate('statistics')}
          onSaveDraft={() => draft && void persistDraft(draft).catch(() => undefined)}
          onPublish={onPublish}
        />
        {(errors.length > 0 || drafting.takenOver) && (
          <div className="flex flex-col gap-2 px-4 pb-3 sm:px-6">
            {drafting.takenOver && <Alert variant="warning">{t('exams.draftTakenOver')}</Alert>}
            {errors.map((error, index) => (
              <Alert key={index}>
                {error !== drafting.saveError
                  ? t(errorKey(error))
                  : drafting.conflict
                    ? t('exams.draftConflict')
                    : // the server says only that something is wrong: the page knows where
                      errorKey(error) === 'errors.BAD_REQUEST' && brokenTask
                      ? t(brokenTask.title === '' ? 'exams.taskNoTitle' : 'exams.taskInvalid', {
                          number: draft!.tasks.indexOf(brokenTask) + 1,
                        })
                      : t(errorKey(error))}
              </Alert>
            ))}
          </div>
        )}
      </div>
      {closed && tab !== 'overview' && (
        <p role="status" className="border-b bg-muted px-4 py-2 text-sm sm:px-6">
          {t('exams.closedNotice')}
        </p>
      )}
      <Tabs value={tab} onValueChange={(next) => onTabChange(next as ExamTab)} className="gap-0">
        <TabsList className="bg-card px-4 sm:px-6">
          {professor.exam.state !== 'draft' && (
            <TabsTrigger value="overview">{t('exams.overview.tab')}</TabsTrigger>
          )}
          <TabsTrigger value="tasks">{t('exams.tasks')}</TabsTrigger>
          <TabsTrigger value="settings">{t('exams.settings')}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="p-4 sm:p-6">
          <ExamOverview
            professor={professor}
            settings={settings}
            versions={
              <ExamVersionsSection
                professor={professor}
                note={note}
                onNoteChange={onNoteChange}
                newVersionDisabled={versioning || save.isPending}
                adjustDisabled={adjusting}
                onNewVersion={onNewVersion}
                onAdjustTask={onAdjustTask}
              />
            }
          />
        </TabsContent>
        <TabsContent value="tasks" className="p-4 sm:p-6">
          {draft && (
            <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)]">
              <TaskList
                tasks={draft.tasks}
                activeTaskId={activeTaskId}
                locked={closed}
                onSelect={onActiveTaskChange}
                onRemove={(id) => {
                  const index = draft.tasks.findIndex((task) => task.id === id);
                  const remaining = draft.tasks.filter((task) => task.id !== id);
                  setDraft({ ...draft, tasks: remaining });
                  if (id === activeTaskId)
                    onActiveTaskChange(
                      remaining[Math.min(index, remaining.length - 1)]?.id ?? null,
                    );
                }}
                onAdd={() => {
                  const task = defaultTask(
                    t('exams.defaultTaskTitle', { number: draft.tasks.length + 1 }),
                    t('exams.defaultCriterionName'),
                  );
                  setDraft({ ...draft, tasks: [...draft.tasks, task] });
                  onActiveTaskChange(task.id);
                }}
              />
              {activeTask && (
                // a closed exam's tasks are for reading: nothing typed here could be saved
                <fieldset disabled={closed} className="min-w-0">
                  <TaskEditor
                    key={activeTask.id}
                    task={activeTask}
                    timeUnit={timeUnit}
                    onTimeUnitChange={onTimeUnitChange}
                    readOnly={closed}
                    languageLocked={professor.finalVersionTasks.some(
                      ({ id }) => id === activeTask.id,
                    )}
                    // a closed exam refuses the draft's save, so nothing drafted could be kept
                    requestDraft={
                      closed
                        ? undefined
                        : async (part) => {
                            await persistDraft(draft);
                            return api('grading.draft', {
                              params: { examId, taskId: activeTask.id },
                              body: { part },
                            });
                          }
                    }
                    onChange={(task) =>
                      setDraft({
                        ...draft,
                        tasks: draft.tasks.map((item, i) => (i === activeIndex ? task : item)),
                      })
                    }
                  />
                </fieldset>
              )}
            </div>
          )}
        </TabsContent>
        <TabsContent value="settings" className="flex flex-col gap-6 p-4 sm:p-6">
          <ExamSettingsSection exam={professor.exam} settings={settings} />
          <ClassListForm examId={examId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

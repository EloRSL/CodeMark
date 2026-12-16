import { NewVersionBody, type ExamForProfessor } from '@codemark/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

const gradingStateOptions = [
  { key: 'counted', color: 'bg-emerald-600' },
  { key: 'bonusOnly', color: 'bg-amber-500' },
  { key: 'excluded', color: 'bg-red-600' },
] as const;

export function ExamVersionsSection({
  examId,
  professor,
  note,
  onNoteChange,
  newVersionDisabled,
  onNewVersion,
  onAdjustTask,
}: {
  examId: string;
  professor: ExamForProfessor;
  note: string;
  onNoteChange: (note: string) => void;
  newVersionDisabled: boolean;
  onNewVersion: () => void;
  onAdjustTask: (values: { taskId: string; removed: boolean; keepAsBonus: boolean }) => void;
}) {
  const { t } = useTranslation();
  const { state } = professor.exam;

  return (
    <details open className="rounded border p-4">
      <summary className="cursor-pointer font-medium">{t('exams.versions')}</summary>
      <div className="mt-3 space-y-3">
        <ol className="list-disc pl-5">
          {professor.versions.map((item) => (
            <li key={item.version}>
              {item.version}: {item.note || '—'}
            </li>
          ))}
        </ol>
        {(state === 'scheduled' || state === 'open') && (
          <div className="flex gap-2">
            <input
              className="rounded border px-3 py-2"
              maxLength={NewVersionBody.shape.note.maxLength!}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder={t('exams.versionNote')}
            />
            <Button
              variant="outline"
              disabled={newVersionDisabled || !note.trim()}
              onClick={onNewVersion}
            >
              {t('exams.newVersion')}
            </Button>
          </div>
        )}
        {(state === 'closed' || state === 'released') && (
          <div className="space-y-2">
            {professor.finalVersionTasks.map((task) => {
              const adjustment = professor.adjustments.find((item) => item.taskId === task.id);
              const gradingState = adjustment?.removed
                ? adjustment.keepAsBonus
                  ? 'bonusOnly'
                  : 'excluded'
                : 'counted';
              const gradingStateLabel = t(`exams.gradingStates.${gradingState}`);
              return (
                <div key={task.id} className="flex items-center gap-2">
                  <span
                    className={`h-3 w-3 shrink-0 rounded-full ${
                      gradingStateOptions.find((option) => option.key === gradingState)?.color
                    }`}
                    role="img"
                    aria-label={gradingStateLabel}
                    title={gradingStateLabel}
                  />
                  {adjustment?.removed ? (
                    <Button
                      className="w-full justify-start"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        onAdjustTask({ taskId: task.id, removed: false, keepAsBonus: false })
                      }
                    >
                      {task.title}: {t('exams.restoreTask')}
                    </Button>
                  ) : (
                    <div className="grid flex-1 gap-2 sm:grid-cols-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          onAdjustTask({ taskId: task.id, removed: true, keepAsBonus: false })
                        }
                      >
                        {task.title}: {t('exams.removeForGrade')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          onAdjustTask({ taskId: task.id, removed: true, keepAsBonus: true })
                        }
                      >
                        {task.title}: {t('exams.keepAsBonus')}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
            <div className="space-y-1 text-xs text-muted-foreground">
              {gradingStateOptions.map(({ key, color }) => (
                <div key={key} className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${color}`} aria-hidden />
                  {t(`exams.gradingStates.${key}`)}
                </div>
              ))}
            </div>
            <a
              className="inline-block text-blue-700 underline"
              href={`/api/exams/${examId}/grades.csv`}
            >
              {t('exams.downloadCsv')}
            </a>
          </div>
        )}
      </div>
    </details>
  );
}

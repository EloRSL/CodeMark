import type { ExamForProfessor } from '@codemark/contracts';
import { formatLjubljanaDateTime } from './dateTime';

export type SettingsForm = {
  title: string;
  opensAt: string;
  closesAt: string;
  scale: ExamForProfessor['settings']['scale'];
  thresholds: ExamForProfessor['settings']['thresholds'];
  autocomplete: boolean;
};

/** The form's values for the exam as the server has it. */
export function settingsFormOf(professor: ExamForProfessor): SettingsForm {
  return {
    title: professor.exam.title,
    opensAt: formatLjubljanaDateTime(professor.exam.opensAt),
    closesAt: professor.exam.closesAt ? formatLjubljanaDateTime(professor.exam.closesAt) : '',
    scale: professor.settings.scale,
    thresholds: professor.settings.thresholds,
    autocomplete: professor.settings.autocomplete,
  };
}

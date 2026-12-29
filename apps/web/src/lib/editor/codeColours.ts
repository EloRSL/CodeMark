import { tags } from '@lezer/highlight';
import { PYTHON_COLOURS } from './pythonColours';

/** Which colour a part of code gets, in the editor and in a test's values, in every language. */
export const CODE_COLOURS = [
  { tag: tags.comment, color: PYTHON_COLOURS.comment },
  { tag: tags.string, color: PYTHON_COLOURS.string },
  { tag: tags.keyword, color: PYTHON_COLOURS.keyword },
  { tag: [tags.number, tags.bool, tags.null], color: PYTHON_COLOURS.number },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: PYTHON_COLOURS.function,
  },
];

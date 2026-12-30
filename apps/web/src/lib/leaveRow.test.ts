// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { leaveRow } from './leaveRow';

afterEach(() => (document.body.innerHTML = ''));

const focused = () => document.activeElement?.id;
const leave = (id: string) => leaveRow(document.querySelector(`#${id} [data-remove]`)!);

it('goes to the next row, else to the one before it, else to the button after the rows', () => {
  document.body.innerHTML = `
    <button id="above">above</button>
    <p>titles</p>
    <div id="one" data-row tabindex="-1"><button data-remove>x</button></div>
    <div id="two" data-row tabindex="-1"><button data-remove>x</button></div>
    <button disabled>off</button>
    <button id="add">add</button>`;
  leave('one');
  expect(focused()).toBe('two');
  leave('two');
  expect(focused()).toBe('one');
  document.getElementById('one')!.remove();
  leave('two');
  expect(focused()).toBe('add');
});

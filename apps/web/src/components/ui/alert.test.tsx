// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Alert } from './alert';

afterEach(cleanup);

describe('Alert', () => {
  it('announces errors and warnings at once', () => {
    render(<Alert>Napaka</Alert>);
    render(<Alert variant="warning">Pozor</Alert>);

    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Napaka',
      'Pozor',
    ]);
  });

  it('announces a success politely, as a status', () => {
    render(<Alert variant="success">Shranjeno</Alert>);

    expect(screen.getByRole('status').textContent).toBe('Shranjeno');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

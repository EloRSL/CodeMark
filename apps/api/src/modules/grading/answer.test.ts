import type { AiProvider, GradingRequest } from '@codemark/contracts';
import { describe, expect, it, vi } from 'vitest';
import { askAi } from './answer';

const request = {} as GradingRequest;

describe('askAi', () => {
  it('throws the provider error when recording the failed call fails too', async () => {
    const provider = {
      name: 'fake',
      suggestScores: vi.fn().mockRejectedValue(new Error('AI is down')),
    } as unknown as AiProvider;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onCall = vi.fn().mockRejectedValue(new Error('D1 is down'));

    await expect(askAi(provider, request, '', onCall)).rejects.toThrow('AI is down');

    expect(onCall).toHaveBeenCalledWith(expect.objectContaining({ attempt: 1, status: 'error' }));
    expect(log).toHaveBeenCalledWith(
      'recording the failed AI call failed',
      expect.objectContaining({ message: 'D1 is down' }),
    );
    log.mockRestore();
  });
});

// PR-138 (platform review): choosing "Message <contact>" in
// the command palette for a contact with no thread blanked the whole app.
// analyzeConversationHealth read thread.messages[0].timestamp with no empty
// check, and nothing caught the throw. This pins the empty-thread case.

import { describe, it, expect, vi } from 'vitest';
import type { Thread, Message } from '../../types';

vi.mock('../ai/aiService', () => ({ invokeAIPrompt: vi.fn(), invokeAIJson: vi.fn() }));
vi.mock('../ai/getWorkspaceId', () => ({ getCurrentWorkspaceId: vi.fn() }));

import { messageEnhancementsService } from '../messageEnhancementsService';

const emptyThread = { id: 'contact-c1', messages: [] as Message[] } as unknown as Thread;

describe('messageEnhancementsService.analyzeConversationHealth', () => {
  it('does not throw on a thread with no messages', () => {
    expect(() => messageEnhancementsService.analyzeConversationHealth(emptyThread, [])).not.toThrow();
  });

  it('returns a neutral, zero-activity result for an empty thread', () => {
    const health = messageEnhancementsService.analyzeConversationHealth(emptyThread, []);
    expect(health.engagement.participationRate).toBe(0);
    expect(health.productivity.tasksCreated).toBe(0);
    expect(Number.isFinite(health.score)).toBe(true);
  });

  it('still measures a thread that has messages', () => {
    const now = Date.now();
    const messages = [
      { id: 'm1', sender: 'me', text: 'thanks', timestamp: new Date(now - 2 * 86_400_000) },
      { id: 'm2', sender: 'them', text: 'great?', timestamp: new Date(now - 86_400_000) },
    ] as unknown as Message[];
    const thread = { id: 't1', messages } as unknown as Thread;
    const health = messageEnhancementsService.analyzeConversationHealth(thread, messages);
    expect(health.responseTime.average).toBeCloseTo(24, 0);
    expect(health.engagement.participationRate).toBeCloseTo(1, 1);
  });
});

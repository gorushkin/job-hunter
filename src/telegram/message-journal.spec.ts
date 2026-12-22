import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MESSAGE_LIFETIME, MessageJournal } from './message-journal.js';

afterEach(() => vi.useRealTimers());

describe('MessageJournal', () => {
  it('persists concurrent writes for the owner and expires messages after 48 hours', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
    const path = join(await mkdtemp(join(tmpdir(), 'job-hunter-messages-')), 'messages.json');
    const journal = new MessageJournal(path, 1);
    const now = Date.now();
    await Promise.all([journal.record(10, now), journal.record(11, now - MESSAGE_LIFETIME + 1000)]);
    expect(await new MessageJournal(path, 1).snapshot()).toHaveLength(2);
    expect(await new MessageJournal(path, 2).snapshot()).toEqual([]);
    vi.setSystemTime(now + 2000);
    expect(await journal.snapshot()).toEqual([{ messageId: 10, sentAt: now }]);
    await journal.forget([10]);
    expect(await new MessageJournal(path, 1).snapshot()).toEqual([]);
  });

  it('does not lose a new message when clearing an earlier snapshot', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'job-hunter-messages-')), 'messages.json');
    const journal = new MessageJournal(path, 1);
    await journal.record(10, Date.now());
    const snapshot = await journal.snapshot();
    await Promise.all([journal.record(11, Date.now()), journal.forget(snapshot.map((entry) => entry.messageId))]);
    expect((await new MessageJournal(path, 1).snapshot()).map((entry) => entry.messageId)).toEqual([11]);
  });
});

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const MESSAGE_LIFETIME = 48 * 60 * 60 * 1000;
export type TrackedMessage = { messageId: number; sentAt: number };

export class MessageJournal {
  private readonly messages = new Map<number, number>();
  private loaded = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly path: string, private readonly ownerId: number) {}

  record(messageId: number, sentAt: number): Promise<void> {
    return this.run(async () => {
      if (!Number.isSafeInteger(messageId) || messageId <= 0 || !Number.isFinite(sentAt)) return;
      const pruned = this.prune();
      if (sentAt <= Date.now() - MESSAGE_LIFETIME) {
        if (pruned) await this.persist();
        return;
      }
      if (this.messages.get(messageId) === sentAt && !pruned) return;
      this.messages.set(messageId, sentAt);
      await this.persist();
    });
  }

  snapshot(): Promise<TrackedMessage[]> {
    return this.run(async () => {
      if (this.prune()) await this.persist();
      return [...this.messages].map(([messageId, sentAt]) => ({ messageId, sentAt }));
    });
  }

  forget(messageIds: number[]): Promise<void> {
    return this.run(async () => {
      let changed = this.prune();
      for (const id of messageIds) changed = this.messages.delete(id) || changed;
      if (changed) await this.persist();
    });
  }

  private run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      await this.load();
      return action();
    });
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const state: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (typeof state === 'object' && state !== null) {
        const value = state as Record<string, unknown>;
        if (value.ownerId === this.ownerId && value.chatId === this.ownerId && Array.isArray(value.messages)) {
          for (const item of value.messages) {
            if (typeof item !== 'object' || item === null) continue;
            const entry = item as Record<string, unknown>;
            if (typeof entry.messageId === 'number' && Number.isSafeInteger(entry.messageId) && entry.messageId > 0 &&
              typeof entry.sentAt === 'number' && Number.isFinite(entry.sentAt)) {
              this.messages.set(entry.messageId, entry.sentAt);
            }
          }
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    this.loaded = true;
  }

  private prune(): boolean {
    let changed = false;
    const cutoff = Date.now() - MESSAGE_LIFETIME;
    for (const [id, sentAt] of this.messages) {
      if (sentAt <= cutoff) {
        this.messages.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify({
      ownerId: this.ownerId,
      chatId: this.ownerId,
      messages: [...this.messages].map(([messageId, sentAt]) => ({ messageId, sentAt })),
    }), { mode: 0o600 });
    await rename(temporary, this.path);
  }
}

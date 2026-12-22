import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export type Activation = { chatId: number; activatedAt: number };

export class ActivationStore {
  constructor(private readonly path: string) {}

  async load(ownerId: number): Promise<Activation | null> {
    try {
      const state: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (typeof state !== 'object' || state === null) return null;
      const value = state as Record<string, unknown>;
      if (value.ownerId !== ownerId || value.chatId !== ownerId) return null;
      const activatedAt = value.activatedAt ?? (await stat(this.path)).mtimeMs;
      if (typeof activatedAt !== 'number' || !Number.isFinite(activatedAt) || activatedAt <= 0) {
        throw new Error('Invalid activation time');
      }
      return { chatId: ownerId, activatedAt };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async save(ownerId: number, chatId: number): Promise<Activation> {
    if (ownerId !== chatId) throw new Error('Activation requires a private owner chat');
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = join(dirname(this.path), `.activation-${process.pid}-${Date.now()}.tmp`);
    const activatedAt = Date.now();
    await writeFile(temporary, JSON.stringify({ ownerId, chatId, activatedAt }), { mode: 0o600 });
    await rename(temporary, this.path);
    return { chatId, activatedAt };
  }
}

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export class ActivationStore {
  constructor(private readonly path: string) {}

  async load(ownerId: number): Promise<number | null> {
    try {
      const state: unknown = JSON.parse(await readFile(this.path, 'utf8'));
      if (typeof state !== 'object' || state === null) return null;
      const value = state as Record<string, unknown>;
      return value.ownerId === ownerId && value.chatId === ownerId ? ownerId : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async save(ownerId: number, chatId: number): Promise<void> {
    if (ownerId !== chatId) throw new Error('Activation requires a private owner chat');
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = join(dirname(this.path), `.activation-${process.pid}-${Date.now()}.tmp`);
    await writeFile(temporary, JSON.stringify({ ownerId, chatId }), { mode: 0o600 });
    await rename(temporary, this.path);
  }
}

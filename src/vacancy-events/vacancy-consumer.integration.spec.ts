import { connect } from '@nats-io/transport-node';
import { jetstream, jetstreamManager, RetentionPolicy, StorageType } from '@nats-io/jetstream';
import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ensureVacancyConsumer, VacancyConsumerService } from './vacancy-consumer.service.js';

const url = process.env.NATS_URL;
const stream = 'VACANCIES';
const durable = `job-hunter-test-${process.pid}`;

describe.skipIf(!url)('vacancy consumer with JetStream', () => {
  if (process.env.NATS_TEST_ISOLATED !== '1') {
    throw new Error('test:stream requires an isolated disposable NATS and NATS_TEST_ISOLATED=1');
  }
  it('starts at New, acknowledges both types, and resumes with the same durable', async () => {
    let connection = await connect({ servers: url, timeout: 5000 });
    let manager = await jetstreamManager(connection);
    let js = jetstream(connection);
    try {
      try {
        await manager.streams.info(stream);
      } catch {
        await manager.streams.add({ name: stream, subjects: ['vacancy.discovered', 'vacancy.updated'], retention: RetentionPolicy.Limits, storage: StorageType.File });
      }

      await js.publish('vacancy.discovered', JSON.stringify({ marker: 'before' }));
      expect(await ensureVacancyConsumer(manager, stream, durable)).toBe(true);
      expect(await ensureVacancyConsumer(manager, stream, durable)).toBe(false);
      expect((await manager.consumers.info(stream, durable)).config.max_deliver).toBe(5);

      await js.publish('vacancy.discovered', JSON.stringify({ marker: 'first' }));
      await js.publish('vacancy.updated', JSON.stringify({ marker: 'second' }));
      const consumer = await js.consumers.get(stream, durable);
      const first = await consumer.next({ expires: 2000 });
      const second = await consumer.next({ expires: 2000 });
      expect([first?.json(), second?.json()]).toEqual([{ marker: 'first' }, { marker: 'second' }]);
      first?.ack();
      second?.ack();
      await connection.flush();

      await connection.close();
      connection = await connect({ servers: url, timeout: 5000 });
      manager = await jetstreamManager(connection);
      js = jetstream(connection);
      expect(await ensureVacancyConsumer(manager, stream, durable)).toBe(false);
      const resumed = await js.consumers.get(stream, durable);
      await js.publish('vacancy.discovered', JSON.stringify({ marker: 'after-restart' }));
      const third = await resumed.next({ expires: 2000 });
      expect(third?.json()).toEqual({ marker: 'after-restart' });
      third?.ack();
      await connection.flush();
      const info = await manager.consumers.info(stream, durable);
      expect(info.num_ack_pending).toBe(0);
    } finally {
      await manager.consumers.delete(stream, durable).catch(() => undefined);
      await connection.close();
    }
  }, 15000);

  it('retries until the Collector stream appears', async () => {
    const connection = await connect({ servers: url, timeout: 5000 });
    const manager = await jetstreamManager(connection);
    await manager.streams.delete(stream);
    const entries: string[] = [];
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation((message: unknown) => { entries.push(String(message)); });
    const service = new VacancyConsumerService({ handle: async () => {} } as never);
    try {
      service.onModuleInit();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await manager.streams.add({ name: stream, subjects: ['vacancy.discovered', 'vacancy.updated'], retention: RetentionPolicy.Limits, storage: StorageType.File });
      for (let attempt = 0; attempt < 40 && !entries.some((entry) => entry.includes('Reading VACANCIES')); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(entries.some((entry) => entry.includes('Reading VACANCIES'))).toBe(true);
      await jetstream(connection).publish('vacancy.discovered', JSON.stringify({
        eventId: '2c0e2a0e-6f8a-4ed3-9d6e-6a4c7f1d0b2a', type: 'vacancy.discovered', schemaVersion: 1,
        occurredAt: '2026-12-21T18:00:00.000Z', vacancy: { id: '0f6a1e4a-8c5f-4ef1-9f0e-0d1e7a2b3c4d', title: null, employerName: null, location: null, externalUrl: 'https://hh.ru/vacancy/123', sourceCreatedAt: null, lastChangedAt: null, workFormats: null },
      }));
      for (let attempt = 0; attempt < 40 && !entries.some((entry) => entry.includes('2c0e2a0e')); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(entries.some((entry) => entry.includes('2c0e2a0e'))).toBe(true);
    } finally {
      await service.onModuleDestroy();
      logSpy.mockRestore();
      await connection.close();
    }
  }, 15000);
});


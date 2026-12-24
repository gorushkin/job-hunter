import { describe, expect, it, vi } from 'vitest';
import { logAndAck, readNatsUrl } from './vacancy-consumer.service.js';
import { parseVacancyEvent } from './vacancy-event.js';

const event = {
  eventId: '2c0e2a0e-6f8a-4ed3-9d6e-6a4c7f1d0b2a',
  type: 'vacancy.discovered',
  schemaVersion: 1,
  occurredAt: '2026-12-21T18:00:00.000Z',
  vacancy: { id: '0f6a1e4a-8c5f-4ef1-9f0e-0d1e7a2b3c4d', title: 'Developer', employerName: 'Acme', location: 'Москва', externalUrl: 'https://hh.ru/vacancy/123', sourceCreatedAt: null, lastChangedAt: null, workFormats: ['REMOTE'] },
};

describe('vacancy event handling', () => {
  it('accepts both event types and checks the used fields', () => {
    expect(parseVacancyEvent(event).vacancyId).toBe(event.vacancy.id);
    expect(parseVacancyEvent(event)).toMatchObject({ employerName: 'Acme', location: 'Москва' });
    expect(parseVacancyEvent({ ...event, type: 'vacancy.updated' }).type).toBe('vacancy.updated');
    expect(() => parseVacancyEvent({ ...event, schemaVersion: 2 })).toThrow('Unsupported schemaVersion');
    expect(() => parseVacancyEvent({ ...event, vacancy: {} })).toThrow('Invalid vacancy.id');
  });

  it('logs and delivers before acknowledging and omits the vacancy snapshot', async () => {
    const calls: string[] = [];
    const message = {
      json: () => event,
      subject: event.type,
      time: new Date('2026-12-21T18:00:01.000Z'),
      ack: () => { calls.push('ack'); },
    };
    const logger = {
      log: (value: string) => { calls.push('log'); expect(value).toContain(event.eventId); expect(value).not.toContain('Developer'); },
      error: vi.fn(),
    };
    await logAndAck(message, logger, async (_event, publishedAt) => { expect(publishedAt).toEqual(message.time); calls.push('send'); });
    expect(calls).toEqual(['log', 'send', 'ack']);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('does not acknowledge malformed messages', async () => {
    const ack = vi.fn();
    const error = vi.fn();
    await logAndAck({ json: () => ({ ...event, schemaVersion: 2 }), subject: event.type, time: new Date(), ack }, { log: vi.fn(), error });
    expect(ack).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Unsupported schemaVersion'));
  });

  it('does not acknowledge a Telegram failure', async () => {
    const ack = vi.fn();
    const error = vi.fn();
    await logAndAck({ json: () => event, subject: event.type, time: new Date(), ack }, { log: vi.fn(), error }, async () => { throw new Error('Telegram delivery failed'); });
    expect(ack).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Telegram delivery failed'));
  });

  it('rejects invalid fields used in the notification', () => {
    expect(() => parseVacancyEvent({ ...event, vacancy: { ...event.vacancy, workFormats: [3] } })).toThrow('Invalid vacancy.workFormats');
    expect(() => parseVacancyEvent({ ...event, vacancy: { ...event.vacancy, sourceCreatedAt: 'bad' } })).toThrow('Invalid vacancy.sourceCreatedAt');
    expect(() => parseVacancyEvent({ ...event, vacancy: { ...event.vacancy, employerName: 3 } })).toThrow('Invalid vacancy.employerName');
    expect(() => parseVacancyEvent({ ...event, vacancy: { ...event.vacancy, location: 3 } })).toThrow('Invalid vacancy.location');
  });

  it('rejects missing or invalid NATS URLs', () => {
    expect(() => readNatsUrl(undefined)).toThrow('NATS_URL is required');
    expect(() => readNatsUrl('http://localhost:4222')).toThrow('NATS_URL must be');
    expect(readNatsUrl('nats://localhost:4222')).toBe('nats://localhost:4222');
  });
});

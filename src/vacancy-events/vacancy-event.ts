export type VacancyEventSummary = {
  eventId: string;
  type: 'vacancy.discovered' | 'vacancy.updated';
  schemaVersion: 1;
  occurredAt: string;
  vacancyId: string;
};

export function parseVacancyEvent(value: unknown): VacancyEventSummary {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Event must be an object');
  }
  const event = value as Record<string, unknown>;
  if (typeof event.eventId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event.eventId)) {
    throw new Error('Invalid eventId');
  }
  if (event.type !== 'vacancy.discovered' && event.type !== 'vacancy.updated') {
    throw new Error('Unsupported event type');
  }
  if (event.schemaVersion !== 1) {
    throw new Error('Unsupported schemaVersion');
  }
  if (typeof event.occurredAt !== 'string' || !Number.isFinite(Date.parse(event.occurredAt))) {
    throw new Error('Invalid occurredAt');
  }
  if (typeof event.vacancy !== 'object' || event.vacancy === null || typeof (event.vacancy as Record<string, unknown>).id !== 'string') {
    throw new Error('Invalid vacancy.id');
  }
  return {
    eventId: event.eventId,
    type: event.type,
    schemaVersion: 1,
    occurredAt: event.occurredAt,
    vacancyId: (event.vacancy as { id: string }).id,
  };
}

export type VacancyEventSummary = {
  eventId: string;
  type: 'vacancy.discovered' | 'vacancy.updated';
  schemaVersion: 1;
  occurredAt: string;
  vacancyId: string;
  title: string | null;
  employerName: string | null;
  location: string | null;
  externalUrl: string;
  sourceCreatedAt: string | null;
  lastChangedAt: string | null;
  workFormats: string[] | null;
};

function nullableText(value: unknown, name: string): string | null {
  if (value !== null && typeof value !== 'string') throw new Error(`Invalid vacancy.${name}`);
  return value;
}

function nullableDate(value: unknown, name: string): string | null {
  const text = nullableText(value, name);
  if (text !== null && !Number.isFinite(Date.parse(text))) throw new Error(`Invalid vacancy.${name}`);
  return text;
}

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
  const vacancy = event.vacancy as Record<string, unknown>;
  if (typeof vacancy.externalUrl !== 'string') throw new Error('Invalid vacancy.externalUrl');
  if (vacancy.workFormats !== null && (!Array.isArray(vacancy.workFormats) || !vacancy.workFormats.every((item) => typeof item === 'string'))) {
    throw new Error('Invalid vacancy.workFormats');
  }
  return {
    eventId: event.eventId,
    type: event.type,
    schemaVersion: 1,
    occurredAt: event.occurredAt,
    vacancyId: vacancy.id as string,
    title: nullableText(vacancy.title, 'title'),
    employerName: nullableText(vacancy.employerName, 'employerName'),
    location: nullableText(vacancy.location, 'location'),
    externalUrl: vacancy.externalUrl,
    sourceCreatedAt: nullableDate(vacancy.sourceCreatedAt, 'sourceCreatedAt'),
    lastChangedAt: nullableDate(vacancy.lastChangedAt, 'lastChangedAt'),
    workFormats: vacancy.workFormats as string[] | null,
  };
}

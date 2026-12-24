import type { VacancyEventSummary } from '../vacancy-events/vacancy-event.js';

const escape = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char]!,
  );

function workFormat(formats: string[] | null): string {
  if (!formats?.length) return 'Формат не указан';
  if (formats.includes('REMOTE')) return 'Удалённая';
  if (formats.includes('HYBRID')) return 'Гибрид';
  if (formats.includes('ON_SITE')) return 'Офис';
  return 'Другое';
}

function isRemote(formats: string[] | null): boolean {
  if (!formats?.length) return false;

  if (formats.includes('REMOTE')) return true;

  return false;
}

function date(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

function hhUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      (url.hostname === 'hh.ru' || url.hostname.endsWith('.hh.ru'))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

type VacancyMessageResult = 'good' | 'bad';

const mapperResult: Record<VacancyMessageResult, string> = {
  good: '🟥',
  bad: '🟩',
};

const getFormatWorkMark = (
  event: VacancyEventSummary,
): VacancyMessageResult => {
  if (isRemote(event.workFormats)) return 'good';

  return 'bad';
};

const getNoveltyMark = (event: VacancyEventSummary): VacancyMessageResult => {
  if (event.type === 'vacancy.discovered') return 'good';

  return 'bad';
};

const getVacancyPlace = (event: VacancyEventSummary) => {
  const isRemoteFormat = isRemote(event.workFormats);

  const place =
    !isRemoteFormat && event.location?.trim()
      ? ` · ${escape(event.location.trim())}`
      : '';
  return place;
};

const getVacancyHeading = (event: VacancyEventSummary) => {
  return event.type === 'vacancy.discovered' ? 'NEW' : 'UPDATED';
};

export function vacancyMessage(event: VacancyEventSummary): string {
  const novelty = getNoveltyMark(event);
  const heading = getVacancyHeading(event);
  const format = workFormat(event.workFormats);

  const workMarkType = getFormatWorkMark(event);

  const place = getVacancyPlace(event);

  const lines = [
    `<b>${mapperResult[novelty]}${mapperResult[workMarkType]} ${heading} · ${format}${place}</b>`,
  ];

  const title = escape(event.title || 'Без названия');
  const url = hhUrl(event.externalUrl);
  lines.push(`<b>${url ? `<a href="${escape(url)}">${title}</a>` : title}</b>`);
  if (event.employerName?.trim()) lines.push(escape(event.employerName.trim()));
  if (event.sourceCreatedAt)
    lines.push(`Создана: ${date(event.sourceCreatedAt)}`);
  if (event.lastChangedAt) lines.push(`Изменена: ${date(event.lastChangedAt)}`);
  return lines.join('\n');
}

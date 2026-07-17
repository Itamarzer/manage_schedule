import { DateTime } from 'luxon';

export const TIME_ZONE = 'Asia/Jerusalem';

export type CategoryId =
  | 'friday_hosting'
  | 'hospital_accompaniment'
  | 'random_weekday_visit';

type CategoryInfo = {
  id: CategoryId;
  label: string;
  color: string;
  softColor: string;
  textColor: string;
};

export const CATEGORIES: Record<CategoryId, CategoryInfo> = {
  friday_hosting: {
    id: 'friday_hosting',
    label: 'אירוח בשישי',
    color: '#0f766e',
    softColor: '#dff4ef',
    textColor: '#0c4a43',
  },
  hospital_accompaniment: {
    id: 'hospital_accompaniment',
    label: 'התלוות לבית חולים',
    color: '#2f6fed',
    softColor: '#e6edff',
    textColor: '#193f91',
  },
  random_weekday_visit: {
    id: 'random_weekday_visit',
    label: 'ביקור ביום אקראי בשבוע',
    color: '#c2415a',
    softColor: '#ffe8ed',
    textColor: '#842033',
  },
};

export const CATEGORY_IDS = Object.keys(CATEGORIES) as CategoryId[];

export function toUtcIso(date: string, time: string) {
  return DateTime.fromISO(`${date}T${time}`, { zone: TIME_ZONE }).toUTC().toISO();
}

export function slotDateInIsrael(isoValue: string) {
  return DateTime.fromISO(isoValue, { zone: 'utc' }).setZone(TIME_ZONE).toISODate();
}

export function timeInIsrael(isoValue: string) {
  return DateTime.fromISO(isoValue, { zone: 'utc' }).setZone(TIME_ZONE).toFormat('HH:mm');
}

export function dateInputInIsrael(isoValue: string) {
  return DateTime.fromISO(isoValue, { zone: 'utc' }).setZone(TIME_ZONE).toISODate() ?? '';
}

export function timeInputInIsrael(isoValue: string) {
  return DateTime.fromISO(isoValue, { zone: 'utc' }).setZone(TIME_ZONE).toFormat('HH:mm');
}

export function numericDateInIsrael(isoValue: string) {
  return DateTime.fromISO(isoValue, { zone: 'utc' }).setZone(TIME_ZONE).toFormat('dd.MM.yyyy');
}

export function formatHebrewDate(dateIso: string) {
  return DateTime.fromISO(dateIso, { zone: TIME_ZONE })
    .setLocale('he')
    .toFormat('cccc, d בLLLL yyyy');
}

export function formatSlotRange(startsAt: string, endsAt: string) {
  return `${timeInIsrael(startsAt)} - ${timeInIsrael(endsAt)}`;
}

export function todayInIsrael() {
  return DateTime.now().setZone(TIME_ZONE).toISODate() ?? '';
}

export function overlaps(
  leftStart: string,
  leftEnd: string,
  rightStart: string,
  rightEnd: string,
) {
  const leftStartMillis = DateTime.fromISO(leftStart).toMillis();
  const leftEndMillis = DateTime.fromISO(leftEnd).toMillis();
  const rightStartMillis = DateTime.fromISO(rightStart).toMillis();
  const rightEndMillis = DateTime.fromISO(rightEnd).toMillis();

  return leftStartMillis < rightEndMillis && rightStartMillis < leftEndMillis;
}

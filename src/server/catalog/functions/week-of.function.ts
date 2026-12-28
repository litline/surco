const DAY = 24 * 60 * 60_000;

/** `week:2026-53`: the one of ISO, which goes from Monday to Sunday and belongs to the year of its Thursday */
export function weekOf(date: Date): string {
    const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

    day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));

    const year = day.getUTCFullYear();
    const week = Math.ceil(((day.getTime() - Date.UTC(year, 0, 1)) / DAY + 1) / 7);

    return `week:${year}-${String(week).padStart(2, '0')}`;
}

/** The ones of the last weeks, the current one first */
export const lastWeeks = (date: Date, weeks: number) =>
    Array.from({ length: weeks }, (_, index) => weekOf(new Date(date.getTime() - index * 7 * DAY)));

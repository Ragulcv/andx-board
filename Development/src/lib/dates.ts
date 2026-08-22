/** Start of the calendar day in the runtime's configured local timezone. */
export function startOfLocalDay(value = new Date()): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** A due date is late only after its whole calendar day has elapsed. */
export function isPastDueDate(value: Date | string, now = new Date()): boolean {
  const due = new Date(value);
  due.setHours(23, 59, 59, 999);
  return due < now;
}

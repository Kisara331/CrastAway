export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00');
  return !Number.isNaN(date.getTime()) &&
    date.getFullYear() === Number(value.slice(0, 4)) &&
    date.getMonth() + 1 === Number(value.slice(5, 7)) &&
    date.getDate() === Number(value.slice(8, 10));
}

export function validAssignment(a) {
  return !!a && typeof a === 'object' && !Array.isArray(a) &&
    typeof a.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(a.id) &&
    typeof a.title === 'string' && a.title.trim().length > 0 && a.title.length <= 160 &&
    typeof a.course === 'string' && a.course.trim().length > 0 && a.course.length <= 80 &&
    validDate(a.due) &&
    typeof a.hours === 'number' && Number.isFinite(a.hours) && a.hours > 0 && a.hours <= 1000 &&
    Number.isInteger(a.difficulty) && a.difficulty >= 1 && a.difficulty <= 5 &&
    typeof a.weight === 'number' && Number.isFinite(a.weight) && a.weight >= 0 && a.weight <= 100 &&
    Number.isInteger(a.progress) && a.progress >= 0 && a.progress <= 100;
}

export const validId = id => typeof id === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

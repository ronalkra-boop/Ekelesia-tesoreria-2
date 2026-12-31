import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDaysBetween,
  filterItemsByDateRange,
  formatPeriodDescription,
  getLocalDateString,
  getPresetDateRange,
} from './dateFilters';

test('getLocalDateString formats YYYY-MM-DD using local calendar fields', () => {
  assert.equal(getLocalDateString(new Date(2026, 2, 7)), '2026-03-07');
  assert.equal(getLocalDateString(new Date(2026, 11, 31)), '2026-12-31');
});

test('filterItemsByDateRange includes boundary dates and excludes out-of-range items', () => {
  const items = [
    { id: '1', date: '2026-10-31' },
    { id: '2', date: '2026-11-01' },
    { id: '3', date: '2026-11-15' },
    { id: '4', date: '2026-11-30' },
    { id: '5', date: '2026-12-01' },
  ];

  const result = filterItemsByDateRange(items, '2026-11-01', '2026-11-30');
  assert.deepEqual(
    result.map((i) => i.id),
    ['2', '3', '4']
  );
});

test('getPresetDateRange returns open range for all and valid inclusive bounds for this_month', () => {
  const allRange = getPresetDateRange('all');
  assert.equal(allRange.startDate, '');
  assert.equal(allRange.endDate, '');

  const thisMonth = getPresetDateRange('this_month');
  assert.ok(thisMonth.startDate.endsWith('-01'));
  assert.ok(thisMonth.endDate >= thisMonth.startDate);
});

test('calculateDaysBetween and formatPeriodDescription handle exact day spans cleanly', () => {
  assert.equal(calculateDaysBetween('2026-11-01', '2026-11-15'), 15);
  assert.equal(calculateDaysBetween('', '2026-11-15'), null);
  assert.equal(formatPeriodDescription('', ''), 'Histórico Completo');
});

test('getPresetDateRange supports last_30_days inclusive 30-day span', () => {
  const range = getPresetDateRange('last_30_days');
  assert.ok(range.startDate.length === 10);
  assert.ok(range.endDate.length === 10);
  assert.equal(calculateDaysBetween(range.startDate, range.endDate), 30);
});


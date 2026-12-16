import { describe, it, expect } from 'vitest';
import { describeDays, describeHours } from '../CalendarBookings';
import type { BookingPage } from '../../../services/bookingPageService';

const page = (windows: BookingPage['availability_windows']): BookingPage => ({
  id: 'p', user_id: 'u', slug: 's', title: 't', description: null, duration_minutes: 30,
  buffer_before: 0, buffer_after: 0, availability_windows: windows, timezone: 'local',
  video_type: 'pulse', is_active: true, created_at: '',
});

describe('describeDays', () => {
  it('names a run of three or more days as a range', () => {
    expect(describeDays([1, 2, 3, 4, 5])).toBe('Monday to Friday');
  });
  it('lists short or broken sets', () => {
    expect(describeDays([4, 2])).toBe('Tue, Thu');
    expect(describeDays([1, 2])).toBe('Mon, Tue');
  });
  it('handles no days', () => {
    expect(describeDays([])).toBe('No days set');
  });
});

describe('describeHours', () => {
  it('shows one range when every day matches', () => {
    expect(describeHours(page([{ day: 1, start: '09:00', end: '17:00' }, { day: 2, start: '09:00', end: '17:00' }]))).toBe('9 AM to 5 PM');
  });
  it('says when hours differ by day', () => {
    expect(describeHours(page([{ day: 1, start: '09:00', end: '17:00' }, { day: 2, start: '13:00', end: '15:30' }]))).toBe('Different hours by day');
  });
});

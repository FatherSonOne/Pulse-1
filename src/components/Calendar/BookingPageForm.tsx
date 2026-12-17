/**
 * BookingPageForm.tsx
 * Create or edit a booking page. Extracted unchanged from BookingPageManager
 * (Calendar Cockpit PR 4) so the Settings manager and the Bookings tab share
 * one form; edit mode is new (pages could only be created before).
 */
import React, { useState } from 'react';
import {
  BookingPage,
  BookingPageConfig,
  createBookingPage,
  updateBookingPage,
} from '../../services/bookingPageService';

const DURATIONS = [15, 30, 45, 60, 90, 120];
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

interface FormState {
  title: string;
  slug: string;
  description: string;
  duration_minutes: number;
  video_type: BookingPage['video_type'];
  days: number[];
  start: string;
  end: string;
}

export const DEFAULT_BOOKING_FORM: FormState = {
  title: '',
  slug: '',
  description: '',
  duration_minutes: 30,
  video_type: 'pulse',
  days: [1, 2, 3, 4, 5],
  start: '09:00',
  end: '17:00',
};

export function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

function formFromPage(page: BookingPage): FormState {
  const w = page.availability_windows ?? [];
  return {
    title: page.title,
    slug: page.slug,
    description: page.description ?? '',
    duration_minutes: page.duration_minutes,
    video_type: page.video_type,
    days: Array.from(new Set(w.map(x => x.day))).sort(),
    start: w[0]?.start ?? DEFAULT_BOOKING_FORM.start,
    end: w[0]?.end ?? DEFAULT_BOOKING_FORM.end,
  };
}

export interface BookingPageFormProps {
  /** Edit this page; omit to create a new one. */
  page?: BookingPage;
  onSaved: (page: BookingPage) => void;
  onCancel: () => void;
}

export const BookingPageForm: React.FC<BookingPageFormProps> = ({ page, onSaved, onCancel }) => {
  const [form, setForm]     = useState<FormState>(() => (page ? formFromPage(page) : DEFAULT_BOOKING_FORM));
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState<string | null>(null);
  const unevenHours = !!page && new Set((page.availability_windows ?? []).map(w => `${w.start}-${w.end}`)).size > 1;

  function handleTitleChange(title: string) {
    setForm(prev => ({
      ...prev,
      title,
      slug: prev.slug || slugify(title),
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.slug.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const config: BookingPageConfig = {
        title: form.title.trim(),
        slug: form.slug.trim(),
        description: form.description.trim() || undefined,
        duration_minutes: form.duration_minutes,
        video_type: form.video_type,
        availability_windows: form.days.map(d => ({ day: d, start: form.start, end: form.end })),
      };
      if (page) {
        await updateBookingPage(page.id, config);
        onSaved({ ...page, ...config, description: config.description ?? null, availability_windows: config.availability_windows ?? page.availability_windows });
      } else {
        onSaved(await createBookingPage(config));
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-(--pulse-canvas-soft) dark:bg-(--pulse-surface) border border-(--pulse-border) rounded-xl p-4 space-y-3">
      {error && <p className="text-xs text-red-500">{error}</p>}
      {unevenHours && (
        <p className="text-xs text-(--pulse-ink-3)">This page has different hours on different days. Saving sets the hours below for every selected day.</p>
      )}
            <div>
        <label className="text-xs text-zinc-500 uppercase font-bold mb-1 block">Title</label>
        <input type="text" required value={form.title} onChange={e => handleTitleChange(e.target.value)} placeholder="30-minute intro call"
          className="w-full bg-(--pulse-surface) dark:bg-(--pulse-canvas) border border-(--pulse-border-strong) rounded-lg px-3 py-2 text-sm dark:text-white outline-hidden focus:border-(--pulse-rose) transition" />
      </div>
      <div>
        <label className="text-xs text-zinc-500 uppercase font-bold mb-1 block">URL slug</label>
        <div className="flex items-center">
          <span className="text-xs text-zinc-400 bg-(--pulse-surface-raised) dark:bg-(--pulse-surface-raised) border border-r-0 border-(--pulse-border-strong) rounded-l-lg px-2 py-2 whitespace-nowrap">/book/</span>
          <input type="text" required minLength={3} maxLength={60} pattern="[a-z0-9\-]+" value={form.slug} onChange={e => setForm(p => ({ ...p, slug: slugify(e.target.value) }))} placeholder="intro-call"
            className="flex-1 bg-(--pulse-surface) dark:bg-(--pulse-canvas) border border-(--pulse-border-strong) rounded-r-lg px-3 py-2 text-sm dark:text-white outline-hidden focus:border-(--pulse-rose) transition" />
        </div>
      </div>
      <div>
        <label className="text-xs text-zinc-500 uppercase font-bold mb-1 block">Duration</label>
        <div className="flex gap-2 flex-wrap">
          {DURATIONS.map(d => (
            <button key={d} type="button" onClick={() => setForm(p => ({ ...p, duration_minutes: d }))}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${form.duration_minutes === d ? 'bg-(--pulse-rose) border-(--pulse-rose) text-white' : 'border-(--pulse-border-strong) text-(--pulse-ink-2) hover:border-(--pulse-rose-soft)'}`}>
              {d}m
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-xs text-zinc-500 uppercase font-bold mb-2 block">Available days</label>
        <div className="flex gap-1.5">
          {DAYS.map((day, i) => (
            <button key={i} type="button" onClick={() => setForm(p => ({ ...p, days: p.days.includes(i) ? p.days.filter(d => d !== i) : [...p.days, i] }))}
              className={`w-8 h-8 rounded-full text-xs font-medium transition ${form.days.includes(i) ? 'bg-(--pulse-rose) text-white' : 'bg-(--pulse-surface-raised) dark:bg-(--pulse-surface-raised) text-zinc-500 hover:bg-(--pulse-surface-raised) dark:hover:bg-(--pulse-surface-raised)'}`}>
              {day[0]}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-zinc-500 uppercase font-bold mb-1 block">Start time</label>
          <input type="time" aria-label="Availability start time" value={form.start} onChange={e => setForm(p => ({ ...p, start: e.target.value }))}
            className="w-full bg-(--pulse-surface) dark:bg-(--pulse-canvas) border border-(--pulse-border-strong) rounded-lg px-3 py-2 text-sm dark:text-white outline-hidden focus:border-(--pulse-rose) transition" />
        </div>
        <div>
          <label className="text-xs text-zinc-500 uppercase font-bold mb-1 block">End time</label>
          <input type="time" aria-label="Availability end time" value={form.end} onChange={e => setForm(p => ({ ...p, end: e.target.value }))}
            className="w-full bg-(--pulse-surface) dark:bg-(--pulse-canvas) border border-(--pulse-border-strong) rounded-lg px-3 py-2 text-sm dark:text-white outline-hidden focus:border-(--pulse-rose) transition" />
        </div>
      </div>
      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="flex-1 py-2 text-sm text-zinc-500 hover:text-zinc-700 transition">Cancel</button>
        <button type="submit" disabled={saving} className="flex-1 py-2 bg-(--pulse-rose) hover:bg-(--pulse-rose-deep) text-white text-sm font-semibold rounded-lg transition disabled:opacity-50">
          {saving ? (page ? 'Saving…' : 'Creating…') : (page ? 'Save' : 'Create')}
        </button>
      </div>
    </form>
  );
};

export default BookingPageForm;

/**
 * BookingPageManager.tsx
 * Manage booking pages inside CalendarSettingsPanel.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Copy, Check, Trash2, RefreshCw, ExternalLink, ToggleLeft, ToggleRight } from 'lucide-react';
import { BookingPageForm } from './BookingPageForm';
import {
  BookingPage,
  getMyBookingPages,
  updateBookingPage,
  deleteBookingPage,
} from '../../services/bookingPageService';

export const BookingPageManager: React.FC = () => {
  const [pages, setPages]           = useState<BookingPage[]>([]);
  const [loading, setLoading]       = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [copiedId, setCopiedId]     = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setPages(await getMyBookingPages()); }
    catch { /* tables not migrated yet */ }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function handleToggle(id: string, isActive: boolean) {
    await updateBookingPage(id, { is_active: !isActive });
    setPages(prev => prev.map(p => p.id === id ? { ...p, is_active: !isActive } : p));
  }

  async function handleDelete(id: string) {
    await deleteBookingPage(id);
    setPages(prev => prev.filter(p => p.id !== id));
  }

  function handleCopy(slug: string, id: string) {
    const url = `${window.location.origin}/book/${slug}`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  if (loading) return <div className="py-6 text-center text-zinc-400 text-sm">Loading booking pages…</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-(--pulse-ink-2) uppercase tracking-wide">Booking Pages</h3>
        <button type="button" onClick={() => setShowCreate(s => !s)} className="flex items-center gap-1.5 text-xs text-(--pulse-rose) hover:text-(--pulse-rose-deep) font-medium transition">
          <Plus className="w-3.5 h-3.5" /> New page
        </button>
      </div>

      {/* Create form */}
      {showCreate && (
        <BookingPageForm
          onSaved={p => { setPages(prev => [p, ...prev]); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {/* Pages list */}
      {pages.length === 0 && !showCreate ? (
        <div className="text-center py-6 text-zinc-400 text-sm">
          No booking pages yet. Create one to let others schedule time with you.
        </div>
      ) : (
        <div className="space-y-2">
          {pages.map(page => (
            <div key={page.id} className="flex items-center gap-3 p-3 bg-(--pulse-canvas-soft) dark:bg-(--pulse-surface) border border-(--pulse-border) rounded-xl group">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200 truncate">{page.title}</span>
                  <span className="text-[10px] text-zinc-400">{page.duration_minutes}m</span>
                  {!page.is_active && <span className="text-[10px] bg-(--pulse-surface-raised) dark:bg-(--pulse-surface-raised) text-zinc-500 px-1.5 py-0.5 rounded-sm">Inactive</span>}
                </div>
                <div className="text-xs text-zinc-400 font-mono truncate">/book/{page.slug}</div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button type="button" onClick={() => handleCopy(page.slug, page.id)} title="Copy link" className="p-1.5 text-zinc-400 hover:text-(--pulse-rose) transition rounded-sm">
                  {copiedId === page.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <a href={`/book/${page.slug}`} target="_blank" rel="noopener noreferrer" title="Open booking page" className="p-1.5 text-zinc-400 hover:text-(--pulse-rose) transition rounded-sm">
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button type="button" onClick={() => void handleToggle(page.id, page.is_active)} title={page.is_active ? 'Deactivate' : 'Activate'} className="p-1.5 text-zinc-400 hover:text-(--pulse-rose) transition rounded-sm">
                  {page.is_active ? <ToggleRight className="w-4 h-4 text-(--pulse-rose)" /> : <ToggleLeft className="w-4 h-4" />}
                </button>
                <button type="button" onClick={() => void handleDelete(page.id)} title="Delete" className="p-1.5 text-zinc-400 hover:text-red-500 transition rounded-sm opacity-0 group-hover:opacity-100">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default BookingPageManager;

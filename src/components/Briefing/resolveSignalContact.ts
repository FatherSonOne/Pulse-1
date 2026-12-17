// PR-046: Briefing signals carry `subjectId` = relationship_profiles /
// conflict_tracking `contact_identifier`, which may be a contact id, an email
// address, a phone number or a name. Resolve it to a contacts.id so the click
// opens that person's card instead of the Contacts list.

import type { Contact } from '../../types';

const digits = (s: string) => s.replace(/\D/g, '');

export function resolveSignalContactId(
  contacts: ReadonlyArray<Pick<Contact, 'id' | 'name' | 'email' | 'phone'>>,
  identifier?: string
): string | null {
  const raw = identifier?.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const byId = contacts.find((c) => c.id === raw);
  if (byId) return byId.id;
  if (lower.includes('@')) {
    const byEmail = contacts.find((c) => c.email?.trim().toLowerCase() === lower);
    if (byEmail) return byEmail.id;
  }
  const d = digits(raw);
  if (d.length >= 7) {
    const byPhone = contacts.find((c) => c.phone && digits(c.phone).endsWith(d.slice(-10)));
    if (byPhone) return byPhone.id;
  }
  const byName = contacts.filter((c) => c.name?.trim().toLowerCase() === lower);
  return byName.length === 1 ? byName[0].id : null;
}

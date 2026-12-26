// Lieu et lien d'une tâche. Un lien peut venir d'un ami : seules les adresses web http(s) s'ouvrent.
export const MAX_LOCATION = 200;
export const MAX_LINK = 500;

export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, MAX_LINK);
  if (!text || /\s/.test(text)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+:\d/.test(text) ? text : `https://${text}`);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}
/** « meet.google.com/abc » : ce qu'on lit dans la fiche */
export const linkLabel = (href: string) => { const u = new URL(href); return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '')).slice(0, 60); };
/** Plans s'ouvre sur iPhone ; ailleurs, la version web */
export const mapLink = (place: string) => `https://maps.apple.com/?q=${encodeURIComponent(place)}`;

import { ExternalLink, Link2, MapPin } from 'lucide-react';
import { linkLabel, mapLink, safeLink } from '@/lib/places';

/** Lieu et lien d'une tâche, à toucher pour ouvrir */
export function PlaceLines({ location, link, className = '' }: { location?: string; link?: string; className?: string }) {
  const href = safeLink(link), place = location?.trim();
  if (!place && !link?.trim()) return null;
  const row = 'flex min-h-[48px] items-center gap-3 px-3.5 py-2 text-[15px]';
  const ink = { color: 'var(--text-primary)' }, muted = { color: 'var(--text-secondary)' };
  return (
    <div className={`overflow-hidden rounded-2xl ${className}`} style={{ backgroundColor: 'var(--bg-secondary)' }}>
      {place && (
        <a href={mapLink(place)} target="_blank" rel="noopener noreferrer" className={row} style={ink}>
          <MapPin size={17} className="flex-shrink-0" style={muted} /><span className="min-w-0 flex-1 break-words">{place}</span><ExternalLink size={15} className="flex-shrink-0" style={muted} />
        </a>
      )}
      {link?.trim() && (href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={row} style={{ ...ink, borderTop: place ? '1px solid var(--border-subtle)' : undefined }}>
          <Link2 size={17} className="flex-shrink-0" style={muted} /><span className="min-w-0 flex-1 truncate">{linkLabel(href)}</span><ExternalLink size={15} className="flex-shrink-0" style={muted} />
        </a>
      ) : <p className={row} style={{ ...muted, borderTop: place ? '1px solid var(--border-subtle)' : undefined }}><Link2 size={17} className="flex-shrink-0" /><span className="min-w-0 break-all">{link}</span></p>)}
    </div>
  );
}

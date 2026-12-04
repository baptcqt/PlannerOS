// Une tuile « coup d'œil » : icône de la couleur de sa catégorie, nom, valeur, période.
import { groupColor, tileById, type GlanceCtx } from '@/sport/glance';

export function GlanceTileView({ id, ctx, dim, ring, bench }: { id: string; ctx: GlanceCtx; dim?: boolean; ring?: string; bench?: boolean }) {
  const t = tileById(id);
  if (!t) return null;
  const color = groupColor(t.group);
  return (
    <div className="h-[72px] select-none rounded-2xl px-3 py-2" style={{
      backgroundColor: bench ? 'var(--bg-secondary)' : 'var(--bg-card)', opacity: dim ? 0.3 : 1,
      boxShadow: ring ? `inset 3px 0 0 ${ring}` : undefined, WebkitUserSelect: 'none', WebkitTouchCallout: 'none',
    }}>
      <div className="flex items-center gap-1.5">
        <t.Icon size={13} color={color} strokeWidth={2.4} className="flex-shrink-0" />
        <p className="truncate text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{t.label}</p>
      </div>
      <p className="mt-0.5 truncate text-[17px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{t.value(ctx)}</p>
      <p className="truncate text-[10px]" style={{ color: 'var(--text-secondary)', opacity: 0.8 }}>{t.period}</p>
    </div>
  );
}

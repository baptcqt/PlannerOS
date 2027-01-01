// Planning d'entraînement : jours de la semaine, type de séance et routine de chaque jour.
import { useMemo, useState } from 'react';
import { Flame } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '@/sport/useSportStore';
import { SPORT_TYPES, sportMeta, type SportType } from '@/sport/icons';
import { toLocalDateStr } from '@/lib/dateUtils';
import { useHaptics } from '@/hooks/useHaptics';
import { BottomSheet } from './BottomSheet';
import { dayRoutine, setDayRoutine, useGym } from '@/sport/gym/store';
import { isGymType } from '@/sport/gym/types';
import { RoutineChips } from './gym/RoutineChips';
import { Big, RoutineTag, TextButton } from './gym/ui';
import { Switch } from '@/components/common/Switch';
import { applyGroups } from '@/sport/groups';
import { flame, rulesAt, withDays, withRule, type SportPlan } from '@/sport/plan';

// Ordre d'affichage lundi → dimanche (valeurs getDay())
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const LETTERS: Record<number, string> = { 1: 'L', 2: 'M', 3: 'M', 4: 'J', 5: 'V', 6: 'S', 0: 'D' };
const NAMES: Record<number, string> = { 1: 'Lundi', 2: 'Mardi', 3: 'Mercredi', 4: 'Jeudi', 5: 'Vendredi', 6: 'Samedi', 0: 'Dimanche' };

export function PlanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { accent, code } = useAppStore(useShallow(s => ({ accent: s.settings.accentColor, code: s.settings.syncCode })));
  const { plan, updatePlan } = useSportStore(useShallow(s => ({ plan: s.plan, updatePlan: s.updatePlan })));
  const { vibrateLight } = useHaptics();
  const [editing, setEditing] = useState<number | null>(null);

  const items = useGym(s => s.items);

  // Planning verrouillé : on prévient avant de remettre la flamme à zéro (une seule fois par ouverture)
  const workouts = useSportStore(s => s.workouts);
  const streak = useMemo(() => (open ? flame(plan, applyGroups(workouts, plan.groups), toLocalDateStr()).count : 0), [open, plan, workouts]);
  const [ask, setAsk] = useState<SportPlan['days'] | null>(null);
  const change = (days: SportPlan['days'], sure = false) => {
    if (plan.strictPlan && streak > 0 && !sure) { setAsk(days); return false; }
    updatePlan(withDays(plan, days, toLocalDateStr()), code);
    return true;
  };
  const rules = rulesAt(plan, toLocalDateStr());
  const RULES: [string, boolean, () => void][] = [
    ['Un autre sport compte', !rules.sport, () => updatePlan(withRule(plan, { sport: !rules.sport }, toLocalDateStr()), code)],
    ['Rattraper un autre jour', !rules.day, () => updatePlan(withRule(plan, { day: !rules.day }, toLocalDateStr()), code)],
    ['Changer le planning éteint la flamme', !!plan.strictPlan, () => updatePlan({ strictPlan: !plan.strictPlan }, code)],
  ];

  const toggleDay = (d: number) => {
    vibrateLight();
    const days = { ...plan.days };
    if (days[d]) delete days[d]; // sa routine reste notée : le jour remis la retrouve
    else days[d] = Object.values(days)[0] ?? 'street';
    change(days);
  };

  const setType = (d: number, t: SportType) => {
    vibrateLight();
    if (plan.days[d] !== t && !change({ ...plan.days, [d]: t })) return;
    // Salle ou Street workout : ses routines s'affichent juste en dessous. Un autre sport n'en a pas
    if (isGymType(t)) return;
    if (dayRoutine(items, d)) setDayRoutine(d, null);
    setEditing(null);
  };

  const selected = WEEK.filter(d => plan.days[d]);

  return (
    <BottomSheet open={open} onClose={onClose}>
      <div className="px-5 pb-10">
        <h2 className="text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>Planning d'entraînement</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Choisis les jours où tu veux t'entraîner.</p>

        <div className="mt-4 flex justify-between">
          {WEEK.map(d => {
            const on = !!plan.days[d];
            return (
              <button key={d} type="button" onClick={() => toggleDay(d)} aria-pressed={on} aria-label={NAMES[d]}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[15px] font-bold transition-colors"
                style={{ backgroundColor: on ? accent : 'var(--bg-secondary)', color: on ? 'var(--on-accent)' : 'var(--text-primary)' }}>
                {LETTERS[d]}
              </button>
            );
          })}
        </div>

        {selected.length > 0 && (
          <div className="mt-6 space-y-2">
            <h3 className="px-1 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Type de séance</h3>
            {selected.map(d => {
              const meta = sportMeta(plan.days[d]);
              const routine = isGymType(plan.days[d]) ? dayRoutine(items, d) : null;
              return (
                <div key={d} className="rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <button type="button" onClick={() => setEditing(editing === d ? null : d)}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left min-h-[46px]" aria-expanded={editing === d}>
                    <span className="flex-1 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{NAMES[d]}</span>
                    <span className="flex flex-shrink-0"><meta.Icon size={18} color={accent} /></span>
                    <span className="flex-shrink-0 text-sm" style={{ color: 'var(--text-secondary)' }}>{meta.label}</span>
                    {routine && <RoutineTag name={routine.name} />}
                  </button>
                  {editing === d && (<>
                    <div className="grid grid-cols-5 gap-1.5 px-3 pb-3">
                      {SPORT_TYPES.map(t => (
                        <button key={t.id} type="button" onClick={() => setType(d, t.id)}
                          className="flex flex-col items-center gap-1 rounded-xl py-2"
                          style={{ backgroundColor: plan.days[d] === t.id ? `${accent}33` : 'var(--bg-card)' }}>
                          <t.Icon size={20} color={plan.days[d] === t.id ? accent : 'var(--text-primary)'} />
                          <span className="text-[12px] leading-tight" style={{ color: 'var(--text-secondary)' }}>{t.label}</span>
                        </button>
                      ))}
                    </div>
                    {isGymType(plan.days[d]) && (
                      <div className="mx-3 pb-3 pt-2.5" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                        <p className="mb-2 px-1 text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>Routine</p>
                        <RoutineChips value={routine?.id ?? null} onPick={id => setDayRoutine(d, id)} bg={{ backgroundColor: 'var(--bg-card)' }} />
                      </div>
                    )}
                  </>)}
                </div>
              );
            })}
          </div>
        )}

        {selected.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 px-1 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Règles de la flamme</h3>
            <div className="rounded-2xl px-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              {RULES.map(([label, on, toggle], i) => (
                <div key={label} className="flex min-h-[54px] items-center gap-3" style={{ borderTop: i ? '1px solid var(--border-subtle)' : undefined }}>
                  <span className="min-w-0 flex-1 py-2 text-[15px] font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>{label}</span>
                  <Switch on={on} label={label} onChange={() => { vibrateLight(); toggle(); }} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <BottomSheet open={!!ask} onClose={() => setAsk(null)} size="compact" z={60}>
        <div className="px-5 pb-6">
          <p className="flex items-center gap-2 text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}><Flame size={24} color="#FF9F0A" fill="#FF9F0A" /> Repartir à zéro ?</p>
          <p className="mb-5 mt-2 text-[16px] leading-snug" style={{ color: 'var(--text-secondary)' }}>Changer le planning éteint ta flamme de {streak} semaine{streak > 1 ? 's' : ''}.</p>
          <Big onClick={() => setAsk(null)}>Garder ma flamme</Big>
          <TextButton danger onClick={() => { change(ask!, true); setAsk(null); }}>Changer quand même</TextButton>
        </div>
      </BottomSheet>
    </BottomSheet>
  );
}

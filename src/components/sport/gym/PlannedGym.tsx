// Séance de musculation prévue (ou manquée), touchée dans le Calendrier : sa routine en détail, la planifier, la commencer.
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ChevronRight } from 'lucide-react';
import { toLocalDateStr } from '@/lib/dateUtils';
import { useSportStore } from '@/sport/useSportStore';
import { sportMeta } from '@/sport/icons';
import type { Session } from '@/sport/plan';
import { openPast } from '@/sport/gym/actions';
import { setDayRoutine, useGym } from '@/sport/gym/store';
import { doDate, plannedRoutine } from '@/sport/gym/today';
import { useSportUI } from '@/sport/gym/ui';
import { planSession } from '../sportActions';
import { RoutineChips } from './RoutineChips';
import { itemLine, routineTotal } from './routineText';
import { SupersetBar, SupersetTag } from './Superset';
import { supersetPlaces } from '@/sport/gym/superset';
import { Big, ExoImage, H3, TextButton } from './ui';
import { P, S, SOFT, spanOf, useExoOf } from './kit';

export function PlannedGym({ s, onClose, onExercise }: { s: Session; onClose: () => void; onExercise?: (key: string) => void }) {
  const items = useGym(x => x.items), plan = useSportStore(x => x.plan);
  const exoOf = useExoOf();
  const date = s.plannedDate!, day = parseISO(date), today = toLocalDateStr();
  const routine = plannedRoutine(items, plan, date), type = s.type === 'street' ? 'street' : 'gym';
  const places = supersetPlaces(routine?.items ?? []);
  const missed = s.state === 'missed', now = doDate(s) === today;
  const long = format(day, 'EEEE d MMMM', { locale: fr });
  const didIt = () => {
    // Jour et heure prévus, une heure : à ajuster dans la page
    const from = s.task?.startTime ?? '18:00', min = s.task?.durationMinutes ?? 60, end = new Date(`${date}T${from}:00`);
    end.setMinutes(end.getMinutes() + min);
    onClose();
    openPast({ type, rt: routine?.id ?? null, ...spanOf(date, from, format(end, 'HH:mm')) });
  };
  const planBtn = (
    <button type="button" onClick={() => { onClose(); planSession(s); }} className="min-h-[54px] flex-shrink-0 rounded-full px-6 text-[17px] font-bold" style={{ ...SOFT, ...P }}>
      {missed ? 'Replanifier' : s.task?.startTime ? 'Déplacer' : 'Planifier'}
    </button>
  );
  const start = () => { onClose(); useSportUI.getState().launch({ rt: routine?.id ?? null, type }); };
  return (
    <>
      <div className="flex flex-shrink-0 items-start gap-2 px-4 pb-3">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] first-letter:uppercase" style={S}>{date === today ? `Aujourd’hui, ${long}` : long}{s.task?.startTime && doDate(s) === date ? ` à ${s.task.startTime}` : ''}</p>
          <h2 className="break-words text-[24px] font-bold leading-tight" style={P}>{routine?.name ?? sportMeta(s.type).title}</h2>
          <p className="text-[14px]" style={S}>{routine ? routineTotal(routine.items) : missed ? 'Séance manquée' : 'Sans routine'}{doDate(s) !== date ? ` · déplacée au ${format(parseISO(doDate(s)!), 'd MMM', { locale: fr })}` : ''}</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto scroll-touch px-4 pb-4">
        {routine ? routine.items.map((x, i) => {
          const exo = exoOf(x.ex, 'Exercice inconnu');
          return (
            <button key={i} type="button" onClick={() => onExercise?.(x.ex)} className="relative flex overflow-hidden min-h-[64px] w-full items-center gap-3 rounded-2xl px-3 text-left" style={SOFT}>
              {places[i] && <SupersetBar n={places[i].n} />}
              <ExoImage exo={exo} size={46} />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-semibold leading-tight" style={P}>{exo.name}</span><span className="text-[13px]" style={S}>{itemLine(x, places[i])}</span></span>
              {places[i] && <SupersetTag n={places[i].n} />}
              <ChevronRight size={18} style={S} className="flex-shrink-0" />
            </button>
          );
        }) : <div className="pt-2"><div className="mb-3"><H3>Choisir une routine</H3></div><RoutineChips value={null} onPick={id => setDayRoutine(day.getDay(), id)} /></div>}
      </div>
      <div className="flex-shrink-0 px-4 pb-safe pt-2">
        <div className="flex gap-2.5 pb-3">{missed || now ? <>{planBtn}<div className="min-w-0 flex-1">{missed && !now ? <Big onClick={didIt}>Je l’ai faite</Big> : <Big onClick={start}>Commencer</Big>}</div></>
          : <Big onClick={() => { onClose(); planSession(s); }}>{s.task?.startTime ? 'Déplacer' : 'Planifier'}</Big>}</div>
        {missed && now && <TextButton onClick={didIt}>Je l’ai faite</TextButton>}
      </div>
    </>
  );
}

// Petites feuilles de la séance : effort ressenti, repos d'un exercice, terminer, abandonner, séance oubliée.
import { useState } from 'react';
import { format, isToday, isYesterday } from 'date-fns';
import { fr } from 'date-fns/locale';
import { formatMinutes } from '@/sport/hevy';
import { num, plural } from '@/sport/gym/calc';
import { doneSets, liveStats, liveTitle, type Live, type LiveExo } from '@/sport/gym/live';
import { rpeText, RPES } from '@/sport/gym/pad';
import { MAX_REST } from '@/sport/gym/types';
import { BottomSheet } from '../BottomSheet';
import { PhotoPicker } from '../PhotoPicker';
import { Stepper } from './SetsSheet';
import { Big, ExoImage, H3, TextButton, Tile } from './ui';
import { P, restLabel, restStep, S, SOFT, useExoOf } from './kit';

interface RpeProps { value?: number; onChange: (v: number | undefined) => void }
export function RpeSheet({ open, onClose, ...p }: RpeProps & { open: boolean; onClose: () => void }) {
  return <BottomSheet open={open} onClose={onClose} size="compact" z={55}><Rpe {...p} /></BottomSheet>;
}
function Rpe({ value, onChange }: RpeProps) {
  const [v, setV] = useState(value ?? 8);
  return (
    <div className="px-4 pb-4 text-center">
      <p className="text-[46px] font-bold leading-none tabular-nums" style={P}>{num(v)}</p>
      <p className="mt-2 text-[18px] font-bold" style={P}>{rpeText(v)[0]}</p>
      <p className="mb-5 text-[15px]" style={S}>{rpeText(v)[1]}</p>
      <div className="mb-4 grid grid-cols-9 gap-1" role="group" aria-label="Effort ressenti">
        {RPES.map(x => <button key={x} type="button" aria-pressed={v === x} onClick={() => setV(x)} className="min-h-[48px] rounded-xl text-[15px] font-bold tabular-nums" style={v === x ? { backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' } : { ...SOFT, ...P }}>{num(x)}</button>)}
      </div>
      <Big onClick={() => onChange(v)}>Valider</Big>
      {value !== undefined && <TextButton onClick={() => onChange(undefined)}>Effacer</TextButton>}
    </div>
  );
}

export function RestSheet({ exo, onChange, onClose }: { exo: LiveExo | null; onChange: (v: number) => void; onClose: () => void }) {
  return (
    <BottomSheet open={!!exo} onClose={onClose} size="compact" z={55}>
      {exo && (
        <div className="space-y-3 px-4 pb-4">
          <h2 className="px-1 text-[20px] font-bold" style={P}>{exo.name}</h2>
          <Stepper label="Repos" value={restLabel(exo.rest).replace('Aucune', 'Aucun')} min={exo.rest <= 0} max={exo.rest >= MAX_REST} onMinus={() => onChange(restStep(exo.rest, -1))} onPlus={() => onChange(restStep(exo.rest, 1))} />
          <Big onClick={onClose}>Terminé</Big>
        </div>
      )}
    </BottomSheet>
  );
}

const minutesOf = (l: Live, end = Date.now()) => Math.max(0, Math.round((end - Date.parse(l.start)) / 60_000));

export function FinishSheet({ l, open, onSave, onPhotos, onQuit, onClose }: { l: Live; open: boolean; onSave: () => void; onPhotos: (f: (refs: string[]) => string[]) => void; onQuit: () => void; onClose: () => void }) {
  const exoOf = useExoOf(), st = liveStats(l), direct = l.kind === 'live';
  const missed = [st.missedSets && [st.missedSets, st.missedSets > 1 ? 'séries non cochées' : 'série non cochée'], st.missedExos && [st.missedExos, st.missedExos > 1 ? 'exercices non faits' : 'exercice non fait']].filter(Boolean) as [number, string][];
  if (!st.done) return (
    <BottomSheet open={open} onClose={onClose} size="compact" z={55}>
      <div className="space-y-2 px-5 pb-6">
        <h2 className="text-[22px] font-bold" style={P}>Aucune série cochée</h2>
        <p className="pb-3 text-[15px]" style={S}>Coche au moins une série pour garder cette séance.</p>
        <Big onClick={onClose}>Continuer</Big>
        <TextButton danger onClick={onQuit}>{direct ? 'Abandonner la séance' : 'Fermer sans enregistrer'}</TextButton>
      </div>
    </BottomSheet>
  );
  return (
    <BottomSheet open={open} onClose={onClose} z={55} scroll={false}>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-touch px-4">
        <h2 className="mb-3 px-1 text-[22px] font-bold" style={P}>Terminer la séance ?</h2>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2"><Tile label="Temps" value={formatMinutes(minutesOf(l))} /><Tile label="Volume" value={st.volume} /><Tile label="Séries" value={String(st.done)} /></div>
        {missed.length > 0 && (
          <div className="mt-2 grid auto-cols-fr grid-flow-col gap-2">
            {missed.map(([n, text]) => <div key={text} className="flex min-h-[58px] items-center gap-2.5 rounded-2xl px-3.5 py-2" style={{ boxShadow: 'inset 0 0 0 1px var(--border-subtle)' }}><span className="text-[20px] font-bold tabular-nums" style={P}>{n}</span><span className="text-[14px] leading-tight" style={S}>{text}</span></div>)}
          </div>
        )}
        <div className="mb-2 mt-5"><H3>Photos</H3></div>
        <PhotoPicker photos={(l.media ?? []).map(m => m.url)} onAdd={r => onPhotos(p => [...p, r])} onRemove={r => onPhotos(p => p.filter(x => x !== r))} />
        <div className="mb-2 mt-5"><H3>Exercices effectués</H3></div>
        <div className="rounded-2xl px-3" style={SOFT}>
          {l.exos.filter(e => e.sets.some(s => s.done)).map((e, i) => (
            <div key={e.k} className="flex min-h-[52px] items-center gap-3 py-1.5" style={{ borderTop: i ? '1px solid var(--border-subtle)' : undefined }}>
              <ExoImage exo={exoOf(e.ex, e.name)} name={e.name} size={37} />
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold" style={P}>{e.name}</span>
              <span className="text-[14px]" style={S}>{plural(e.sets.filter(s => s.done).length, 'série')}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex-shrink-0 px-4 pb-safe pt-3"><Big onClick={onSave}>Enregistrer la séance</Big><TextButton onClick={onClose}>Continuer la séance</TextButton></div>
    </BottomSheet>
  );
}

export function QuitSheet({ l, open, onQuit, onClose }: { l: Live; open: boolean; onQuit: () => void; onClose: () => void }) {
  const direct = l.kind === 'live', n = doneSets(l).length;
  return (
    <BottomSheet open={open} onClose={onClose} size="compact" z={55}>
      <div className="space-y-2 px-5 pb-6">
        <h2 className="text-[22px] font-bold" style={P}>{direct ? 'Abandonner la séance ?' : 'Fermer sans enregistrer ?'}</h2>
        <p className="pb-3 text-[15px]" style={S}>{direct ? `${plural(n, 'série')} cochée${n > 1 ? 's' : ''}, qui ne ${n > 1 ? 'seront' : 'sera'} pas gardée${n > 1 ? 's' : ''}.` : 'Tes changements ne seront pas gardés.'}</p>
        <Big onClick={onClose}>Continuer</Big>
        <TextButton danger onClick={onQuit}>{direct ? 'Abandonner' : 'Fermer'}</TextButton>
      </div>
    </BottomSheet>
  );
}

const dayOf = (d: Date) => (isToday(d) ? 'à' : isYesterday(d) ? 'hier à' : `${format(d, 'EEEE d MMMM', { locale: fr })} à`);
export function ForgottenSheet({ l, onFinish, onContinue, onQuit }: { l: Live | null; onFinish: () => void; onContinue: () => void; onQuit: () => void }) {
  const st = l && liveStats(l), at = new Date(l?.at ?? 0), time = format(at, 'HH:mm');
  return (
    <BottomSheet open={!!l} onClose={onContinue} size="compact" z={75}>
      {l && st && (
        <div className="space-y-2 px-5 pb-6">
          <h2 className="text-[22px] font-bold" style={P}>Ta séance est encore ouverte</h2>
          <p className="pb-3 text-[16px] leading-snug" style={S}>{liveTitle(l)} · {st.done ? `${st.done} série${st.done > 1 ? 's' : ''} sur ${st.all}.` : 'aucune série cochée.'}{st.done > 0 && <><br />Dernière série cochée {dayOf(at)} {time}.</>}</p>
          {st.done ? <Big onClick={onFinish}>Terminer à {time}</Big> : <Big onClick={onQuit}>Abandonner</Big>}
          <TextButton onClick={onContinue}>Continuer la séance</TextButton>
        </div>
      )}
    </BottomSheet>
  );
}

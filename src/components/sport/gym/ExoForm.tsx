// Créer ou modifier un exercice sur mesure : nom, zones, et ce qu'on note (répétitions ou temps).
import { useState } from 'react';
import { EyeOff } from 'lucide-react';
import { notify } from '@/lib/notice';
import { BottomSheet } from '../BottomSheet';
import { hideCustomExo, saveCustomExo, useGym } from '@/sport/gym/store';
import { ZONES, type CustomExo, type Zone } from '@/sport/gym/types';
import { Big, Chip, H3, Segment, TextButton } from './ui';
import { P, SOFT } from './kit';

export interface ExoDraft { id?: string; name?: string }

export function ExoForm({ draft, onClose, onSaved, z = 60 }: { draft: ExoDraft | null; onClose: () => void; onSaved?: (id: string) => void; z?: number }) {
  return (
    <BottomSheet open={!!draft} onClose={onClose} z={z} scroll={false}>
      {draft && <Form key={draft.id ?? 'new'} draft={draft} onClose={onClose} onSaved={onSaved} />}
    </BottomSheet>
  );
}

function Form({ draft, onClose, onSaved }: { draft: ExoDraft; onClose: () => void; onSaved?: (id: string) => void }) {
  const [cur] = useState(() => (draft.id ? useGym.getState().items[`ex:${draft.id}`]?.data as CustomExo | undefined : undefined));
  const [name, setName] = useState(cur?.name ?? draft.name ?? '');
  /** undefined : pas encore choisie ; null : Corps entier */
  const [zone, setZone] = useState<Zone | null | undefined>(cur ? cur.zone : undefined);
  const [others, setOthers] = useState<Zone[]>(cur?.others ?? []);
  const [mode, setMode] = useState<'reps' | 'time'>(cur?.mode ?? 'reps');
  const choose = (z: Zone | null) => { setZone(z); setOthers(o => o.filter(x => x !== z)); };
  const ready = !!name.trim() && zone !== undefined;
  const save = () => {
    if (!ready) return;
    const id = saveCustomExo({ id: cur?.id, name: name.trim(), zone, others: zone ? others : [], mode });
    onClose();
    onSaved?.(id);
  };
  const hide = () => { const undo = hideCustomExo(cur!.id); onClose(); notify('Exercice supprimé', { Icon: EyeOff, undo }); };
  return (
    <>
      <div className="flex flex-shrink-0 items-center px-4 pb-3">
        <h2 className="flex-1 px-1 text-[22px] font-bold" style={P}>{cur ? 'Modifier l’exercice' : 'Nouvel exercice'}</h2>
      </div>
      <form className="min-h-0 flex-1 space-y-3 overflow-y-auto scroll-touch px-4 pb-4" onSubmit={e => { e.preventDefault(); save(); }}>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Nom de l’exercice" aria-label="Nom de l’exercice" autoFocus={!draft.name && !cur} enterKeyHint="done"
          className="h-[52px] w-full rounded-2xl px-4 text-[17px] font-semibold outline-none" style={{ ...SOFT, ...P }} />
        <div className="pt-2"><H3>Zone principale</H3></div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Zone principale">
          {ZONES.map(z => <Chip key={z} on={zone === z} onClick={() => choose(z)}>{z}</Chip>)}
          <Chip on={zone === null} onClick={() => choose(null)}>Corps entier</Chip>
        </div>
        {zone !== null && (
          <>
            <div className="pt-2"><H3>Zones secondaires (facultatif)</H3></div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Zones secondaires">
              {ZONES.filter(z => z !== zone).map(z => (
                <Chip key={z} on={others.includes(z)} onClick={() => setOthers(o => (o.includes(z) ? o.filter(x => x !== z) : [...o, z]))}>{z}</Chip>
              ))}
            </div>
          </>
        )}
        <div className="pt-2"><H3>Ce que tu notes</H3></div>
        <Segment label="Ce que tu notes" value={mode} onChange={setMode} options={[['reps', 'Répétitions'], ['time', 'Temps']]} />
        {cur && <TextButton danger onClick={hide}>Supprimer l’exercice</TextButton>}
      </form>
      <div className="flex-shrink-0 px-4 pb-safe"><div className="pb-3"><Big disabled={!ready} onClick={save}>{cur ? 'Enregistrer' : 'Créer'}</Big></div></div>
    </>
  );
}

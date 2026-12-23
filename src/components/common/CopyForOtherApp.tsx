// Lien ouvert sur l'adresse de la personne qui l'envoie, alors qu'on utilise PlannerOS ailleurs
// (sa propre installation, ou l'app installée) : on copie, puis on colle dans sa boîte de réception.
import { Check, Copy } from 'lucide-react';

export function CopyForOtherApp({ done, failed, onCopy }: { done: boolean; failed: boolean; onCopy: () => void }) {
  return (
    <div className="pt-3 text-center">
      <p className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>Ton PlannerOS est à une autre adresse que {window.location.host} ?</p>
      <button type="button" onClick={onCopy} className="mt-1 inline-flex min-h-[44px] items-center gap-2 px-3 text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>
        {done ? <Check size={17} /> : <Copy size={17} />} {done ? 'Copié' : 'Copier pour mon app PlannerOS'}
      </button>
      <p role="status" className="text-[13px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
        {failed ? 'Copie impossible : copie le lien depuis le message reçu.' : done ? 'Ouvre ton app et colle dans Boîte de réception › « Ajouter une tâche… ».' : null}
      </p>
    </div>
  );
}

// Tâche reçue par lien : aperçu, puis « Ajouter à mon agenda » ou « Mettre dans ma boîte ».
// iPhone / iPad : un lien s'ouvre dans Safari, dont les données sont séparées de l'app installée.
// On y propose donc de copier la tâche, à coller dans la boîte de réception de l'app.
import { useState } from 'react';
import { CalendarPlus, Check, Copy, Inbox, Link2Off, Repeat } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { SharedByBadge } from '@/components/common/SharedByBadge';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { formatDuration, recurrenceLabel, toLocalDateStr } from '@/lib/dateUtils';
import { needsHomeScreenInstall } from '@/lib/push';
import { CopyForOtherApp } from '@/components/common/CopyForOtherApp';
import { fromShared, shareKey, sharedWhen, useShare, type SharedTask } from '@/lib/share';

const BTN = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold';

export function SharedTaskSheet() {
  const incoming = useShare(s => s.incoming);
  const close = useShare(s => s.close);
  return (
    <BottomSheet open={!!incoming} onClose={close} z={70}>
      {incoming && (incoming.task
        ? <Preview key={incoming.link} task={incoming.task} link={incoming.link} pasted={incoming.pasted} onClose={close} />
        : (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <Link2Off size={32} style={{ color: 'var(--text-secondary)' }} />
            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Lien illisible</h2>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Il a peut-être été coupé en route. Demande à la personne de te le renvoyer.</p>
            <button type="button" onClick={close} className={BTN} style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>Fermer</button>
          </div>
        ))}
    </BottomSheet>
  );
}

function Preview({ task, link, pasted, onClose }: { task: SharedTask; link: string; pasted: boolean; onClose: () => void }) {
  const settings = useAppStore(s => s.settings);
  const already = useAppStore(s => s.tasks.find(t => t.sharedKey === shareKey(task)));
  const { vibrateSuccess, vibrateLight } = useHaptics();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const inSafari = !pasted && needsHomeScreenInstall();
  const past = !!task.date && task.recurrence === 'none' && task.date < toLocalDateStr();
  const canPlan = !!task.date && !past;

  const show = (date: string | null) => {
    const app = useAppStore.getState();
    if (date) app.setSelectedDate(date);
    app.setActiveTab(date ? 'agenda' : 'inbox');
    onClose();
  };
  const add = async (to: 'agenda' | 'inbox') => {
    if (busy) return;
    setBusy(true);
    const item = fromShared(task, to, (settings.categories ?? []).map(c => c.id));
    await useAppStore.getState().importTasksBulk([item]);
    vibrateSuccess();
    // Série déjà commencée : on montre aujourd'hui plutôt que sa toute première date
    const today = toLocalDateStr();
    show(item.date && item.recurrence !== 'none' && item.date < today ? today : item.date);
  };
  const copy = async () => {
    vibrateLight();
    try { await navigator.clipboard.writeText(link); setCopied('yes'); } catch { setCopied('failed'); }
  };

  const accent = { backgroundColor: settings.accentColor, color: 'var(--on-accent)' };
  const soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };
  const agendaBtn = canPlan && (
    <button type="button" disabled={busy} onClick={() => void add('agenda')} className={BTN} style={inSafari ? soft : accent}>
      <CalendarPlus size={18} /> Ajouter à mon agenda
    </button>
  );
  const inboxBtn = (
    <button type="button" disabled={busy} onClick={() => void add('inbox')} className={BTN} style={canPlan || inSafari ? soft : accent}>
      <Inbox size={18} /> Mettre dans ma boîte
    </button>
  );

  return (
    <div className="px-5 pb-8">
      {task.by ? <SharedByBadge name={task.by} long />
        : <p className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>Tâche partagée avec toi</p>}
      <div className="mt-3 flex items-center gap-4">
        <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: `${task.color}30` }}>
          <DynamicIcon name={task.icon} size={28} color={task.color} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold leading-tight break-words" style={{ color: 'var(--text-primary)' }}>{task.title}</h2>
          <p className="mt-0.5 text-sm" style={{ color: 'var(--text-secondary)' }}>
            {sharedWhen(task)}{task.isAllDay ? '' : ` · ${formatDuration(task.durationMinutes)}`}
          </p>
          {task.recurrence !== 'none' && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm" style={{ color: 'var(--text-secondary)' }}><Repeat size={13} /> {recurrenceLabel(task)}</p>
          )}
        </div>
      </div>

      {task.steps.length > 0 && (
        <ul className="mt-4 space-y-1.5 rounded-2xl p-3.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          {task.steps.map((s, i) => (
            <li key={i} className="flex gap-2.5 text-sm" style={{ color: 'var(--text-primary)' }}>
              <span className="mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ backgroundColor: task.color }} />
              <span className="min-w-0 break-words">{s}</span>
            </li>
          ))}
        </ul>
      )}
      {task.notes && (
        <p className="mt-3 whitespace-pre-wrap break-words rounded-2xl p-3.5 text-sm" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>{task.notes}</p>
      )}

      <div className="mt-5 space-y-2">
        {already ? (
          <>
            <p className="text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Tu as déjà ajouté cette tâche.</p>
            <button type="button" onClick={() => show(already.date)} className={BTN} style={accent}>La voir</button>
          </>
        ) : inSafari ? (
          <>
            <button type="button" onClick={() => void copy()} className={BTN} style={accent}>
              {copied === 'yes' ? <Check size={18} /> : <Copy size={18} />} {copied === 'yes' ? 'Copiée' : 'Copier pour mon app PlannerOS'}
            </button>
            <p className="px-2 pb-2 text-center text-[13px] leading-snug" role="status" style={{ color: 'var(--text-secondary)' }}>
              {copied === 'failed' ? 'Copie impossible : copie le lien depuis le message reçu, puis colle-le dans '
                : copied === 'yes' ? 'Ouvre maintenant PlannerOS depuis ton écran d’accueil et colle dans '
                  : 'Ensuite, dans l’app installée, colle dans '}
              Boîte de réception › « Ajouter une tâche… ».
            </p>
            <p className="pt-1 text-center text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>Tu utilises PlannerOS ici, dans le navigateur ?</p>
            {agendaBtn}{inboxBtn}
          </>
        ) : (
          <>
            {past && <p className="text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Cette date est passée : la tâche ira dans ta boîte, à replanifier.</p>}
            {agendaBtn}{inboxBtn}
            {!pasted && <CopyForOtherApp done={copied === 'yes'} failed={copied === 'failed'} onCopy={() => void copy()} />}
          </>
        )}
      </div>
    </div>
  );
}

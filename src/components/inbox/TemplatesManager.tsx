// Modèles de tâches (déplacés de la boîte de réception vers Paramètres › Modèles) : créer, modifier, supprimer,
// voir leurs statistiques. On s'en sert au moment de créer une tâche (rangée « Modèles » du bouton +).
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BarChart3, CornerDownLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { TaskTemplate } from '@/types';
import { draftFromTemplate, templateStats } from '@/lib/templates';
import { guessIcon } from '@/lib/nlp';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { formatDuration, generateId, minutesToTime, toLocalDateStr } from '@/lib/dateUtils';
import { TemplateSheet } from './TemplateSheet';

export function TemplatesManager() {
  const { tasks, settings, updateSettings, openCreateModal, setModalStep, selectedDate } = useAppStore(useShallow(s => ({
    tasks: s.tasks, settings: s.settings, updateSettings: s.updateSettings, openCreateModal: s.openCreateModal, setModalStep: s.setModalStep, selectedDate: s.selectedDate,
  })));
  const { vibrateMedium } = useHaptics();
  const templates = settings.templates ?? [];
  const [openTpl, setOpenTpl] = useState<TaskTemplate | null>(null);
  const [tplDraft, setTplDraft] = useState('');
  const [tplManage, setTplManage] = useState(false);
  const [tplConfirm, setTplConfirm] = useState<string | null>(null);
  const [tplUndo, setTplUndo] = useState<{ tpl: TaskTemplate; index: number } | null>(null);
  useEffect(() => {
    if (!tplUndo) return;
    const id = window.setTimeout(() => setTplUndo(null), 8000);
    return () => window.clearTimeout(id);
  }, [tplUndo]);
  const deleteTemplate = (tpl: TaskTemplate) => {
    vibrateMedium();
    setTplConfirm(null);
    setTplUndo({ tpl, index: templates.findIndex(x => x.id === tpl.id) });
    void updateSettings({ templates: templates.filter(x => x.id !== tpl.id) });
  };
  const restoreTemplate = () => {
    if (!tplUndo) return;
    const list = [...templates];
    list.splice(Math.min(tplUndo.index, list.length), 0, tplUndo.tpl);
    void updateSettings({ templates: list });
    setTplUndo(null);
  };
  const nextStart = () => {
    if (selectedDate !== toLocalDateStr()) return '09:00';
    const now = new Date();
    return minutesToTime(Math.min(Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) * 15, 23 * 60 + 45));
  };
  const planTemplate = (tpl: TaskTemplate) => {
    vibrateMedium();
    setOpenTpl(null);
    openCreateModal({ ...draftFromTemplate(tpl), date: selectedDate, startTime: nextStart() });
    setModalStep(2);
  };
  const createTemplate = () => {
    const title = tplDraft.trim();
    if (!title) return;
    const tpl: TaskTemplate = { id: `t-${generateId()}`, title, color: settings.accentColor, icon: guessIcon(title), durationMinutes: 30, subtasks: [], energyLevel: 1 };
    void updateSettings({ templates: [...templates, tpl] });
    setTplDraft('');
    setOpenTpl(tpl);
  };

  return (
    <div className="space-y-2">
      <p className="px-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Une tâche qui revient (déjeuner, machine, séance…), prête en un toucher. On s'en sert depuis le bouton +, rangée « Modèles ».</p>
                  <div className="flex items-center justify-between px-1 pt-3">
                    <p className="text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>Modèles</p>
                    {templates.length > 0 && (
                      <button type="button" onClick={() => { setTplManage(v => !v); setTplConfirm(null); }}
                        className="rounded-full px-3 py-1 text-xs font-semibold"
                        style={tplManage ? { backgroundColor: settings.accentColor, color: 'var(--on-accent)' } : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                        {tplManage ? 'OK' : 'Modifier'}
                      </button>
                    )}
                  </div>
                  <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
                    {templates.map((tpl, i) => (
                      <div key={tpl.id} className="flex items-center gap-3 px-3 py-2.5" style={{ borderTop: i ? '1px solid var(--border-subtle)' : 'none' }}>
                        <button type="button" onClick={() => planTemplate(tpl)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Planifier ${tpl.title}`}>
                          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${tpl.color}2E` }}>
                            <DynamicIcon name={tpl.icon} size={18} color={tpl.color} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{tpl.title}</span>
                            <span className="block truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {formatDuration(tpl.durationMinutes)}{tpl.subtasks.length ? ` · ${tpl.subtasks.length} étape${tpl.subtasks.length > 1 ? 's' : ''}` : ''}
                              {(() => { const n = templateStats(tpl, tasks).done; return n ? ` · fait ${n} fois` : ''; })()}
                            </span>
                          </span>
                        </button>
                        {tplManage ? (
                          tplConfirm === tpl.id ? (
                            <div className="flex flex-shrink-0 gap-1.5">
                              <button type="button" onClick={() => setTplConfirm(null)} className="rounded-xl px-2.5 py-2 text-xs font-semibold"
                                style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>Annuler</button>
                              <button type="button" onClick={() => deleteTemplate(tpl)} aria-label={`Confirmer la suppression du modèle ${tpl.title}`}
                                className="rounded-xl px-2.5 py-2 text-xs font-bold text-white" style={{ backgroundColor: 'var(--danger-bg)' }}>Supprimer</button>
                            </div>
                          ) : (
                            <div className="flex flex-shrink-0 gap-1.5">
                            <button type="button" onClick={() => setOpenTpl(tpl)} aria-label={`Modifier le modèle ${tpl.title}`}
                              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                              <Pencil size={15} style={{ color: 'var(--text-secondary)' }} />
                            </button>
                            <button type="button" onClick={() => setTplConfirm(tpl.id)} aria-label={`Supprimer le modèle ${tpl.title}`}
                              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                              <Trash2 size={16} color="#F27979" />
                            </button>
                            </div>
                          )
                        ) : (
                          <button type="button" onClick={() => setOpenTpl(tpl)} aria-label={`Fiche du modèle ${tpl.title}`}
                            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                            <BarChart3 size={16} style={{ color: 'var(--text-secondary)' }} />
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="flex items-center gap-2 px-3 py-2" style={{ borderTop: templates.length ? '1px solid var(--border-subtle)' : 'none' }}>
                      <Plus size={18} style={{ color: 'var(--text-secondary)' }} />
                      <input value={tplDraft} onChange={e => setTplDraft(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') createTemplate(); }}
                        placeholder="Nouveau modèle (ex. Déjeuner)…" aria-label="Nouveau modèle"
                        className="min-w-0 flex-1 bg-transparent py-1.5 text-[15px] outline-none" style={{ color: 'var(--text-primary)' }} />
                      {tplDraft.trim() && (
                        <button type="button" onMouseDown={e => e.preventDefault()} onClick={createTemplate} aria-label="Ajouter le modèle"
                          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: settings.accentColor }}>
                          <CornerDownLeft size={15} color="var(--on-accent)" strokeWidth={2.5} />
                        </button>
                      )}
                    </div>
                  </div>

      <TemplateSheet template={openTpl} onClose={() => setOpenTpl(null)} onPlan={planTemplate} />
      <AnimatePresence>
        {tplUndo && (
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 96px)', backgroundColor: '#2C2C2E' }}>
            <span className="text-sm text-white">Modèle « {tplUndo.tpl.title} » supprimé</span>
            <button type="button" onClick={restoreTemplate} className="text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>Annuler</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

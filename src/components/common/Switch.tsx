// Interrupteur, le même partout (style iOS).
export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onChange} className="tap44 relative h-[31px] w-[51px] flex-shrink-0 rounded-full transition-colors duration-200"
      style={{ backgroundColor: on ? 'var(--accent-color)' : 'color-mix(in srgb, var(--text-secondary) 45%, transparent)' }}>
      <span className="absolute left-0.5 top-0.5 h-[27px] w-[27px] rounded-full bg-white transition-transform duration-200" style={{ transform: on ? 'translateX(20px)' : 'none', boxShadow: '0 2px 6px rgba(0,0,0,.25)' }} />
    </button>
  );
}

// Photos d'une séance : celles déjà choisies, puis en ajouter depuis la photothèque ou l'appareil photo.
import { useState } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { addPhoto, usePhotoSrc } from '@/lib/photos';

const soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };

export function PhotoPicker({ photos, onAdd, onRemove }: { photos: string[]; onAdd: (ref: string) => void; onRemove: (ref: string) => void }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map(ref => (
        <div key={ref} className="relative h-20 w-20">
          <PhotoTile src={ref} />
          <button type="button" aria-label="Retirer la photo" onClick={() => onRemove(ref)} className="absolute -right-3.5 -top-3.5 flex h-11 w-11 items-center justify-center"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/80"><X size={13} color="#FFFFFF" /></span></button>
        </div>
      ))}
      {([['Prendre', Camera, true], ['Photothèque', ImagePlus, false]] as const).map(([text, Icon, cam]) => (
        <label key={text} className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-[12px] font-semibold" style={{ ...soft, opacity: adding ? 0.5 : 1 }}>
          <Icon size={20} style={{ color: 'var(--accent-ink)' }} />
          {text}
          <input type="file" accept="image/*" className="hidden" aria-label={cam ? 'Prendre une photo' : 'Choisir des photos'} {...(cam ? { capture: 'environment' as const } : { multiple: true })}
            onChange={async e => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (!files.length) return;
              setAdding(true);
              try { for (const f of files) onAdd(await addPhoto(f)); } finally { setAdding(false); }
            }} />
        </label>
      ))}
    </div>
  );
}

function PhotoTile({ src }: { src: string }) {
  const url = usePhotoSrc(src);
  return url ? <img src={url} alt="" className="h-full w-full rounded-xl object-cover" /> : <div className="h-full w-full rounded-xl" style={soft} />;
}

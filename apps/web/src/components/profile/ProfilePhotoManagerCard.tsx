import { useRef } from "react";

type ProfilePhotoManagerCardProps = {
  photos: string[];
  photoIds: string[];
  photoLimit: number;
  helperText: string;
  photoSaving: boolean;
  photoNotice: string | null;
  photoError: string | null;
  onChoosePhoto: (file: File) => void;
  onRemovePhoto: (index: number, photoId: string) => void;
};

export function ProfilePhotoManagerCard({
  photos,
  photoIds,
  photoLimit,
  helperText,
  photoSaving,
  photoNotice,
  photoError,
  onChoosePhoto,
  onRemovePhoto,
}: ProfilePhotoManagerCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Profile photos</h2>
          <p className="mt-1 text-sm text-slate-600">{helperText}</p>
        </div>
        <p className="text-xs font-medium text-slate-500">
          {photos.length} / {photoLimit} used
        </p>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onChoosePhoto(file);
          }
          event.currentTarget.value = "";
        }}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={photoSaving || photos.length >= photoLimit}
          className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {photoSaving ? "Uploading..." : "Choose photo"}
        </button>
        <p className="text-xs text-slate-500">JPG, PNG, WEBP, HEIC, or HEIF. Max 10MB.</p>
      </div>
      {photoNotice ? <p className="mt-2 text-sm text-emerald-700">{photoNotice}</p> : null}
      {photoError ? <p className="mt-2 text-sm text-rose-600">{photoError}</p> : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {photos.length ? (
          photos.map((photo, index) => (
            <div key={`${photo}-${index}`} className="rounded-md border border-slate-200 p-2">
              <div className="aspect-[4/5] overflow-hidden rounded-md bg-slate-100">
                <img src={photo} alt={`Profile ${index + 1}`} className="h-full w-full object-cover" />
              </div>
              <button
                type="button"
                onClick={() => onRemovePhoto(index, photoIds[index])}
                disabled={photoSaving || !photoIds[index]}
                className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Remove
              </button>
            </div>
          ))
        ) : (
          <p className="text-sm text-slate-500">No profile photos yet.</p>
        )}
      </div>
    </article>
  );
}

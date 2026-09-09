/** Decorative connection motif; no member data or meaning is encoded in the artwork. */
export function ConnectionArtwork({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 320 260" fill="none" aria-hidden="true" focusable="false">
      <circle cx="160" cy="130" r="108" fill="currentColor" opacity=".04" />
      <circle cx="160" cy="130" r="106" stroke="currentColor" strokeDasharray="2 9" opacity=".22" />
      <rect x="62" y="44" width="112" height="166" rx="56" transform="rotate(-24 118 127)" stroke="currentColor" strokeWidth="2" />
      <rect x="145" y="44" width="112" height="166" rx="56" transform="rotate(24 201 127)" stroke="#FF927F" strokeWidth="2" />
      <path d="M160 106c3 16 8 21 24 24-16 3-21 8-24 24-3-16-8-21-24-24 16-3 21-8 24-24Z" fill="currentColor" />
      <circle cx="58" cy="87" r="5" fill="#FF927F" />
      <circle cx="264" cy="180" r="4" fill="currentColor" />
      <path d="M253 50v14m-7-7h14M60 206v10m-5-5h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

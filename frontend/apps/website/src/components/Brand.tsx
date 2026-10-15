import React from 'react';

export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="brand"><svg viewBox="0 0 36 36" width="32" height="32" fill="none" aria-hidden="true"><path d="M4 27V9l14 9L32 9v18L18 18 4 27ZM4 9l14-6 14 6M4 27l14 6 14-6" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>{!compact && <span>MetaOntoOS</span>}</span>;
}

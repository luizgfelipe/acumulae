'use client';

import { ReactNode, useState } from 'react';
import { Button } from './ui';

/** Texto para copiar (link de convite, de QR): mostra o valor e um botão que copia. */
export function CopyField({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Sem permissão para a área de transferência: o texto continua selecionável no campo.
    }
  }

  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium text-stone-700">{label}</span>
      <div className="flex gap-2">
        <input
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
          aria-label={label}
          className="h-11 min-w-0 flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 text-sm text-stone-700 outline-none"
        />
        <Button type="button" variant="secondary" onClick={copy} className="shrink-0">
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
      {hint && <span className="block text-xs text-stone-500">{hint}</span>}
    </div>
  );
}

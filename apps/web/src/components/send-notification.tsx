'use client';

import { STORE_HINT, StoreOption } from '@/lib/announcements';
import { usePanel } from './panel-context';
import { Card, Field, Select, TenantAvatar } from './ui';

/** Como a notificação aparece no sino do cliente. */
export function NotificationPreview({ title, body }: { title: string; body: string }) {
  const { me } = usePanel();
  const ctx = me.context!;
  return (
    <Card className="p-0">
      <div className="flex items-start gap-3 px-4 py-3.5">
        <TenantAvatar name={ctx.tenantName} logoUrl={ctx.logoUrl} color={ctx.primaryColor} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold break-words text-stone-900">{title.trim() || 'Título da notificação'}</p>
            <span className="shrink-0 text-xs text-stone-500">agora</span>
          </div>
          <p className="mt-0.5 text-sm break-words whitespace-pre-line text-stone-600">{body.trim() || 'A mensagem aparece aqui.'}</p>
        </div>
      </div>
    </Card>
  );
}

/** Escolha da unidade do envio; só aparece com 2 ou mais unidades ativas. "" = todas. */
export function StorePicker({ stores, value, onChange, disabled }: { stores: StoreOption[]; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  if (stores.length < 2) return null;
  return (
    <Field label="Unidade" hint={STORE_HINT}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Todas as unidades</option>
        {stores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

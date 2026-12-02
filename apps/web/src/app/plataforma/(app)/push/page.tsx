'use client';

import { Alert, Badge, Button, Card, FullPageSpinner } from '@/components/ui';
import { staffApi } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

interface PushStats {
  enabled: boolean;
  devices: number;
  queue: { pending: number; pendingMovements: number; oldestPendingSeconds: number | null };
  last24h: { sent: number; failed: number; expired: number };
  sentLastHour: number;
}

function age(seconds: number | null) {
  if (seconds === null) return 'Fila vazia';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1).replace('.', ',')} h`;
}

export default function PushPage() {
  const { data, error, loading, reload } = useLoad(() => staffApi<PushStats>('/api/platform/push'), []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <FullPageSpinner />;
  // Movimentação deve sair em segundos; aviso do gestor pode esperar mais. Acima de 5 min, a fila está atrasada.
  const late = (data.queue.oldestPendingSeconds ?? 0) > 300;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Fila de notificações</h1>
          <p className="text-stone-600">Envio das notificações no celular dos clientes (Web Push).</p>
        </div>
        <Button variant="secondary" onClick={reload} loading={loading}>
          Atualizar
        </Button>
      </div>

      {!data.enabled && (
        <Alert kind="warning">O envio está desligado nesta instância: faltam as chaves VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no ambiente.</Alert>
      )}
      {late && (
        <Alert kind="warning">
          O envio mais antigo espera há {age(data.queue.oldestPendingSeconds)}. Se esse tempo continuar subindo, aumente PUSH_CONCURRENCY ou confira se o
          processo de envio está no ar.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Esperando na fila" value={data.queue.pending} />
        <Stat label="Movimentações esperando" value={data.queue.pendingMovements} hint="Devem sair em segundos." />
        <Stat label="Espera do mais antigo" value={age(data.queue.oldestPendingSeconds)} />
        <Stat label="Aparelhos inscritos" value={data.devices} />
      </div>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="font-semibold">Últimas 24 horas</h2>
          <Badge>{data.sentLastHour} na última hora</Badge>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Enviadas" value={data.last24h.sent} plain />
          <Stat label="Falharam" value={data.last24h.failed} plain />
          <Stat label="Expiraram" value={data.last24h.expired} plain hint="Passaram do prazo antes de sair da fila." />
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value, hint, plain }: { label: string; value: number | string; hint?: string; plain?: boolean }) {
  const body = (
    <>
      <p className="text-sm text-stone-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </>
  );
  return plain ? <div>{body}</div> : <Card>{body}</Card>;
}

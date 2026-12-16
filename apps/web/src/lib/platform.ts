'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { ApiError, errorMessage, staffApi } from './api';
import type { AddressFields } from './address';
import type { StaffMe } from './staff';

export type PlatformRole = 'ADMIN' | 'DEVELOPER';

export interface PlatformMe {
  via: 'session' | 'key';
  role: PlatformRole;
  userId: string | null;
  name: string | null;
  /** Também trabalha em algum estabelecimento: mostra o atalho para o painel. */
  hasWorkplaces: boolean;
}

export const ROLE_LABELS: Record<PlatformRole, string> = { ADMIN: 'Administrador', DEVELOPER: 'Desenvolvedor' };

/** Resumo de GET /api/platform/tenants. */
export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  plan: string;
  segment: string | null;
  showInDirectory: boolean;
  planExpiresAt: string | null;
  planExpired: boolean;
  createdAt: string;
  stores: number;
  customers: number;
}

/** GET /api/platform/tenants/:id. */
export interface TenantDetail extends Omit<TenantRow, 'stores'> {
  /** Plano que vale agora (o contratado, ou o Essencial depois da validade). */
  effectivePlan: string;
  extraStores: number;
  maxStores: number | null;
  branding: { logoUrl: string | null; primaryColor: string } | null;
  stores: Array<{ id: string; name: string; slug: string; address: string | null; addressFields: AddressFields | null; status: 'ACTIVE' | 'INACTIVE' }>;
  programs: Array<{ id: string; name: string | null; kind: 'SELO' | 'VALOR' | 'PONTOS'; pointValueCents: number | null; minRedeemPoints: number | null; active: boolean; rewardDescription: string; goal: number; unitLabel: string }>;
  staff: Array<{ id: string; name: string; email: string; role: 'MANAGER' | 'ATTENDANT'; status: 'ACTIVE' | 'INACTIVE' }>;
  pendingInvites: Array<{ email: string; role: 'MANAGER' | 'ATTENDANT'; expiresAt: string }>;
  storeSignupQrUrl: string;
}

export type SupportChannel = 'EMAIL' | 'WHATSAPP' | 'WHATSAPP_PRIORITARIO';

/** Plano de contratação. Limites `null` = ilimitado. */
export interface Plan {
  code: string;
  name: string;
  priceCents: number;
  maxActivePrograms: number | null;
  includedStores: number;
  /** null = o plano não vende unidade extra. */
  extraStorePriceCents: number | null;
  maxStaff: number | null;
  maxStampIcons: number;
  customStampImage: boolean;
  cardCustomization: boolean;
  reports: boolean;
  customerExport: boolean;
  networkDashboard: boolean;
  announcementsPerStore: number | null;
  supportChannel: SupportChannel;
  listed: boolean;
  /** Quantos estabelecimentos estão neste plano. */
  tenants: number;
}

export interface Segment {
  code: string;
  label: string;
  group: string;
}

export const PlatformContext = createContext<PlatformMe | null>(null);

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform fora da área da plataforma');
  return ctx;
}

/**
 * Carrega quem está na área da plataforma. Sem sessão, ou com o login antigo demais para esta área
 * (a API responde 401), vai para /plataforma/entrar. Funcionário sem papel de plataforma volta ao painel.
 */
export function usePlatformMe() {
  const router = useRouter();
  const [me, setMe] = useState<PlatformMe | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([staffApi<Omit<PlatformMe, 'hasWorkplaces'>>('/api/platform/me'), staffApi<StaffMe>('/api/staff/auth/me')])
      .then(([p, staff]) => setMe({ ...p, hasWorkplaces: staff.workplaces.length > 0 }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) {
          router.replace(`/plataforma/entrar?next=${encodeURIComponent(window.location.pathname)}`);
        } else if (e instanceof ApiError && e.status === 403) {
          router.replace('/painel');
        } else {
          setError(errorMessage(e));
        }
      });
  }, [router]);

  return { me, error };
}

/** "cafe-do-ze" a partir do nome: minúsculas, sem acento, só letras, números e hífen. */
export function slugify(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Data ISO → "2027-03-31" no fuso da instância, para o campo de data da validade do plano. */
export function dateInputValue(iso: string | null, timeZone: string) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

import { Injectable } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { tr } from '../common/region';
import { MailService } from '../mail/mail.service';
import { greet, renderEmail } from '../mail/layout';
import { PrismaService, Tx } from '../prisma/prisma.service';

export const INVITE_TTL_HOURS = 72;

export interface InviteInput {
  tenantId: string;
  email: string;
  name?: string | null;
  role: StaffRole;
  storeIds?: string[];
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /** Cria um convite de uso único (RN-93). O token em claro só existe na URL devolvida. */
  async create(input: InviteInput, tx: Tx = this.prisma) {
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 3600_000);
    const invite = await tx.staffInvite.create({
      data: {
        tenantId: input.tenantId,
        email: input.email.toLowerCase().trim(),
        name: input.name ?? null,
        role: input.role,
        storeIds: input.storeIds ?? [],
        tokenHash: sha256(token),
        expiresAt,
      },
    });
    return { invite, url: `${config.publicUrl}/painel/convite/${token}`, expiresAt };
  }

  async sendEmail(params: { email: string; tenantName: string; role: StaffRole; url: string; name?: string | null }) {
    const roleLabel = params.role === 'MANAGER' ? 'gestor(a)' : tr('atendente', 'operador(a)');
    await this.mail.send({
      to: params.email,
      subject: `Convite para o painel do ${params.tenantName} no Acumulaê`,
      ...renderEmail(
        tr(
          {
            title: `Convite do ${params.tenantName}`,
            greeting: greet(params.name),
            paragraphs: [
              `Você foi convidado(a) como ${roleLabel} do programa de fidelidade do ${params.tenantName} no Acumulaê.`,
              'Para aceitar, defina sua senha pelo botão abaixo.',
            ],
            button: { label: 'Aceitar convite', url: params.url },
            notes: [
              `O link vale por ${INVITE_TTL_HOURS} horas e só pode ser usado uma vez.`,
              'Se você não esperava este convite, ignore este e-mail.',
            ],
          },
          {
            title: `Convite do ${params.tenantName}`,
            greeting: greet(params.name),
            paragraphs: [
              `Foi convidado(a) como ${roleLabel} do programa de fidelização do ${params.tenantName} no Acumulaê.`,
              'Para aceitar, defina a sua palavra-passe através do botão abaixo.',
            ],
            button: { label: 'Aceitar convite', url: params.url },
            notes: [
              `O link é válido durante ${INVITE_TTL_HOURS} horas e só pode ser utilizado uma vez.`,
              'Se não esperava este convite, ignore este e-mail.',
            ],
          },
        ),
      ),
    });
  }
}

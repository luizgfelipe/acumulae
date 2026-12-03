import { redirect } from 'next/navigation';

/**
 * Relatórios deixou de ser uma tela: aniversariantes e inativos viraram os públicos de Notificações, o relatório
 * por funcionário foi para Funcionários e a exportação, para Clientes. O endereço antigo leva a Notificações.
 */
export default function ReportsPage() {
  redirect('/painel/notificacoes');
}

/**
 * Catálogo de papéis e permissões — fonte única da verdade.
 * O seed do banco replica este catálogo; o backend autoriza a partir do banco.
 * Espelha a matriz em docs/security/03-autenticacao-e-permissoes.md.
 */

export const ROLE_KEYS = ['ADMIN', 'MANAGER', 'CLIENT', 'INFLUENCER'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  ADMIN: 'Administrador',
  MANAGER: 'Gestor',
  CLIENT: 'Cliente',
  INFLUENCER: 'Influenciador',
};

/** ALL = todos os registros da organização; OWN = apenas registros vinculados ao próprio usuário. */
export type PermissionScope = 'ALL' | 'OWN';

export const PERMISSIONS = {
  // Organização e configurações
  'organization.read': 'Ver dados da organização',
  'organization.update': 'Editar dados da organização',
  'terms.read': 'Ver termos comerciais',
  'terms.manage': 'Criar nova versão dos termos comerciais',
  // Usuários e acesso
  'user.read': 'Listar usuários da organização',
  'user.manage': 'Alterar papel/status de usuários (exceto administradores)',
  'user.manage_admins': 'Gerenciar administradores',
  'invitation.read': 'Listar convites',
  'invitation.create': 'Convidar usuários (exceto administradores)',
  'invitation.invite_admin': 'Convidar administradores',
  'invitation.revoke': 'Revogar convites',
  'session.manage_all': 'Revogar sessões de outros usuários',
  'audit.read': 'Ver logs de auditoria',
  // CRM
  'influencer.read': 'Ver influenciadores',
  'influencer.manage': 'Cadastrar e editar influenciadores',
  'influencer.sensitive.read': 'Ver dados sensíveis (documento, PIX)',
  // Operação
  'campaign.read': 'Ver campanhas',
  'campaign.manage': 'Criar e editar campanhas',
  'campaign_selection.approve': 'Aprovar creators da campanha',
  'action.read': 'Ver ações',
  'action.manage': 'Criar e editar ações',
  'action.update_progress': 'Atualizar andamento e link publicado da própria ação',
  'publication.verify': 'Verificar publicação',
  'briefing.read': 'Ver briefings',
  'briefing.manage': 'Criar e editar briefings',
  'briefing.approve': 'Aprovar briefings',
  'content.read': 'Ver conteúdos',
  'content.submit': 'Enviar conteúdo',
  'content.approve': 'Aprovar conteúdos',
  // Rastreamento e vendas
  'tracking.read': 'Ver links, cupons e cliques',
  'tracking.manage': 'Gerenciar links e cupons',
  'sales.read': 'Ver vendas e assinaturas',
  'sales.import': 'Importar vendas (CSV auditado)',
  'sales.import_approve': 'Aprovar importação de vendas',
  // Financeiro
  'commission.read': 'Ver comissões',
  'commission.adjust': 'Lançar ajustes de comissão',
  'fee.read': 'Ver cachês',
  'fee.manage': 'Gerenciar cachês',
  'expense.read': 'Ver despesas',
  'expense.manage': 'Gerenciar despesas',
  'payment.read': 'Ver pagamentos',
  'payment.draft': 'Criar rascunho de pagamento',
  'payment.approve': 'Aprovar pagamento',
  'payment.mark_paid': 'Registrar pagamento realizado',
  'metrics.read': 'Ver métricas (CAC, ROI, meta)',
  'report.create': 'Gerar relatórios',
  // IA e integrações
  'ai.use': 'Usar Anota Intelligence',
  'ai.configure': 'Configurar IA (modelo, credenciais, orçamento)',
  'integration.read': 'Ver integrações e saúde',
  'integration.manage': 'Configurar integrações',
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

type Grants = Partial<Record<PermissionKey, PermissionScope>>;

const all = (...keys: PermissionKey[]): Grants =>
  Object.fromEntries(keys.map((k) => [k, 'ALL' as const]));
const own = (...keys: PermissionKey[]): Grants =>
  Object.fromEntries(keys.map((k) => [k, 'OWN' as const]));

const ADMIN: Grants = all(...PERMISSION_KEYS);

const MANAGER: Grants = all(
  'organization.read',
  'terms.read',
  'user.read',
  'user.manage',
  'invitation.read',
  'invitation.create',
  'invitation.revoke',
  'audit.read',
  'influencer.read',
  'influencer.manage',
  'influencer.sensitive.read',
  'campaign.read',
  'campaign.manage',
  'action.read',
  'action.manage',
  'publication.verify',
  'briefing.read',
  'briefing.manage',
  'content.read',
  'tracking.read',
  'tracking.manage',
  'sales.read',
  'sales.import',
  'commission.read',
  'fee.read',
  'fee.manage',
  'expense.read',
  'expense.manage',
  'payment.read',
  'payment.draft',
  'metrics.read',
  'report.create',
  'ai.use',
  'integration.read',
);

const CLIENT: Grants = {
  ...all(
    'organization.read',
    'terms.read',
    'influencer.read',
    'campaign.read',
    'campaign_selection.approve',
    'action.read',
    'briefing.read',
    'briefing.approve',
    'content.read',
    'content.approve',
    'tracking.read',
    'sales.read',
    'commission.read',
    'fee.read',
    'expense.read',
    'payment.read',
    'metrics.read',
    'report.create',
    'ai.use',
  ),
  // Cliente vê apenas os usuários do próprio grupo (perfil Cliente).
  ...own('user.read'),
};

const INFLUENCER: Grants = own(
  'terms.read',
  'influencer.read',
  'campaign.read',
  'action.read',
  'action.update_progress',
  'briefing.read',
  'content.read',
  'content.submit',
  'tracking.read',
  'sales.read',
  'commission.read',
  'fee.read',
  'payment.read',
  'report.create',
  'ai.use',
);

export const ROLE_GRANTS: Record<RoleKey, Grants> = { ADMIN, MANAGER, CLIENT, INFLUENCER };

export function roleHasPermission(role: RoleKey, permission: PermissionKey): PermissionScope | null {
  return ROLE_GRANTS[role][permission] ?? null;
}

/** Papéis que um papel pode atribuir via convite ou alteração de membro. */
export function assignableRoles(grants: ReadonlySet<PermissionKey>): RoleKey[] {
  const roles: RoleKey[] = ['MANAGER', 'CLIENT', 'INFLUENCER'];
  if (grants.has('invitation.invite_admin') || grants.has('user.manage_admins')) roles.unshift('ADMIN');
  return roles;
}

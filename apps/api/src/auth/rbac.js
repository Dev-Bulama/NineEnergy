/**
 * RBAC catalogue. Seeded in every environment (production included). Admins can create
 * custom roles in Stage 7; system roles here can't be deleted.
 */
export const PERMISSIONS = [
  ['dashboard.view', 'View admin dashboard', 'dashboard'],
  ['users.read', 'View users', 'users'],
  ['users.write', 'Edit, suspend and unlock users', 'users'],
  ['users.impersonate', 'View as user (read-only)', 'users'],
  ['kyc.review', 'Review KYC submissions', 'users'],
  [
    'marketers.manage',
    'See marketers and the customers they signed up; suspend marketers',
    'users',
  ],
  ['transactions.read', 'View transactions', 'transactions'],
  ['transactions.manage', 'Requery, resolve and request refunds', 'transactions'],
  ['refunds.approve', 'Approve reconciliation refunds (checker)', 'transactions'],
  ['wallet.read', 'View wallets and ledger', 'wallet'],
  ['wallet.credit.request', 'Request manual credit/debit (maker)', 'wallet'],
  ['wallet.credit.approve', 'Approve manual credit/debit (checker)', 'wallet'],
  ['withdrawals.approve', 'Approve, pay or reject withdrawals to bank accounts', 'wallet'],
  ['catalogue.manage', 'Manage services and variations', 'catalogue'],
  ['pricing.manage', 'Manage pricing rules', 'catalogue'],
  ['vtpass.manage', 'VTpass import, sync and reconciliation', 'catalogue'],
  ['orders.manage', 'Manage gas & oil orders', 'orders'],
  ['content.manage', 'Manage banners, CMS pages and FAQs', 'content'],
  ['careers.applications', 'Read job applications and CVs', 'content'],
  ['promotions.manage', 'Manage promo codes and referral rules', 'content'],
  [
    'giftshop.manage',
    'Manage gift shop items; approve, send, ship or decline gift claims',
    'content',
  ],
  ['vouchers.send', 'Create gift voucher sends (points to many customers)', 'content'],
  ['vouchers.approve', 'Approve or reject gift voucher sends', 'content'],
  ['scripts.manage', 'Manage chatbot and widget scripts (Super Admin only)', 'settings'],
  ['support.manage', 'Handle support tickets', 'support'],
  ['support.oversee', 'See every agent’s ticket replies and activity (supervisors)', 'support'],
  ['staff.announce', 'Send announcements to all staff or a role', 'support'],
  ['notifications.broadcast', 'Send broadcasts', 'support'],
  ['reports.view', 'View and export reports', 'reports'],
  ['settings.manage', 'Edit platform settings', 'settings'],
  ['integrations.manage', 'Edit integration keys', 'settings'],
  ['roles.manage', 'Manage roles and staff accounts', 'settings'],
  ['audit.read', 'View audit logs', 'settings'],
];

const ALL = PERMISSIONS.map(([k]) => k);

/**
 * Permissions no role but Super Admin can hold. Scripts run with full access to the pages
 * they load on, so the brief (§8) keeps them to Super Admin.
 */
export const SUPER_ADMIN_ONLY = ['scripts.manage'];

/** [name, label, description, is_staff, permissions] */
export const ROLES = [
  ['super_admin', 'Super Admin', 'Full access, including roles and integration keys', true, ALL],
  [
    'admin',
    'Admin',
    'Day-to-day operations (no role or integration-key management)',
    true,
    ALL.filter(
      (p) =>
        ![
          'roles.manage',
          'integrations.manage',
          'wallet.credit.approve',
          'withdrawals.approve',
          'refunds.approve',
          'scripts.manage',
        ].includes(p),
    ),
  ],
  [
    'finance',
    'Finance',
    'Wallets, transactions, reconciliation and reports',
    true,
    [
      'dashboard.view',
      'users.read',
      'transactions.read',
      'transactions.manage',
      'wallet.read',
      'wallet.credit.request',
      'wallet.credit.approve',
      'withdrawals.approve',
      'refunds.approve',
      'vtpass.manage',
      'reports.view',
      'audit.read',
    ],
  ],
  [
    'support',
    'Support',
    'Help customers: users, transactions, tickets',
    true,
    [
      'dashboard.view',
      'users.read',
      'transactions.read',
      'wallet.read',
      'support.manage',
      'kyc.review',
      'orders.manage',
    ],
  ],
  [
    'content_manager',
    'Content Manager',
    'Banners, CMS, FAQs and promotions',
    true,
    ['dashboard.view', 'content.manage', 'promotions.manage', 'notifications.broadcast'],
  ],
  [
    'operations',
    'Operations',
    'Gas & oil orders, vendors, riders and delivery zones',
    true,
    ['dashboard.view', 'users.read', 'transactions.read', 'orders.manage', 'support.manage'],
  ],
  ['customer', 'Customer', 'Default role for registered users', false, []],
  ['marketer', 'Marketer', 'Customer who signs others up with a marketer code', false, []],
];

export const STAFF_ROLES = ROLES.filter((r) => r[3]).map((r) => r[0]);

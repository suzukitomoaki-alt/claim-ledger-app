export interface SecurityTestCase {
  id: string;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_TEST_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated create claimReport',
    operation: 'create',
    path: '/claims/report_001',
    auth: null,
    payload: { title: 'Unauth test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Unverified admin email spoof',
    operation: 'list',
    path: '/claims',
    auth: {
      uid: 'spoof-uid',
      email: 'suzuki_tomoaki@hirayama.com',
      email_verified: false,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Author ID spoofing on create',
    operation: 'create',
    path: '/claims/report_002',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { authorId: 'user-b', title: 'Spoofed author' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Shadow ghost field injection',
    operation: 'create',
    path: '/claims/report_003',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { authorId: 'user-a', isApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Cross-user PII profile read',
    operation: 'get',
    path: '/users/user-b',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Self-assigned admin privilege escalation',
    operation: 'create',
    path: '/admins/user-a',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { uid: 'user-a', grantedBy: 'user-a' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Invalid URL stored in attachmentExternalIds instead of externalId',
    operation: 'create',
    path: '/claims/report_004',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      authorId: 'user-a',
      attachmentExternalIds: ['https://api.hstorage.io/signed?token=123'],
      attachmentFileNames: ['report.pdf'],
      attachmentMimeTypes: ['application/pdf'],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Negative companyLossAmount and unknown specificItems poisoning',
    operation: 'update',
    path: '/claims/report_005',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { companyLossAmount: -1000, specificItems: ['invalid_key'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Non-admin update on closed report',
    operation: 'update',
    path: '/claims/report_closed',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { status: 'draft' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Immutable reportNumber tampering',
    operation: 'update',
    path: '/claims/report_005',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { reportNumber: 'CLM-20261204-9999' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Client-forged createdAt timestamp',
    operation: 'create',
    path: '/claims/report_006',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { authorId: 'user-a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Orphaned activity creation on missing or unauthorized parent report',
    operation: 'create',
    path: '/claims/nonexistent/activities/act_001',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: { reportId: 'nonexistent', authorId: 'user-a', note: 'test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-13',
    name: 'Unsafe javascript/external URL injection in driveFileUrls',
    operation: 'create',
    path: '/claims/report_007',
    auth: { uid: 'user-a', email: 'a@example.com', email_verified: true },
    payload: {
      authorId: 'user-a',
      driveFileUrls: ['javascript:alert(1)'],
      driveFileNames: ['malicious.pdf'],
    },
    expected: 'PERMISSION_DENIED',
  },
];

/**
 * Phase 0 Security TDD Specification for HIROBA Ops. Firestore Rules.
 * Verifies all "Dirty Dozen" adversarial payloads must receive PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string | null; email?: string; email_verified?: boolean };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read',
    actor: { uid: null },
    operation: 'get',
    path: '/events/room1/entries/e1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Admin Spoof',
    actor: { uid: 'spoof-uid', email: 'konavroket@gmail.com', email_verified: false },
    operation: 'get',
    path: '/events/room1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Event Create',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'create',
    path: '/events/room1',
    payload: {
      name: '灯りの音楽祭',
      unitCost: 1333,
      ownerId: 'uid-A',
      joinCode: 'STAR26',
      createdAt: '__SERVER_TIMESTAMP__',
      updatedAt: '__SERVER_TIMESTAMP__',
      isVerified: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Owner Spoofing on Event Create',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'create',
    path: '/events/room2',
    payload: {
      name: 'Spoofed Room',
      unitCost: 1333,
      ownerId: 'uid-B',
      joinCode: 'STAR26',
      createdAt: '__SERVER_TIMESTAMP__',
      updatedAt: '__SERVER_TIMESTAMP__',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Forged Client Timestamp on Entry Create',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'create',
    path: '/events/room1/entries/e5',
    payload: {
      eventId: 'room1',
      sessionId: 's1',
      type: 'reception',
      groups: 1,
      children: 1,
      adults: 1,
      authorId: 'uid-A',
      authorName: 'Staff A',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Self-Assigned Owner Escalation on Join',
    actor: { uid: 'uid-B', email_verified: true },
    operation: 'create',
    path: '/events/room1/members/uid-B',
    payload: {
      uid: 'uid-B',
      displayName: 'Staff B',
      role: 'owner',
      joinCode: 'STAR26',
      joinedAt: '__SERVER_TIMESTAMP__',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Wrong Join Code Intrusion',
    actor: { uid: 'uid-C', email_verified: true },
    operation: 'create',
    path: '/events/room1/members/uid-C',
    payload: {
      uid: 'uid-C',
      displayName: 'Outsider',
      role: 'staff',
      joinCode: 'WRONG1',
      joinedAt: '__SERVER_TIMESTAMP__',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Non-Member Entry Write',
    actor: { uid: 'uid-C', email_verified: true },
    operation: 'create',
    path: '/events/room1/entries/e99',
    payload: {
      eventId: 'room1',
      sessionId: 's1',
      type: 'op_yes',
      groups: 0,
      children: 0,
      adults: 0,
      authorId: 'uid-C',
      authorName: 'Outsider',
      createdAt: '__SERVER_TIMESTAMP__',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Entry Immutability Tampering',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'update',
    path: '/events/room1/entries/e1',
    payload: { groups: 99 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Out-of-Bounds Value Poisoning',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'update',
    path: '/events/room1',
    payload: { unitCost: 999999999, updatedAt: '__SERVER_TIMESTAMP__' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'ID Poisoning / Oversized String',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'create',
    path: '/events/bad$id!invalid',
    payload: {
      name: 'x'.repeat(200),
      unitCost: 1333,
      ownerId: 'uid-A',
      joinCode: 'STAR26',
      createdAt: '__SERVER_TIMESTAMP__',
      updatedAt: '__SERVER_TIMESTAMP__',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Privilege Escalation on /admins',
    actor: { uid: 'uid-A', email_verified: true },
    operation: 'create',
    path: '/admins/uid-A',
    payload: { uid: 'uid-A' },
    expected: 'PERMISSION_DENIED',
  },
];

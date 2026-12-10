import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { downloadVerificationReportPdf } from './reportPdf';
import { downloadStaffManualPdf } from './manualPdf';
import {
  downloadSubmissionPdfJa,
  downloadSubmissionPdfEn,
  normalizeHttpUrl,
} from './submissionPdf';

// ============================================================
// Constants & Types
// ============================================================
const STORAGE_KEY = 'hiroba_ops_state_v1';
const LOCKS_STORAGE_KEY = 'hiroba_ops_locks_v1';
const ROOM_STORAGE_KEY = 'hiroba_ops_room_v1';

const DEFAULT_UNIT_COST = 1333;
const SESSION_CAPACITY = 25;
const SESSION_CAUTION_AT = 20;
const TOTAL_BUFFER_CAPACITY = 120;
const TOTAL_BUFFER_CAUTION_REMAINING = 20;
const OP_UNIT_PRICE = 500;
const OP_GOAL_GROUPS = 100;
const TENANT_CAP = 200;
const TENANT_CAUTION_REMAINING = 30;
const TENANT_FOOD_MIN = 500;
const TENANT_RETAIL_MIN = 1000;

type SessionId = 's1' | 's2' | 's3' | 's4';
type EntryType = 'reception' | 'op_yes' | 'op_no' | 'tenant_food' | 'tenant_retail';
type Stage = 'ok' | 'caution' | 'danger';
type ToastTone = 'ok' | 'caution' | 'danger';

interface SessionDef {
  id: SessionId;
  date: string;
  part: string;
  full: string;
  short: string;
  color: string;
}

interface OpsEntry {
  id: string;
  timestamp: string;
  createdAtMs: number;
  sessionId: SessionId;
  type: EntryType;
  groups: number;
  children: number;
  adults: number;
  authorId?: string;
  authorName?: string;
}

interface AppState {
  activeSessionId: SessionId;
  unitCost: number;
  entries: OpsEntry[];
}

interface LockState {
  group1Locked: boolean;
  group3Locked: boolean;
}

interface SessionStats {
  groups: number;
  children: number;
  adults: number;
  opYes: number;
  opNo: number;
  tenantFood: number;
  tenantRetail: number;
}

interface RoomMeta {
  id: string;
  name: string;
  joinCode: string;
  ownerId: string;
  memberCount: number;
}

const SESSIONS: SessionDef[] = [
  { id: 's1', date: '8/21(土)', part: '第1部（午前）', full: '8/21(土) 第1部（午前）', short: '8/21 第1部', color: '#2563eb' },
  { id: 's2', date: '8/21(土)', part: '第2部（午後）', full: '8/21(土) 第2部（午後）', short: '8/21 第2部', color: '#0d9488' },
  { id: 's3', date: '8/22(日)', part: '第1部（午前）', full: '8/22(日) 第1部（午前）', short: '8/22 第1部', color: '#d97706' },
  { id: 's4', date: '8/22(日)', part: '第2部（午後）', full: '8/22(日) 第2部（午後）', short: '8/22 第2部', color: '#7c3aed' },
];

const SESSION_MAP: Record<string, SessionDef> = Object.fromEntries(
  SESSIONS.map((s) => [s.id, s]),
);

const ICONS = {
  check:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  caution:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  danger:
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  trash:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  starOn:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.2l2.92 5.92 6.53.95-4.72 4.6 1.11 6.51L12 17.1l-5.84 3.08 1.11-6.51-4.72-4.6 6.53-.95L12 2.2z" fill="#FFFDF5" stroke="#92400E" stroke-width="1.5" stroke-linejoin="round"/><circle cx="12" cy="11.8" r="2.2" fill="#F59E0B"/></svg>',
  starLocked:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.5l2.7 5.48 6.05.88-4.38 4.26 1.03 6.03L12 16.3l-5.4 2.85 1.03-6.03-4.38-4.26 6.05-.88L12 2.5z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" opacity="0.65"/><line x1="4" y1="20" x2="20" y2="4" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg>',
};

// ============================================================
// State Management (Local + Device Locks + Cloud Sync)
// ============================================================
let localState: AppState = loadLocalState();
let state: AppState = {
  activeSessionId: localState.activeSessionId,
  unitCost: localState.unitCost,
  entries: [...localState.entries],
};
let locks: LockState = loadLocks();

const formInput = { groups: 1, children: 1, adults: 1 };
const historyFilter: { scope: 'active' | 'all'; type: 'all' | 'reception' | 'op' | 'tenant' } = {
  scope: 'active',
  type: 'all',
};

let pendingModalConfirm: (() => void) | null = null;
let currentUser: User | null = null;
let syncStatus: 'local' | 'connecting' | 'synced' = 'local';
let roomMeta: RoomMeta | null = null;
let lastSyncedUnitCost: number = DEFAULT_UNIT_COST;
let unitCostDebounceTimer: number | null = null;
let activeListeners: Unsubscribe[] = [];
let hasDismissedImport = false;

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing DOM element: #${id}`);
  }
  return el as T;
}

function createDefaultState(): AppState {
  return {
    activeSessionId: 's1',
    unitCost: DEFAULT_UNIT_COST,
    entries: [],
  };
}

function isSessionId(val: unknown): val is SessionId {
  return typeof val === 'string' && val in SESSION_MAP;
}

function isEntryType(val: unknown): val is EntryType {
  return (
    val === 'reception' ||
    val === 'op_yes' ||
    val === 'op_no' ||
    val === 'tenant_food' ||
    val === 'tenant_retail'
  );
}

function loadLocalState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || typeof parsed !== 'object') return createDefaultState();
    const activeSessionId: SessionId = isSessionId(parsed.activeSessionId)
      ? parsed.activeSessionId
      : 's1';
    const unitCost =
      typeof parsed.unitCost === 'number' && Number.isFinite(parsed.unitCost) && parsed.unitCost >= 0
        ? Math.min(100000, Math.round(parsed.unitCost))
        : DEFAULT_UNIT_COST;
    const entries: OpsEntry[] = Array.isArray(parsed.entries)
      ? parsed.entries
          .filter(
            (e): e is OpsEntry =>
              Boolean(e) &&
              typeof e.id === 'string' &&
              isSessionId(e.sessionId) &&
              isEntryType(e.type),
          )
          .map((e) => {
            const ts = typeof e.timestamp === 'string' ? e.timestamp : new Date().toISOString();
            const parsedMs = Date.parse(ts);
            return {
              id: e.id,
              timestamp: ts,
              createdAtMs:
                typeof e.createdAtMs === 'number' && Number.isFinite(e.createdAtMs)
                  ? e.createdAtMs
                  : Number.isNaN(parsedMs)
                  ? Date.now()
                  : parsedMs,
              sessionId: e.sessionId,
              type: e.type,
              groups: Number(e.groups) || 0,
              children: Number(e.children) || 0,
              adults: Number(e.adults) || 0,
              authorId: typeof e.authorId === 'string' ? e.authorId : undefined,
              authorName: typeof e.authorName === 'string' ? e.authorName : undefined,
            };
          })
      : [];
    return { activeSessionId, unitCost, entries };
  } catch {
    return createDefaultState();
  }
}

function saveLocalState(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localState));
  } catch {
    // Gracefully ignore storage quota/privacy mode failures
  }
}

function loadLocks(): LockState {
  try {
    const raw = window.localStorage.getItem(LOCKS_STORAGE_KEY);
    if (!raw) return { group1Locked: false, group3Locked: false };
    const parsed = JSON.parse(raw) as Partial<LockState>;
    return {
      group1Locked: Boolean(parsed?.group1Locked),
      group3Locked: Boolean(parsed?.group3Locked),
    };
  } catch {
    return { group1Locked: false, group3Locked: false };
  }
}

function saveLocks(): void {
  try {
    window.localStorage.setItem(LOCKS_STORAGE_KEY, JSON.stringify(locks));
  } catch {
    // Ignore storage errors
  }
}

function getSavedRoomId(): string | null {
  try {
    const raw = window.localStorage.getItem(ROOM_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    return /^[a-zA-Z0-9_-]{1,128}$/.test(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

function saveRoomId(roomId: string | null): void {
  try {
    if (roomId) {
      window.localStorage.setItem(ROOM_STORAGE_KEY, roomId);
    } else {
      window.localStorage.removeItem(ROOM_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function isCloudSynced(): boolean {
  return currentUser !== null && roomMeta !== null && syncStatus === 'synced';
}

// ============================================================
// Formatting & Aggregation Helpers
// ============================================================
function formatYen(amount: number): string {
  return '¥' + Math.round(amount).toLocaleString('ja-JP');
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatDateTimeCsv(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day} ${formatTime(iso)}`;
}

function makeId(prefix = 'e'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function randomCode(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function safeDisplayName(user: User): string {
  const raw = (user.displayName || user.email?.split('@')[0] || 'スタッフ').trim();
  return raw.slice(0, 50) || 'スタッフ';
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeStats(): { perSession: Record<SessionId, SessionStats>; total: SessionStats } {
  const empty = (): SessionStats => ({
    groups: 0,
    children: 0,
    adults: 0,
    opYes: 0,
    opNo: 0,
    tenantFood: 0,
    tenantRetail: 0,
  });

  const perSession: Record<SessionId, SessionStats> = {
    s1: empty(),
    s2: empty(),
    s3: empty(),
    s4: empty(),
  };
  const total = empty();

  for (const entry of state.entries) {
    const bucket = perSession[entry.sessionId];
    if (!bucket) continue;

    if (entry.type === 'reception') {
      const g = Number(entry.groups) || 0;
      const c = Number(entry.children) || 0;
      const a = Number(entry.adults) || 0;
      bucket.groups += g;
      bucket.children += c;
      bucket.adults += a;
      total.groups += g;
      total.children += c;
      total.adults += a;
    } else if (entry.type === 'op_yes') {
      bucket.opYes += 1;
      total.opYes += 1;
    } else if (entry.type === 'op_no') {
      bucket.opNo += 1;
      total.opNo += 1;
    } else if (entry.type === 'tenant_food') {
      bucket.tenantFood += 1;
      total.tenantFood += 1;
    } else if (entry.type === 'tenant_retail') {
      bucket.tenantRetail += 1;
      total.tenantRetail += 1;
    }
  }

  return { perSession, total };
}

function getCapacityStage(groups: number): Stage {
  if (groups >= SESSION_CAPACITY) return 'danger';
  if (groups >= SESSION_CAUTION_AT) return 'caution';
  return 'ok';
}

function getTenantStage(totalCollected: number): Stage {
  if (totalCollected >= TENANT_CAP) return 'danger';
  if (TENANT_CAP - totalCollected <= TENANT_CAUTION_REMAINING) return 'caution';
  return 'ok';
}

function getBufferStage(totalGroups: number): Stage {
  if (totalGroups >= TOTAL_BUFFER_CAPACITY) return 'danger';
  if (TOTAL_BUFFER_CAPACITY - totalGroups <= TOTAL_BUFFER_CAUTION_REMAINING) return 'caution';
  return 'ok';
}

// ============================================================
// Toast & Custom Modal System (Zero window.alert / confirm / prompt)
// ============================================================
function showToast(message: string, tone: ToastTone = 'ok'): void {
  const stack = byId('toastStack');
  const toast = document.createElement('div');
  toast.className = `toast is-${tone}`;

  const iconColor =
    tone === 'danger' ? '#f87171' : tone === 'caution' ? '#fbbf24' : '#34d399';
  const iconSvg =
    tone === 'danger' ? ICONS.danger : tone === 'caution' ? ICONS.caution : ICONS.check;

  toast.innerHTML = `<span style="color:${iconColor};display:flex;flex-shrink:0;" aria-hidden="true">${iconSvg}</span><span>${escapeHtml(message)}</span>`;
  stack.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'opacity 160ms ease, transform 160ms ease';
    window.setTimeout(() => toast.remove(), 180);
  }, 2900);
}

function openConfirmModal(opts: {
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'danger' | 'caution';
  onConfirm: () => void;
}): void {
  const modal = byId('confirmModal');
  const iconEl = byId('modalIcon');
  const titleEl = byId('modalTitle');
  const msgEl = byId('modalMessage');
  const confirmBtn = byId<HTMLButtonElement>('modalConfirmBtn');
  const tone = opts.tone ?? 'danger';

  iconEl.className = `modal-icon is-${tone}`;
  iconEl.innerHTML = tone === 'caution' ? ICONS.caution : ICONS.danger;
  titleEl.textContent = opts.title;
  msgEl.textContent = opts.message;
  confirmBtn.textContent = opts.confirmLabel || '実行する';
  confirmBtn.className = `btn-modal-confirm ${tone === 'caution' ? 'is-caution' : ''}`;

  pendingModalConfirm = opts.onConfirm;
  modal.classList.add('is-open');
  confirmBtn.focus();
}

function closeConfirmModal(): void {
  byId('confirmModal').classList.remove('is-open');
  pendingModalConfirm = null;
}

function openInviteModal(): void {
  if (!roomMeta) return;
  byId('inviteRoomName').textContent = roomMeta.name;
  byId('inviteRoomId').textContent = roomMeta.id;
  byId('inviteJoinCode').textContent = roomMeta.joinCode;
  byId('inviteModal').classList.add('is-open');
}

function closeInviteModal(): void {
  byId('inviteModal').classList.remove('is-open');
}

function openJoinModal(): void {
  const idInput = byId<HTMLInputElement>('joinRoomIdInput');
  const codeInput = byId<HTMLInputElement>('joinCodeInput');
  idInput.value = '';
  codeInput.value = '';
  byId('joinErrorText').textContent = '';
  byId('joinModal').classList.add('is-open');
  idInput.focus();
}

function closeJoinModal(): void {
  byId('joinModal').classList.remove('is-open');
}

function openManualModal(): void {
  byId('manualModal').classList.add('is-open');
}

function closeManualModal(): void {
  byId('manualModal').classList.remove('is-open');
}

function openSubmissionModal(): void {
  const demoInput = byId<HTMLInputElement>('submissionDemoUrl');
  if (!demoInput.value.trim()) {
    const rawOrigin = window.location.origin;
    const rawPath = window.location.pathname === '/' ? '' : window.location.pathname;
    const normalized = normalizeHttpUrl(`${rawOrigin}${rawPath}`);
    if (normalized) {
      demoInput.value = normalized.replace(/\/$/, '');
    }
  }
  byId('submissionModal').classList.add('is-open');
}

function closeSubmissionModal(): void {
  byId('submissionModal').classList.remove('is-open');
}

function getValidatedSubmissionUrls(): { demoUrl: string; repoUrl: string } | null {
  const rawDemo = byId<HTMLInputElement>('submissionDemoUrl').value.trim();
  const rawRepo = byId<HTMLInputElement>('submissionRepoUrl').value.trim();
  const normalizedDemo = rawDemo ? normalizeHttpUrl(rawDemo) : '';
  const normalizedRepo = rawRepo ? normalizeHttpUrl(rawRepo) : '';

  if (rawDemo && !normalizedDemo) {
    showToast('デモWebアプリURLは https:// から始まる正しい形式で入力してください', 'caution');
    byId<HTMLInputElement>('submissionDemoUrl').focus();
    return null;
  }
  if (rawRepo && !normalizedRepo) {
    showToast('GitHubリポジトリURLは https:// から始まる正しい形式で入力してください', 'caution');
    byId<HTMLInputElement>('submissionRepoUrl').focus();
    return null;
  }
  return {
    demoUrl: normalizedDemo || '',
    repoUrl: normalizedRepo || '',
  };
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label}をコピーしました`, 'ok');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(`${label}をコピーしました`, 'ok');
    } catch {
      showToast('コピーに失敗しました。画面の文字を手動で選択してください', 'caution');
    }
    ta.remove();
  }
}

// ============================================================
// Star-Motif Input ON/OFF Lock Controls (Per-Device Local)
// ============================================================
function toggleGroupLock(group: 'group1' | 'group3'): void {
  if (group === 'group1') {
    locks.group1Locked = !locks.group1Locked;
    saveLocks();
    renderLockStates();
    showToast(
      locks.group1Locked
        ? 'グループ1（受付・材料費）を入力ロックしました'
        : 'グループ1（受付・材料費）の入力ロックを解除しました',
      locks.group1Locked ? 'caution' : 'ok',
    );
  } else {
    locks.group3Locked = !locks.group3Locked;
    saveLocks();
    renderLockStates();
    showToast(
      locks.group3Locked
        ? 'グループ3（有料OP・テナント半券）を入力ロックしました'
        : 'グループ3（有料OP・テナント半券）の入力ロックを解除しました',
      locks.group3Locked ? 'caution' : 'ok',
    );
  }
}

function renderStarLockButton(btn: HTMLButtonElement, isLocked: boolean, groupLabel: string): void {
  btn.className = `star-lock-btn ${isLocked ? 'is-locked' : 'is-unlocked'}`;
  btn.setAttribute('aria-pressed', isLocked ? 'false' : 'true');
  btn.setAttribute(
    'aria-label',
    `${groupLabel}の入力切替：現在${isLocked ? 'ロック中（入力不可）。タップで解除' : '入力ON。タップでロック'}`,
  );
  btn.innerHTML = `
    <span class="star-lock-emblem" aria-hidden="true">${isLocked ? ICONS.starLocked : ICONS.starOn}</span>
    <span class="star-lock-copy">
      <span class="star-lock-state">${isLocked ? 'ロック中' : '入力 ON'}</span>
      <span class="star-lock-hint">${isLocked ? '入力不可・解除' : 'タップでロック'}</span>
    </span>
  `;
}

function renderLockStates(): void {
  const { perSession } = computeStats();
  const activeData = perSession[state.activeSessionId];

  // Group 1
  const g1Card = byId('group1Card');
  const g1Btn = byId<HTMLButtonElement>('btnLockGroup1');
  const g1Notice = byId('g1LockNotice');
  g1Card.classList.toggle('is-input-locked', locks.group1Locked);
  g1Notice.hidden = !locks.group1Locked;
  renderStarLockButton(g1Btn, locks.group1Locked, 'グループ1（受付入力・材料費）');

  document.querySelectorAll<HTMLButtonElement>('#group1Card [data-step]').forEach((btn) => {
    const field = btn.getAttribute('data-step') as 'groups' | 'children' | 'adults';
    const delta = Number(btn.getAttribute('data-delta'));
    const atMin =
      delta < 0 &&
      ((field === 'groups' && formInput.groups <= 1) ||
        (field === 'children' && formInput.children <= 0) ||
        (field === 'adults' && formInput.adults <= 0));
    btn.disabled = locks.group1Locked || atMin;
  });
  byId<HTMLButtonElement>('btnRegisterReception').disabled = locks.group1Locked;
  byId<HTMLInputElement>('unitCostInput').disabled = locks.group1Locked;
  byId<HTMLButtonElement>('btnResetUnitCost').disabled = locks.group1Locked;

  // Group 3
  const g3Card = byId('group3Card');
  const g3Btn = byId<HTMLButtonElement>('btnLockGroup3');
  const g3Notice = byId('g3LockNotice');
  g3Card.classList.toggle('is-input-locked', locks.group3Locked);
  g3Notice.hidden = !locks.group3Locked;
  renderStarLockButton(g3Btn, locks.group3Locked, 'グループ3（有料OP・テナント半券）');

  byId<HTMLButtonElement>('btnOpYes').disabled = locks.group3Locked;
  byId<HTMLButtonElement>('btnOpNo').disabled = locks.group3Locked;
  byId<HTMLButtonElement>('btnOpYesMinus').disabled = locks.group3Locked || activeData.opYes <= 0;
  byId<HTMLButtonElement>('btnOpNoMinus').disabled = locks.group3Locked || activeData.opNo <= 0;
  byId<HTMLButtonElement>('btnTenantFood').disabled = locks.group3Locked;
  byId<HTMLButtonElement>('btnTenantRetail').disabled = locks.group3Locked;
  byId<HTMLButtonElement>('btnTenantFoodMinus').disabled =
    locks.group3Locked || activeData.tenantFood <= 0;
  byId<HTMLButtonElement>('btnTenantRetailMinus').disabled =
    locks.group3Locked || activeData.tenantRetail <= 0;
}

// ============================================================
// Firebase Real-Time Multi-Device Sync
// ============================================================
function detachCloudListeners(): void {
  for (const unsub of activeListeners) {
    try {
      unsub();
    } catch {
      // Ignore cleanup errors
    }
  }
  activeListeners = [];
}

function attachRoomListeners(eventId: string, initialMeta: RoomMeta): void {
  detachCloudListeners();
  roomMeta = { ...initialMeta };
  syncStatus = 'synced';
  saveRoomId(eventId);
  renderSyncBar();

  // 1. Live event workspace metadata (name, joinCode, unitCost)
  const eventRef = doc(db, 'events', eventId);
  const unsubEvent = onSnapshot(
    eventRef,
    (snap) => {
      if (!snap.exists()) {
        showToast('接続中の現場ルームが見つかりません。ローカルモードへ切り替えます', 'caution');
        detachCloudListeners();
        roomMeta = null;
        syncStatus = 'local';
        saveRoomId(null);
        state = {
          activeSessionId: state.activeSessionId,
          unitCost: localState.unitCost,
          entries: [...localState.entries],
        };
        render();
        return;
      }
      const data = snap.data();
      const syncedCost =
        typeof data.unitCost === 'number' && Number.isFinite(data.unitCost)
          ? Math.min(100000, Math.max(0, Math.round(data.unitCost)))
          : DEFAULT_UNIT_COST;

      roomMeta = {
        id: eventId,
        name: typeof data.name === 'string' ? data.name : '灯りの音楽祭 現場ルーム',
        joinCode: typeof data.joinCode === 'string' ? data.joinCode : '',
        ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
        memberCount: roomMeta?.memberCount ?? 1,
      };
      lastSyncedUnitCost = syncedCost;
      state.unitCost = syncedCost;
      render();
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `events/${eventId}`);
      showToast('現場ルームの同期エラーが発生しました', 'danger');
    },
  );

  // 2. Live entries subcollection (avoid composite index by sorting client-side)
  const entriesQuery = query(
    collection(db, 'events', eventId, 'entries'),
    where('eventId', '==', eventId),
    limit(500),
  );
  const unsubEntries = onSnapshot(
    entriesQuery,
    (snapshot) => {
      const nextEntries: OpsEntry[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        if (!isSessionId(d.sessionId) || !isEntryType(d.type)) return;
        const tsVal = d.createdAt;
        const createdAtMs =
          tsVal instanceof Timestamp
            ? tsVal.toMillis()
            : typeof tsVal?.toMillis === 'function'
            ? tsVal.toMillis()
            : Date.now();
        nextEntries.push({
          id: docSnap.id,
          timestamp: new Date(createdAtMs).toISOString(),
          createdAtMs,
          sessionId: d.sessionId,
          type: d.type,
          groups: Number(d.groups) || 0,
          children: Number(d.children) || 0,
          adults: Number(d.adults) || 0,
          authorId: typeof d.authorId === 'string' ? d.authorId : undefined,
          authorName: typeof d.authorName === 'string' ? d.authorName : undefined,
        });
      });

      nextEntries.sort((a, b) => {
        if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
        return a.id.localeCompare(b.id);
      });

      state.entries = nextEntries;
      render();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `events/${eventId}/entries`);
      showToast('履歴のリアルタイム取得に失敗しました', 'danger');
    },
  );

  // 3. Live members count
  const membersQuery = query(collection(db, 'events', eventId, 'members'), limit(50));
  const unsubMembers = onSnapshot(
    membersQuery,
    (snapshot) => {
      if (roomMeta && roomMeta.id === eventId) {
        roomMeta.memberCount = Math.max(1, snapshot.size);
        renderSyncBar();
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `events/${eventId}/members`);
    },
  );

  activeListeners = [unsubEvent, unsubEntries, unsubMembers];
}

async function createFreshRoomForUser(user: User, customName?: string): Promise<void> {
  const roomId = `hiroba_${randomCode(6).toLowerCase()}_${Date.now().toString(36).slice(-4)}`;
  const joinCode = randomCode(6);
  const name = (customName || '灯りの音楽祭 現場ルーム').slice(0, 80);
  const initialUnitCost = Math.min(100000, Math.max(0, Math.round(localState.unitCost || DEFAULT_UNIT_COST)));

  try {
    await setDoc(doc(db, 'events', roomId), {
      name,
      unitCost: initialUnitCost,
      ownerId: user.uid,
      joinCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${roomId}`);
    throw error;
  }

  try {
    await setDoc(doc(db, 'events', roomId, 'members', user.uid), {
      uid: user.uid,
      displayName: safeDisplayName(user),
      role: 'owner',
      joinCode,
      joinedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${roomId}/members/${user.uid}`);
    throw error;
  }

  hasDismissedImport = false;
  lastSyncedUnitCost = initialUnitCost;
  attachRoomListeners(roomId, {
    id: roomId,
    name,
    joinCode,
    ownerId: user.uid,
    memberCount: 1,
  });
}

async function connectUserToRoom(user: User): Promise<void> {
  syncStatus = 'connecting';
  renderSyncBar();

  // Step 1: Try saved room from localStorage
  const savedRoomId = getSavedRoomId();
  if (savedRoomId) {
    try {
      const snap = await getDoc(doc(db, 'events', savedRoomId));
      if (snap.exists()) {
        const d = snap.data();
        lastSyncedUnitCost =
          typeof d.unitCost === 'number' ? Math.round(d.unitCost) : DEFAULT_UNIT_COST;
        attachRoomListeners(savedRoomId, {
          id: savedRoomId,
          name: typeof d.name === 'string' ? d.name : '灯りの音楽祭 現場ルーム',
          joinCode: typeof d.joinCode === 'string' ? d.joinCode : '',
          ownerId: typeof d.ownerId === 'string' ? d.ownerId : '',
          memberCount: 1,
        });
        showToast('複数端末リアルタイム同期に接続しました', 'ok');
        return;
      }
      saveRoomId(null);
    } catch {
      // Stale or unauthorized room ID in localStorage -> fall through to owned rooms
      saveRoomId(null);
    }
  }

  // Step 2: Check if user already owns an event room
  try {
    const ownedSnap = await getDocs(
      query(collection(db, 'events'), where('ownerId', '==', user.uid), limit(10)),
    );
    if (!ownedSnap.empty) {
      const sorted = ownedSnap.docs.slice().sort((a, b) => {
        const ta = a.data().updatedAt instanceof Timestamp ? a.data().updatedAt.toMillis() : 0;
        const tb = b.data().updatedAt instanceof Timestamp ? b.data().updatedAt.toMillis() : 0;
        return tb - ta;
      });
      const top = sorted[0];
      const d = top.data();
      lastSyncedUnitCost =
        typeof d.unitCost === 'number' ? Math.round(d.unitCost) : DEFAULT_UNIT_COST;
      attachRoomListeners(top.id, {
        id: top.id,
        name: typeof d.name === 'string' ? d.name : '灯りの音楽祭 現場ルーム',
        joinCode: typeof d.joinCode === 'string' ? d.joinCode : '',
        ownerId: typeof d.ownerId === 'string' ? d.ownerId : user.uid,
        memberCount: 1,
      });
      showToast('現場ルームに自動再接続しました（複数端末同期ON）', 'ok');
      return;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'events');
    syncStatus = 'local';
    renderSyncBar();
    showToast('同期ルームの取得に失敗しました。再試行してください', 'danger');
    return;
  }

  // Step 3: Create a brand-new room for this user
  try {
    await createFreshRoomForUser(user);
    showToast('新しいリアルタイム同期ルームを作成しました', 'ok');
  } catch {
    syncStatus = 'local';
    renderSyncBar();
    showToast('同期ルームの作成に失敗しました', 'danger');
  }
}

async function joinRoomByCredentials(rawRoomId: string, rawCode: string): Promise<void> {
  const errEl = byId('joinErrorText');
  errEl.textContent = '';

  if (!currentUser) {
    errEl.textContent = '先にGoogleログインを行ってください。';
    return;
  }

  const roomId = rawRoomId.trim();
  const joinCode = rawCode.trim().toUpperCase();

  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(roomId)) {
    errEl.textContent = 'ルームIDの形式が正しくありません（半角英数字・ハイフン・アンダースコア）。';
    return;
  }
  if (!/^[A-Z0-9-]{4,20}$/.test(joinCode)) {
    errEl.textContent = '参加コードは4〜20文字の半角英数字で入力してください。';
    return;
  }

  const submitBtn = byId<HTMLButtonElement>('btnJoinSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = '接続中...';

  try {
    // Check if already a member (avoids update on immutable member doc)
    const memberRef = doc(db, 'events', roomId, 'members', currentUser.uid);
    let alreadyMember = false;
    try {
      const existingMember = await getDoc(memberRef);
      alreadyMember = existingMember.exists();
    } catch {
      alreadyMember = false;
    }

    if (!alreadyMember) {
      await setDoc(memberRef, {
        uid: currentUser.uid,
        displayName: safeDisplayName(currentUser),
        role: 'staff',
        joinCode,
        joinedAt: serverTimestamp(),
      });
    }

    const eventSnap = await getDoc(doc(db, 'events', roomId));
    if (!eventSnap.exists()) {
      errEl.textContent = '指定されたルームが見つかりません。IDと参加コードをご確認ください。';
      return;
    }

    const d = eventSnap.data();
    if (alreadyMember && d.joinCode !== joinCode && d.ownerId !== currentUser.uid) {
      errEl.textContent = '参加コードが一致しません。';
      return;
    }

    hasDismissedImport = true;
    lastSyncedUnitCost =
      typeof d.unitCost === 'number' ? Math.round(d.unitCost) : DEFAULT_UNIT_COST;
    attachRoomListeners(roomId, {
      id: roomId,
      name: typeof d.name === 'string' ? d.name : '灯りの音楽祭 現場ルーム',
      joinCode: typeof d.joinCode === 'string' ? d.joinCode : joinCode,
      ownerId: typeof d.ownerId === 'string' ? d.ownerId : '',
      memberCount: 1,
    });
    closeJoinModal();
    showToast(`現場ルーム「${roomId}」に参加しました（リアルタイム同期ON）`, 'ok');
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `events/${roomId}/members/${currentUser.uid}`);
    errEl.textContent = '参加できませんでした。ルームIDまたは参加コードが誤っている可能性があります。';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'このルームに参加する';
  }
}

async function handleGoogleSignIn(): Promise<void> {
  const btn = byId<HTMLButtonElement>('btnGoogleSignIn');
  btn.disabled = true;
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
      showToast('Googleログインに失敗しました。ポップアップ許可をご確認ください', 'danger');
    }
  } finally {
    btn.disabled = false;
  }
}

async function handleSignOut(): Promise<void> {
  try {
    detachCloudListeners();
    await signOut(auth);
    roomMeta = null;
    syncStatus = 'local';
    state = {
      activeSessionId: state.activeSessionId,
      unitCost: localState.unitCost,
      entries: [...localState.entries],
    };
    render();
    showToast('ログアウトしました（ローカル保存モードに戻りました）', 'caution');
  } catch {
    showToast('ログアウト処理に失敗しました', 'danger');
  }
}

async function importLocalEntriesToCloud(): Promise<void> {
  if (!isCloudSynced() || !currentUser || !roomMeta) return;
  const toImport = localState.entries.slice();
  if (toImport.length === 0) return;

  const eventId = roomMeta.id;
  const authorId = currentUser.uid;
  const authorName = safeDisplayName(currentUser);

  try {
    const CHUNK = 400;
    for (let i = 0; i < toImport.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = toImport.slice(i, i + CHUNK);
      for (const e of slice) {
        const entryId = makeId('imp');
        batch.set(doc(db, 'events', eventId, 'entries', entryId), {
          eventId,
          sessionId: e.sessionId,
          type: e.type,
          groups: e.type === 'reception' ? Math.max(1, Math.min(50, Math.round(e.groups))) : 0,
          children: e.type === 'reception' ? Math.max(0, Math.min(99, Math.round(e.children))) : 0,
          adults: e.type === 'reception' ? Math.max(0, Math.min(99, Math.round(e.adults))) : 0,
          authorId,
          authorName,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    hasDismissedImport = true;
    showToast(`ローカル履歴 ${toImport.length}件をリアルタイム同期ルームへ取り込みました`, 'ok');
    renderSyncBar();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `events/${eventId}/entries`);
    showToast('ローカル履歴の取り込みに失敗しました', 'danger');
  }
}

async function syncUnitCostToCloud(nextCost: number): Promise<void> {
  if (!isCloudSynced() || !roomMeta) return;
  const normalized = Math.min(100000, Math.max(0, Math.round(nextCost)));
  if (normalized === lastSyncedUnitCost) return;

  const eventId = roomMeta.id;
  try {
    await updateDoc(doc(db, 'events', eventId), {
      unitCost: normalized,
      updatedAt: serverTimestamp(),
    });
    lastSyncedUnitCost = normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `events/${eventId}`);
    showToast('材料費単価の同期に失敗しました', 'danger');
  }
}

function scheduleUnitCostSync(nextCost: number): void {
  if (!isCloudSynced()) return;
  if (unitCostDebounceTimer !== null) {
    window.clearTimeout(unitCostDebounceTimer);
  }
  unitCostDebounceTimer = window.setTimeout(() => {
    unitCostDebounceTimer = null;
    void syncUnitCostToCloud(nextCost);
  }, 1000);
}

// ============================================================
// Core Operations (Dual Mode: Real-Time Cloud OR Local)
// ============================================================
function addEntry(entryData: {
  type: EntryType;
  groups?: number;
  children?: number;
  adults?: number;
}): void {
  const id = makeId();
  const groups = entryData.type === 'reception' ? Math.max(1, Math.min(50, entryData.groups ?? 1)) : 0;
  const children = entryData.type === 'reception' ? Math.max(0, Math.min(99, entryData.children ?? 0)) : 0;
  const adults = entryData.type === 'reception' ? Math.max(0, Math.min(99, entryData.adults ?? 0)) : 0;

  if (isCloudSynced() && currentUser && roomMeta) {
    const eventId = roomMeta.id;
    const path = `events/${eventId}/entries/${id}`;
    void setDoc(doc(db, 'events', eventId, 'entries', id), {
      eventId,
      sessionId: state.activeSessionId,
      type: entryData.type,
      groups,
      children,
      adults,
      authorId: currentUser.uid,
      authorName: safeDisplayName(currentUser),
      createdAt: serverTimestamp(),
    }).catch((error) => {
      handleFirestoreError(error, OperationType.CREATE, path);
      showToast('クラウドへの記録保存に失敗しました', 'danger');
    });
    return;
  }

  const nowMs = Date.now();
  const entry: OpsEntry = {
    id,
    timestamp: new Date(nowMs).toISOString(),
    createdAtMs: nowMs,
    sessionId: state.activeSessionId,
    type: entryData.type,
    groups,
    children,
    adults,
  };
  localState.entries.push(entry);
  state.entries = [...localState.entries];
  saveLocalState();
  render();
}

function removeEntryByIdDirect(entryId: string, successToast?: string, tone: ToastTone = 'caution'): void {
  if (isCloudSynced() && roomMeta) {
    const eventId = roomMeta.id;
    const path = `events/${eventId}/entries/${entryId}`;
    void deleteDoc(doc(db, 'events', eventId, 'entries', entryId))
      .then(() => {
        if (successToast) showToast(successToast, tone);
      })
      .catch((error) => {
        handleFirestoreError(error, OperationType.DELETE, path);
        showToast('削除の同期に失敗しました', 'danger');
      });
    return;
  }

  localState.entries = localState.entries.filter((e) => e.id !== entryId);
  state.entries = [...localState.entries];
  saveLocalState();
  render();
  if (successToast) showToast(successToast, tone);
}

function registerReception(): void {
  if (locks.group1Locked) {
    showToast('グループ1は現在ロック中です。右上の星ボタンで解除してください', 'caution');
    return;
  }

  const { perSession, total } = computeStats();
  const active = perSession[state.activeSessionId];
  const nextSessionGroups = active.groups + formInput.groups;
  const nextAllGroups = total.groups + formInput.groups;
  const sessionName = SESSION_MAP[state.activeSessionId].full;

  const warnings: string[] = [];
  if (nextSessionGroups > SESSION_CAPACITY) {
    warnings.push(
      `・選択中公演「${sessionName}」の定員（${SESSION_CAPACITY}組）を超過します（登録後: ${nextSessionGroups}組 / 超過 +${nextSessionGroups - SESSION_CAPACITY}組）`,
    );
  }
  if (nextAllGroups > TOTAL_BUFFER_CAPACITY) {
    warnings.push(
      `・全4公演の全体資材バッファ（${TOTAL_BUFFER_CAPACITY}組）を超過します（登録後: ${nextAllGroups}組 / 超過 +${nextAllGroups - TOTAL_BUFFER_CAPACITY}組）`,
    );
  }

  const commit = (): void => {
    const g = formInput.groups;
    const c = formInput.children;
    const a = formInput.adults;
    addEntry({ type: 'reception', groups: g, children: c, adults: a });
    formInput.groups = 1;
    formInput.children = 1;
    formInput.adults = 1;
    renderForm();

    const newTotalSession = active.groups + g;
    if (newTotalSession >= SESSION_CAPACITY) {
      showToast(`受付を登録しました（${g}組）— 定員到達・PMへ報告してください`, 'danger');
    } else if (newTotalSession >= SESSION_CAUTION_AT) {
      showToast(
        `受付を登録しました（${g}組）— 残り${SESSION_CAPACITY - newTotalSession}組です`,
        'caution',
      );
    } else {
      showToast(`受付を登録しました（${g}組・子ども${c}・保護者${a}）`, 'ok');
    }
  };

  if (warnings.length > 0) {
    openConfirmModal({
      title: '上限超過の確認',
      message:
        warnings.join('\n') +
        '\n\nキャンセル待ち対応またはPM確認のうえ、登録を承認しますか？',
      confirmLabel: '承認して登録する',
      tone: 'danger',
      onConfirm: commit,
    });
  } else {
    commit();
  }
}

function recordOp(isYes: boolean): void {
  if (locks.group3Locked) {
    showToast('グループ3は現在ロック中です。右上の星ボタンで解除してください', 'caution');
    return;
  }

  const { total } = computeStats();
  const commit = (): void => {
    addEntry({ type: isYes ? 'op_yes' : 'op_no' });
    if (isYes) {
      showToast(`有料OP「あり（＋${formatYen(OP_UNIT_PRICE)}）」を記録しました`, 'ok');
    } else {
      showToast('有料OP「なし」を記録しました', 'ok');
    }
  };

  if (isYes && total.opYes + 1 > OP_GOAL_GROUPS) {
    openConfirmModal({
      title: '有料OP上限（100組）の確認',
      message: `全4公演の有料OP累計が目標上限（${OP_GOAL_GROUPS}組＝50,000円）を超過します（登録後: ${total.opYes + 1}組）。\n資材残数を確認のうえ記録しますか？`,
      confirmLabel: '記録する',
      tone: 'caution',
      onConfirm: commit,
    });
  } else {
    commit();
  }
}

function recordTenant(kind: 'tenant_food' | 'tenant_retail'): void {
  if (locks.group3Locked) {
    showToast('グループ3は現在ロック中です。右上の星ボタンで解除してください', 'caution');
    return;
  }

  const { total } = computeStats();
  const totalCollected = total.tenantFood + total.tenantRetail;
  const label =
    kind === 'tenant_food' ? '飲食（最低利用500円〜）' : '物販（最低利用1,000円〜）';

  const commit = (): void => {
    addEntry({ type: kind });
    const nextCount = totalCollected + 1;
    if (nextCount >= TENANT_CAP) {
      showToast(`テナント半券「${label}」を記録 — 先着200名に到達しました`, 'danger');
    } else if (TENANT_CAP - nextCount <= TENANT_CAUTION_REMAINING) {
      showToast(
        `テナント半券「${label}」を記録（先着枠 残り${TENANT_CAP - nextCount}名）`,
        'caution',
      );
    } else {
      showToast(`テナント半券「${label}」を＋1 記録しました`, 'ok');
    }
  };

  if (totalCollected + 1 > TENANT_CAP) {
    openConfirmModal({
      title: '先着200名上限の超過確認',
      message: `協力テナント半券の先着上限（${TENANT_CAP}名）を超過します（登録後: ${totalCollected + 1}名）。\n例外対応として記録を続けますか？`,
      confirmLabel: '承認して記録する',
      tone: 'danger',
      onConfirm: commit,
    });
  } else {
    commit();
  }
}

function removeLatestOfTypeInActiveSession(type: EntryType, label: string): void {
  if (locks.group3Locked) {
    showToast('グループ3は現在ロック中です。右上の星ボタンで解除してください', 'caution');
    return;
  }
  for (let i = state.entries.length - 1; i >= 0; i--) {
    if (state.entries[i].sessionId === state.activeSessionId && state.entries[i].type === type) {
      removeEntryByIdDirect(
        state.entries[i].id,
        `選択中公演の「${label}」を1件取り消しました`,
        'caution',
      );
      return;
    }
  }
}

function undoLastEntry(): void {
  if (state.entries.length === 0) return;
  const last = state.entries[state.entries.length - 1];
  const sessionShort = SESSION_MAP[last.sessionId]?.short || '';
  removeEntryByIdDirect(
    last.id,
    `直前1件を取り消しました（${sessionShort} · ${getEntryTypeLabel(last.type)}）`,
    'caution',
  );
}

function resetActiveSession(): void {
  const session = SESSION_MAP[state.activeSessionId];
  const targets = state.entries.filter((e) => e.sessionId === state.activeSessionId);
  if (targets.length === 0) {
    showToast(`「${session.full}」にはリセット対象のデータがありません`, 'caution');
    return;
  }

  const syncNote = isCloudSynced()
    ? '\n※ 複数端末リアルタイム同期中のため、接続中の全端末からも削除されます。'
    : '';

  openConfirmModal({
    title: '選択中公演のリセット',
    message: `「${session.full}」に登録されている全 ${targets.length}件のデータ（受付・有料OP・テナント半券）を削除します。\n他の公演枠のデータは保持されます。よろしいですか？${syncNote}`,
    confirmLabel: 'リセットを実行',
    tone: 'danger',
    onConfirm: () => {
      if (isCloudSynced() && roomMeta) {
        const eventId = roomMeta.id;
        void (async () => {
          try {
            const CHUNK = 400;
            for (let i = 0; i < targets.length; i += CHUNK) {
              const batch = writeBatch(db);
              for (const item of targets.slice(i, i + CHUNK)) {
                batch.delete(doc(db, 'events', eventId, 'entries', item.id));
              }
              await batch.commit();
            }
            showToast(`「${session.full}」のデータをリセットしました`, 'danger');
          } catch (error) {
            handleFirestoreError(error, OperationType.DELETE, `events/${eventId}/entries`);
            showToast('公演リセットの同期に失敗しました', 'danger');
          }
        })();
        return;
      }

      localState.entries = localState.entries.filter((e) => e.sessionId !== state.activeSessionId);
      state.entries = [...localState.entries];
      saveLocalState();
      render();
      showToast(`「${session.full}」のデータをリセットしました`, 'danger');
    },
  });
}

function deleteEntryById(id: string): void {
  const entry = state.entries.find((e) => e.id === id);
  if (!entry) return;
  const sessionFull = SESSION_MAP[entry.sessionId]?.full || '';
  const desc = `${formatTime(entry.timestamp)} / ${sessionFull}\n${getEntryTypeLabel(entry.type)}: ${getEntryDetailText(entry)}`;

  openConfirmModal({
    title: '履歴データの削除',
    message: `以下の1件を削除しますか？\n\n${desc}`,
    confirmLabel: '削除する',
    tone: 'danger',
    onConfirm: () => {
      removeEntryByIdDirect(id, '選択した履歴を1件削除しました', 'caution');
    },
  });
}

// ============================================================
// Entry Label Helpers
// ============================================================
function getEntryTypeLabel(type: EntryType): string {
  switch (type) {
    case 'reception':
      return '受付登録';
    case 'op_yes':
      return '有料OP あり';
    case 'op_no':
      return '有料OP なし';
    case 'tenant_food':
      return 'テナント飲食';
    case 'tenant_retail':
      return 'テナント物販';
  }
}

function getEntryTypeClass(type: EntryType): string {
  switch (type) {
    case 'reception':
      return 't-reception';
    case 'op_yes':
      return 't-op-yes';
    case 'op_no':
      return 't-op-no';
    case 'tenant_food':
      return 't-food';
    case 'tenant_retail':
      return 't-retail';
  }
}

function getEntryDetailText(entry: OpsEntry): string {
  if (entry.type === 'reception') {
    const mat = (entry.groups || 0) * state.unitCost;
    return `${entry.groups}組（子ども ${entry.children}名・保護者 ${entry.adults}名）· 材料費 ${formatYen(mat)}`;
  }
  if (entry.type === 'op_yes') return `＋${formatYen(OP_UNIT_PRICE)}（1組）`;
  if (entry.type === 'op_no') return '有料OPなし（1組）';
  if (entry.type === 'tenant_food') return `半券回収 ＋1名（最低利用 ${formatYen(TENANT_FOOD_MIN)}〜）`;
  if (entry.type === 'tenant_retail') return `半券回収 ＋1名（最低利用 ${formatYen(TENANT_RETAIL_MIN)}〜）`;
  return '';
}

// ============================================================
// BOM-UTF8 CSV Export (Excel Safe)
// ============================================================
function csvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function exportCsv(): void {
  const { perSession, total } = computeStats();
  const rows: (string | number)[][] = [];

  rows.push(['HIROBA Ops. 集計・履歴レポート（灯りの音楽祭）']);
  rows.push(['出力日時', formatDateTimeCsv(new Date().toISOString())]);
  rows.push(['1組材料費単価(円)', state.unitCost]);
  rows.push([
    'データモード',
    isCloudSynced() && roomMeta ? `複数端末同期（ルームID: ${roomMeta.id}）` : 'ローカル保存モード',
  ]);
  rows.push([]);

  rows.push(['【1. 公演別・全4公演集計サマリー】']);
  rows.push([
    '公演枠',
    '受付組数',
    '定員残数(25組枠)',
    '子ども人数',
    '保護者人数',
    '合計人数',
    '材料費累計(円)',
    '有料OPあり(組)',
    '有料OPなし(組)',
    '有料OP売上(円)',
    '有料OP購入率(%)',
    'テナント飲食(名)',
    'テナント物販(名)',
    'テナント合計(名)',
    '館内売上推計(円)',
  ]);

  for (const s of SESSIONS) {
    const d = perSession[s.id];
    const opTotal = d.opYes + d.opNo;
    const opRate = opTotal > 0 ? ((d.opYes / opTotal) * 100).toFixed(1) : '0.0';
    const estRev = d.tenantFood * TENANT_FOOD_MIN + d.tenantRetail * TENANT_RETAIL_MIN;
    rows.push([
      s.full,
      d.groups,
      SESSION_CAPACITY - d.groups,
      d.children,
      d.adults,
      d.children + d.adults,
      d.groups * state.unitCost,
      d.opYes,
      d.opNo,
      d.opYes * OP_UNIT_PRICE,
      opRate,
      d.tenantFood,
      d.tenantRetail,
      d.tenantFood + d.tenantRetail,
      estRev,
    ]);
  }

  const allOpTotal = total.opYes + total.opNo;
  const allOpRate = allOpTotal > 0 ? ((total.opYes / allOpTotal) * 100).toFixed(1) : '0.0';
  const allEstRev = total.tenantFood * TENANT_FOOD_MIN + total.tenantRetail * TENANT_RETAIL_MIN;
  rows.push([
    '全4公演合計',
    total.groups,
    `全体資材残 ${TOTAL_BUFFER_CAPACITY - total.groups}組(120組枠)`,
    total.children,
    total.adults,
    total.children + total.adults,
    total.groups * state.unitCost,
    total.opYes,
    total.opNo,
    total.opYes * OP_UNIT_PRICE,
    allOpRate,
    total.tenantFood,
    total.tenantRetail,
    total.tenantFood + total.tenantRetail,
    allEstRev,
  ]);

  rows.push([]);
  rows.push(['【2. 全体KPI進捗】']);
  rows.push([
    '全体資材バッファ(120組)',
    `${total.groups}組使用`,
    `残り ${TOTAL_BUFFER_CAPACITY - total.groups}組`,
  ]);
  rows.push([
    '有料OP目標上限(100組=50,000円)',
    `${total.opYes}組`,
    `${total.opYes * OP_UNIT_PRICE}円`,
  ]);
  rows.push([
    '協力テナント半券(先着200名)',
    `${total.tenantFood + total.tenantRetail}名回収`,
    `残り ${TENANT_CAP - (total.tenantFood + total.tenantRetail)}名`,
  ]);

  rows.push([]);
  rows.push(['【3. 入力履歴一覧】']);
  rows.push([
    '記録日時',
    '公演枠',
    '種別',
    '組数',
    '子ども人数',
    '保護者人数',
    '材料費(円)',
    '有料OP売上(円)',
    'テナント区分',
    '館内推計売上(円)',
    '入力担当',
  ]);

  for (const entry of state.entries) {
    const sName = SESSION_MAP[entry.sessionId]?.full || entry.sessionId;
    const groups = entry.type === 'reception' ? entry.groups : '';
    const children = entry.type === 'reception' ? entry.children : '';
    const adults = entry.type === 'reception' ? entry.adults : '';
    const matCost = entry.type === 'reception' ? entry.groups * state.unitCost : '';
    const opSales = entry.type === 'op_yes' ? OP_UNIT_PRICE : entry.type === 'op_no' ? 0 : '';
    const tenantKind =
      entry.type === 'tenant_food' ? '飲食' : entry.type === 'tenant_retail' ? '物販' : '';
    const tenantRev =
      entry.type === 'tenant_food'
        ? TENANT_FOOD_MIN
        : entry.type === 'tenant_retail'
        ? TENANT_RETAIL_MIN
        : '';

    rows.push([
      formatDateTimeCsv(entry.timestamp),
      sName,
      getEntryTypeLabel(entry.type),
      groups,
      children,
      adults,
      matCost,
      opSales,
      tenantKind,
      tenantRev,
      entry.authorName || '',
    ]);
  }

  const csvText = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const now = new Date();
  const stamp =
    now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') +
    '_' +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0');

  const a = document.createElement('a');
  a.href = url;
  a.download = `HIROBA_Ops_集計履歴_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  showToast('BOM付きUTF-8 CSVをダウンロードしました', 'ok');
}

// ============================================================
// Rendering
// ============================================================
function renderSyncBar(): void {
  const bar = byId('syncBar');
  const titleEl = byId('syncStatusTitle');
  const detailEl = byId('syncStatusDetail');
  const signInBtn = byId<HTMLButtonElement>('btnGoogleSignIn');
  const signedInActions = byId('syncSignedInActions');
  const importBtn = byId<HTMLButtonElement>('btnImportLocal');

  if (syncStatus === 'connecting') {
    bar.className = 'sync-bar is-connecting';
    titleEl.textContent = 'リアルタイム同期に接続中...';
    detailEl.textContent = currentUser ? `${safeDisplayName(currentUser)} で認証済み` : '準備しています';
    signInBtn.hidden = true;
    signedInActions.hidden = true;
    importBtn.hidden = true;
    return;
  }

  if (isCloudSynced() && roomMeta && currentUser) {
    bar.className = 'sync-bar is-synced';
    titleEl.textContent = '複数端末リアルタイム同期中';
    detailEl.textContent = `ルームID: ${roomMeta.id} · 参加コード: ${roomMeta.joinCode} · 参加中 ${roomMeta.memberCount}名（${safeDisplayName(currentUser)}）`;
    signInBtn.hidden = true;
    signedInActions.hidden = false;

    const canOfferImport =
      !hasDismissedImport && state.entries.length === 0 && localState.entries.length > 0;
    importBtn.hidden = !canOfferImport;
    if (canOfferImport) {
      importBtn.textContent = `ローカル履歴(${localState.entries.length}件)を同期へ取込`;
    }
    return;
  }

  bar.className = 'sync-bar is-local';
  titleEl.textContent = 'ローカル保存モード（この端末のみ）';
  detailEl.textContent = 'Googleログインすると受付・OP・テナントなど複数端末でリアルタイム共有できます';
  signInBtn.hidden = false;
  signedInActions.hidden = true;
  importBtn.hidden = true;
}

function renderForm(): void {
  byId('valGroups').textContent = String(formInput.groups);
  byId('valChildren').textContent = String(formInput.children);
  byId('valAdults').textContent = String(formInput.adults);

  const currentCost = formInput.groups * state.unitCost;
  byId('registerPreview').textContent =
    `${formInput.groups}組・子${formInput.children}・大人${formInput.adults} / ${formatYen(currentCost)}`;
  byId('costCurrent').textContent = formatYen(currentCost);
  byId('costCurrentSub').textContent = `${formInput.groups}組 × ${formatYen(state.unitCost)}`;

  renderLockStates();
}

function render(): void {
  renderSyncBar();

  const { perSession, total } = computeStats();
  const activeSession = SESSION_MAP[state.activeSessionId];
  const activeData = perSession[state.activeSessionId];

  // Top Undo button state
  byId<HTMLButtonElement>('btnUndo').disabled = state.entries.length === 0;

  // Update session context labels
  byId('g1SessionLabel').textContent = activeSession.full;
  byId('g2SessionLabel').textContent = activeSession.full;
  byId('g3SessionLabel').textContent = activeSession.full;

  // 1. Render 4 Session Tabs
  const tabsContainer = byId('sessionTabs');
  tabsContainer.innerHTML = SESSIONS.map((s) => {
    const d = perSession[s.id];
    const st = getCapacityStage(d.groups);
    const badgeText = st === 'danger' ? '警告' : st === 'caution' ? '忠告' : '通常';
    const isActive = s.id === state.activeSessionId;
    return `
      <button
        type="button"
        role="tab"
        aria-selected="${isActive ? 'true' : 'false'}"
        class="session-tab ${isActive ? 'is-active' : ''}"
        data-session-id="${s.id}"
      >
        <div class="session-tab-top">
          <span class="session-tab-date">${s.date}</span>
          <span class="status-badge is-${st}">${badgeText}</span>
        </div>
        <div class="session-tab-part">${s.part}</div>
        <div class="session-tab-bottom">
          <span class="session-tab-count num">${d.groups} / ${SESSION_CAPACITY}組</span>
          <span class="session-tab-count num">OP ${d.opYes}</span>
        </div>
      </button>
    `;
  }).join('');

  // 2. Render 120-Group Overall Material Buffer
  const bufRemaining = TOTAL_BUFFER_CAPACITY - total.groups;
  const bufStage = getBufferStage(total.groups);
  const bufPct = (total.groups / TOTAL_BUFFER_CAPACITY) * 100;

  const bufRemEl = byId('bufferRemainingText');
  bufRemEl.className = `buffer-remaining num ${bufStage !== 'ok' ? 'is-' + bufStage : ''}`;
  bufRemEl.textContent =
    bufRemaining >= 0 ? `あと ${bufRemaining}組分` : `超過 +${Math.abs(bufRemaining)}組`;

  const bufBadge = byId('bufferStatusBadge');
  bufBadge.className = `status-badge is-${bufStage}`;
  bufBadge.textContent =
    bufStage === 'danger' ? '資材上限到達' : bufStage === 'caution' ? '残数わずか' : '余裕あり';

  byId('bufferSummaryText').textContent =
    `全4公演累計 ${total.groups}組使用 · 子ども ${total.children}名 · 保護者 ${total.adults}名（計 ${total.children + total.adults}名）`;
  byId('bufferPercentText').textContent = `使用率 ${bufPct.toFixed(1)}%`;

  const barEl = byId('bufferStackedBar');
  const scaleDenom = Math.max(TOTAL_BUFFER_CAPACITY, total.groups);
  barEl.innerHTML = SESSIONS.map((s) => {
    const w = (perSession[s.id].groups / scaleDenom) * 100;
    return `<div class="stacked-seg" style="width:${w}%;background:${s.color};" title="${s.full}: ${perSession[s.id].groups}組"></div>`;
  }).join('');

  byId('bufferLegend').innerHTML = SESSIONS.map((s) => {
    return `
      <span class="legend-item num">
        <span class="legend-swatch" style="background:${s.color};"></span>
        <span>${s.short}: ${perSession[s.id].groups}組</span>
      </span>
    `;
  }).join('');

  // 3. Render Group 1 Material Cost & Form
  const unitInput = byId<HTMLInputElement>('unitCostInput');
  if (document.activeElement !== unitInput) {
    unitInput.value = String(state.unitCost);
  }
  byId('costSession').textContent = formatYen(activeData.groups * state.unitCost);
  byId('costSessionSub').textContent = `${activeData.groups}組分`;
  byId('costAll').textContent = formatYen(total.groups * state.unitCost);
  byId('costAllSub').textContent = `${total.groups}組分`;
  renderForm();

  // 4. Render Group 2 Capacity Alert & Action Directive
  const capStage = getCapacityStage(activeData.groups);
  const capRemaining = SESSION_CAPACITY - activeData.groups;
  const capPct = Math.min(100, (activeData.groups / SESSION_CAPACITY) * 100);
  byId('capacityCard').className = `card capacity-card stage-${capStage}`;

  const capStatusBadge = byId('capStatusBadge');
  capStatusBadge.className = `status-badge is-${capStage}`;

  byId('stageBanner').className = `stage-banner stage-${capStage}`;

  const stageIconWrap = byId('stageIconWrap');
  const stageHeading = byId('stageHeadingText');
  const actionBox = byId('actionBox');
  const actionIconWrap = byId('actionIconWrap');
  const actionText = byId('actionDirectiveText');

  if (capStage === 'ok') {
    capStatusBadge.textContent = '通常受付中';
    stageIconWrap.innerHTML = ICONS.check;
    stageHeading.textContent = '通常受付中';
    actionBox.className = 'action-box';
    actionIconWrap.innerHTML = `<span style="color:var(--ok-bar);display:flex;">${ICONS.check}</span>`;
    actionText.textContent = '通常どおり受付・ご案内を続けてください。';
  } else if (capStage === 'caution') {
    capStatusBadge.textContent = '【忠告】残り5組以下';
    stageIconWrap.innerHTML = ICONS.caution;
    stageHeading.textContent = '【忠告】定員に近づいています';
    actionBox.className = 'action-box stage-caution';
    actionIconWrap.innerHTML = `<span style="color:var(--caution-ink);display:flex;">${ICONS.caution}</span>`;
    actionText.textContent =
      '整理券・案内声かけを強化してください／OP・認定証担当（Dさん）へ残数を共有してください';
  } else {
    capStatusBadge.textContent =
      activeData.groups > SESSION_CAPACITY ? '【警告】定員超過' : '【警告】定員到達';
    stageIconWrap.innerHTML = ICONS.danger;
    stageHeading.textContent =
      activeData.groups > SESSION_CAPACITY
        ? '【警告】定員を超過しました'
        : '【警告】定員に達しました';
    actionBox.className = 'action-box stage-danger';
    actionIconWrap.innerHTML = `<span style="color:var(--danger-ink);display:flex;">${ICONS.danger}</span>`;
    actionText.textContent =
      '新規受付を停止し、キャンセル待ち案内へ切り替えてください／PMへ報告してください';
  }

  byId('capCurrentRatio').textContent = `${activeData.groups} / ${SESSION_CAPACITY} 組`;
  byId('capRemainingBig').textContent =
    capRemaining >= 0 ? `残り ${capRemaining}組` : `定員超過 +${Math.abs(capRemaining)}組`;
  byId('capHeadcount').textContent =
    `子ども ${activeData.children}名 / 保護者 ${activeData.adults}名（計 ${activeData.children + activeData.adults}名）`;

  byId('capPercentText').textContent =
    `${Math.round((activeData.groups / SESSION_CAPACITY) * 100)}%（定員${SESSION_CAPACITY}組）`;
  const capFill = byId('capGaugeFill');
  capFill.className = `gauge-fill stage-${capStage}`;
  capFill.style.width = `${capPct}%`;
  byId('capProgressBar').setAttribute('aria-valuenow', String(activeData.groups));

  byId('miniSessionsGrid').innerHTML = SESSIONS.map((s) => {
    const d = perSession[s.id];
    const st = getCapacityStage(d.groups);
    const pct = Math.min(100, (d.groups / SESSION_CAPACITY) * 100);
    const barColor =
      st === 'danger'
        ? 'var(--danger-bar)'
        : st === 'caution'
        ? 'var(--caution-bar)'
        : 'var(--ok-bar)';
    const rem = SESSION_CAPACITY - d.groups;
    const remStr = rem >= 0 ? `残${rem}` : `超+${Math.abs(rem)}`;
    return `
      <div class="mini-session-item">
        <div class="mini-session-head">
          <span>${s.short}</span>
          <span class="num">${d.groups}/${SESSION_CAPACITY}（${remStr}）</span>
        </div>
        <div class="mini-bar-track">
          <div class="mini-bar-fill" style="width:${pct}%;background:${barColor};"></div>
        </div>
      </div>
    `;
  }).join('');

  // 5. Render Group 3A: Paid OP
  const activeOpTotal = activeData.opYes + activeData.opNo;
  const allOpTotal = total.opYes + total.opNo;
  const activeOpRate = activeOpTotal > 0 ? (activeData.opYes / activeOpTotal) * 100 : 0;
  const allOpRate = allOpTotal > 0 ? (total.opYes / allOpTotal) * 100 : 0;

  byId('opAllCount').textContent = `${total.opYes}組`;
  byId('opSessionCount').textContent = `選択公演: ${activeData.opYes}組`;
  byId('opAllSales').textContent = formatYen(total.opYes * OP_UNIT_PRICE);
  byId('opSessionSales').textContent = `選択公演: ${formatYen(activeData.opYes * OP_UNIT_PRICE)}`;
  byId('opAllRate').textContent = `${allOpRate.toFixed(1)}%`;
  byId('opSessionRate').textContent = `選択公演: ${activeOpRate.toFixed(1)}%`;

  const opCapBadge = byId('opCapBadge');
  if (total.opYes >= OP_GOAL_GROUPS) {
    opCapBadge.className = 'status-badge is-danger num';
    opCapBadge.textContent = `目標100組 到達（${total.opYes}組）`;
  } else if (total.opYes >= 80) {
    opCapBadge.className = 'status-badge is-caution num';
    opCapBadge.textContent = `上限100組まで 残${OP_GOAL_GROUPS - total.opYes}組`;
  } else {
    opCapBadge.className = 'status-badge is-ok num';
    opCapBadge.textContent = `目標上限 100組（残${OP_GOAL_GROUPS - total.opYes}組）`;
  }

  const opGoalPct = Math.min(100, (total.opYes / OP_GOAL_GROUPS) * 100);
  byId('opGoalLabel').textContent =
    `${total.opYes} / ${OP_GOAL_GROUPS}組（${Math.round((total.opYes / OP_GOAL_GROUPS) * 100)}%）`;
  byId('opGoalFill').style.width = `${opGoalPct}%`;

  const opYesRatioW = allOpTotal > 0 ? (total.opYes / allOpTotal) * 100 : 0;
  const opNoRatioW = allOpTotal > 0 ? (total.opNo / allOpTotal) * 100 : 0;
  byId('opRatioLabel').textContent =
    `あり ${total.opYes}件（${opYesRatioW.toFixed(0)}%） ／ なし ${total.opNo}件（${opNoRatioW.toFixed(0)}%）`;
  byId('opRatioYes').style.width = `${opYesRatioW}%`;
  byId('opRatioNo').style.width = `${opNoRatioW}%`;

  // 6. Render Group 3B: Tenant Coupons
  const activeTenantTotal = activeData.tenantFood + activeData.tenantRetail;
  const allTenantTotal = total.tenantFood + total.tenantRetail;
  const tenantRem = TENANT_CAP - allTenantTotal;
  const tenantStage = getTenantStage(allTenantTotal);

  byId('tenantAlertStrip').className = `inline-alert stage-${tenantStage}`;
  const tenantAlertLabel = byId('tenantAlertLabel');
  if (tenantStage === 'ok') {
    tenantAlertLabel.innerHTML = `${ICONS.check}<span>通常回収中（先着200名枠）</span>`;
  } else if (tenantStage === 'caution') {
    tenantAlertLabel.innerHTML = `${ICONS.caution}<span>【忠告】先着枠が残り30名以下です</span>`;
  } else {
    tenantAlertLabel.innerHTML = `${ICONS.danger}<span>【警告】先着200名に到達しました</span>`;
  }

  byId('tenantRemainingText').textContent =
    tenantRem >= 0
      ? `残り ${tenantRem}名 / ${TENANT_CAP}名`
      : `超過 +${Math.abs(tenantRem)}名 / ${TENANT_CAP}名`;
  byId('tenantProgressLabel').textContent =
    `${allTenantTotal} / ${TENANT_CAP}名（選択公演: ${activeTenantTotal}名）`;

  const tenantFill = byId('tenantGaugeFill');
  tenantFill.className = `gauge-fill stage-${tenantStage}`;
  tenantFill.style.width = `${Math.min(100, (allTenantTotal / TENANT_CAP) * 100)}%`;

  const activeRev =
    activeData.tenantFood * TENANT_FOOD_MIN + activeData.tenantRetail * TENANT_RETAIL_MIN;
  const allRev = total.tenantFood * TENANT_FOOD_MIN + total.tenantRetail * TENANT_RETAIL_MIN;
  byId('tenantRevTotal').textContent = formatYen(allRev);
  byId('tenantRevFormula').textContent =
    `飲食 ${total.tenantFood}名×¥500 ＋ 物販 ${total.tenantRetail}名×¥1,000（選択公演: ${formatYen(activeRev)}）`;

  const foodPct = allTenantTotal > 0 ? (total.tenantFood / allTenantTotal) * 100 : 0;
  const retailPct = allTenantTotal > 0 ? (total.tenantRetail / allTenantTotal) * 100 : 0;
  byId('tenantRatioLabel').textContent =
    `飲食 ${total.tenantFood}名（${foodPct.toFixed(0)}%） ／ 物販 ${total.tenantRetail}名（${retailPct.toFixed(0)}%）`;
  byId('tenantRatioFood').style.width = `${foodPct}%`;
  byId('tenantRatioRetail').style.width = `${retailPct}%`;

  // Ensure Group 1 & Group 3 button disabled states respect lock toggles + counts
  renderLockStates();

  // 7. Render History List
  renderHistory();
}

function renderHistory(): void {
  const filtered = state.entries
    .filter((e) => {
      if (historyFilter.scope === 'active' && e.sessionId !== state.activeSessionId) return false;
      if (historyFilter.type === 'reception') return e.type === 'reception';
      if (historyFilter.type === 'op') return e.type === 'op_yes' || e.type === 'op_no';
      if (historyFilter.type === 'tenant')
        return e.type === 'tenant_food' || e.type === 'tenant_retail';
      return true;
    })
    .slice()
    .reverse();

  byId('historyCountLabel').textContent = String(filtered.length);
  const listEl = byId('historyList');

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-title">該当する入力履歴はまだありません</div>
        <div class="empty-state-sub">上のパネルから受付・有料OP・テナント半券を記録するとここに表示されます。</div>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((entry) => {
      const sShort = SESSION_MAP[entry.sessionId]?.short || '';
      const authorTag = entry.authorName
        ? `<span class="history-author">${escapeHtml(entry.authorName)}</span>`
        : '';
      return `
        <div class="history-row">
          <span class="history-time num">${formatTime(entry.timestamp)}</span>
          <div class="history-body">
            <span class="type-tag ${getEntryTypeClass(entry.type)}">${getEntryTypeLabel(entry.type)}</span>
            <span class="history-session">${escapeHtml(sShort)}</span>
            <span class="history-detail num">${escapeHtml(getEntryDetailText(entry))}</span>
            ${authorTag}
          </div>
          <button type="button" class="btn-row-del" data-delete-id="${escapeHtml(entry.id)}" aria-label="この履歴を削除">
            ${ICONS.trash}
            <span>削除</span>
          </button>
        </div>
      `;
    })
    .join('');
}

// ============================================================
// Event Wiring & Bootstrap
// ============================================================
function init(): void {
  // Session Tabs
  byId('sessionTabs').addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-session-id]');
    if (!btn) return;
    const id = btn.getAttribute('data-session-id');
    if (isSessionId(id) && state.activeSessionId !== id) {
      state.activeSessionId = id;
      localState.activeSessionId = id;
      saveLocalState();
      render();
      showToast(`「${SESSION_MAP[id].full}」に切り替えました`, 'ok');
    }
  });

  // Star-Motif Lock Toggles (Group 1 & Group 3)
  byId('btnLockGroup1').addEventListener('click', () => toggleGroupLock('group1'));
  byId('btnLockGroup3').addEventListener('click', () => toggleGroupLock('group3'));

  // Group 1 Steppers
  document.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (locks.group1Locked) return;
      const field = btn.getAttribute('data-step') as 'groups' | 'children' | 'adults';
      const delta = Number(btn.getAttribute('data-delta'));
      const minVal = field === 'groups' ? 1 : 0;
      const maxVal = field === 'groups' ? 50 : 99;
      formInput[field] = Math.min(maxVal, Math.max(minVal, formInput[field] + delta));
      renderForm();
    });
  });

  // Register Reception
  byId('btnRegisterReception').addEventListener('click', registerReception);

  // Unit Cost Editing & Reset (debounced/blur sync to prevent keystroke writes)
  const unitCostInput = byId<HTMLInputElement>('unitCostInput');
  unitCostInput.addEventListener('input', () => {
    if (locks.group1Locked) return;
    const val = Number(unitCostInput.value);
    if (Number.isFinite(val) && val >= 0) {
      const clamped = Math.min(100000, Math.round(val));
      state.unitCost = clamped;
      if (!isCloudSynced()) {
        localState.unitCost = clamped;
        saveLocalState();
      } else {
        scheduleUnitCostSync(clamped);
      }
      render();
    }
  });
  unitCostInput.addEventListener('blur', () => {
    if (locks.group1Locked) return;
    if (unitCostInput.value === '' || Number(unitCostInput.value) < 0) {
      state.unitCost = DEFAULT_UNIT_COST;
      unitCostInput.value = String(DEFAULT_UNIT_COST);
    }
    if (!isCloudSynced()) {
      localState.unitCost = state.unitCost;
      saveLocalState();
    } else {
      if (unitCostDebounceTimer !== null) {
        window.clearTimeout(unitCostDebounceTimer);
        unitCostDebounceTimer = null;
      }
      void syncUnitCostToCloud(state.unitCost);
    }
    render();
  });
  byId('btnResetUnitCost').addEventListener('click', () => {
    if (locks.group1Locked) return;
    state.unitCost = DEFAULT_UNIT_COST;
    unitCostInput.value = String(DEFAULT_UNIT_COST);
    if (!isCloudSynced()) {
      localState.unitCost = DEFAULT_UNIT_COST;
      saveLocalState();
    } else {
      if (unitCostDebounceTimer !== null) {
        window.clearTimeout(unitCostDebounceTimer);
        unitCostDebounceTimer = null;
      }
      void syncUnitCostToCloud(DEFAULT_UNIT_COST);
    }
    render();
    showToast('材料費単価を初期値（1,333円）に戻しました', 'ok');
  });

  // Group 3A: Paid OP
  byId('btnOpYes').addEventListener('click', () => recordOp(true));
  byId('btnOpNo').addEventListener('click', () => recordOp(false));
  byId('btnOpYesMinus').addEventListener('click', () => {
    removeLatestOfTypeInActiveSession('op_yes', '有料OP あり');
  });
  byId('btnOpNoMinus').addEventListener('click', () => {
    removeLatestOfTypeInActiveSession('op_no', '有料OP なし');
  });

  // Group 3B: Tenant Coupons
  byId('btnTenantFood').addEventListener('click', () => recordTenant('tenant_food'));
  byId('btnTenantRetail').addEventListener('click', () => recordTenant('tenant_retail'));
  byId('btnTenantFoodMinus').addEventListener('click', () => {
    removeLatestOfTypeInActiveSession('tenant_food', 'テナント飲食');
  });
  byId('btnTenantRetailMinus').addEventListener('click', () => {
    removeLatestOfTypeInActiveSession('tenant_retail', 'テナント物販');
  });

  // Header Utility Buttons
  byId('btnUndo').addEventListener('click', undoLastEntry);
  byId('btnResetSession').addEventListener('click', resetActiveSession);
  byId('btnExportCsv').addEventListener('click', exportCsv);
  byId('btnExportReportPdf').addEventListener('click', () => {
    try {
      const syncModeLabel =
        isCloudSynced() && roomMeta
          ? `複数端末リアルタイム同期中（ルームID: ${roomMeta.id}）`
          : 'ローカル保存モード（端末単体）';
      downloadVerificationReportPdf({
        syncModeLabel,
        totalEntries: state.entries.length,
        unitCost: state.unitCost,
      });
      showToast('検証結果報告PDFをダウンロードしました', 'ok');
    } catch (error) {
      console.error('PDF export failed:', error);
      showToast('PDFの作成に失敗しました。もう一度お試しください', 'danger');
    }
  });
  byId('btnOpenManualModal').addEventListener('click', openManualModal);
  byId('btnCloseManualModal').addEventListener('click', closeManualModal);
  byId('manualModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeManualModal();
  });
  byId('btnDownloadManualPdf').addEventListener('click', () => {
    try {
      downloadStaffManualPdf();
      showToast('スタッフ操作マニュアルPDFをダウンロードしました', 'ok');
    } catch (error) {
      console.error('Manual PDF export failed:', error);
      showToast('マニュアルPDFの作成に失敗しました', 'danger');
    }
  });
  byId('btnOpenSubmissionModal').addEventListener('click', openSubmissionModal);
  byId('btnCloseSubmissionModal').addEventListener('click', closeSubmissionModal);
  byId('submissionModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeSubmissionModal();
  });
  byId('btnDownloadSubmissionJa').addEventListener('click', () => {
    const urls = getValidatedSubmissionUrls();
    if (!urls) return;
    try {
      downloadSubmissionPdfJa(urls);
      showToast('提出用ドキュメントPDF（日本語版）をダウンロードしました', 'ok');
    } catch (error) {
      console.error('Submission JA PDF export failed:', error);
      showToast('日本語版PDFの作成に失敗しました', 'danger');
    }
  });
  byId('btnDownloadSubmissionEn').addEventListener('click', () => {
    const urls = getValidatedSubmissionUrls();
    if (!urls) return;
    try {
      downloadSubmissionPdfEn(urls);
      showToast('提出用ドキュメントPDF（英語版）をダウンロードしました', 'ok');
    } catch (error) {
      console.error('Submission EN PDF export failed:', error);
      showToast('英語版PDFの作成に失敗しました', 'danger');
    }
  });

  // Multi-Device Sync Controls
  byId('btnGoogleSignIn').addEventListener('click', () => void handleGoogleSignIn());
  byId('btnOpenInviteModal').addEventListener('click', openInviteModal);
  byId('btnOpenJoinModal').addEventListener('click', openJoinModal);
  byId('btnImportLocal').addEventListener('click', () => void importLocalEntriesToCloud());
  byId('btnSignOut').addEventListener('click', () => void handleSignOut());

  // Invite Modal Actions
  byId('btnCopyRoomId').addEventListener('click', () => {
    if (roomMeta) void copyText(roomMeta.id, 'ルームID');
  });
  byId('btnCopyJoinCode').addEventListener('click', () => {
    if (roomMeta) void copyText(roomMeta.joinCode, '参加コード');
  });
  byId('btnCopyInviteAll').addEventListener('click', () => {
    if (!roomMeta) return;
    const text = `【HIROBA Ops. 複数端末同期 招待】\nルームID: ${roomMeta.id}\n参加コード: ${roomMeta.joinCode}`;
    void copyText(text, '招待情報');
  });
  byId('btnCloseInviteModal').addEventListener('click', closeInviteModal);
  byId('inviteModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeInviteModal();
  });

  // Join Modal Actions
  byId('btnJoinCancel').addEventListener('click', closeJoinModal);
  byId('joinForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const idVal = byId<HTMLInputElement>('joinRoomIdInput').value;
    const codeVal = byId<HTMLInputElement>('joinCodeInput').value;
    void joinRoomByCredentials(idVal, codeVal);
  });
  byId('btnCreateNewRoom').addEventListener('click', () => {
    if (!currentUser) return;
    const user = currentUser;
    closeJoinModal();
    openConfirmModal({
      title: '新しい現場ルームを作成',
      message:
        '現在のルームから離れ、新しいリアルタイム同期ルーム（データ0件）を作成します。よろしいですか？',
      confirmLabel: '新規ルームを作成',
      tone: 'caution',
      onConfirm: () => {
        void createFreshRoomForUser(user)
          .then(() => showToast('新しい現場ルームを作成しました', 'ok'))
          .catch(() => showToast('新規ルームの作成に失敗しました', 'danger'));
      },
    });
  });
  byId('joinModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeJoinModal();
  });

  // History Filters & Per-Row Delete
  document.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const scope = btn.getAttribute('data-scope');
      if (scope === 'active' || scope === 'all') {
        historyFilter.scope = scope;
        document.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderHistory();
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-type');
      if (t === 'all' || t === 'reception' || t === 'op' || t === 'tenant') {
        historyFilter.type = t;
        document.querySelectorAll<HTMLButtonElement>('[data-type]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        renderHistory();
      }
    });
  });

  byId('historyList').addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-delete-id]');
    if (!btn) return;
    const id = btn.getAttribute('data-delete-id');
    if (id) deleteEntryById(id);
  });

  // Confirm Modal Controls
  byId('modalCancelBtn').addEventListener('click', closeConfirmModal);
  byId('modalConfirmBtn').addEventListener('click', () => {
    const fn = pendingModalConfirm;
    closeConfirmModal();
    if (typeof fn === 'function') fn();
  });
  byId('confirmModal').addEventListener('click', (ev) => {
    if (ev.target === ev.currentTarget) closeConfirmModal();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeConfirmModal();
      closeInviteModal();
      closeJoinModal();
      closeManualModal();
      closeSubmissionModal();
    }
  });

  // Firebase Auth State Gate (No Firestore reads before auth resolves)
  onAuthStateChanged(auth, (user) => {
    currentUser = user;
    if (user) {
      void connectUserToRoom(user);
    } else {
      detachCloudListeners();
      roomMeta = null;
      syncStatus = 'local';
      state = {
        activeSessionId: localState.activeSessionId,
        unitCost: localState.unitCost,
        entries: [...localState.entries],
      };
      render();
    }
  });

  // Initial local render
  render();
}

init();

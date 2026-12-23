/**
 * Thin fetch wrapper:
 *  - adds session JWT, terminal key, and an Idempotency-Key on every mutation
 *  - parses problem+json errors into ApiError
 *  - transparently handles manager step-up: on 403 APPROVAL_REQUIRED it asks the
 *    registered approval handler (PIN pad modal) for a token and retries the
 *    SAME request with the SAME idempotency key.
 */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public field?: string,
    public details?: Record<string, any>,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'gc.session';
const TERMINAL_KEY = 'gc.terminalKey';
const BUSINESS_KEY = 'gc.business';

/** Pages that are about one named salon (the /k/:slug kiosk) pin it here. */
let businessOverride: string | null = null;
export const setBusinessOverride = (slug: string | null) => {
  businessOverride = slug;
};

const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

/**
 * Platform admin "view salon (read-only)": lives in sessionStorage, so it stays
 * in the one browser tab it was opened in and never touches this device's own
 * salon session or terminal key.
 */
const VIEW_KEY = 'gc.view';
export interface ViewInfo {
  token: string | null;
  name: string;
  expiresAt: number;
}
export const viewMode = {
  get(): ViewInfo | null {
    return safe(() => JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null') as ViewInfo | null, null);
  },
  start(v: ViewInfo) {
    safe(() => sessionStorage.setItem(VIEW_KEY, JSON.stringify(v)), undefined);
  },
  end() {
    safe(() => sessionStorage.removeItem(VIEW_KEY), undefined);
  },
};

/**
 * /view#t=<token>&n=<salon name>&e=<expires ms> (opened by the platform admin page).
 * Runs before React starts, so the session loads straight from the view token.
 */
export function consumeViewLink() {
  if (window.location.pathname !== '/view') return;
  const h = new URLSearchParams(window.location.hash.slice(1));
  const token = h.get('t');
  if (token) viewMode.start({ token, name: h.get('n') ?? 'Salon', expiresAt: Number(h.get('e')) || Date.now() + 30 * 60_000 });
  window.history.replaceState(null, '', '/'); // drop the token from the address bar
}

export const store = {
  get token(): string | null {
    const v = viewMode.get();
    if (v) return v.token;
    return safe(() => localStorage.getItem(TOKEN_KEY), null);
  },
  set token(v: string | null) {
    const view = viewMode.get();
    if (view) {
      viewMode.start({ ...view, token: v }); // a dropped view token ends the view, never falls back
      return;
    }
    safe(() => (v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY)), undefined);
  },
  get terminalKey(): string | null {
    if (viewMode.get()) return null; // this device's pairing belongs to its own salon
    return safe(() => localStorage.getItem(TERMINAL_KEY), null) ?? import.meta.env.VITE_TERMINAL_KEY ?? null;
  },
  set terminalKey(v: string | null) {
    safe(() => (v ? localStorage.setItem(TERMINAL_KEY, v) : localStorage.removeItem(TERMINAL_KEY)), undefined);
  },
  /** Salon ID typed on this device (only needed when it has no terminal key). */
  get business(): string | null {
    return safe(() => localStorage.getItem(BUSINESS_KEY), null);
  },
  set business(v: string | null) {
    safe(() => (v ? localStorage.setItem(BUSINESS_KEY, v.trim().toLowerCase()) : localStorage.removeItem(BUSINESS_KEY)), undefined);
  },
};

/** RFC4122 v4 using getRandomValues — works on plain-HTTP LAN tablets where crypto.randomUUID is unavailable. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export interface ApprovalRequest {
  action: string;
  dual_control: boolean;
  message: string;
}
type ApprovalHandler = (req: ApprovalRequest) => Promise<string | null>;
let approvalHandler: ApprovalHandler | null = null;
export const setApprovalHandler = (h: ApprovalHandler | null) => {
  approvalHandler = h;
};

type AuthListener = (code: string) => void;
const authListeners = new Set<AuthListener>();
export const onAuthError = (fn: AuthListener) => {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
};

/** Lets the login screen say "this device's key was removed". */
const keyDroppedListeners = new Set<() => void>();
export const onTerminalKeyDropped = (fn: () => void) => {
  keyDroppedListeners.add(fn);
  return () => {
    keyDroppedListeners.delete(fn);
  };
};
function notifyKeyDropped() {
  keyDroppedListeners.forEach((l) => l());
}

export interface RequestOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  approvalToken?: string;
  signal?: AbortSignal;
  /** return the raw Response (downloads) */
  raw?: boolean;
}

function headers(opts: RequestOpts, key?: string): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) h['Content-Type'] = 'application/json';
  const t = store.token;
  if (t) h.Authorization = `Bearer ${t}`;
  const tk = store.terminalKey;
  if (tk) h['X-Terminal-Key'] = tk;
  // Only pages about one named salon (the /k/:slug kiosk) name it. Otherwise the
  // terminal key or the session already says which salon this is.
  if (businessOverride) h['X-Business'] = businessOverride;
  if (key) h['Idempotency-Key'] = key;
  if (opts.approvalToken) h['X-Approval-Token'] = opts.approvalToken;
  return h;
}

async function toError(res: Response): Promise<ApiError> {
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* not json */
  }
  return new ApiError(res.status, body?.code ?? `HTTP_${res.status}`, body?.message ?? res.statusText ?? 'Request failed', body?.field, body?.details);
}

export async function api<T = any>(path: string, opts: RequestOpts = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? 'POST' : 'GET');
  const key = method === 'GET' ? undefined : (opts.idempotencyKey ?? uuid());
  let approvalToken = opts.approvalToken;

  let droppedKey = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: headers({ ...opts, approvalToken }, key),
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') throw e;
      throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check the Wi-Fi connection.');
    }
    if (res.ok) {
      if (opts.raw) return res as unknown as T;
      return (res.status === 204 ? null : await res.json()) as T;
    }
    const err = await toError(res);
    // A saved terminal key the server no longer knows (deleted, disabled, or
    // mistyped when pairing) is useless and blocks everything — even owner
    // sign-in. Forget it and try once more without it.
    if (err.code === 'TERMINAL_INVALID' && store.terminalKey && !droppedKey) {
      store.terminalKey = null;
      droppedKey = true;
      notifyKeyDropped();
      attempt--;
      continue;
    }
    if (err.code === 'APPROVAL_REQUIRED' && approvalHandler) {
      const tok = await approvalHandler({ action: err.details?.action ?? 'large_amount', dual_control: !!err.details?.dual_control, message: err.message });
      if (!tok) throw new ApiError(403, 'APPROVAL_CANCELLED', 'Manager approval was cancelled');
      approvalToken = tok;
      continue; // retry same request, same idempotency key
    }
    // Only a signed-in session can be "ended". Without one (login screen) the
    // error just goes back to the caller — clearing state here would wipe the
    // login screen's own queries.
    if (res.status === 401 && store.token && ['SESSION_INVALID', 'UNAUTHENTICATED', 'TERMINAL_REQUIRED', 'TERMINAL_INVALID'].includes(err.code)) {
      authListeners.forEach((l) => l(err.code));
    }
    throw err;
  }
  throw new ApiError(403, 'APPROVAL_INVALID', 'Approval failed');
}

/** Authenticated file download (CSV/PDF) without putting the token in a URL. */
export async function download(path: string, fallbackName: string) {
  const res = await api<Response>(path, { raw: true });
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const name = /filename="?([^"]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Open a PDF in a new tab (statement). */
export async function openPdf(path: string) {
  const w = window.open('', '_blank');
  const res = await api<Response>(path, { raw: true });
  const url = URL.createObjectURL(await res.blob());
  if (w) w.location.href = url;
  else window.location.href = url;
}

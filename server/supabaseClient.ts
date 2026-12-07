import crypto from 'node:crypto';
import {createClient, type SupabaseClient} from '@supabase/supabase-js';
import type {SystemStatus} from '../src/types.ts';

export const SB_TABLES = {
  kelas: 'smf_kelas',
  mapel: 'smf_mapel',
  profiles: 'smf_profiles',
  siswa: 'smf_siswa',
  guru_mapel: 'smf_guru_mapel',
  nilai: 'smf_nilai',
  pengaturan: 'smf_pengaturan',
  wa_logs: 'smf_wa_logs',
} as const;

let cachedClient: SupabaseClient | null = null;
let cachedKeySignature = '';

export function inspectSupabaseKeyRole(
  rawKey: string
): 'service_role' | 'secret' | 'anon' | 'publishable' | 'unknown' {
  const key = rawKey.trim();
  if (!key) return 'unknown';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('sb_secret_')) return 'secret';

  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        role?: string;
      };
      if (payload.role === 'service_role') return 'service_role';
      if (payload.role === 'anon') return 'anon';
    } catch {
      // ignore malformed JWT payload
    }
  }
  return 'unknown';
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isLocalMode(): boolean {
  return !isSupabaseConfigured();
}

export function isLoginDisabled(): boolean {
  return process.env.DISABLE_LOGIN !== 'false';
}

export function getDefaultWahaFunctionName(): string {
  return process.env.SUPABASE_WAHA_FUNCTION?.trim() || 'waha';
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  const url = process.env.SUPABASE_URL!.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  const keyHash = crypto.createHash('sha256').update(key).digest('hex');
  const signature = `${url}|${keyHash}`;
  if (!cachedClient || cachedKeySignature !== signature) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedKeySignature = signature;
  }
  return cachedClient;
}

export async function checkSystemStatus(): Promise<SystemStatus> {
  const localMode = isLocalMode();
  const loginDisabled = isLoginDisabled();
  const wahaFn = getDefaultWahaFunctionName();

  if (localMode) {
    return {
      supabase_configured: false,
      schema_ready: true,
      has_admin: true,
      local_mode: true,
      login_disabled: loginDisabled,
      waha_function_name: wahaFn,
    };
  }

  const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const keyRole = inspectSupabaseKeyRole(rawKey);
  if (keyRole === 'anon' || keyRole === 'publishable') {
    return {
      supabase_configured: true,
      schema_ready: false,
      has_admin: false,
      local_mode: false,
      login_disabled: loginDisabled,
      waha_function_name: wahaFn,
      error_message:
        'SUPABASE_SERVICE_ROLE_KEY berisi kunci publik (anon / sb_publishable), sehingga terblokir oleh Row-Level Security (RLS). Ganti dengan kunci service_role atau sb_secret_... dari Supabase Settings → API.',
    };
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      supabase_configured: false,
      schema_ready: false,
      has_admin: false,
      local_mode: true,
      login_disabled: true,
      waha_function_name: wahaFn,
    };
  }

  try {
    const {error: settingsError} = await supabase
      .from(SB_TABLES.pengaturan)
      .select('id')
      .limit(1);

    if (settingsError) {
      return {
        supabase_configured: true,
        schema_ready: false,
        has_admin: false,
        local_mode: false,
        login_disabled: loginDisabled,
        waha_function_name: wahaFn,
        error_message: settingsError.message,
      };
    }

    const {count, error: adminError} = await supabase
      .from(SB_TABLES.profiles)
      .select('id', {count: 'exact', head: true})
      .eq('role', 'admin')
      .eq('aktif', true);

    if (adminError) {
      return {
        supabase_configured: true,
        schema_ready: false,
        has_admin: false,
        local_mode: false,
        login_disabled: loginDisabled,
        waha_function_name: wahaFn,
        error_message: adminError.message,
      };
    }

    return {
      supabase_configured: true,
      schema_ready: true,
      has_admin: (count ?? 0) > 0,
      local_mode: false,
      login_disabled: loginDisabled,
      waha_function_name: wahaFn,
    };
  } catch (err) {
    return {
      supabase_configured: true,
      schema_ready: false,
      has_admin: false,
      local_mode: false,
      login_disabled: loginDisabled,
      waha_function_name: wahaFn,
      error_message: err instanceof Error ? err.message : 'Gagal menghubungi Supabase',
    };
  }
}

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
  const signature = `${url}|${key.slice(0, 12)}`;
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

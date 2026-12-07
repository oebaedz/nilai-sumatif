import type {SupabaseClient} from '@supabase/supabase-js';

export interface WahaSendOptions {
  url?: string;
  image?: string;
  file?: {
    mimetype?: string;
    filename?: string;
    url?: string;
    data?: string;
  };
  filename?: string;
}

export function isWahaChatId(raw: string): boolean {
  const value = String(raw || '').trim();
  return (
    value.endsWith('@c.us') ||
    value.endsWith('@g.us') ||
    value.endsWith('@lid') ||
    value.endsWith('@newsletter')
  );
}

export function normalizeWaNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (isWahaChatId(trimmed)) {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export async function sendWahaViaSupabaseEdge(
  supabase: SupabaseClient | null,
  rawTarget: string,
  message: string,
  functionName: string,
  options?: WahaSendOptions
): Promise<{ok: boolean; error?: string; target?: string}> {
  const target = normalizeWaNumber(rawTarget);
  const hasMedia = Boolean(options?.url || options?.image || options?.file);
  if (!target || (!isWahaChatId(target) && target.length < 9)) {
    return {ok: false, error: 'Nomor WhatsApp / target WAHA tidak valid atau kosong.'};
  }
  if (!message && !hasMedia) {
    return {ok: false, error: 'Pesan atau media wajib diisi.'};
  }

  if (!supabase) {
    return {ok: false, error: 'Koneksi Supabase belum terkonfigurasi.'};
  }

  const slug = functionName.trim().replace(/^\/+|\/+$/g, '') || 'waha';

  try {
    const body: Record<string, unknown> = {
      target,
      ...(message ? {message} : {}),
      ...(options?.url ? {url: options.url} : {}),
      ...(options?.image ? {image: options.image} : {}),
      ...(options?.file ? {file: options.file} : {}),
      ...(options?.filename ? {filename: options.filename} : {}),
    };

    const {data, error} = await supabase.functions.invoke(slug, {body});

    if (error) {
      let detail = error.message;
      const ctx = (error as unknown as {context?: Response}).context;
      if (ctx && typeof ctx.json === 'function') {
        try {
          const parsed = (await ctx.json()) as {
            error?: string;
            httpStatus?: number;
            waha?: {message?: string; error?: string};
          };
          detail =
            parsed?.error ||
            parsed?.waha?.message ||
            parsed?.waha?.error ||
            (parsed?.httpStatus ? `WAHA HTTP ${parsed.httpStatus}` : detail);
        } catch {
          // ignore non-JSON context body
        }
      }
      return {
        ok: false,
        error: `Edge Function "${slug}" gagal: ${detail}`,
      };
    }

    const payload = data as
      | {
          success?: boolean;
          target?: string;
          httpStatus?: number;
          error?: string;
          waha?: {message?: string; error?: string};
        }
      | null
      | undefined;

    if (payload && payload.success === false) {
      const detail =
        payload.error ||
        payload.waha?.message ||
        payload.waha?.error ||
        (payload.httpStatus ? `WAHA HTTP ${payload.httpStatus}` : 'Gagal mengirim pesan');
      return {
        ok: false,
        error: `Edge Function "${slug}" gagal: ${detail}`,
      };
    }

    return {ok: true, target: payload?.target || target};
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Gagal memanggil Edge Function "${slug}"`,
    };
  }
}

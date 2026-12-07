import type {SupabaseClient} from '@supabase/supabase-js';

export function normalizeWaNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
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
  rawPhone: string,
  message: string,
  functionName: string
): Promise<{ok: boolean; error?: string; simulated?: boolean}> {
  const normalizedPhone = normalizeWaNumber(rawPhone);
  if (!normalizedPhone || normalizedPhone.length < 9) {
    return {ok: false, error: 'Nomor WhatsApp tidak valid atau kosong.'};
  }

  // Local mode simulation before Supabase production env is connected
  if (!supabase) {
    return {ok: true, simulated: true};
  }

  const slug = functionName.trim().replace(/^\/+|\/+$/g, '') || 'waha';
  const chatId = `${normalizedPhone}@c.us`;

  try {
    const {error} = await supabase.functions.invoke(slug, {
      body: {
        nomor: normalizedPhone,
        phone: normalizedPhone,
        chatId,
        pesan: message,
        text: message,
        message,
      },
    });

    if (error) {
      return {
        ok: false,
        error: `Edge Function "${slug}" gagal: ${error.message}`,
      };
    }

    return {ok: true};
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Gagal memanggil Edge Function "${slug}"`,
    };
  }
}

import { BackendService } from './backend.service';
import { SupabaseService } from './supabase.service';

/**
 * Roda ANTES do app aparecer (APP_INITIALIZER):
 *  - login anônimo no Supabase (o id do Supabase vira a "pessoa" do app)
 *  - carrega perfis e eventos do banco
 */
export function iniciarApp(supabase: SupabaseService, backend: BackendService) {
  return async () => {
    await supabase.iniciar();
    // perfis e eventos do banco (com limite, pra não travar a abertura)
    await Promise.race([backend.carregarContasEventos(), new Promise(r => setTimeout(r, 6000))]);

    // a "pessoa" do app = usuário do Supabase
    try {
      if (supabase.usuarioId) localStorage.setItem('cf-pessoa', supabase.usuarioId);
    } catch { }
  };
}

// This file can be replaced during build by using the `fileReplacements` array.
// `ng build` replaces `environment.ts` with `environment.prod.ts`.
// The list of file replacements can be found in `angular.json`.

export const environment = {
  production: false,

  /**
   * Supabase (banco + API + tempo real).
   * A URL e a chave PUBLICÁVEL podem ficar no app — quem protege os dados são as
   * regras do banco (RLS). NUNCA coloque aqui a chave secreta (service_role).
   */
  supabase: {
    url: 'https://zbtntmjlimmdqwrhdkvu.supabase.co',
    chavePublica: 'sb_publishable_oqA0-3XioZfBUfTRv1tPiQ_ruK3uMIT',
    /** Módulos que já usam o Supabase (o resto continua no backend simulado). */
    pedidos: true,
    contas: true,
    recados: true,  // recados (salves) e presentes do show
    palestra: true, // chat, enquetes e resposta rápida
    social: true,   // publicações e stories (imagens no Storage)
    fotos: true,    // fotos da galera (capa, stories da festa e telão)
    humor: true,    // reações, temas e sorteio de brindes
    participantes: true, // quem entrou no evento (restringir/excluir) + cadastro completo do artista   // contas de artista/parceiro + eventos
  },
};

/*
 * For easier debugging in development mode, you can import the following file
 * to ignore zone related error stack frames such as `zone.run`, `zoneDelegate.invokeTask`.
 *
 * This import should be commented out in production mode because it will have a negative impact
 * on performance if an error is thrown.
 */
// import 'zone.js/plugins/zone-error';  // Included with Angular CLI.

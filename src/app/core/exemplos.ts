/** Imagens de exemplo (ilustrações próprias em SVG + fotos de exemplo) pra publicar sem upload. */
export const IMAGENS_EXEMPLO: { url: string; nome: string }[] = [
  { url: 'assets/exemplos/chopp.svg', nome: 'Chopp' },
  { url: 'assets/exemplos/drink.svg', nome: 'Drink' },
  { url: 'assets/exemplos/porcao.svg', nome: 'Porção' },
  { url: 'assets/exemplos/palco.svg', nome: 'Palco' },
  { url: 'assets/exemplos/microfone.svg', nome: 'Microfone' },
  { url: 'assets/exemplos/risada.svg', nome: 'Humor' },
  { url: 'assets/example.jpg', nome: 'Show' },
  { url: 'assets/example2.jpg', nome: 'DJ' },
  { url: 'assets/example3.jpg', nome: 'Artista' },
  { url: 'assets/stories/01.jpg', nome: 'Galera' },
];

/** Redes sociais do perfil: rótulo, ícone (ionicons) e como montar o link. */
export const REDES: { id: 'instagram' | 'tiktok' | 'youtube' | 'spotify' | 'whatsapp' | 'site'; nome: string; icone: string; dica: string; link: (v: string) => string }[] = [
  { id: 'instagram', nome: 'Instagram', icone: 'logo-instagram', dica: 'usuario', link: v => v.startsWith('http') ? v : `https://instagram.com/${v.replace(/^@/, '')}` },
  { id: 'tiktok', nome: 'TikTok', icone: 'logo-tiktok', dica: 'usuario', link: v => v.startsWith('http') ? v : `https://tiktok.com/@${v.replace(/^@/, '')}` },
  { id: 'youtube', nome: 'YouTube', icone: 'logo-youtube', dica: 'link do canal', link: v => v },
  { id: 'spotify', nome: 'Spotify', icone: 'musical-notes', dica: 'link do artista', link: v => v },
  { id: 'whatsapp', nome: 'WhatsApp', icone: 'logo-whatsapp', dica: 'DDD + número', link: v => v.startsWith('http') ? v : `https://wa.me/${v.replace(/\D/g, '')}` },
  { id: 'site', nome: 'Site', icone: 'globe-outline', dica: 'https://…', link: v => v.startsWith('http') ? v : `https://${v}` },
];

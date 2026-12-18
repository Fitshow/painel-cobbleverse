import type { TextosAmigos } from '@/shared/api'

/**
 * Mensagem para os amigos: o título e o recado vêm do usuário; o meio (endereço, mapa, versão do
 * COBBLEVERSE e mods a mais) vem pronto do backend, montado com a pasta do servidor de agora.
 */
export function montarMensagem(textos: TextosAmigos, detalhes: string): string {
  const recado = textos.recado.trim()
  return recado ? `${textos.titulo}\n${detalhes}\n\n${recado}` : `${textos.titulo}\n${detalhes}`
}

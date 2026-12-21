# Territory AI

Aplicação web para desenhar uma área no mapa, gerar subdivisões numeradas e ajustar manualmente seus limites. Indicada para organizar territórios de congregações, bairros e regiões, com ruas e pontos de referência do OpenStreetMap como apoio visual.

## Funcionalidades

- Pesquisa de cidades e endereços com centralização do mapa.
- Navegação livre, zoom e desenho do polígono principal por cliques.
- Geração baseada na rede de ruas: identificação de áreas fechadas/quadras e agrupamento de quadras vizinhas dentro do contorno.
- Quantidade exata de territórios: cortes geométricos determinísticos somente quando há menos quadras identificadas que a quantidade solicitada, com aviso no mapa.
- Cores e numeração automática dos territórios.
- Seleção pela lista lateral, pelo polígono ou pelo número no mapa.
- Ajuste manual dos limites arrastando os pontos; clique nos sinais **+** entre os pontos para adicionar novos vértices e use **Concluir edição** para sair da seleção.
- Busca de ruas nomeadas e pontos de referência pela Overpass API, sem chave de API.
- Uma consulta ao servidor principal por geração sem cache; se falhar, uma tentativa no servidor alternativo autorizado (`overpass.private.coffee`). O último resultado bem-sucedido é reutilizado ao regenerar o mesmo polígono, sem novas consultas por território.
- Distribuição de ruas e pontos de referência por território, atualizada após a edição dos limites.
- Aviso quando não há ruas nomeadas e opção **Tentar novamente** em caso de falha na busca.
- Nomes de ruas no zoom 15 ou superior e pontos de referência no zoom 16 ou superior, com controles independentes de visibilidade.
- Exportação da área visível do mapa para PNG e PDF, incluindo os rótulos visíveis.

## Tecnologias

| Tecnologia | Uso |
| --- | --- |
| React 19 + TypeScript | Interface e tipagem |
| TanStack Start + TanStack Router | Estrutura da aplicação e rotas |
| Vite | Desenvolvimento e compilação |
| Tailwind CSS 4 + Lucide React | Estilos e ícones |
| Leaflet | Mapa, polígonos, marcadores e edição por arraste |
| Turf.js | Poligonização da rede viária, união de quadras, recortes e atribuição espacial |
| OpenStreetMap + Nominatim + Overpass | Mapa base, pesquisa e dados geográficos |
| html-to-image + jsPDF | Captura do mapa e arquivos exportados |
| Bun | Instalação de dependências e execução dos comandos |

## Como rodar localmente

### Pré-requisitos

- [Bun](https://bun.sh/) instalado e atualizado.
- Git para clonar o repositório.
- Navegador moderno e conexão à internet para mapa, pesquisa e dados do OpenStreetMap.

Clone este repositório usando a URL mostrada no botão **Code** do GitHub e abra a pasta clonada. Em seguida:

```bash
bun install --frozen-lockfile
bun run dev
```

Abra o endereço informado no terminal pelo servidor de desenvolvimento. No ambiente de preview do Lovable, a aplicação é servida na porta 8080; localmente, utilize a porta indicada no terminal.

O MVP atual não exige chave do Google Maps, configuração de banco de dados ou credenciais para Nominatim/Overpass. Os serviços externos precisam estar acessíveis pelo navegador.

### Comandos disponíveis

```bash
bun run dev        # Servidor de desenvolvimento
bun run build      # Compilação de produção
bun run build:dev  # Compilação em modo development
bun run preview    # Pré-visualização local da compilação
bun run lint       # Análise estática com ESLint
bun run test       # Testes da geração e edição (até dois workers)
bun run format     # Formatação com Prettier
```

## Como usar

1. Pesquise uma cidade ou endereço, ou navegue até a região desejada.
2. Clique em **Desenhar Território** e marque pelo menos três pontos no mapa.
3. Clique em **Concluir** para fechar a área principal.
4. Clique em **Gerar Territórios**, informe a quantidade e confirme em **Gerar**.
5. Aguarde a consulta de ruas e referências. Em caso de falha, use **Tentar novamente**; territórios anteriores não são apagados. Um aviso informa se foram necessários cortes para atingir a quantidade pedida.
6. Selecione, por exemplo, **Território 1** na lista. Clique em **+** para criar pontos adicionais, arraste os pontos para ajustar o trecho e clique em **Concluir edição** quando terminar.
7. Use **Ruas** e **Pontos de referência** para controlar os rótulos; aproxime o mapa para atingir os níveis de zoom necessários.
8. Enquadre o mapa e clique em **Exportar**, no canto inferior esquerdo, escolhendo **PNG** ou **PDF** para iniciar o download.

**Regenerar** cria novas subdivisões e substitui os ajustes manuais anteriores. **Limpar** remove a área e os territórios atuais.

## Estrutura principal

```text
src/
├── components/TerritoryMap.tsx  # Mapa, desenho, geração, edição e exportação
├── lib/
│   ├── overpass.ts             # Consulta de ruas e pontos de referência
│   ├── blockTerritories.ts     # Rede viária, agrupamento de quadras e novos pontos
│   ├── blockTerritories.test.ts # Testes das regras de geração e edição
│   └── assignToTerritory.ts    # Distribuição espacial por território
├── routes/
│   ├── __root.tsx             # Layout principal
│   └── index.tsx              # Entrada da aplicação e carregamento do mapa
├── router.tsx                 # Configuração do roteador
└── styles.css                 # Estilos globais e rótulos do mapa
```

## Limitações do MVP

- Os dados ficam na sessão da página: não há contas, salvamento permanente nem recuperação dos territórios após recarregar.
- O nome Territory AI não implica uso de um modelo de IA: a divisão usa algoritmos geográficos com Turf.js.
- As quadras são inferidas de áreas fechadas pela rede viária e pelo contorno desenhado, não de um cadastro oficial. Ruas sem nome também ajudam na geração; pontes, túneis e vias em outros níveis são desconsiderados como limites de quadras.
- A divisão não considera bairros oficiais, população ou quantidade de casas. Se não houver quadras suficientes, algumas áreas serão cortadas para atingir a quantidade escolhida. O contorno desenhado também pode cortar quadras na borda.
- Limites vizinhos não são sincronizados automaticamente durante o arraste; revise possíveis sobreposições, lacunas e pontos fora da área principal antes de exportar.
- Áreas muito complexas (mais de 3.000 segmentos de vias/contorno), redes incompletas ou polígonos com buracos podem exigir um contorno menor ou ajustado. O aplicativo avisa quando não consegue gerar áreas conectadas na quantidade exata; não remove partes silenciosamente. As cores são reutilizadas quando a paleta se esgota.
- A cobertura do OpenStreetMap varia por região. Os serviços públicos podem ficar indisponíveis ou limitar consultas; não devem ser tratados como ilimitados. Cada tentativa tem limite de 30 segundos; principal e alternativo juntos podem levar até um minuto. Se ambos falharem, o contorno e os territórios anteriores são mantidos para tentar novamente.
- O export captura o enquadramento atual, não toda a região fora da tela. Rótulos desligados ou ocultos pelo nível de zoom não aparecem no arquivo.
- Downloads e captura podem depender das permissões do navegador e do carregamento das imagens do mapa.

## Desenvolvimento e publicação

O código pode ser editado no Lovable ou em um ambiente local. A configuração de compilação está em `vite.config.ts`, usando `@lovable.dev/vite-tanstack-config` com destino padrão Cloudflare. Não adicione uma segunda instância dos plugins já incluídos nessa configuração.

Quando a sincronização Git estiver conectada no Lovable, os commits da branch sincronizada são enviados ao repositório. Confira a conexão em **Project settings → Git**. Salvar código no GitHub não publica automaticamente a aplicação.

Os dados do mapa são do [OpenStreetMap](https://www.openstreetmap.org/copyright); mantenha a atribuição ao usar ou compartilhar mapas exportados.

# Executor da Prospecção

## O que foi preparado

- `automacoes/prospeccao/runner.mjs`: executor sem dependências pesadas.
- `.github/workflows/prospeccao.yml`: verifica a agenda a cada 30 minutos.
- `functions/api/prospeccao-config.js`: salva a cadência escolhida no painel.
- O executor respeita 30 minutos, 2 horas ou 3 horas.
- Cada rodada registra fontes consultadas, fontes bloqueadas e resultados em `automation_runs`.
- Prospects entram como rascunho e nenhuma mensagem é enviada automaticamente.

## Segredos necessários no GitHub

Criar em `Settings > Secrets and variables > Actions`:

- `HAGAV_AUTOMATION_TOKEN`: mesmo valor do `AUTOMATION_TOKEN` configurado no Cloudflare Pages.
- `TAVILY_API_KEY`: chave do provedor de pesquisa pública.

Sem `TAVILY_API_KEY`, o executor roda, registra a rodada como parcial e informa que nenhuma fonte foi consultada.

## Como ativar

1. Criar os dois secrets no repositório GitHub.
2. Abrir `Actions > HAGAV - executor de prospeccao`.
3. Executar manualmente uma vez com `Ignorar a cadencia` marcado.
4. Conferir `Prospecção > Atividade`.
5. Conferir `Prospecção > Para aprovar`.
6. Depois, deixar o workflow agendado.

## Limites preservados

- O executor pesquisa somente resultados públicos.
- Não faz login em redes sociais.
- Não envia DM, WhatsApp ou mensagem de Instagram.
- E-mails continuam como rascunhos para aprovação.
- Bloqueios de rede e erros aparecem no resumo da rodada.

## O que ainda depende de serviço externo

- Criar a conta/chave do provedor de pesquisa.
- Ativar os secrets no GitHub.
- Liberar ou não os sites que a rede de pesquisa bloquear.
- Definir contas e provedor de e-mail para eventual envio aprovado.

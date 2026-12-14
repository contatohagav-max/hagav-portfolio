# Prospecção Meta — envio e respostas

## Estado desta etapa

Foi adicionada a base técnica para receber respostas oficiais da Meta e ligar o retorno ao prospect no painel.

### Implementado

- `functions/api/meta-webhook.js` recebe verificacao GET e eventos POST assinados da Meta.
- Respostas de WhatsApp e Instagram sao gravadas em `prospect_messages`.
- O prospect correspondente passa automaticamente para `Quer conversar`.
- Mensagens pendentes sao canceladas quando chega uma resposta.
- Descadastros por texto sao registrados em `outreach_suppression` quando possivel.
- Respostas duplicadas nao sao gravadas novamente pelo `provider_message_id`.
- Contatos desconhecidos recebidos pelo canal oficial entram como prospect para a equipe completar os dados.
- O painel permite registrar o opt-in de WhatsApp no JSON `sinais`, sem migration.
- Envio de WhatsApp fica bloqueado sem opt-in ou sem uma conversa recente iniciada pela pessoa.
- Fora da janela de atendimento, o envio exige o nome de um template aprovado configurado no Cloudflare.
- Os quatro indicadores do topo da Prospeccao ficaram mais compactos.

## Variaveis do Cloudflare

Configurar em Production como Secret, sem expor os valores:

- `META_APP_SECRET`
- `META_WEBHOOK_VERIFY_TOKEN`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_TEMPLATE_NAME`
- `WHATSAPP_TEMPLATE_LANGUAGE` (opcional; padrao `pt_BR`)
- `INSTAGRAM_ACCESS_TOKEN` (ou `META_INSTAGRAM_ACCESS_TOKEN`)
- `INSTAGRAM_BUSINESS_ACCOUNT_ID` (ou `META_INSTAGRAM_BUSINESS_ACCOUNT_ID`)
- `INSTAGRAM_API_VERSION` (opcional; padrao `v25.0`)
- `INSTAGRAM_GRAPH_HOST` (opcional; padrao `graph.instagram.com`)

Os nomes antigos `META_WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_CLOUD_API_TOKEN`, `META_WHATSAPP_PHONE_NUMBER_ID` e `META_WHATSAPP_TEMPLATE_NAME` continuam aceitos como fallback.

## Configuracao na Meta

Endpoints:

`https://hagav.com.br/api/meta-webhook`

Envio oficial do Instagram pelo painel:

`https://hagav.com.br/api/prospeccao-instagram`

Usar o mesmo valor de `META_WEBHOOK_VERIFY_TOKEN` na verificacao do webhook. No app da Meta, habilitar os eventos de mensagens do WhatsApp Business Account e do Instagram Messaging. O token usado pelo envio deve ter as permissoes e o numero comercial corretos.

## Regra de envio

- Dentro de 24 horas depois de uma mensagem recebida, o painel pode enviar texto livre.
- Fora dessa janela, o painel so envia template aprovado configurado no Cloudflare.
- Sem opt-in ou sem conversa iniciada pelo contato, o endpoint bloqueia o envio.
- Instagram permanece limitado ao envio permitido pela API oficial; o botao so habilita depois que a pessoa iniciou o chat e o webhook registrou o ID oficial. Descoberta de perfil publico nao autoriza DM fria.

## Ainda depende de configuracao externa

- Preencher os secrets Meta no Cloudflare.
- Configurar o callback e assinar os webhooks no painel da Meta.
- Criar/aprovar o template de WhatsApp e informar seu nome exato.
- Confirmar que o Instagram e o WhatsApp estao ligados aos ativos comerciais corretos.
- Fazer um teste real com um numero/conta que autorizou o contato.

Nenhum token ou segredo deve ser salvo no repositorio.

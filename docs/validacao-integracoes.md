# Verificação da Central de operações em 28/12/2026

O painel de integrações confundia falha de rede com ausência de serviços. Uma falha de uma consulta antiga também podia apagar a lista atual. O painel agora separa a espera, o resultado vazio e a falha recuperável. A nova tentativa consulta somente os serviços locais. Os atalhos de importação continuam disponíveis conforme o perfil.

## Reprodução local

Após instalar as dependências da raiz e de `totvs`, executar `npm run build`, `node --test tests/suite.test.ts` e `node tests/services-ui.mjs`. O teste usa dados de demonstração e intercepta a rota dos serviços locais antes de abrir a Central.

A compilação passou, assim como os sete testes da suíte principal. No teste de interface, a resposta HTTP 500 mostrou o alerta. O botão acionado por Enter recebeu uma lista vazia. Após duas atualizações, a falha atrasada da primeira consulta preservou o resultado mais recente.

## Tela e limites

No Chrome isolado com Playwright e movimento reduzido, o botão de nova tentativa ficou visível e acessível sem sobreposição nem rolagem horizontal do documento em 29 dimensões. São 17 tamanhos entre 320 × 568 e 3840 × 2160, incluindo tablet, notebook e paisagem, mais os dois lados dos limites de 370, 560, 760, 960, 1100 e 1210 px. Passaram também quatro verificações com texto raiz a 200% em larguras de 320, 390, 768 e 1280 px. As capturas sintéticas são geradas em `.cache/integracoes-390.png` e `.cache/integracoes-1440.png`.

A cobertura usa o perfil de demonstração. Dispositivos físicos, zoom real, outros navegadores, perfis de produção e conexões com serviços reais ficam pendentes.

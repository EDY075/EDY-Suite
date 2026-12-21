# Aparência da EDY Suite

Na barra superior, use a paleta **Alternar tema** e selecione uma das três amostras. O nome, o exemplo de cores e a marca de seleção identificam a escolha atual. A preferência acompanha as telas e as abas abertas na mesma origem do navegador. A troca de tema preserva o formulário ou o percurso atual.

| Tema    | Superfícies                   | Destaque | Texto no fundo | Texto secundário no painel | Texto na ação principal |
| ------- | ----------------------------- | -------- | -------------: | -------------------------: | ----------------------: |
| Grafite | Escuras, em cinza neutro      | Coral    |         15,0∶1 |                      7,8∶1 |                   8,3∶1 |
| Névoa   | Claras, em cinza fosco        | Vinho    |         11,1∶1 |                      7,3∶1 |                   8,7∶1 |
| Ardósia | Intermediárias, em cinza frio | Amarelo  |         10,3∶1 |                      6,3∶1 |                  11,6∶1 |

Os valores são razões de contraste calculadas com as cores sólidas de [style.css](../src/style.css), arredondadas para uma casa decimal. O grafite é o padrão em uma instalação nova. A marca do cabeçalho acompanha o destaque do tema. Os títulos continuam em Manrope, e a leitura e os controles usam Inter.

## Teclado e navegação

- A lupa abre o assistente. O atalho **Ctrl K** continua funcionando fora de diálogos. Durante uma execução, o pequeno contador sobre a lupa informa quantas ações seguem em andamento.
- Na paleta, pressione **Enter** ou **Espaço** para abrir. Percorra as opções com **Tab**. A opção ativa expõe o estado pressionado para tecnologias assistivas.
- **Esc** fecha as opções e retorna o foco à paleta. Um clique fora ou a saída do foco também fecha o seletor.

## Persistência e teste

O [seletor](../src/theme.tsx) usa a chave `theme` do armazenamento local e o atributo `data-theme` na raiz do documento. Os identificadores são `grafite`, `nevoa` e `ardosia`. Instalações anteriores com `light` abrem em Névoa, e `dark` abre em Grafite. A próxima escolha registra o novo identificador.

Após o build, execute `npm run ui`. O [teste de interface](../tests/ui.mjs) cobre a lupa, a seleção dos três temas, o fechamento por teclado, a preferência após recarregar a página, o menu aberto nas configurações de tela e a troca enquanto a venda automática avança. As verificações automáticas de layout e acessibilidade são complementares ao uso com leitor de tela e dispositivos físicos.

# Triagem de Tickets (versão demo)

Ferramenta que automatiza a triagem diária de tickets de atendimento logístico: lê a planilha de tickets do dia, consulta o rastreio de cada remessa, classifica o que fazer com cada ticket e já entrega a resposta pronta.

> **Sobre esta versão:** criei a ferramenta original para o meu dia a dia de trabalho, como extensão de navegador. Esta é uma **versão demo para portfólio**: o rastreio é **simulado** e todos os dados, regras e frases são **fictícios**. Ela não se conecta a nenhum sistema real.

![Fila do dia](img/fila.png)

## O problema

Todo dia eu tratava de 80 a 100 tickets. Para cada um, precisava consultar o rastreio, entender onde o pacote parou, escolher a frase certa no guia de atendimento e montar a mensagem para a base responsável. Isso levava de 1h30 a 1h45 por dia.

## O que a ferramenta faz

- Lê a planilha de tickets (.xlsx) e filtra pelo atendente
- Consulta o rastreio de cada remessa, **uma por vez, no ritmo de uma pessoa** (pausa a cada 20 e nova tentativa automática nas que falharem)
- Classifica cada ticket por cor:
  - 🟩 **Só fechar**: já vem com a frase de resposta
  - 🟨 **Encaminhar**: a base precisa agir (agilizar, barrar, corrigir endereço)
  - ⬜ **Revisar**: situação que a ferramenta não reconhece
- Preenche sozinho os campos da frase (data, prazo, problema, base de origem e destino, saudação)
- Monta a **mensagem para o grupo das bases**, agrupada por tipo ou por base
- Devolve a **mesma planilha**, sem colunas novas, só com as linhas pintadas
- Aba **CEPs**: busca o CEP de cada pedido e encontra a região por um cadastro de faixas
- **Histórico** dos últimos 30 dias, tema claro/escuro e configurações de velocidade

**Resultado na versão original:** a triagem caiu de 1h30 para 20 a 25 minutos por dia (cerca de 75% menos tempo).

| Mensagem para a base | CEPs |
|---|---|
| ![Mensagem](img/mensagem.png) | ![CEPs](img/ceps.png) |

## Como rodar

**Online:** ative o GitHub Pages neste repositório (Settings → Pages → branch `main`, pasta `/root`) e abra o link.

**No computador:**
```bash
python -m http.server 8000
```
Depois abra `http://localhost:8000` e clique em **Usar planilha de exemplo** e em **Consultar rastreio**.

> Abrindo o `index.html` direto (sem servidor) também funciona, mas o botão de exemplo fica bloqueado pelo navegador. Nesse caso, carregue o arquivo `exemplo/planilha-exemplo.xlsx` pelo botão **Carregar planilha**.

## Como funciona por dentro

| Arquivo | O que faz |
|---|---|
| `index.html` / `painel.css` | Interface (abas, fila, detalhe, tema claro/escuro) |
| `painel.js` | Fluxo da fila: leitura da planilha, consultas com ritmo, filtros, histórico, Excel |
| `regras.js` | Regras de classificação e frases de resposta (fictícias nesta demo) |
| `api-simulada.js` | Gera eventos de rastreio fictícios (na versão original, consultava o sistema de rastreio) |
| `armazenamento.js` | Guarda configurações e histórico no `localStorage` |
| `lib/` | [SheetJS](https://sheetjs.com) e [ExcelJS](https://github.com/exceljs/exceljs), com as licenças |

Alguns cuidados do projeto:
- **Ritmo de pessoa:** uma consulta a cada 1,5 s, pausa a cada 20 remessas, para não sobrecarregar o sistema consultado.
- **Mesmo formato:** a planilha é reaberta com ExcelJS e só recebe cor de fundo, preservando abas, colunas e formatação originais.
- **Privacidade (LGPD):** nomes, telefones e CPFs são removidos antes de salvar no histórico, que apaga sozinho o que tiver mais de 30 dias.

## Tecnologias

JavaScript (sem framework) · HTML · CSS · SheetJS · ExcelJS · versão original como extensão de navegador (Manifest V3)

---

Desenvolvido por **Mikael Antônio** · [LinkedIn](https://www.linkedin.com/in/mikael-ant%C3%B4nio-a15b533b3/)

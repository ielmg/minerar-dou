# Leitor do DOU — MINERAR (Etapa 2)

Roda sozinho num servidor gratuito (GitHub Actions). Não grava nada no celular, iPad ou computador: baixa, lê, apaga.
Ordem das fontes (sem perguntar nada): 1) INLABS 2) Pesquisa da Imprensa Nacional (PDF) 3) Base de Dados (ZIP do mês) 4) PDF enviado manualmente.
Se nenhuma funcionar, registra "NÃO foi possível ler" e o motivo (aba/registro leituras_dou do app).
Horários: 07:05, 13:30, 18:30 e 22:00 (Brasília). Dia já lido por um não é lido de novo pelo outro.

## Configurar (uma vez)
1. Supabase → SQL Editor: rode `leitor.sql`.
2. GitHub: crie um repositório PÚBLICO (ex.: minerar-dou), envie estes arquivos (sem segredos!).
3. Repositório → Settings → Secrets and variables → Actions → New repository secret. Crie 4:
   - SUPABASE_URL = https://sevfixplqvojbiodbzwe.supabase.co
   - SUPABASE_SERVICE_KEY = chave "secret/service_role" do Supabase (Project Settings → API Keys). NUNCA colar no chat.
   - INLABS_EMAIL e INLABS_SENHA = seu login do INLABS (vale para você e para o Heitor).
4. Aba Actions → "Leitor do DOU" → Run workflow (teste). Veja o resultado no log e na tabela leituras_dou.

PDF manual: baixe o PDF no site da Imprensa Nacional e envie ao bucket `dou-manual` do Supabase (Storage) com o nome AAAA-MM-DD-DO1.pdf; o leitor usa e apaga.

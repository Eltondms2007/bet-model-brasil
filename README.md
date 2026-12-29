# PIXDEBET Family Demo

Projeto demonstrativo de interface para um catálogo de jogos, com contas de usuários, painel administrativo e fichas virtuais sem valor financeiro.

O projeto é destinado a demonstrações. Jogos, pagamentos, depósitos e saques reais estão desativados.

## Recursos

- Interface responsiva com catálogo, busca e banners
- Cadastro, login e perfil de usuário
- Painel administrativo para configurações e fichas demonstrativas
- API em Node.js com opção de armazenamento no Supabase

## Executar localmente

Requisitos: Node.js 20 ou superior.

```bash
git clone https://github.com/Eltondms2007/pixdebet-family-demo.git
cd pixdebet-family-demo
npm start
```

Acesse http://localhost:3001.

Sem configuração do Supabase, a API usa memória e os dados são perdidos ao reiniciar o servidor.

## Configuração do Supabase

1. Crie um projeto no Supabase e execute `supabase/schema.sql` no SQL Editor.
2. Copie `.env.example` para `.env`.
3. Preencha `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_SETUP_KEY` e `FAMILY_INVITE_CODE`. Para uso com CPF, configure também `CPF_HASH_SECRET` com um segredo exclusivo.
4. Inicie o servidor com `npm start`.

Mantenha as chaves no servidor. Nunca publique o arquivo `.env` ou a chave `service_role`. Em hospedagens como Render, configure os segredos nas variáveis de ambiente do serviço.

## Estrutura

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Interface do site |
| `assets/` | Imagens e recursos visuais |
| `api/server.mjs` | Servidor e rotas da API |
| `supabase/schema.sql` | Esquema do banco |
| `render.yaml` | Configuração para Render |
| `Dockerfile` | Imagem de contêiner |

## Autor

Elton Danrley · [LinkedIn](https://www.linkedin.com/in/elton-danrley-8165523b0/)

## Licença

O código está sob a licença [MIT](LICENSE). Imagens, marcas e logotipos de terceiros pertencem aos respectivos titulares e podem exigir autorização para redistribuição.

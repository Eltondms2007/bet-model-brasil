# Pixdebet — demonstração familiar

Versão demonstrativa com cadastro e login, fichas sem valor financeiro e painel de administração. Jogos, depósitos e saques permanecem desativados.

## Arquivos

- `index.html` e `assets/`: interface visual.
- `api/server.mjs`: API de contas, sessões e fichas demonstrativas.
- `supabase/schema.sql`: esquema do banco.
- `Dockerfile`: imagem pronta para Cloud Run.

## Antes de publicar

1. Crie um projeto no Supabase e execute `supabase/schema.sql` no SQL Editor.
2. Guarde a Project URL e a chave `service_role` para configurar como segredos no Cloud Run. Não coloque essa chave no código nem a envie por chat.
3. Defina também `ADMIN_SETUP_KEY` e `FAMILY_INVITE_CODE` como segredos longos e exclusivos.
4. Instale e autentique o Google Cloud CLI localmente. Não é necessário usar GitHub.
5. Ative o teste gratuito e a API Cloud Run no projeto `pixdebet-familia-demo`.
6. Publique da pasta do projeto com `gcloud run deploy pixdebet-familia --source . --project pixdebet-familia-demo --region us-central1 --allow-unauthenticated`.
7. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_SETUP_KEY` e `FAMILY_INVITE_CODE` no serviço antes de abrir o cadastro.

O servidor usa a variável `PORT` fornecida pelo Cloud Run. O serviço precisa dessas quatro variáveis para iniciar; sem o banco configurado, a API não fica disponível.

## Primeiro administrador

1. Cadastre sua própria conta no site.
2. Abra **Entrar / Cadastrar** → **Configurar primeira conta administradora**.
3. Informe seu usuário e a `ADMIN_SETUP_KEY` guardada no Cloud Run.
4. Entre novamente e use o painel para adicionar fichas demonstrativas às contas da família.

A chave de configuração só promove uma conta e deixa de funcionar depois que o primeiro administrador é criado.

## Endereço

O Cloud Run primeiro gera um endereço padrão do serviço. Depois da publicação, é possível solicitar um subdomínio `*.cloud.run`, como `pixdabet.cloud.run`, se o recurso estiver disponível e esse nome puder ser reservado. Esse endereço não é garantido antes da criação do serviço.

## Licença e imagens

O código está disponível sob a licença MIT. Imagens, marcas e logotipos de terceiros permanecem sujeitos aos direitos de seus respectivos titulares. Verifique as permissões de uso e redistribuição antes de reutilizá-los.

As configurações privadas devem ser fornecidas por variáveis de ambiente. Nunca publique o arquivo .env ou chaves de acesso.

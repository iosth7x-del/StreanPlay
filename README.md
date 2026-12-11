# StreamPlay — implantação pelo celular

## O que este projeto faz
- Hospeda a interface web do StreamPlay.
- Usa um backend restrito para consultar a API Xtream em `http://spacedns.online`, evitando que a consulta da API dependa do CORS do navegador.
- Não é um proxy aberto: o destino é fixo e só aceita `player_api.php` e `get.php`.

## Publicar pelo GitHub e Render (celular)
1. No GitHub, crie um repositório novo chamado `streamplay` (público ou privado).
2. Envie estes arquivos mantendo a estrutura:
   - `package.json`
   - `server.js`
   - `render.yaml`
   - pasta `public` com `index.html`
3. No Render, escolha **New +** → **Web Service**.
4. Conecte o repositório `streamplay`.
5. Confirme:
   - Build Command: `npm install`
   - Start Command: `npm start`
6. Crie o serviço e aguarde ficar **Live**.
7. Abra o endereço `https://...onrender.com` que o Render fornecer.

## Importante
- Este primeiro deploy é um protótipo para testar a autenticação e listagem. O provedor pode usar uma porta ou domínio diferente; o endereço fixo precisa ser confirmado com ele.
- A reprodução de vídeo é solicitada diretamente ao host do provedor. O backend de API não retransmite os vídeos. Compatibilidade varia conforme navegador/TV, codec e formato.
- Séries aparecem listadas, mas a reprodução de episódios ainda não está implementada nesta versão.
- O plano gratuito do Render pode entrar em suspensão após inatividade.
- Não publique usuário/senha IPTV em repositórios, prints ou mensagens. Não coloque credenciais no código.
- Se o provedor não autorizar o uso do serviço intermediário ou bloquear a conexão do servidor Render, será necessário pedir suporte ao provedor.

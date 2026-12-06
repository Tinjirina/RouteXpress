# RouteXpress

Plataforma de gestão logística (TCC). Node + Express + SQLite, front-end em HTML/CSS/JS puro.

## Rodar no seu computador
Requer Node 22.13 ou mais novo.

    npm install
    npm start        # abre em http://localhost:3000

As contas ficam em `data/routexpress.db`. Não publique nem envie essa pasta.

## Variáveis de ambiente
| Variável | Para quê |
|---|---|
| `NODE_ENV=production` | cookie seguro (HTTPS) e IP real atrás do proxy |
| `DATA_DIR` | pasta do banco; em hospedagem, o caminho do disco persistente |
| `PORT` | porta (a hospedagem define sozinha) |
| `DEMO_EMAIL` e `DEMO_SENHA` | cria uma conta de demonstração ao subir (útil em hospedagem gratuita, que apaga o banco) |

## Google Maps
Cole a chave em `public/maps.js` (`GOOGLE_MAPS_API_KEY`) e restrinja-a aos seus domínios no Google Cloud.

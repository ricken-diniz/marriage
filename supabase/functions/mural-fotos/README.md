# Mural de fotos

Configure um segredo aleatório para o acesso pelo QR code. Usuários com sessão Supabase válida também podem acessar sem esse segredo. A validação de sessão e do QR acontece dentro da função, portanto o deploy precisa desativar a verificação JWT automática do gateway.

```sh
supabase db push
MURAL_ACCESS_TOKEN="$(openssl rand -hex 32)"
supabase secrets set MURAL_ACCESS_TOKEN="$MURAL_ACCESS_TOKEN"
supabase functions deploy mural-fotos --no-verify-jwt
printf 'https://SEU-DOMINIO/mural#acesso=%s\n' "$MURAL_ACCESS_TOKEN"
```

Gere o QR code a partir da URL impressa pelo último comando e mantenha essa URL privada. O fragmento não é enviado ao servidor ao carregar a página; a aplicação o troca por uma autorização nas chamadas da Edge Function e remove o segredo da barra de endereço. Para revogar o QR, gere outro segredo e atualize `MURAL_ACCESS_TOKEN`.

O arquivo `vercel.json` encaminha `/mural` à SPA para que o React resolva a rota, inclusive em acesso direto ou atualização da página. Faça um novo deploy do frontend na Vercel para aplicar essa configuração.
# Hosting Parag Vadher's Portfolio on the Same EC2 Instance

This portfolio is **zero-build static HTML/CSS/JS** — it uses **zero extra Node.js RAM** on the `t3.micro` instance and is served straight by **Caddy** at **https://portfolio.parag.uk** alongside **Mate Duel** (**https://chess.parag.uk**).

## Why this fits cleanly
- The existing `mate-duel-deploy.timer` automatically pulls `origin/main` every 60 seconds, so updates inside `portfolio/` go live automatically without restarting Node.js or rebuilding `dist/`.
- Zero new processes, zero new dependencies, zero extra security group ports.

## 1. Add DNS Record in Cloudflare
Add a proxied DNS record pointing to the same EC2 instance as `chess.parag.uk`:
- **Type:** `CNAME`
- **Name:** `portfolio`
- **Target:** `chess.parag.uk`
- **Proxy status:** Proxied (orange cloud)

## 2. Update Caddy on the EC2 Instance
`auto-deploy.sh` does not reload Caddy automatically, so run this once on the instance:

```bash
sudo cp /opt/mate-duel/deploy/Caddyfile /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

> **Tip:** [deploy/Caddyfile](../deploy/Caddyfile) uses `http://` prefixes to match the existing `:80` origin setup (Cloudflare **Flexible** SSL). If your Cloudflare SSL/TLS mode is **Full** or **Full (strict)**, remove the `http://` prefixes so Caddy serves HTTPS on port 443.

## 3. Verify Both Sites
```bash
curl -I https://portfolio.parag.uk
curl -I https://chess.parag.uk/api/health
```

## Local Preview
From the repo root:
```bash
python3 -m http.server 8080 --directory portfolio
```
Then open `http://localhost:8080`.

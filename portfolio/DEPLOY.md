# Hosting Parag Vadher's Portfolio on the Same EC2 Instance

This portfolio is **zero-build static HTML/CSS/JS** served at **https://portfolio.parag.uk** on the same AWS EC2 instance (`34.227.48.39`, `i-0fabbed5d081363d0`) as **Mate Duel** (**https://chess.parag.uk**).

## How Zero-SSH Auto-Deploy Works
Your EC2 instance has no SSH key pair attached (only ports `80` and `443` open), and Caddy forwards all HTTP traffic on `:80` to `127.0.0.1:3001`.

`server/index.js` routes incoming requests by `Host` header:
- `portfolio.parag.uk` → serves static files from `portfolio/`
- `chess.parag.uk` (and any other host) → serves Mate Duel (`dist/` + Socket.io)

Any push to `main` touching `portfolio/` or `server/` is automatically pulled (and Node restarted when `server/` changes) by `mate-duel-deploy.timer` within ~60 seconds — **zero SSH and zero Caddy reload required**.

*(If you later enable SSH/SSM and want Caddy to serve `portfolio/` directly without passing through Node.js, [deploy/Caddyfile](../deploy/Caddyfile) is already configured for both domains.)*

## Cloudflare DNS Record
Add **either** record below in Cloudflare DNS (with **Proxy status: Proxied / orange cloud**):
- **Option A (Recommended):** `CNAME` · Name: `portfolio` · Target: `chess.parag.uk`
- **Option B (Direct IP):** `A` · Name: `portfolio` · IPv4 address: `34.227.48.39`

## Local Preview
From the repo root:
```bash
python3 -m http.server 8080 --directory portfolio
```
Then open `http://localhost:8080`.

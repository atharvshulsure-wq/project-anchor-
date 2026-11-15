# PROJECT ANCHOR 2.0 — Device-Level Enforcement Upgrade

A private, local-first, installable Progressive Web App (PWA) combining personal discipline tracking with a unified Android, Windows, and Network-level protection dashboard. Zero paid APIs, zero ads, zero social features.

## Project Structure

```text
project-anchor/
├── index.html          # Responsive UI + Central Protection Dashboard + 6 views
├── styles.css          # Minimal dark-theme UI & status pills
├── app.js              # Non-destructive v1->v2 migration, protection status engine, DoH probe, Strict Mode
├── manifest.json       # PWA manifest (standalone mode, icons, shortcuts)
├── sw.js               # Offline-first Service Worker (v2 cache)
├── vercel.json         # Free Vercel static hosting headers
├── icons/
│   ├── icon-192.png    # 192x192 PWA icon
│   └── icon-512.png    # 512x512 PWA icon
└── README.md           # Android, Windows, DNS setup, deployment, and limitations
```

## 1. Shared Network-Level DNS Filtering (Free Tier)

Recommended free providers (no subscription required):

| Provider | Android Private DNS Hostname | IPv4 (Windows / Router) | Filtering Categories |
| --- | --- | --- | --- |
| **AdGuard Family DNS** | `family.adguard-dns.com` | `94.140.14.15` / `94.140.15.16` | Adult domains, SafeSearch, Ads/Trackers, Phishing |
| **CleanBrowsing Adult** | `adult-filter-dns.cleanbrowsing.org` | `185.228.168.10` / `185.228.169.11` | Adult domains, Malicious/Phishing, Mixed-content proxies |
| **NextDNS Free Tier** | `<your-id>.dns.nextdns.io` | Profile-linked IP / DoH | Custom adult blocklists, SafeSearch, YouTube Restricted, Redirects |

### Home Wi-Fi Router Setup
1. Log in to your router admin page (typically `192.168.1.1` or `192.168.0.1`).
2. Under **WAN / DHCP / DNS Settings**, replace automatic ISP DNS with your chosen filtered IPv4/IPv6 DNS addresses.
3. Save and reboot the router so connected devices inherit filtered DNS.

### Verification Tests
- **In-App:** Open **Protection → Run Live DoH Reachability Probe**, then confirm device verification.
- **Windows Terminal:** Run `nslookup example.com` to verify the active DNS server matches your filtered DNS.
- **Limitations:** DNS filtering can be bypassed by VPNs, browsers with custom DoH enabled, or direct IP connections unless locked by OS/Admin controls.

## 2. Android Setup Instructions (No Root Required)

1. **Private DNS (Applies to both Wi-Fi & Mobile Data):**
   - Open **Settings → Network & internet → Private DNS**.
   - Select **Private DNS provider hostname** and enter `family.adguard-dns.com` (or `adult-filter-dns.cleanbrowsing.org`).
2. **Google Family Link Supervision:**
   - Have a trusted parent/adult supervise the device via **Google Family Link** to restrict Play Store app installs, block unapproved browsers, and prevent Private DNS tampering.
3. **Install PWA:** Open your deployed Vercel URL in Chrome → tap `⋮` → **Install app**.

## 3. Windows Setup Instructions

1. **Separate Standard-User Account:**
   - Keep one **Administrator** account managed by a trusted adult, and use a separate **Standard User** account for daily work so DNS, hosts, and browser policies cannot be changed impulsively.
2. **Microsoft Family Safety & Edge Filtering:**
   - Add your Windows account as a supervised member at `account.microsoft.com/family`.
   - Enable **Web & search filtering** and block unapproved browsers so Microsoft Edge enforces SafeSearch and adult filtering.
3. **Admin-Locked DNS:**
   - Sign in as Administrator → **Settings → Network & internet → Wi-Fi / Ethernet → DNS server assignment → Manual** → enter `94.140.14.15` and `94.140.15.16` (or CleanBrowsing).
4. **Install PWA:** Open your deployed Vercel URL in Edge or Chrome → click the **Install** icon in the address bar.

## 4. Free Vercel Deployment

1. Push the `project-anchor` folder to a private GitHub repository and import it on [Vercel](https://vercel.com) with Framework Preset **Other** (no build command, output directory `.`).
2. Or deploy via CLI:
   ```bash
   npm i -g vercel
   cd project-anchor
   vercel --prod
   ```

## 5. Remaining Limitations

- A browser-based PWA cannot read or modify Android or Windows system settings directly; device-level protection statuses rely on honest user/admin confirmation combined with live DoH reachability probes and 7-day verification staleness checks (`ACTIVE`, `INCOMPLETE`, `UNVERIFIED`, `DISABLED`).
- Clearing browser site data or uninstalling the PWA removes local browser state unless backed up via JSON export or optional Supabase sync.
- Personal reminder photographs remain strictly in local IndexedDB on each device and are never uploaded.

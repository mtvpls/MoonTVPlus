# SamTV Quark authentication — Alibaba Cloud FC 3.0
Scope: QR generation, QR confirmation, HTTPS token exchange/refresh, user validation only. Existing encrypted Cloudflare D1/Redis state remains authoritative. File listing and playback stay on the original route. No new device identity, permission bypass, HTTP fallback, or video relay. Use only a provider-permitted client/account; stop if the provider explicitly denies the client or device.

## FC console
1. Create a function in Hong Kong (or another supported region), built-in Node.js 20 runtime, handler `index.handler`, paste/upload `index.js` from this directory. No dependencies.
2. Select on-demand scaling (minimum 0), e.g. 256 MB RAM, timeout 20 seconds; confirm available quota and billing before creating. Enable public outbound access if needed. Avoid logging request bodies, headers or query strings.
3. Generate a 64-character hexadecimal secret privately: `openssl rand -hex 32`. Put it in FC environment variable `QUARK_AUTH_FC_SECRET`. Create HTTPS HTTP trigger, POST only, **Bearer authentication** enabled with that same secret as token. Do not select anonymous access. Copy the default https://...fcapp.run/ function URL.
4. Configure the existing Cloudflare Worker runtime secrets `QUARK_AUTH_FC_URL` (default function URL, HTTPS, root path) and `QUARK_AUTH_FC_SECRET` (same secret). Do NOT add these to tracked source, public environment variables or the deployment workflow's VARS (the existing workflow prints wrangler configuration). Keep secrets private. Deploy the SamTV branch after configuration.
5. Scan a new QR code normally using your own authorized account. If an explicit client/device/security denial remains, do not attempt to bypass it; use an approved client or provider support.

When both runtime variables are absent the old transport remains in use. A partial/invalid configuration fails closed for authentication; configured remote failures never fall back to Cloudflare or HTTP. To roll back, remove both runtime secrets and reauthorize normally if needed. FC does not persist credentials; it processes them in memory. HMAC authenticates the exact request and timestamp; gateway Bearer authentication blocks unauthorized requests before invocation. This is not a general-purpose proxy. The existing external token broker remains part of the original authorization protocol; its trust and provider approval must be assessed before use.

FC docs: https://www.alibabacloud.com/help/zh/functioncompute/request-handlers
Bearer: https://www.alibabacloud.com/help/zh/functioncompute/enable-bearer-authentication-for-an-http-trigger

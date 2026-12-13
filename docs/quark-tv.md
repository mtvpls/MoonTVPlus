# QuarkTV experimental personal-drive adapter

The adapter is off by default. It accepts only credentials legitimately issued to an independently authorized application/device; it does not bundle upstream application keys or impersonate another device. It is not a complete QR authorization implementation.

Configure these **server-side Cloudflare Worker secrets**, not GitHub source, public variables, or browser storage:

- QUARK_TV_ENABLED=true
- QUARK_TV_CLIENT_ID
- QUARK_TV_SIGN_KEY
- QUARK_TV_DEVICE_ID
- QUARK_TV_ACCESS_TOKEN

Do not enable until all credentials are available and the provider has authorized this client. Use Cloudflare runtime secrets, not the existing VARS workflow input, which writes values into the build configuration. Verify that the deployment retains runtime secrets. Expired access tokens currently require replacement through the authorized provider; no automatic refresh or QR flow is implemented. The upstream TV driver uses a plaintext HTTP token broker, which is intentionally not used here.

The owner-only status/test panel is in admin > personal library > netdisk settings. It only returns whether configuration is present, never the secret values. The existing /tv/private/quark UI uses the selected mode and supports read-only pagination. Video URLs are returned over HTTPS with no video proxy fallback. Actual playback must be tested on the TV. To revert, disable QUARK_TV_ENABLED. No migration or paid service is required.

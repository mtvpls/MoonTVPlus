import dns from 'dns';

export function isPrivateIP(ip: string): boolean {
  if (ip.includes(':')) {
    // Canonicalize dotted, expanded and hex IPv4-mapped IPv6 identically.
    let host: string;
    try {
      const literal = ip.replace(/^\[|\]$/g, '');
      host = new URL(`http://[${literal}]/`).hostname.slice(1, -1);
    } catch {
      return true;
    }
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (!mapped) {
      return (
        host === '::' ||
        host === '::1' ||
        /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host)
      );
    }
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    ip = [high >> 8, high & 255, low >> 8, low & 255].join('.');
  }

  const parts = ip.split('.').map(Number);
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
  )
    return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

export async function validateProxyUrlServerSide(
  urlStr: string
): Promise<boolean> {
  return (await resolveProxyAddress(urlStr)) !== null;
}

/** Return the same address that passed the proxy policy for use at connect time. */
export async function resolveProxyAddress(
  urlStr: string
): Promise<dns.LookupAddress | null> {
  try {
    const parsed = new URL(urlStr);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    const result = await dns.promises.lookup(hostname);
    if (!result?.address || isPrivateIP(result.address)) return null;
    return result;
  } catch {
    return null;
  }
}

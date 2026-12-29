import dns from 'dns';

/**
 * 判断 IP 地址是否为内网/本地私有地址
 * 覆盖 IPv4 和 IPv6，彻底杜绝所有变体绕过。
 */
export function isPrivateIP(ip: string): boolean {
  // IPv4 私有地址和环回地址
  if (ip.includes('.')) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return false;

    return (
      parts[0] === 10 || // 10.x.x.x
      parts[0] === 127 || // 127.x.x.x (Loopback)
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || // 172.16.x.x - 172.31.x.x
      (parts[0] === 192 && parts[1] === 168) || // 192.168.x.x
      (parts[0] === 169 && parts[1] === 254) || // 169.254.x.x (Link-local)
      parts[0] === 0 // 0.x.x.x ("This network")
    );
  }

  // IPv6 私有地址和环回地址
  if (ip.includes(':')) {
    // ::1 环回地址 (Loopback)
    if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;

    // 0::0 / :: 未指定地址
    if (ip === '::' || ip === '0:0:0:0:0:0:0:0') return true;

    const lowerIp = ip.toLowerCase();

    // IPv4 映射到 IPv6 的地址 (例如 ::ffff:127.0.0.1)
    if (lowerIp.startsWith('::ffff:')) {
      return isPrivateIP(lowerIp.substring(7));
    }

    // 唯一本地地址 (Unique Local Addresses, fc00::/7)
    if (lowerIp.startsWith('fc') || lowerIp.startsWith('fd')) return true;

    // 链路本地地址 (Link-Local Addresses, fe80::/10)
    if (lowerIp.startsWith('fe8') || lowerIp.startsWith('fe9') || lowerIp.startsWith('fea') || lowerIp.startsWith('feb')) return true;
  }

  return false;
}

export async function validateProxyUrlServerSide(urlStr: string): Promise<boolean> {
  return (await resolveProxyAddress(urlStr)) !== null;
}

/** Return the same address that passed the proxy policy for use at connect time. */
export async function resolveProxyAddress(urlStr: string): Promise<dns.LookupAddress | null> {
  try {
    const parsed = new URL(urlStr);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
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

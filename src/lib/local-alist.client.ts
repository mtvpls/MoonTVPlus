export async function resolveLocalAlistPlayback(
  lazyUrl: string
): Promise<{ url: string; mediaType: 'file'; refresh14m: false } | null> {
  if (typeof window === 'undefined') return null;

  if (!lazyUrl.startsWith('/api/openlist/play?')) return null;

  const params = new URL(lazyUrl, window.location.origin).searchParams;
  const folder = params.get('folder');
  const fileName = params.get('fileName');

  if (!folder || !fileName) return null;
  if (folder !== '/Quark' && !folder.startsWith('/Quark/')) return null;

  let settings: {
    Enabled: boolean;
    URL: string;
    Timeout: number;
  };

  const configController = new AbortController();
  const configTimer = setTimeout(() => configController.abort(), 3000);
  try {
    const response = await fetch('/api/openlist/local-config', {
      cache: 'no-store',
      signal: configController.signal,
    });

    if (!response.ok) return null;
    settings = await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(configTimer);
  }

  if (!settings.Enabled || !settings.URL) return null;

  if (!Number.isFinite(settings.Timeout) || settings.Timeout < 1000 || settings.Timeout > 10000) return null;
  const base = settings.URL.replace(/\/+$/, '');
  const path = `${folder.replace(/\/+$/, '')}/${fileName}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), settings.Timeout);

  try {
    const response = await fetch(`${base}/api/fs/get`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path,
        password: ''
      }),
      signal: controller.signal,
      credentials: 'omit'
    });

    if (!response.ok) return null;

    const result = await response.json();
    if (result.code !== 200 || !result.data) return null;

    const sign = result.data.sign;
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    const url = `${base}/d${encodedPath}${sign ? `?sign=${encodeURIComponent(sign)}` : ''}`;

    return {
      url,
      mediaType: 'file',
      refresh14m: false
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

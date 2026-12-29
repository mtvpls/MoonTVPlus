import type { LookupAddress } from 'dns';
import http from 'http';
import https from 'https';
import type { LookupFunction } from 'net';
import nodeFetch from 'node-fetch';
import { Readable } from 'stream';

// Keep the hostname for Host and TLS verification, but use only the checked
// address for the socket. An agent never serves another destination address.
export async function fetchResolvedMedia(
  url: string,
  address: LookupAddress,
  signal: AbortSignal,
  headers: Record<string, string>
): Promise<Response> {
  const parsed = new URL(url);
  const lookup: LookupFunction = (_, options, done) => {
    if (options.all) done(null, [address]);
    else done(null, address.address, address.family);
  };
  const Agent = parsed.protocol === 'https:' ? https.Agent : http.Agent;
  const upstream = await nodeFetch(parsed.href, {
    signal,
    headers,
    redirect: 'manual',
    agent: new Agent({ lookup, keepAlive: false }),
  });
  // Edge builds alias node-fetch to the platform's Web fetch implementation.
  if (upstream instanceof Response) return upstream;
  const resultHeaders = new Headers();
  upstream.headers.forEach((value, key) => resultHeaders.set(key, value));
  if (resultHeaders.has('content-encoding')) {
    resultHeaders.delete('content-encoding');
    resultHeaders.delete('content-length');
  }
  const empty = [204, 205, 304].includes(upstream.status);
  const body = upstream.body as Readable;
  if (empty) body?.destroy();
  const response = new Response(
    empty || !body
      ? null
      : (Readable.toWeb(body) as ReadableStream<Uint8Array>),
    { status: upstream.status, headers: resultHeaders }
  );
  Object.defineProperty(response, 'url', { value: parsed.href });
  return response;
}

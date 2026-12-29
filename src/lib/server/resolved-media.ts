import type { LookupAddress } from 'dns';
import http from 'http';
import https from 'https';
import type { LookupFunction } from 'net';
import { pipeline, Readable } from 'stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'zlib';

function contentDecoder(encoding: string) {
  switch (encoding) {
    case 'br':
      return createBrotliDecompress();
    case 'gzip':
    case 'x-gzip':
      return createGunzip();
    case 'deflate':
    case 'x-deflate':
      return createInflate();
    default:
      return null;
  }
}

function mediaResponse(message: http.IncomingMessage, url: string): Response {
  const status = message.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (Array.isArray(value))
      value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  // These describe the upstream connection, not the new response.
  for (const name of ['connection', 'keep-alive', 'transfer-encoding'])
    headers.delete(name);

  let body: Readable | null = message;
  if (status === 204 || status === 205 || status >= 300) {
    // The redirect loop needs only Location. Do not wait for a redirect or
    // error body that may never end.
    message.destroy();
    body = null;
  } else {
    const encoding = headers.get('content-encoding')?.trim().toLowerCase();
    if (encoding && encoding !== 'identity') {
      const decoder = contentDecoder(encoding);
      if (!decoder) {
        message.destroy();
        return new Response(null, { status: 502 });
      }
      // pipeline propagates a truncated HTTP response into the decoder and
      // destroys the HTTP stream when the downstream reader cancels.
      body = pipeline(message, decoder, () => undefined);
      headers.delete('content-encoding');
      headers.delete('content-length');
    }
  }

  const stream = body
    ? (Readable.toWeb(body, {
        strategy: { highWaterMark: 1 },
      }) as ReadableStream<Uint8Array>)
    : null;
  const response = new Response(stream, { status, headers });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

export async function fetchResolvedMedia(
  url: string,
  address: LookupAddress,
  signal: AbortSignal,
  headers: Record<string, string>
): Promise<Response> {
  if (
    process.env.CF_PAGES === '1' ||
    process.env.EDGEONE_PAGES === '1' ||
    process.env.BUILD_TARGET === 'cloudflare' ||
    process.env.BUILD_TARGET === 'edgeone'
  ) {
    return fetch(url, { signal, headers, redirect: 'manual' });
  }

  const parsed = new URL(url);
  // Preserve Host and TLS verification. Only connect to the checked address.
  const lookup: LookupFunction = (_, options, done) => {
    if (options.all) done(null, [address]);
    else done(null, address.address, address.family);
  };
  const transport = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    // One socket per hop. Readable.toWeb cancels the IncomingMessage itself.
    const request = transport.get(
      parsed,
      { signal, headers, lookup, agent: false },
      (message) => {
        try {
          resolve(mediaResponse(message, parsed.href));
        } catch (error) {
          message.destroy();
          reject(error);
        }
      }
    );
    request.once('error', reject);
  });
}

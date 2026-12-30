import type { LookupAddress } from 'dns';
import http from 'http';
import https from 'https';
import type { LookupFunction } from 'net';
import { PassThrough, pipeline, Readable } from 'stream';
import {
  createBrotliDecompress,
  createGunzip,
  createInflate,
  createInflateRaw,
} from 'zlib';

// Some servers label raw DEFLATE as HTTP deflate. Peek at both zlib
// header bytes, even when they arrive in separate packets.
function decodeDeflate(message: Readable): Readable {
  const output = new PassThrough();
  const fail = (error: Error) => output.destroy(error);
  const incomplete = () => fail(new Error('Incomplete deflate header'));
  const start = () => {
    const prefix: Buffer | null = message.read(2);
    if (!prefix) return;
    if (prefix.length < 2) {
      incomplete();
      return;
    }
    message.off('readable', start);
    message.off('error', fail);
    message.off('end', incomplete);
    message.unshift(prefix);
    const zlibWrapped =
      (prefix[0] & 15) === 8 &&
      prefix[0] >> 4 <= 7 &&
      prefix.readUInt16BE(0) % 31 === 0;
    const decoder = zlibWrapped ? createInflate() : createInflateRaw();
    pipeline(message, decoder, output, () => undefined);
  };
  // Cancellation must also close the socket before the header is available.
  output.once('close', () => message.destroy());
  message.once('error', fail);
  message.once('end', incomplete);
  message.on('readable', start);
  return output;
}

// Validate all layers before allocating any decompressors. Bound the number
// of simultaneous zlib contexts opened by one response.
const MAX_ENCODING_LAYERS = 5;
const decoders = new Map<string, (input: Readable) => Readable>([
  ['identity', (input) => input],
  ['br', (input) => pipeline(input, createBrotliDecompress(), () => undefined)],
  ['gzip', (input) => pipeline(input, createGunzip(), () => undefined)],
  ['deflate', decodeDeflate],
]);

function decodeContent(message: http.IncomingMessage, encoding: string) {
  const layers = encoding.split(',');
  if (layers.length > MAX_ENCODING_LAYERS) return null;
  const chain = [];
  for (const layer of layers.reverse()) {
    const name = layer.trim().replace(/^x-(gzip|deflate)$/, '$1');
    const decode = decoders.get(name);
    if (!decode) return null;
    chain.push(decode);
  }
  return chain.reduce<Readable>((input, decode) => decode(input), message);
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
      body = decodeContent(message, encoding);
      if (!body) {
        message.destroy();
        return new Response(null, { status: 502 });
      }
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

import { request } from 'node:http';
import { ReviewError } from './format.mjs';

// Match electron/shared-with-frontend/local-rest-api.model.ts. The script
// runs from source without the Electron build or a TypeScript loader.
export const restSettings = Object.freeze({
  host: '127.0.0.1',
  port: 3876,
  timeoutMs: 15000,
  maxBodyBytes: 1024 * 1024,
});
export const bodyLimit = restSettings.maxBodyBytes;

// Direct loopback HTTP. No proxy or redirect can receive the existing token.
export const localRest = (authorization, port = restSettings.port) => {
  const send = (method, noteId, body) =>
    new Promise((resolve, reject) => {
      const headers = { Authorization: authorization };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(body);
      }
      const req = request(
        {
          method,
          hostname: restSettings.host,
          port,
          path: `/notes/${encodeURIComponent(noteId)}`,
          headers,
          agent: false,
          signal: AbortSignal.timeout(restSettings.timeoutMs),
        },
        (response) => {
          const chunks = [];
          let bytes = 0;
          response.on('data', (chunk) => {
            bytes += chunk.length;
            if (bytes <= bodyLimit * 2) {
              chunks.push(chunk);
            } else {
              response.destroy();
              reject(new ReviewError('note_too_large'));
            }
          });
          response.on('error', () => reject(new ReviewError('rest_unavailable')));
          response.on('end', () => {
            let parsed;
            try {
              parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            } catch {
              // The HTTP status may still indicate that the request is uncertain.
            }
            resolve({ status: response.statusCode, body: parsed });
          });
        },
      );
      req.on('error', () => reject(new ReviewError('rest_unavailable')));
      req.end(body);
    });

  return {
    get: (noteId) => send('GET', noteId),
    patch: (noteId, body) => send('PATCH', noteId, body),
  };
};

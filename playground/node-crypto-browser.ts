import { pureSha256 } from '../src/hashes/sha256.js';
import { pureSha1 } from '../src/hashes/sha1.js';
import { pureRipemd160 } from '../src/hashes/ripemd160.js';
import { pureHmacSha256 } from '../src/hashes/hmac.js';

type Digest = Readonly<{
  update: (bytes: Uint8Array) => Digest;
  digest: () => Uint8Array;
}>;

/** Small buffered adapter for the exact Node API subset used by src/. */
function stream(hash: (bytes: Uint8Array) => Uint8Array): Digest {
  const chunks: Uint8Array[] = [];
  let finished = false;

  const assertOpen = (): void => {
    if (finished)
      throw new Error('Cannot update or digest after digest()');
  };

  const result: Digest = Object.freeze({
    update(bytes: Uint8Array): Digest {
      assertOpen();
      chunks.push(new Uint8Array(bytes));
      return result;
    },

    digest(): Uint8Array {
      assertOpen();
      finished = true;
      const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      let offset = 0;

      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }

      chunks.length = 0;
      return hash(bytes);
    }
  });

  return result;
}

export function createHash(algorithm: string): Digest {
  if (algorithm === 'sha1') return stream(pureSha1);
  if (algorithm === 'sha256')
    return stream(pureSha256);

  if (algorithm === 'ripemd160')
    return stream(pureRipemd160);

  throw new Error(`Unsupported hash algorithm: ${algorithm}`);
}

export function createHmac(algorithm: string, key: Uint8Array): Digest {
  if (algorithm !== 'sha256')
    throw new Error(`Unsupported HMAC algorithm: ${algorithm}`);

  const ownedKey = new Uint8Array(key);
  return stream(bytes => pureHmacSha256(ownedKey, bytes));
}

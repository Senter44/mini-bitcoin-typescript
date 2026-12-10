import { expect, it, vi } from 'vitest';
vi.mock('node:crypto', () => import('../playground/node-crypto-browser.js'));
import {
  sign,
  sha256,
  verify,
  G,
  blockHash,
  parseBlock,
  hexToBytes,
  parseTransaction,
  verifyInput,
} from '../src/index.js';
import { blocks, spends } from './fixtures.js';

it('runs RFC6979 through the pure browser adapter', () => {
  const hash = sha256(new TextEncoder().encode('Satoshi Nakamoto'));

  const expected = {
    r: 0x934b1ea10a4b3c1757e2b0c017d0b6143ce3c9a7e6a4a49860d7a6ab210ee3d8n,
    s: 0x2442ce9d2b916064108014783e923ec36b49743e2ffa1c4496f01a512aafd9e5n
  };

  expect(sign(hash, 1n)).toEqual(expected);
  expect(verify(expected, hash, G)).toBe(true);
});

it('hashes genesis and verifies every real spend with the pure adapter', () => {
  expect(blockHash(parseBlock(hexToBytes(blocks[0]!.rawHex)).header)).toBe(blocks[0]!.hash);

  for (const spend of spends) for (const input of spend.inputs) {
    expect(verifyInput(
      parseTransaction(hexToBytes(spend.rawHex)).tx,
      input.index,
      parseTransaction(hexToBytes(input.prevRawHex)).tx
    )).toEqual({
      ok: true
    });
  }
});

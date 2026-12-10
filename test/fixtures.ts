import { readFileSync } from 'node:fs';

type BlockFixture = {
  height: number; hash: string; merkleRoot: string; bits: number;
  nonce: number; txCount: number; txids: string[]; rawHex: string;
};
type SpendFixture = {
  txid: string; rawHex: string; inputs: {
    index: number; prevTxid: string; prevVout: number;
    prevScriptType: string; prevRawHex: string;
  }[];
};
export const blocks = (JSON.parse(readFileSync(
  new URL('./fixtures/blocks.json', import.meta.url), 'utf8',
)) as { blocks: BlockFixture[] }).blocks;
export const spends = (JSON.parse(readFileSync(
  new URL('./fixtures/spends.json', import.meta.url), 'utf8',
)) as { spends: SpendFixture[] }).spends;

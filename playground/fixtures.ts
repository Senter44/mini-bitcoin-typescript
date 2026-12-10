import blockData from '../test/fixtures/blocks.json';
import spendData from '../test/fixtures/spends.json';
import segwit from './data/segwit-picks.json';
import { hexToBytes, parseBlock } from '../src/index.js';

export const blocks = Object.freeze([...blockData.blocks, ...segwit.blocks].map(fixture => Object.freeze({
  ...fixture,
  block: parseBlock(hexToBytes(fixture.rawHex)) })));
const previous: Readonly<Record<string, string>> = segwit.prevTxs;
export const spends = Object.freeze([...spendData.spends, ...segwit.spends.map(spend => ({
  ...spend, inputs: spend.inputs.map(input => ({ ...input, prevRawHex: previous[input.prevTxid]! })),
}))]);

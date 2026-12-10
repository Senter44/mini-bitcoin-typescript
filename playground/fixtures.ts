import blockData from '../test/fixtures/blocks.json';
import spendData from '../test/fixtures/spends.json';
import { hexToBytes, parseBlock } from '../src/index.js';

export const blocks = Object.freeze(blockData.blocks.map(fixture => Object.freeze({ ...fixture,
  block: parseBlock(hexToBytes(fixture.rawHex)) })));
export const spends = Object.freeze(spendData.spends);

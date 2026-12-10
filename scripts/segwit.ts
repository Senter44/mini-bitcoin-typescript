import { readFileSync } from 'node:fs';
import {
  hexToBytes, parseTransaction, txid, wtxid, weight, vsize, verifyInput, verifySpend, serializeTransaction,
} from '../src/index.js';

type Pick = Readonly<{
  label: string; rawHex: string;
  inputs: readonly Readonly<{ index: number; prevTxid: string }>[];
}>;

export function loadSegwitSpends() {
  const data = JSON.parse(readFileSync(new URL('../../playground/data/segwit-picks.json',
    import.meta.url), 'utf8')) as { spends: Pick[]; prevTxs: Record<string, string> };
  return data.spends.map(spend => ({ ...spend,
    inputs: spend.inputs.map(input => ({ ...input, prevRawHex: data.prevTxs[input.prevTxid]! })),
  }));
}

export function showSegwit(): void {
  for (const spend of loadSegwitSpends()) {
    const tx = parseTransaction(hexToBytes(spend.rawHex)).tx;
    console.log(`\n== ${spend.label} ==`);
    console.log(`txid  ${txid(tx)}\nwtxid ${wtxid(tx)}`);
    console.log(`${serializeTransaction(tx).length} bytes / ${weight(tx)} WU / ${vsize(tx)} vB`);
    const index = tx.inputs.findIndex(input => input.witness.length > 0);
    const witness = tx.inputs[index]!.witness.map(item => item.slice());
    const signature = witness.find(item => item[0] === 0x30)!;
    signature[10] = signature[10]! ^ 1;
    const changed = { ...tx,
      inputs: tx.inputs.map((input, i) => i === index ? { ...input, witness } : input),
    };
    const prev = parseTransaction(hexToBytes(spend.inputs[index]!.prevRawHex)).tx;
    console.log(`Witness mutation: txid unchanged=${txid(tx) === txid(changed)}, ` +
      `wtxid changed=${wtxid(tx) !== wtxid(changed)}, input valid=${verifyInput(changed, index, prev).ok}`);
    for (const input of spend.inputs) {
      const previous = parseTransaction(hexToBytes(input.prevRawHex)).tx;
      const prevout = previous.outputs[tx.inputs[input.index]!.vout]!;
      const result = verifySpend(tx, input.index, { ...prevout, value: prevout.value + 1n });
      console.log(`Input ${input.index}, amount +1 sat: ${JSON.stringify(result)}`);
    }
  }
  console.log('BIP 143 signs the spent amount. Legacy signatures do not.');
  console.log('Witness bytes cost 1 WU; other bytes cost 4 WU. Virtual size is ceil(weight / 4).');
}

import { addressToScriptPubKey, decodeAddress, p2wpkhAddress, p2wshAddress } from '../address.js';
import { bytesToHex } from '../bytes.js';
import { hash160, sha256 } from '../hash.js';
import { htlcScript } from '../htlc.js';
import { encodePoint, keyFromWords, publicKeyFromPrivate } from '../keys.js';

const names = ['alice', 'bob', 'carol', 'miner', 'mallory'] as const;
export type HtlcPersonName = typeof names[number];
function person(name: HtlcPersonName) {
  const key = keyFromWords(`htlc ${name}`);
  const pub = encodePoint(publicKeyFromPrivate(key));
  const address = p2wpkhAddress(pub, 'regtest');
  const script = addressToScriptPubKey(decodeAddress(address, 'regtest'));
  return Object.freeze({ key, address, get script() { return script.slice(); },
    get pubkey() { return pub.slice(); } });
}
export type HtlcContract = Readonly<{
  secretHex: string; hash: string; script: string; scriptLength: number; address: string;
  expiry: number; amount: string; receiver: HtlcPersonName; sender: HtlcPersonName;
}>;
export function htlcPlan() {
  const people = Object.freeze(Object.fromEntries(names.map(n => [n, person(n)])) as
    Readonly<Record<HtlcPersonName, ReturnType<typeof person>>>);
  const contract = (payment: number, sender: HtlcPersonName, receiver: HtlcPersonName,
    expiry: number, amount: string): HtlcContract => {
    const secret = sha256(new TextEncoder().encode(`htlc payment ${payment} secret`));
    const hash = sha256(secret);
    const script = htlcScript({ hash, receiverPkh: hash160(people[receiver].pubkey),
      senderPkh: hash160(people[sender].pubkey), expiry: BigInt(expiry) });
    return Object.freeze({ secretHex: bytesToHex(secret), hash: bytesToHex(hash), script: bytesToHex(script),
      scriptLength: script.length, address: p2wshAddress(script, 'regtest'),
      expiry, amount, receiver, sender });
  };
  return Object.freeze({ people, htlcs: Object.freeze({
    AB1: contract(1, 'alice', 'bob', 120, '100000'), BC1: contract(1, 'bob', 'carol', 112, '99000'),
    AB2: contract(2, 'alice', 'bob', 116, '50000'), BC2: contract(2, 'bob', 'carol', 111, '49500'),
  }) });
}
export type HtlcPlan = ReturnType<typeof htlcPlan>;

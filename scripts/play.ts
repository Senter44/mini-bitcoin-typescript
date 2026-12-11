/** Command-line playground: `npm run play` for the tour, or `npm run play -- <command> [args]`. */
import { mine, showGenesis, showKeys, showSign, showTx, tour } from './playground.js';
import { showSegwit } from './segwit.js';
import { showJourney } from './journey.js';
import { showUpgrade } from './upgrade.js';
import { showDifficulty } from './difficulty.js';
import { showTaproot } from './taproot.js';
import { showTimelocks } from './timelocks.js';
import { showHtlc } from './htlc.js';

const HELP = `Commands (after "npm run play --"):
  tour                    everything below, in order (default)
  keys [words...]         make a toy key pair from some words
  sign [message...]       sign a message, verify it, then tamper with it
  genesis                 decode block 0 and its hidden newspaper message
  tx [1..7]               verify historic and SegWit payments, then forge them
  segwit                  witness IDs, weight, malleability and amount experiments
  journey                 follow a payment through wallets, nodes, mining and a reorg
  upgrade                 vote for new rules, heal a soft fork, split a hard fork
  difficulty              adjust difficulty, compare clocks, and stop a time-warp attack
  taproot                 one address, three spending paths, and seven rejected cheats
  timelocks               bump a stuck payment, wait for locks, and unlock a savings vault
  htlc                    route a secret-locked payment, then recover an offline payment
  mine [zero-bits]        mine a toy block (default 16; each extra bit doubles the time)`;

const commands: Readonly<Record<string, (args: readonly string[]) => void>> = {
  tour: () => { tour(); showUpgrade(); showDifficulty(); showTaproot(); showTimelocks(); showHtlc(); },
  keys: (args) => showKeys(args.length > 0 ? args.join(' ') : undefined),
  sign: (args) => showSign(args.length > 0 ? args.join(' ') : undefined),
  genesis: () => showGenesis(),
  tx: (args) => showTx(args[0] ?? 1),
  segwit: () => showSegwit(),
  journey: () => showJourney(),
  upgrade: () => showUpgrade(),
  difficulty: () => showDifficulty(),
  taproot: () => showTaproot(),
  timelocks: () => showTimelocks(),
  htlc: () => showHtlc(),
  mine: (args) => mine(args[0] ?? 16),
  help: () => console.log(HELP),
};

const [name = 'tour', ...args] = process.argv.slice(2);
const command = commands[name];
if (command === undefined) {
  console.error(`Unknown command "${name}".\n\n${HELP}`);
  process.exitCode = 1;
} else {
  try {
    command(args);
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

# Third-party notices

## Bitcoin Core

The Script interpreter is translated into TypeScript from Bitcoin Core v32.1 (MIT licensed).
The rules were read from the v32.1 release tag (src/script/, src/pubkey.*, src/core_io.cpp,
src/policy/policy.h and src/test/util/transaction_utils.cpp); those source files are not shipped.

- src/interpreter/eval.ts, control-ops.ts, numeric-ops.ts, stack-ops.ts, signature-ops.ts, state.ts,
  verify.ts and witness.ts: src/script/interpreter.cpp (EvalScript, VerifyScript, witness execution).
- src/interpreter/checker.ts and src/sighash.ts: interpreter.cpp (transaction signature checking and
  SignatureHash, including legacy, SegWit v0 and Taproot script execution data).
- src/interpreter/flags.ts: src/script/interpreter.h and src/policy/policy.h (bits and flag sets).
- src/interpreter/errors.ts: src/script/script_error.h and script_error.cpp (names and exact texts).
- src/interpreter/opcodes.ts, number.ts and script-code.ts: src/script/script.h, script.cpp and
  interpreter.cpp (GetOp, GetOpName, CScriptNum, IsPushOnly, CheckMinimalPush and FindAndDelete).
- src/interpreter/asm.ts: src/core_io.cpp (ParseScript and ScriptToAsmStr with decoding disabled).
- src/interpreter/encoding.ts: src/pubkey.cpp/.h and interpreter.cpp (lax DER, hybrid keys,
  strict signature/public-key encoding rules). The existing public decoders remain strict.
- test/script-fixtures.ts and script-core.test.ts: src/test/script_tests.cpp and
  src/test/util/transaction_utils.cpp (credit/spend construction and flag-variation methodology).

test/fixtures/core-script-tests.json and test/fixtures/core-sighash.json are Bitcoin Core's
script_tests.json and sighash.json, unchanged. The script tests and their harness reference master
commit f31369904127, downloaded 2026-12-11; it includes 55 more rows than v32.1 with the same rules.
test/fixtures/scripts.json contains the independently prepared tables and HTLC expected results
provided for this milestone. Production code does not read test fixtures.

Bitcoin Core's license text below is copied exactly from its COPYING file at the v32.1 tag.

The MIT License (MIT)

Copyright (c) 2009-2026 The Bitcoin Core developers
Copyright (c) 2009-2026 Bitcoin Developers

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

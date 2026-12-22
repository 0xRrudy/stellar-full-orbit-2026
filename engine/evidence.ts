import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Address,
  Asset,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { Archive, Run } from "./collect.js";
import type { RecordXDR } from "./network.js";
import { amounts, capital, cases, plan, roles } from "./plan.js";
import { assess, type Ref, type Step } from "./review.js";
import { decodeInput, parseInput } from "./input.js";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export function loadArchiveFile(dir: string) {
  const bytes = readFileSync(join(dir, "archive.json"));
  const checksum = readFileSync(join(dir, "SHA256SUMS"), "utf8");
  assert.equal(
    checksum.trim(),
    sha(bytes) + "  archive.json",
    "Archive checksum mismatch",
  );
  const archive: Archive = parseInput(decodeInput(bytes));
  return { archive, bytes, checksum };
}
export function loadArchive(dir: string): Archive {
  return loadArchiveFile(dir).archive;
}
const address = (a: xdr.ScAddress) => Address.fromScAddress(a).toString();
const native = (v: xdr.ScVal) => scValToNative(v);
const ref = ({ hash, ledger, time, order }: RecordXDR): Ref => ({
  hash,
  ledger,
  time: Number(time),
  order,
});

function decode(item: RecordXDR) {
  assert(
    item && /^[0-9a-f]{64}$/.test(item.hash),
    "Invalid transaction reference",
  );
  assert(
    [item.ledger, Number(item.time), item.order].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ),
    "Missing ledger position",
  );
  const tx = TransactionBuilder.fromXDR(item.envelope, Networks.TESTNET);
  assert(tx instanceof Transaction, "Unexpected envelope");
  assert.equal(
    Buffer.from(tx.hash()).toString("hex"),
    item.hash,
    "Envelope hash mismatch",
  );
  const signers = new Set([
    tx.source,
    ...tx.operations.map((op) => op.source ?? tx.source),
  ]);
  for (const k of signers) {
    const key = Keypair.fromPublicKey(k);
    assert(
      tx.signatures.some((sig) => key.verify(tx.hash(), sig.signature)),
      "Missing source signature",
    );
  }
  const outcome = xdr.TransactionResult.fromXdr(item.result, "base64");
  assert.equal(
    outcome.result.type,
    "txSuccess",
    "Only confirmed successful calls can be replayed",
  );
  const meta = xdr.TransactionMeta.fromXdr(item.meta, "base64");
  assert(
    meta.type === "v4" && meta.v4.operations.length === tx.operations.length,
    "Unexpected metadata version or length",
  );
  const v = meta.v4.sorobanMeta?.returnValue;
  const changes = meta.v4.operations.flatMap((o) => o.changes);
  return {
    tx,
    changes,
    events: meta.v4.operations.flatMap((o) => o.events),
    value: v ? native(v) : undefined,
  };
}
type Decoded = ReturnType<typeof decode>;
function host(d: Decoded) {
  const [op] = d.tx.operations;
  assert(
    d.tx.operations.length === 1 && op.type === "invokeHostFunction",
    "Expected one contract operation",
  );
  return op.func;
}
function invoke(d: Decoded, contract: string, name: string, args: unknown[]) {
  const fn = host(d);
  assert(
    fn.type === "hostFunctionTypeInvokeContract",
    "Expected contract call",
  );
  const call = fn.invokeContract;
  assert.equal(address(call.contractAddress), contract, "Wrong contract");
  assert.equal(String(call.functionName), name, "Wrong method");
  assert.deepEqual(
    call.args.map(native),
    args,
    "Incorrect invocation arguments",
  );
}
function movements(d: Decoded, a: Archive) {
  return d.events.map((e) => {
    assert(
      e.type.name === "contract" &&
        e.contractId &&
        StrKey.encodeContract(e.contractId.value) === a.sac,
      "Unexpected emitter",
    );
    const [event, from, to, id] = e.body.v0.topics.map(native);
    const amount = native(e.body.v0.data);
    assert(
      event === "transfer" &&
        id === "DEMO:" + a.issuer &&
        typeof amount === "bigint" &&
        amount > 0n,
      "Unexpected SAC movement",
    );
    return { from, to, amount };
  });
}
function writes(d: Decoded) {
  return d.changes.flatMap((c) =>
    c.type === "ledgerEntryUpdated"
      ? [c.updated.data]
      : c.type === "ledgerEntryCreated"
        ? [c.created.data]
        : [],
  );
}
function lines(d: Decoded, asset: Asset) {
  const changes = new Map<string, xdr.TrustLineEntry>();
  for (const data of writes(d))
    if (data.type === "trustline") {
      const line = data.trustLine;
      assert(
        line.asset.equals(asset.toTrustLineXdrObject()),
        "Unexpected trustline asset",
      );
      changes.set(
        StrKey.encodeEd25519PublicKey(line.accountId.ed25519.value),
        line,
      );
    }
  return changes;
}

// Decode the actual ledger writes independently of the queue policy flags.
export function enrollmentLines(item: RecordXDR, asset: Asset) {
  return lines(decode(item), asset);
}

function validateSetup(a: Archive, r: Run, read: (t: RecordXDR) => Decoded) {
  const spec = plan[r.id],
    asset = new Asset("DEMO", a.issuer);
  const digest = a.builds[spec.build].digest;
  const register = read(r.enroll);
  const ops = register.tx.operations;
  assert.equal(ops.length, spec.frozen ? 9 : 8, "Unexpected setup operations");
  const initial = lines(register, asset);
  assert.equal(r.addresses.length, roles.length);
  for (const [i, owner] of r.addresses.entries()) {
    const open = ops[i * 2],
      trust = ops[i * 2 + 1];
    assert(
      open.type === "createAccount" && open.destination === owner,
      "Recipient not fresh",
    );
    assert(
      trust.type === "changeTrust" &&
        trust.source === owner &&
        trust.line.toString() === asset.toString(),
      "Missing trustline",
    );
    const line = initial.get(owner);
    assert(
      line &&
        line.balance === 0n &&
        line.limit >= BigInt(amounts[i]) &&
        line.flags === (i === 0 && spec.frozen ? 0 : 1),
      "Invalid starting eligibility",
    );
  }
  const checkAuthorization = (d: Decoded, expected: boolean) => {
    const o = d.tx.operations.at(-1)!;
    assert(
      o.type === "setTrustLineFlags" &&
        o.source === a.issuer &&
        o.asset.equals(asset) &&
        o.trustor === r.addresses[0] &&
        o.flags.authorized === expected,
      "Wrong trustline change",
    );
  };
  if (spec.frozen) {
    checkAuthorization(register, false);
    assert(r.repair, "Missing repair");
    const repair = read(r.repair);
    assert.equal(repair.tx.operations.length, 1);
    checkAuthorization(repair, true);
    const line = lines(repair, asset).get(r.addresses[0]);
    assert(
      line?.flags === 1 && line.balance === 0n,
      "Missing authorization after repair",
    );
  } else assert.equal(r.repair, null);
  const deploy = read(r.deploy);
  const fn = host(deploy);
  assert(fn.type === "hostFunctionTypeCreateContractV2", "Missing deployment");
  const { executable, constructorArgs } = fn.createContractV2;
  assert(
    executable.type === "contractExecutableWasm" &&
      executable.wasmHash.toXdr("hex") === digest,
    "Build mismatch",
  );
  assert.deepEqual(
    constructorArgs.map(native),
    [a.sac, r.addresses, amounts.map(BigInt), spec.batch, spec.atomic],
    "Deployment does not match policy",
  );
  assert.equal(deploy.value, r.vault);
  const fund = read(r.fund);
  invoke(fund, a.sac, "transfer", [r.source, r.vault, capital]);
  assert.deepEqual(
    movements(fund, a),
    [{ from: r.source, to: r.vault, amount: capital }],
    "Missing deposit",
  );
  assert.equal(reserve(fund, a, r), capital);
  return digest;
}

function reserve(d: Decoded, a: Archive, r: Run, previous?: bigint): bigint {
  for (const data of writes(d))
    if (
      data.type === "contractData" &&
      address(data.contractData.contract) === a.sac
    ) {
      const entry = data.contractData;
      assert.deepEqual(native(entry.key), ["Balance", r.vault]);
      const value = native(entry.val);
      assert(value.authorized && typeof value.amount === "bigint");
      return value.amount;
    }
  if (
    previous !== undefined &&
    !d.changes.some((c) => c.type === "ledgerEntryRemoved")
  )
    return previous;
  throw Error("No recorded SAC reserve");
}

// Result fees are charged stroops. The instructions in the signed envelope
// are a budget, not a measurement of consumed instructions.
function processCost(item: RecordXDR) {
  const envelope = xdr.TransactionEnvelope.fromXdr(item.envelope, "base64");
  const meta = xdr.TransactionMeta.fromXdr(item.meta, "base64");
  assert(
    envelope.type === "envelopeTypeTx" &&
      envelope.v1.tx.ext.type === "sorobanData",
    "Missing resource budget",
  );
  assert(
    meta.type === "v4" && meta.v4.sorobanMeta?.ext.type === "v1",
    "Missing Soroban fees",
  );
  const f = meta.v4.sorobanMeta.ext.v1;
  const resource =
    f.totalNonRefundableResourceFeeCharged +
    f.totalRefundableResourceFeeCharged;
  const charged = xdr.TransactionResult.fromXdr(
    item.result,
    "base64",
  ).feeCharged;
  const instructionLimit =
    envelope.v1.tx.ext.sorobanData.resources.instructions;
  assert(
    f.totalNonRefundableResourceFeeCharged >= 0n &&
      f.totalRefundableResourceFeeCharged >= 0n &&
      charged >= resource &&
      charged <= BigInt(envelope.v1.tx.fee) &&
      instructionLimit > 0,
    "Invalid transaction costs",
  );
  return {
    charged: String(charged),
    resource: String(resource),
    instructionLimit,
  };
}

function inspect(a: Archive, r: Run, read: (t: RecordXDR) => Decoded) {
  const digest = validateSetup(a, r, read);
  let held = capital;
  const balances = roles.map(() => 0n);
  function step(item: RecordXDR, phase: Step["phase"]): Step {
    const d = read(item);
    invoke(d, r.vault, "process", []);
    held = reserve(d, a, r, held);
    const transfers = movements(d, a).map(({ from, to, amount }) => {
      const index = r.addresses.indexOf(to);
      assert(from === r.vault && index >= 0, "Unknown transfer route");
      return { index, amount: amount.toString() };
    });
    // Roll forward the trustlines written in this operation. A read-only
    // trustline has no delta. Cross-check the contract's own balance reads.
    const updated = lines(d, new Asset("DEMO", a.issuer));
    for (const [owner, line] of updated) {
      const index = r.addresses.indexOf(owner);
      assert(index >= 0 && line.flags === 1, "Unexpected balance update");
      balances[index] = line.balance;
    }
    assert.deepEqual(
      d.value.balances,
      balances,
      "Balance read disagrees with ledger",
    );
    assert.equal(d.value.reserve, held, "Reserve disagrees with ledger");
    const state = writes(d).find(
      (data) =>
        data.type === "contractData" &&
        address(data.contractData.contract) === r.vault,
    );
    assert(
      state?.type === "contractData" &&
        state.contractData.val.type === "scvContractInstance",
      "No queue state",
    );
    const instance = state.contractData.val.instance;
    assert(
      instance.executable.type === "contractExecutableWasm" &&
        instance.executable.wasmHash.toXdr("hex") === digest,
      "Running build changed",
    );
    const entry = instance.storage?.find((k) => native(k.key) === "queue");
    assert(entry, "Missing claim storage");
    const q = native(entry.val);
    assert.deepEqual(q, d.value.queue, "Reported and stored states disagree");
    assert.deepEqual(q.owners, r.addresses, "Ownership changed");
    assert.deepEqual(q.amounts, amounts.map(BigInt), "Claim amounts changed");
    assert(
      q.asset === a.sac &&
        q.atomic === plan[r.id].atomic &&
        q.batch === plan[r.id].batch,
      "Queue configuration changed",
    );
    assert(
      Number.isInteger(q.paid) && q.paid >= 0 && q.paid <= 15,
      "Invalid settlement mask",
    );
    return {
      ...ref(item),
      cost: processCost(item),
      phase,
      balances: balances.map(String),
      reserve: String(held),
      paid: q.paid,
      transfers,
    };
  }
  const steps = [
    ...r.before.map((t) => step(t, "window")),
    ...r.after.map((t) => step(t, "recovery")),
    step(r.retry, "retry"),
  ];
  return assess({
    id: r.id,
    vault: r.vault,
    addresses: r.addresses,
    digest,
    setup: {
      enroll: ref(r.enroll),
      deploy: ref(r.deploy),
      fund: ref(r.fund),
      repair: r.repair && ref(r.repair),
    },
    steps,
  });
}

export function replay(a: Archive) {
  assert(
    a.format === 1 && a.network === "testnet" && a.protocol === 30,
    "Unsupported archive",
  );
  assert.equal(
    new Asset("DEMO", a.issuer).contractId(Networks.TESTNET),
    a.sac,
    "Asset address mismatch",
  );
  assert.deepEqual(
    a.runs.map((r) => r.id),
    cases,
    "Missing or repeated scenario",
  );
  const all = a.runs.flatMap((r) => [r.source, r.vault, ...r.addresses]);
  assert.equal(new Set(all).size, all.length, "Scenario accounts overlap");
  const records = new Map<string, Decoded>();
  const positions = new Set<string>();
  function register(batch: RecordXDR[], source?: string) {
    let previous: RecordXDR | undefined;
    let last = 0n;
    for (const item of batch) {
      assert(item, "Missing confirmed transaction");
      const slot = item.ledger + "-" + item.order;
      assert(
        !records.has(item.hash) && !positions.has(slot),
        "Duplicate or conflicting transaction",
      );
      if (previous)
        assert(
          item.ledger > previous.ledger ||
            (item.ledger === previous.ledger && item.order > previous.order),
          "Out of order",
        );
      const d = decode(item);
      source ??= d.tx.source;
      assert(
        d.tx.source === source &&
          (last === 0n || BigInt(d.tx.sequence) === last + 1n),
        "Source or sequence mismatch",
      );
      previous = item;
      last = BigInt(d.tx.sequence);
      records.set(item.hash, d);
      positions.add(slot);
    }
  }
  const read = (t: RecordXDR) => records.get(t.hash)!;
  const shared = [a.issue, a.wrap, a.builds.skip.tx, a.builds.fifo.tx];
  register(shared);
  const issue = read(a.issue).tx.operations;
  assert(
    issue[0].type === "createAccount" &&
      issue[0].destination === a.issuer &&
      issue[1].type === "setOptions" &&
      issue[1].source === a.issuer &&
      issue[1].setFlags === 2,
    "Missing issuer setup",
  );
  for (const [i, r] of a.runs.entries()) {
    const p = issue[4 + 3 * i];
    assert(
      p.type === "payment" &&
        p.destination === r.source &&
        p.source === a.issuer &&
        p.asset.toString() === "DEMO:" + a.issuer &&
        p.amount === "100.0000000",
      "Invalid starting deposit",
    );
  }
  assert(
    host(read(a.wrap)).type === "hostFunctionTypeCreateContract" &&
      read(a.wrap).value === a.sac,
    "Unexpected asset contract",
  );
  for (const build of Object.values(a.builds)) {
    const op = host(read(build.tx));
    assert(
      op.type === "hostFunctionTypeUploadContractWasm" &&
        sha(op.wasm) === build.digest,
      "WASM digest mismatch",
    );
  }
  const transactions = [...shared];
  const runs = a.runs.map((r) => {
    const batch = [
      r.enroll,
      r.deploy,
      r.fund,
      ...r.before,
      ...(r.repair ? [r.repair] : []),
      ...r.after,
      r.retry,
    ];
    assert(r.enroll.ledger >= shared.at(-1)!.ledger, "Run predates setup");
    register(batch, r.source);
    transactions.push(...batch);
    return inspect(a, r, read);
  });
  const report = {
    revision: a.revision,
    generated: a.ended,
    sac: a.sac,
    issuer: a.issuer,
    protocol: a.protocol,
    count: transactions.length,
    shared: shared.map(ref),
    runs,
  };
  return { report, transactions };
}
export type Report = ReturnType<typeof replay>["report"];

// Diagnostic events contain node-local execution timing. Never use them as
// payout evidence or require two RPC nodes to report identical timings.
export function comparable(record: RecordXDR) {
  const { meta, ...identity } = record;
  const parsed = xdr.TransactionMeta.fromXdr(meta, "base64");
  assert(parsed.type === "v4");
  // RPC nodes may enumerate independent ledger keys in a different order.
  // Sort within each operation only. Preserve every entry, event and operation.
  const sorted = (changes: xdr.LedgerEntryChange[]) =>
    changes.slice().sort((a, b) => Buffer.compare(a.toXdr(), b.toXdr()));
  const { diagnosticEvents: ignored, ...original } = parsed.v4;
  const committed = {
    ...original,
    txChangesBefore: sorted(original.txChangesBefore),
    txChangesAfter: sorted(original.txChangesAfter),
    operations: original.operations.map(
      (op) => new xdr.OperationMetaV2({ ...op, changes: sorted(op.changes) }),
    ),
  };
  return {
    ...identity,
    meta: new xdr.TransactionMetaV4({
      ...committed,
      diagnosticEvents: [],
    }).toXdr("base64"),
  };
}

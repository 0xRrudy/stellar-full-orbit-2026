import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import {
  Address,
  Asset,
  AuthRevocableFlag,
  Keypair,
  Networks,
  Operation as op,
  nativeToScVal as val,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { bootstrap, submit, testnet, type RecordXDR } from "./network.js";
import {
  amounts,
  capital,
  cases,
  limit,
  plan,
  roles,
  type Case,
} from "./plan.js";

const hash = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
const addr = (s: string) => new Address(s).toScVal();
const i128 = (n: bigint) => val(n, { type: "i128" });
function version() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "source-archive";
  }
}
function result(tx: RecordXDR) {
  const meta = xdr.TransactionMeta.fromXdr(tx.meta, "base64");
  if (meta.type !== "v4" || !meta.v4.sorobanMeta?.returnValue)
    throw Error("Missing Soroban outcome");
  return scValToNative(meta.v4.sorobanMeta.returnValue);
}
// A reviewer can replace the two build inputs without editing the policy.
// The two slot names are stable across archives for backwards-compatible replay.
const paths = process.argv.slice(2);
async function collect() {
  if (paths.length !== 0 && paths.length !== 2)
    throw Error("Supply both baseline and candidate WASM paths");
  const modules = {
    skip: readFileSync(paths[0] ?? ".local/skip/review_queue.wasm"),
    fifo: readFileSync(paths[1] ?? ".local/fifo/review_queue.wasm"),
  };
  for (const wasm of Object.values(modules)) {
    if (wasm.subarray(0, 8).toString("hex") !== "0061736d01000000")
      throw Error("Expected a WebAssembly module");
  }
  console.log("Baseline", hash(modules.skip), "candidate", hash(modules.fifo));
  const started = new Date().toISOString();
  const protocol = await testnet();
  console.log("Stellar Testnet, protocol", protocol);
  const operator = await bootstrap();
  const issuer = Keypair.random();
  const asset = new Asset("DEMO", issuer.publicKey());
  const sac = asset.contractId(Networks.TESTNET);
  const payers = cases.map(() => Keypair.random());
  const create = (k: Keypair) =>
    op.createAccount({ destination: k.publicKey(), startingBalance: "200" });
  const issue = await submit(
    "issue",
    operator,
    [
      create(issuer),
      op.setOptions({
        source: issuer.publicKey(),
        setFlags: AuthRevocableFlag as 2,
      }),
      ...payers.flatMap((k) => [
        create(k),
        op.changeTrust({ asset, source: k.publicKey() }),
        op.payment({
          source: issuer.publicKey(),
          asset,
          destination: k.publicKey(),
          amount: "100",
        }),
      ]),
    ],
    [issuer, ...payers],
  );
  const wrap = await submit(
    "SAC",
    operator,
    op.createStellarAssetContract({ asset }),
  );
  async function upload(build: keyof typeof modules) {
    const wasm = modules[build];
    const tx = await submit(build, operator, op.uploadContractWasm({ wasm }));
    return { digest: hash(wasm), tx };
  }
  const builds = { skip: await upload("skip"), fifo: await upload("fifo") };

  async function run(id: Case, payer: Keypair) {
    const spec = plan[id];
    const source = payer.publicKey();
    const owners = roles.map(() => Keypair.random());
    const addresses = owners.map((k) => k.publicKey());
    const authorization = (authorized: boolean) =>
      op.setTrustLineFlags({
        source: issuer.publicKey(),
        trustor: addresses[0],
        asset,
        flags: { authorized },
      });
    const enroll = await submit(
      id + " enroll",
      payer,
      [
        ...owners.flatMap((k, i) => [
          op.createAccount({ destination: addresses[i], startingBalance: "5" }),
          op.changeTrust({ source: k.publicKey(), asset }),
        ]),
        ...(spec.frozen ? [authorization(false)] : []),
      ],
      spec.frozen ? [...owners, issuer] : owners,
    );
    const deploy = await submit(
      id + " deploy",
      payer,
      op.createCustomContract({
        address: new Address(source),
        salt: randomBytes(32),
        wasmHash: Buffer.from(builds[spec.build].digest, "hex"),
        constructorArgs: [
          addr(sac),
          xdr.ScVal.scvVec(addresses.map(addr)),
          xdr.ScVal.scvVec(amounts.map((n) => i128(BigInt(n)))),
          val(spec.batch, { type: "u32" }),
          val(spec.atomic),
        ],
      }),
    );
    const vault = String(result(deploy));
    const fund = await submit(
      id + " fund",
      payer,
      op.invokeContractFunction({
        contract: sac,
        function: "transfer",
        args: [addr(source), addr(vault), i128(capital)],
      }),
    );
    const call = (label: string) =>
      submit(
        id + " " + label,
        payer,
        op.invokeContractFunction({
          contract: vault,
          function: "process",
          args: [],
        }),
      );
    const before = [];
    for (let i = 1; i <= limit; i++) before.push(await call("call " + i));
    const repair = spec.frozen
      ? await submit(id + " repair", payer, [authorization(true)], [issuer])
      : null;
    const after = [];
    if (repair)
      for (let i = 1; i <= limit; i++) {
        const receipt = await call("recovery " + i);
        after.push(receipt);
        if (result(receipt).queue.paid === 15) break;
      }
    const retry = await call("retry");
    return {
      id,
      source,
      addresses,
      vault,
      enroll,
      deploy,
      fund,
      before,
      repair,
      after,
      retry,
    };
  }
  const runs = await Promise.all(cases.map((id, i) => run(id, payers[i])));
  return {
    format: 1,
    network: "testnet",
    protocol,
    started,
    ended: new Date().toISOString(),
    revision: version(),
    issuer: issuer.publicKey(),
    sac,
    issue,
    wrap,
    builds,
    runs,
  };
}
export type Archive = Awaited<ReturnType<typeof collect>>;
export type Run = Archive["runs"][number];

collect()
  .then((archive) => {
    const dir = paths.length ? ".local/comparison" : ".local/latest";
    mkdirSync(dir, { recursive: true });
    const data = JSON.stringify(archive, null, 2) + "\n";
    writeFileSync(dir + "/archive.json.partial", data);
    renameSync(dir + "/archive.json.partial", dir + "/archive.json");
    writeFileSync(dir + "/SHA256SUMS", hash(data) + "  archive.json\n");
    console.log("Saved", dir);
  })
  .catch((e) => {
    console.error("Collection incomplete", e.message);
    process.exitCode = 2;
  });

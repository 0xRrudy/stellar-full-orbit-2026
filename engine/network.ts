import { setTimeout as pause } from "node:timers/promises";
import {
  Keypair,
  Networks,
  rpc,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

export const server = new rpc.Server("https://soroban-testnet.stellar.org");

export async function testnet() {
  const { passphrase, protocolVersion } = await server.getNetwork();
  if (passphrase !== Networks.TESTNET) throw Error("Testnet required");
  return Number(protocolVersion);
}

export function capture(tx: rpc.Api.GetSuccessfulTransactionResponse) {
  return {
    hash: tx.txHash,
    ledger: tx.ledger,
    order: tx.applicationOrder,
    time: tx.createdAt,
    envelope: tx.envelopeXdr.toXdr("base64"),
    result: tx.resultXdr.toXdr("base64"),
    meta: tx.resultMetaXdr.toXdr("base64"),
  };
}
export type RecordXDR = ReturnType<typeof capture>;

export async function bootstrap() {
  const operator = Keypair.random();
  const answer = await fetch(
    "https://friendbot.stellar.org/?addr=" + operator.publicKey(),
    { signal: AbortSignal.timeout(60000) },
  );
  if (!answer.ok) throw Error("Friendbot HTTP " + answer.status);
  await answer.arrayBuffer();
  for (let n = 0; n < 12; n++) {
    try {
      await server.getAccount(operator.publicKey());
      return operator;
    } catch {
      await pause(1200);
    }
  }
  throw Error("Operator not indexed yet");
}

export async function submit(
  name: string,
  signer: Keypair,
  action: xdr.Operation | xdr.Operation[],
  others: Keypair[] = [],
) {
  const from = await server.getAccount(signer.publicKey());
  const build = new TransactionBuilder(from, {
    fee: "1000",
    networkPassphrase: Networks.TESTNET,
  });
  const classic = Array.isArray(action);
  for (const entry of classic ? action : [action]) build.addOperation(entry);
  const unsigned = build.setTimeout(180).build();
  const signed = classic ? unsigned : await server.prepareTransaction(unsigned);
  signed.sign(signer, ...others);
  const ack = await server.sendTransaction(signed);
  if (!["PENDING", "DUPLICATE"].includes(ack.status)) {
    throw Error(
      name +
        " submission " +
        ack.status +
        " " +
        JSON.stringify(ack.errorResult),
    );
  }
  const found = await server.pollTransaction(ack.hash, {
    attempts: 36,
    sleepStrategy: () => 1400,
  });
  if (
    found.status !== rpc.Api.GetTransactionStatus.SUCCESS ||
    found.txHash !== ack.hash
  ) {
    throw Error(name + " " + ack.hash + " " + found.status);
  }
  console.log(name, "#" + found.ledger, found.txHash);
  return capture(found);
}

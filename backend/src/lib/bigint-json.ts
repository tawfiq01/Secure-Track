// Prisma's BigInt ids don't survive JSON.stringify by default (TypeError).
// Serializing them as strings keeps full 64-bit precision over the wire,
// which a JS `number` cannot (Number.MAX_SAFE_INTEGER is only 2^53-1).
// Side-effecting import: load this once, before any response is sent.
declare global {
  interface BigInt {
    toJSON(): string;
  }
}

// eslint-disable-next-line @typescript-eslint/no-extend-native
BigInt.prototype.toJSON = function (this: bigint) {
  return this.toString();
};

export {};

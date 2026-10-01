import bcrypt from "bcryptjs";

let expectedHash: Promise<string> | undefined;

function passwordHash() {
  const password = process.env.AUTH_PASSWORD;
  if (!password) throw new Error("AUTH_PASSWORD is not set");
  expectedHash ??= bcrypt.hash(password, 10);
  return expectedHash;
}

export async function verifyPassword(candidate: string) {
  return bcrypt.compare(candidate, await passwordHash());
}

import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });

  return [
    "scrypt",
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64url"),
    derivedKey.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltPart = parts[4];
  const keyPart = parts[5];

  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n <= 1 ||
    r <= 0 ||
    p <= 0 ||
    !saltPart ||
    !keyPart
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(saltPart, "base64url");
    const expectedKey = Buffer.from(keyPart, "base64url");
    if (salt.length === 0 || expectedKey.length === 0) {
      return false;
    }

    const derivedKey = await scryptAsync(password, salt, expectedKey.length, {
      N: n,
      r,
      p,
    });

    if (derivedKey.length !== expectedKey.length) {
      return false;
    }

    return crypto.timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}

let cachedDummyHashPromise: Promise<string> | null = null;

/**
 * Performs a real scrypt derivation when an email lookup misses so login timing does not
 * distinguish existing vs. non-existing user accounts.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  if (!cachedDummyHashPromise) {
    cachedDummyHashPromise = hashPassword(crypto.randomBytes(24).toString("base64url"));
  }
  const dummyHash = await cachedDummyHashPromise;
  await verifyPassword(password, dummyHash);
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

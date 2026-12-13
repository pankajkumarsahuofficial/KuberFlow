/**
 * Opens a password-protected Excel file (.xlsx saved with "Encrypt with password", Excel 2010 or later)
 * entirely in the browser. The password is used once and never saved or sent anywhere.
 */
import { cbc } from "@noble/ciphers/aes";
import { sha1 } from "@noble/hashes/sha1";
import { sha256, sha384 } from "@noble/hashes/sha2";
import { sha512 } from "@noble/hashes/sha512";
import * as CFB from "cfb";

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const BLOCK_VERIFIER_INPUT = new Uint8Array([
  0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79,
]);
const BLOCK_VERIFIER_HASH = new Uint8Array([
  0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e,
]);
const BLOCK_KEY = new Uint8Array([
  0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6,
]);

export class WrongPasswordError extends Error {
  constructor() {
    super(
      "That password did not open the file. Please check it and try again.",
    );
  }
}

/** True when the bytes are an encrypted Office file (an OLE container holding an EncryptedPackage). */
export function isEncryptedOffice(bytes: Uint8Array): boolean {
  if (!OLE_MAGIC.every((b, i) => bytes[i] === b)) return false;
  try {
    const c = CFB.read(bytes, { type: "array" });
    return !!CFB.find(c, "EncryptedPackage");
  } catch {
    return false;
  }
}

const hashes: Record<string, (d: Uint8Array) => Uint8Array> = {
  SHA1: sha1,
  SHA256: sha256,
  SHA384: sha384,
  SHA512: sha512,
};

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const u32 = (n: number) =>
  new Uint8Array([
    n & 255,
    (n >>> 8) & 255,
    (n >>> 16) & 255,
    (n >>> 24) & 255,
  ]);
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const utf16 = (s: string) => {
  const out = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    out[i * 2] = s.charCodeAt(i) & 255;
    out[i * 2 + 1] = s.charCodeAt(i) >>> 8;
  }
  return out;
};
function fit(b: Uint8Array, len: number, pad = 0x36): Uint8Array {
  if (b.length >= len) return b.slice(0, len);
  const out = new Uint8Array(len).fill(pad);
  out.set(b);
  return out;
}
const aesDecrypt = (key: Uint8Array, iv: Uint8Array, data: Uint8Array) =>
  cbc(key, iv, { disablePadding: true }).decrypt(data);
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

function attr(xml: string, tag: string, name: string): string {
  const el = xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>`))?.[0] ?? "";
  return el.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "";
}

/** Returns the decrypted .xlsx bytes. Throws WrongPasswordError for a wrong password. */
export function decryptOffice(bytes: Uint8Array, password: string): Uint8Array {
  const c = CFB.read(bytes, { type: "array" });
  const info = CFB.find(c, "EncryptionInfo")?.content as Uint8Array | undefined;
  const pkg = CFB.find(c, "EncryptedPackage")?.content as
    | Uint8Array
    | undefined;
  if (!info || !pkg)
    throw new Error("This file is not a password-protected Excel file.");
  const ver = info[0]! | (info[1]! << 8);
  const minor = info[2]! | (info[3]! << 8);
  if (!(ver === 4 && minor === 4)) {
    throw new Error(
      "This file uses an old Excel password type that can't be opened here. Open it in Excel, remove the password (File > Info > Protect Workbook), save and upload again.",
    );
  }
  const xml = new TextDecoder().decode(Uint8Array.from(info.slice(8)));

  // Password key encryptor
  const pHash = hashes[attr(xml, "encryptedKey", "hashAlgorithm")] ?? sha512;
  const pSalt = b64(attr(xml, "encryptedKey", "saltValue"));
  const spin = Number(attr(xml, "encryptedKey", "spinCount")) || 100000;
  const pKeyBytes = (Number(attr(xml, "encryptedKey", "keyBits")) || 256) / 8;
  const pBlock = Number(attr(xml, "encryptedKey", "blockSize")) || 16;
  let h = pHash(concat(pSalt, utf16(password)));
  for (let i = 0; i < spin; i++) h = pHash(concat(u32(i), h));
  const keyFor = (blockKey: Uint8Array) =>
    fit(pHash(concat(h, blockKey)), pKeyBytes);
  const iv = fit(pSalt, pBlock);

  const verifierInput = aesDecrypt(
    keyFor(BLOCK_VERIFIER_INPUT),
    iv,
    b64(attr(xml, "encryptedKey", "encryptedVerifierHashInput")),
  );
  const verifierHash = aesDecrypt(
    keyFor(BLOCK_VERIFIER_HASH),
    iv,
    b64(attr(xml, "encryptedKey", "encryptedVerifierHashValue")),
  );
  const expected = pHash(
    fit(verifierInput, Number(attr(xml, "encryptedKey", "saltSize")) || 16),
  );
  if (!equal(fit(verifierHash, expected.length), expected))
    throw new WrongPasswordError();
  const secret = fit(
    aesDecrypt(
      keyFor(BLOCK_KEY),
      iv,
      b64(attr(xml, "encryptedKey", "encryptedKeyValue")),
    ),
    pKeyBytes,
  );

  // Package
  const kHash = hashes[attr(xml, "keyData", "hashAlgorithm")] ?? sha512;
  const kSalt = b64(attr(xml, "keyData", "saltValue"));
  const kBlock = Number(attr(xml, "keyData", "blockSize")) || 16;
  const size =
    pkg[0]! +
    pkg[1]! * 2 ** 8 +
    pkg[2]! * 2 ** 16 +
    pkg[3]! * 2 ** 24 +
    (pkg[4]! + pkg[5]! * 256) * 2 ** 32;
  const body = Uint8Array.from(pkg.slice(8));
  const out = new Uint8Array(size);
  const SEG = 4096;
  for (let i = 0, off = 0; off < size; i++, off += SEG) {
    let chunk: Uint8Array = body.slice(i * SEG, (i + 1) * SEG);
    if (chunk.length % kBlock)
      chunk = fit(chunk, Math.ceil(chunk.length / kBlock) * kBlock, 0);
    const plain = aesDecrypt(
      secret,
      fit(kHash(concat(kSalt, u32(i))), kBlock),
      chunk,
    );
    out.set(plain.slice(0, Math.min(SEG, size - off)), off);
  }
  return out;
}

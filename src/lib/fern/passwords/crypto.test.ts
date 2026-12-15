import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  UnlockError, createKeys, encodeFields, entryProblem, masterPasswordProblem, openEntry,
  parseRecoveryKey, sealEntry, unlockWithPassword, unlockWithRecovery,
} from "./crypto";
import { LIMITS, type KeyRecord } from "./types";

const PW = "correct horse battery";

// Known answers computed once with node:crypto (not with this module) from fixed inputs:
// vault key 32 x 0x01, salts 16 x 0x02 / 0x03, IVs 12 x 0x04 / 0x05 / 0x06, recovery bytes 0..19.
const FIXED_PROOF = "KWlSST8q8c0r-RaXYrW_Le0z1k-fkN4DIYrMBdDW6Us";
const FIXED_RECOVERY = "000G-40R4-0M30-E209-185G-R38E-1W81-24GK-WYQB";
const FIXED: KeyRecord = {
  vaultId: "v1",
  formatVersion: 1,
  keyEpoch: 1,
  iterations: 600_000,
  masterSalt: "AgICAgICAgICAgICAgICAg",
  recoverySalt: "AwMDAwMDAwMDAwMDAwMDAw",
  masterWrap: { iv: "BAQEBAQEBAQEBAQE", data: "pVtVxPCaTwDG8LRLpaQra1nJvdRiqwv2B8ohHdMIqE_FuJiOhv17WyzlEkuN3iY0" },
  recoveryWrap: { iv: "BQUFBQUFBQUFBQUF", data: "4jBr-cww5vxaCgNhUhVTIiefMltuNTanBXUBSEsR-FWY4jdWt4aXOPx1o0eYN-i9" },
};
// { n: "Netflix", p: "hunter2 ✓" } padded to 256 bytes, item id "i1".
const FIXED_ITEM = {
  iv: "BgYGBgYGBgYGBgYG",
  ciphertext:
    "X2611OamNuhY2NsanD--yDPcs14Kn4NaQBVxPRzhlVijwfyHLc2uL-F0zlpl4W5c46iyZw6y6rpc_QDQsV0I-ALFNVOA3tVLDeXu6PZuIvBXSPbxys3nVScUZg-FkZJL--h1rJmaQ_COW1lI0DI4Z5oDfJ_8-b0yqh-foJbdrPw79XKsmzjT6o_kDVypxVXAEze9Slz_r-Re4OCNPszPwN6qAw0wEgzAGlIyVq-IVaGqmr252OnHR_37s94u1gsEMndR1ht8uRGx55XHOIjGHfONfcwZFgjtm6wXmDg6Rnb9imRRJbh5LafJYZpTQ1xt-bSTsk40kwWQ95cNPcmTXtFmCoytaGAgm2ErBtR5UYE",
};

const make = (masterPassword = PW) => createKeys({ userId: "u1", vaultId: "v1", keyEpoch: 1, masterPassword });
const ids = { userId: "u1", vaultId: "v1", keyEpoch: 1, itemId: "i1" };

let made: Awaited<ReturnType<typeof createKeys>>;
beforeAll(async () => {
  made = await make();
});

/** A different character from the same alphabet, never a lookalike of the original. */
const other = (c: string) => (c === "7" ? "8" : "7");

describe("encodeFields", () => {
  it("encodes fields with length prefixes", () => {
    expect([...encodeFields(["ab", ""])]).toEqual([0, 0, 0, 2, 97, 98, 0, 0, 0, 0]);
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect([...encodeFields(["é"])]).toEqual([0, 0, 0, 2, 195, 169]);
  });
});

describe("known answers", () => {
  it("unlocks a fixed record with the password and derives the fixed proof", async () => {
    const open = await unlockWithPassword("u1", FIXED, PW);
    expect(open.proof).toBe(FIXED_PROOF);
    expect(await openEntry(open, ids, FIXED_ITEM)).toEqual({ name: "Netflix", password: "hunter2 ✓" });
  });

  it("unlocks a fixed record with its recovery key", async () => {
    expect((await unlockWithRecovery("u1", FIXED, FIXED_RECOVERY)).proof).toBe(FIXED_PROOF);
  });

  it("reads the recovery key back to its bytes", () => {
    expect([...parseRecoveryKey(FIXED_RECOVERY)!]).toEqual([...Array(20).keys()]);
  });
});

describe("keys", () => {
  it("unlocks with the password and with the recovery key to the same proof", async () => {
    expect((await unlockWithPassword("u1", made.keys, PW)).proof).toBe(made.keys.proof);
    expect((await unlockWithRecovery("u1", made.keys, made.recoveryKey)).proof).toBe(made.keys.proof);
  });

  it("returns the record shape with fresh salts, IVs and a grouped recovery key", async () => {
    const again = await make();
    expect(made.keys).toMatchObject({ vaultId: "v1", formatVersion: 1, keyEpoch: 1, iterations: 600_000 });
    expect(made.recoveryKey).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(Buffer.from(made.keys.masterSalt, "base64url")).toHaveLength(16);
    expect(Buffer.from(made.keys.recoverySalt, "base64url")).toHaveLength(16);
    expect(Buffer.from(made.keys.masterWrap.iv, "base64url")).toHaveLength(12);
    expect(Buffer.from(made.keys.recoveryWrap.iv, "base64url")).toHaveLength(12);
    expect(Buffer.from(made.keys.proof, "base64url")).toHaveLength(32);
    expect(again.recoveryKey).not.toBe(made.recoveryKey);
    expect(again.keys.proof).not.toBe(made.keys.proof);
    expect(again.keys.masterSalt).not.toBe(made.keys.masterSalt);
    expect(again.keys.masterWrap.iv).not.toBe(made.keys.masterWrap.iv);
  });

  it("gives vault keys that cannot be exported", async () => {
    for (const open of [made.open, await unlockWithPassword("u1", made.keys, PW)]) {
      expect(open.key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("raw", open.key)).rejects.toThrow();
    }
  });

  it("refuses a wrong password, another user, a changed epoch and swapped wraps", async () => {
    const k = made.keys;
    const swapped = { ...k, masterWrap: k.recoveryWrap, recoveryWrap: k.masterWrap };
    const attempts = [
      () => unlockWithPassword("u1", k, "correct horse batterz"),
      () => unlockWithPassword("u2", k, PW),
      () => unlockWithPassword("u1", { ...k, keyEpoch: 2 }, PW),
      () => unlockWithPassword("u1", { ...k, vaultId: "v2" }, PW),
      () => unlockWithPassword("u1", { ...k, iterations: 600_001 }, PW),
      () => unlockWithPassword("u1", swapped, PW),
      () => unlockWithRecovery("u2", k, made.recoveryKey),
      () => unlockWithRecovery("u1", { ...k, keyEpoch: 2 }, made.recoveryKey),
      () => unlockWithRecovery("u1", swapped, made.recoveryKey),
      () => unlockWithRecovery("u1", k, FIXED_RECOVERY),
      () => unlockWithRecovery("u1", k, "not a recovery key"),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(UnlockError);
  });

  it("refuses damaged or malformed records", async () => {
    const k = made.keys;
    const flipped = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
    const bad: KeyRecord[] = [
      { ...k, masterWrap: { ...k.masterWrap, data: flipped(k.masterWrap.data) } },
      { ...k, masterWrap: { ...k.masterWrap, iv: flipped(k.masterWrap.iv) } },
      { ...k, masterWrap: { ...k.masterWrap, data: "not base64url!" } },
      { ...k, masterWrap: { ...k.masterWrap, iv: "AAAA" } },
      { ...k, masterSalt: "" },
      { ...k, formatVersion: 2 as 1 },
    ];
    for (const record of bad) await expect(unlockWithPassword("u1", record, PW)).rejects.toThrow(UnlockError);
  });

  it("treats NFC and NFD spellings as equal and a trailing space as different", async () => {
    const nfc = "café au lait noir".normalize("NFC");
    const nfd = nfc.normalize("NFD");
    expect(nfd).not.toBe(nfc);
    const { keys } = await make(nfd);
    expect((await unlockWithPassword("u1", keys, nfc)).proof).toBe(keys.proof);
    await expect(unlockWithPassword("u1", keys, `${nfc} `)).rejects.toThrow(UnlockError);
  });

  it("refuses iterations outside 600000..2000000 before deriving", async () => {
    const derive = vi.spyOn(crypto.subtle, "deriveKey");
    for (const iterations of [1, 599_999, 2_000_001, 600_000.5, Number.NaN]) {
      await expect(unlockWithPassword("u1", { ...FIXED, iterations }, PW)).rejects.toThrow(UnlockError);
      await expect(unlockWithRecovery("u1", { ...FIXED, iterations }, FIXED_RECOVERY)).rejects.toThrow(UnlockError);
    }
    expect(derive).not.toHaveBeenCalled();
    derive.mockRestore();
  });
});

describe("recovery key", () => {
  it("accepts lowercase without hyphens and with O/I/L lookalikes", () => {
    const bytes = [...Array(20).keys()];
    const loose = FIXED_RECOVERY.toLowerCase().replaceAll("-", "");
    for (const text of [
      loose,
      loose.replaceAll("0", "o").replaceAll("1", "i"),
      FIXED_RECOVERY.replaceAll("0", "O").replaceAll("1", "L"),
      `  ${FIXED_RECOVERY.replaceAll("-", " ")}\n`,
    ]) {
      expect([...parseRecoveryKey(text)!]).toEqual(bytes);
    }
  });

  it("returns null when one character is changed, anywhere", () => {
    const chars = FIXED_RECOVERY.replaceAll("-", "");
    for (let i = 0; i < chars.length; i++) {
      expect(parseRecoveryKey(chars.slice(0, i) + other(chars[i]) + chars.slice(i + 1))).toBeNull();
    }
  });

  it("returns null for a bad length or character", () => {
    const chars = FIXED_RECOVERY.replaceAll("-", "");
    for (const text of ["", chars.slice(1), `${chars}0`, `U${chars.slice(1)}`, `!${chars.slice(1)}`]) {
      expect(parseRecoveryKey(text)).toBeNull();
    }
  });

  it("checks the checksum as SHA-256 for any bytes", () => {
    const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const bits = (b: Uint8Array) => [...b].map((x) => x.toString(2).padStart(8, "0")).join("");
    for (let seed = 0; seed < 200; seed++) {
      const secret = createHash("sha512").update(String(seed)).digest().subarray(0, 20);
      const all = bits(secret) + bits(createHash("sha256").update(secret).digest()).slice(0, 20);
      const text = all.match(/.{5}/g)!.map((g) => alphabet[parseInt(g, 2)]).join("");
      expect([...(parseRecoveryKey(text) ?? [])]).toEqual([...secret]);
    }
  });
});

describe("entries", () => {
  const entry = { name: "Netflix", password: " p@ss \"word\" \\ 🔑 " };

  it("round-trips an entry and rejects it under another item id", async () => {
    const sealed = await sealEntry(made.open, ids, entry);
    expect(await openEntry(made.open, ids, sealed)).toEqual(entry);
    for (const wrong of [{ itemId: "i2" }, { userId: "u2" }, { vaultId: "v2" }, { keyEpoch: 2 }]) {
      await expect(openEntry(made.open, { ...ids, ...wrong }, sealed)).rejects.toThrow(UnlockError);
    }
  });

  it("uses a fresh 12-byte IV for every seal", async () => {
    const a = await sealEntry(made.open, ids, entry);
    const b = await sealEntry(made.open, ids, entry);
    expect(Buffer.from(a.iv, "base64url")).toHaveLength(12);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("pads: passwords of 1 and 50 characters give equal ciphertext length", async () => {
    const short = await sealEntry(made.open, ids, { name: "Netflix", password: "a" });
    const long = await sealEntry(made.open, ids, { name: "Netflix", password: "a".repeat(50) });
    expect(short.ciphertext).toHaveLength(long.ciphertext.length);
    expect(Buffer.from(short.ciphertext, "base64url")).toHaveLength(256 + 16);
  });

  it("keeps the largest entry inside the ciphertext limit", async () => {
    // {"n":"…","p":"…"} is 15 bytes around the two values, so this is exactly 768.
    const fits = { name: "😀".repeat(100), password: "é".repeat(176) + "a" };
    expect(Buffer.byteLength(JSON.stringify({ n: fits.name, p: fits.password }))).toBe(LIMITS.plaintextBytes);
    expect(entryProblem(fits)).toBeNull();
    const sealed = await sealEntry(made.open, ids, fits);
    expect(Buffer.from(sealed.ciphertext, "base64url").length).toBeLessThanOrEqual(LIMITS.ciphertextBytes);
    expect(await openEntry(made.open, ids, sealed)).toEqual(fits);
    expect(entryProblem({ ...fits, password: `${fits.password}a` })).toBe("too-big");
  });

  it("counts name and password length in code points", () => {
    expect(entryProblem({ name: "😀".repeat(100), password: "a" })).toBeNull();
    expect(entryProblem({ name: "a".repeat(101), password: "a" })).toBe("name");
    expect(entryProblem({ name: "", password: "a" })).toBe("name");
    expect(entryProblem({ name: "a", password: "a".repeat(200) })).toBeNull();
    expect(entryProblem({ name: "a", password: "a".repeat(201) })).toBe("password");
    expect(entryProblem({ name: "a", password: "" })).toBe("password");
    // Lone surrogates would be saved as U+FFFD, silently changing what was typed.
    expect(entryProblem({ name: "a\uD800b", password: "a" })).toBe("name");
    expect(entryProblem({ name: "a", password: "pass\uDC00word" })).toBe("password");
    expect(entryProblem({ name: "😀", password: "😀" })).toBeNull();
  });

  it("reports too-big for 100 emoji as a name plus 200 emoji as a password", () => {
    expect(entryProblem({ name: "😀".repeat(100), password: "😀".repeat(200) })).toBe("too-big");
  });

  it("will not seal an entry that has a problem", async () => {
    await expect(sealEntry(made.open, ids, { name: "", password: "a" })).rejects.toThrow();
    await expect(sealEntry(made.open, ids, { name: "😀".repeat(100), password: "😀".repeat(200) })).rejects.toThrow();
  });
});

describe("masterPasswordProblem", () => {
  it("flags repeated and listed passwords as common, 11 characters as short", () => {
    expect(masterPasswordProblem("aaaaaaaaaaaa")).toBe("common");
    expect(masterPasswordProblem("Password1234")).toBe("common");
    expect(masterPasswordProblem("😀".repeat(12))).toBe("common");
    expect(masterPasswordProblem("abcdefghij1")).toBe("short");
    expect(masterPasswordProblem(PW)).toBeNull();
    // A lone surrogate cannot be used as typed (UTF-8 would turn it into U+FFFD).
    expect(masterPasswordProblem("correct horse \uD83D battery")).toBe("common");
  });

  it("refuses every listed password in any case", () => {
    for (const listed of [
      "password1234", "123456789012", "qwertyuiop12", "passwordpassword", "iloveyou1234",
      "qwerty123456", "password123!", "letmein12345", "welcome12345", "adminadmin12",
    ]) {
      expect(masterPasswordProblem(listed.toUpperCase())).toBe("common");
    }
  });

  it("counts code points after NFC and does not trim", () => {
    expect(masterPasswordProblem("😀🔑".repeat(5) + "😀")).toBe("short");
    expect(masterPasswordProblem("😀🔑".repeat(6))).toBeNull();
    expect(masterPasswordProblem("é".repeat(6).normalize("NFD") + "abcde")).toBe("short");
    expect(masterPasswordProblem("abcdefghij1 ")).toBeNull();
    expect(masterPasswordProblem("ab".repeat(64))).toBeNull();
    expect(masterPasswordProblem("ab".repeat(64) + "c")).toBe("long");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NewKeys } from "@/lib/fern/passwords/types";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), headers: vi.fn(), verifyPassword: vi.fn(), getSession: vi.fn(), takeQuota: vi.fn(),
  getPasswordVault: vi.fn(), createPasswordVault: vi.fn(), createPasswordItem: vi.fn(), updatePasswordItem: vi.fn(),
  deletePasswordItem: vi.fn(), rekeyPasswordVault: vi.fn(), issueResetGrant: vi.fn(), resetPasswordVault: vi.fn(),
}));
vi.mock("@/server/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/lib/auth", () => ({ auth: { api: { verifyPassword: mocks.verifyPassword, getSession: mocks.getSession } } }));
vi.mock("@/server/vault-quota", () => ({ takeQuota: mocks.takeQuota }));
vi.mock("@/server/passwords", () => mocks);
import * as actions from "./passwords";

const user = { id: "owner", email: "owner@fern.test", name: "Owner", image: null };
const requestHeaders = new Headers({ cookie: "session" });
const oldSession = () => ({ user, session: { createdAt: new Date(Date.now() - 3_600_000), updatedAt: new Date() } });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireUser.mockResolvedValue(user);
  mocks.headers.mockResolvedValue(requestHeaders);
  mocks.takeQuota.mockResolvedValue(true);
  mocks.getSession.mockImplementation(async () => oldSession());
  mocks.verifyPassword.mockRejectedValue(new Error("Invalid password"));
  mocks.issueResetGrant.mockResolvedValue("grant");
});

describe("password actions", () => {
  it("every action redirects when signed out and writes nothing", async () => {
    mocks.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    const calls = [
      () => actions.fetchPasswordVault(), () => actions.setupPasswords({} as NewKeys, user.id),
      () => actions.addPassword({} as Parameters<typeof actions.addPassword>[0]),
      () => actions.editPassword({} as Parameters<typeof actions.editPassword>[0]),
      () => actions.removePassword({} as Parameters<typeof actions.removePassword>[0]),
      () => actions.rekeyPasswords({} as Parameters<typeof actions.rekeyPasswords>[0]),
      () => actions.requestPasswordReset(), () => actions.resetPasswords({ grant: "grant", vaultId: "vault" }),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow("NEXT_REDIRECT");
    for (const [name, mock] of Object.entries(mocks)) {
      if (name !== "requireUser") expect(mock).not.toHaveBeenCalled();
    }
  });

  it("derives the owner from the session for every storage action", async () => {
    const keys = {} as NewKeys;
    await actions.fetchPasswordVault();
    await actions.setupPasswords(keys, user.id);
    const input = {} as Parameters<typeof actions.addPassword>[0];
    await actions.addPassword(input);
    await actions.editPassword(input as Parameters<typeof actions.editPassword>[0]);
    await actions.removePassword(input as unknown as Parameters<typeof actions.removePassword>[0]);
    await actions.rekeyPasswords(input as unknown as Parameters<typeof actions.rekeyPasswords>[0]);
    await actions.resetPasswords({ grant: "grant", vaultId: "vault" });
    expect(mocks.getPasswordVault).toHaveBeenCalledWith(user.id);
    for (const name of ["createPasswordVault", "createPasswordItem", "updatePasswordItem", "deletePasswordItem", "rekeyPasswordVault"] as const) {
      expect(mocks[name]).toHaveBeenCalledWith(user.id, name === "createPasswordVault" ? keys : input);
    }
    expect(mocks.resetPasswordVault).toHaveBeenCalledWith(user.id, { grant: "grant", vaultId: "vault" });
  });

  it("names the signed-in account on every load, with or without a vault", async () => {
    mocks.getPasswordVault.mockResolvedValue(null);
    expect(await actions.fetchPasswordVault()).toEqual({ userId: user.id, vault: null, items: [] });
    const stored = { vault: { vaultId: "v" }, items: [{ id: "i" }] };
    mocks.getPasswordVault.mockResolvedValue(stored);
    expect(await actions.fetchPasswordVault()).toEqual({ userId: user.id, ...stored });
  });

  it("refuses setup with keys made for another account", async () => {
    expect(await actions.setupPasswords({} as NewKeys, "someone-else")).toBe("stale");
    expect(mocks.createPasswordVault).not.toHaveBeenCalled();
  });

  it("grants a reset after the right Fern password", async () => {
    mocks.verifyPassword.mockResolvedValue({ status: true });
    expect(await actions.requestPasswordReset("Fern login password")).toEqual({ ok: true, grant: "grant" });
    expect(mocks.verifyPassword).toHaveBeenCalledWith({ body: { password: "Fern login password" }, headers: requestHeaders });
    expect(mocks.issueResetGrant).toHaveBeenCalledWith(user.id);
  });

  it("refuses a wrong password on an old session", async () => {
    expect(await actions.requestPasswordReset("wrong")).toEqual({ ok: false, reason: "reauth" });
    expect(mocks.issueResetGrant).not.toHaveBeenCalled();
  });

  it("grants a reset for a session created 1 minute ago with no password", async () => {
    mocks.getSession.mockResolvedValue({ user, session: { createdAt: new Date(Date.now() - 60_000) } });
    expect(await actions.requestPasswordReset()).toEqual({ ok: true, grant: "grant" });
    expect(mocks.verifyPassword).not.toHaveBeenCalled();
  });

  it("refuses a 1-hour-old session that was just refreshed", async () => {
    expect(await actions.requestPasswordReset()).toEqual({ ok: false, reason: "reauth" });
    expect(mocks.issueResetGrant).not.toHaveBeenCalled();
  });

  it("rejects missing, future, invalid or other-user fresh sessions", async () => {
    for (const session of [null, { user, session: { createdAt: new Date(Date.now() + 60_000) } },
      { user, session: { createdAt: "bad date" } },
      { user: { id: "other" }, session: { createdAt: new Date() } }]) {
      mocks.getSession.mockResolvedValue(session);
      expect(await actions.requestPasswordReset()).toEqual({ ok: false, reason: "reauth" });
    }
    expect(mocks.issueResetGrant).not.toHaveBeenCalled();
  });

  it("limits the sixth attempt in 15 minutes before verifying credentials", async () => {
    mocks.takeQuota.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    for (let i = 0; i < 5; i++) await actions.requestPasswordReset("wrong");
    expect(await actions.requestPasswordReset("wrong")).toEqual({ ok: false, reason: "limited" });
    expect(mocks.takeQuota).toHaveBeenCalledWith(user.id, "pwreset");
    expect(mocks.verifyPassword).toHaveBeenCalledTimes(5);
  });

  it("does not trust a false verification result", async () => {
    mocks.verifyPassword.mockResolvedValue({ status: false });
    expect(await actions.requestPasswordReset("wrong")).toEqual({ ok: false, reason: "reauth" });
  });

  it("returns missing after successful reauthentication when there is no vault", async () => {
    mocks.verifyPassword.mockResolvedValue({ status: true });
    mocks.issueResetGrant.mockResolvedValue(null);
    expect(await actions.requestPasswordReset("right")).toEqual({ ok: false, reason: "missing" });
  });
});

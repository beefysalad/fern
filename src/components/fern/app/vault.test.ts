import { describe, expect, it, vi } from "vitest";

vi.mock("../hooks/vault", () => ({ useVault: vi.fn() }));
vi.mock("../store", () => ({ useFern: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: vi.fn() } }));
vi.mock("./vault-add", () => ({ VaultAdd: vi.fn() }));
vi.mock("./vault-edit", () => ({ VaultEdit: vi.fn(), isCoarsePointer: vi.fn() }));
vi.mock("../intro/page-intro", () => ({ PageIntro: vi.fn() }));

import { episodeLinkOffer, focusCardControl } from "./vault";

describe("episode watch-link offers", () => {
  it("uses the current default URL, including a link added since the episode request began", () => {
    expect(episodeLinkOffer(null, "https://watch.example/new", false)).toEqual({
      offered: true, initial: "https://watch.example/new",
    });
    expect(episodeLinkOffer(null, null, false)).toBeNull();
  });

  it("does not open behind the edit sheet or disturb a manual editor", () => {
    expect(episodeLinkOffer(null, "https://watch.example/new", true)).toBeNull();
    const manual = { offered: false, initial: "https://watch.example/old" };
    expect(episodeLinkOffer(manual, "https://watch.example/new", false)).toBe(manual);
    expect(episodeLinkOffer(manual, "https://watch.example/new", true)).toBe(manual);
  });
});

describe("card focus restoration", () => {
  function setup() {
    const body = {};
    const ownerDocument = { body, activeElement: body as object | null, querySelector: vi.fn<() => object | null>(() => null) };
    const element = { ownerDocument, isConnected: true, focus: vi.fn() };
    const control = element as unknown as HTMLInputElement;
    return { body, ownerDocument, element, control };
  }

  it("rechecks whether a portal sheet has opened when a delayed focus runs", () => {
    const { ownerDocument, element, control } = setup();
    const delayed = () => focusCardControl(control);
    ownerDocument.querySelector.mockReturnValue({});
    delayed();
    expect(ownerDocument.querySelector).toHaveBeenCalledWith('.vault-sheet[role="dialog"]');
    expect(element.focus).not.toHaveBeenCalled();
    ownerDocument.querySelector.mockReturnValue(null);
    delayed();
    expect(element.focus).toHaveBeenCalledOnce();
  });

  it("restores focus after failure only when the control is still mounted and no other element or sheet took focus", () => {
    const { body, ownerDocument, element, control } = setup();
    focusCardControl(control, true);
    ownerDocument.activeElement = {};
    focusCardControl(control, true);
    ownerDocument.activeElement = body;
    ownerDocument.querySelector.mockReturnValue({});
    focusCardControl(control, true);
    ownerDocument.querySelector.mockReturnValue(null);
    element.isConnected = false;
    focusCardControl(control, true);
    expect(element.focus).toHaveBeenCalledOnce();
  });
});

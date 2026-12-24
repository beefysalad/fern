/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the DOM, as there is no DOM library here. */
// For tests: enough of a page for React to draw in. Import it before anything that loads react-dom.
class FakeNode {
  [name: string]: any;
  childNodes: any[] = [];
  nodeType = 1;
  style = { setProperty() {} };
  parentNode: any = null;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  constructor(public nodeName: string) { this.tagName = nodeName; }
  get ownerDocument() { return (globalThis as any).document; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { const all = this.parentNode?.childNodes ?? []; return all[all.indexOf(this) + 1] ?? null; }
  appendChild(child: any) { child.parentNode?.removeChild(child); this.childNodes.push(child); child.parentNode = this; return child; }
  insertBefore(child: any, before: any) { child.parentNode?.removeChild(child); this.childNodes.splice(this.childNodes.indexOf(before), 0, child); child.parentNode = this; return child; }
  removeChild(child: any) { this.childNodes = this.childNodes.filter((c) => c !== child); child.parentNode = null; return child; }
  setAttribute() {}
  removeAttribute() {}
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  contains() { return false; }
}
const g = globalThis as any;
const text = (value: string) => Object.assign(new FakeNode("#text"), { nodeType: 3, nodeValue: value });
const doc: any = Object.assign(new FakeNode("#document"), {
  nodeType: 9, visibilityState: "visible", activeElement: null, documentElement: new FakeNode("HTML"), body: new FakeNode("BODY"),
  createElement: (tag: string) => new FakeNode(tag.toUpperCase()), createElementNS: (_ns: string, tag: string) => new FakeNode(tag), createTextNode: text, createComment: text,
});
Object.defineProperty(doc, "ownerDocument", { value: null });
const stored = new Map<string, string>();
Object.assign(g, {
  document: doc, window: g, HTMLIFrameElement: class {}, addEventListener: () => {}, removeEventListener: () => {}, getSelection: () => null,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  localStorage: {
    get length() { return stored.size; }, key: (i: number) => [...stored.keys()][i] ?? null, getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k),
  },
});

/** The drawn elements, top to bottom, with the props React gave them last. */
export function drawn(box: any): { node: any; tag: string; props: any }[] {
  const key = Object.keys(box).find((k) => k.startsWith("__reactProps"));
  return [...(key ? [{ node: box, tag: box.nodeName, props: box[key] }] : []), ...box.childNodes.flatMap(drawn)];
}

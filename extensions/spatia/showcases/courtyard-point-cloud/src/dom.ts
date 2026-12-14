/** The showcase owns this markup; fail clearly if its template and code diverge. */
export function element<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const result = root.querySelector<T>(selector);
  if (!result) throw new Error(`Missing showcase element: ${selector}`);
  return result;
}

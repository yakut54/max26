import type { Message } from "../passenger/passenger.ts";

type Links = NonNullable<Message["links"]>;
export const changedLinks = "Ссылки в черновике отличаются от исходного поста.";

export function readLinks(nodes: Element[]): Links {
  return nodes.filter(node => (node as HTMLAnchorElement).protocol !== "tel:").map(node => ({
    text: node.textContent?.trim() ?? "",
    href: (node as HTMLAnchorElement).href,
  }));
}

export function sameLinks(expected: Links, actual: Links) {
  return expected.length === actual.length && expected.every((link, index) =>
    link.text === actual[index].text && link.href === actual[index].href);
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function linkedHtml(text: string, links: Links) {
  let html = "";
  let offset = 0;
  const starts = links.map(link => {
    const start = text.indexOf(link.text, offset);
    if (!link.text || start < 0 || !/^https?:\/\//iu.test(link.href))
      throw Error("Проверьте ссылку в исходном посте.");
    offset = start + link.text.length;
    return start;
  });
  offset = text.length;
  for (let i = links.length - 1; i >= 0; i--) {
    const label = links[i].text;
    if (text.lastIndexOf(label, offset - label.length) !== starts[i])
      throw Error("Не удалось определить положение ссылки в исходном посте.");
    offset = starts[i];
  }
  offset = 0;
  for (const [index, link] of links.entries()) {
    const start = starts[index];
    html += escapeHtml(text.slice(offset, start));
    html += '<a href="' + escapeHtml(link.href) + '">' + escapeHtml(link.text) + "</a>";
    offset = start + link.text.length;
  }
  return (html + escapeHtml(text.slice(offset))).replaceAll("\n", "<br>");
}

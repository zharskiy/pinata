interface XmlElement {
  name: string;
  children: XmlElement[];
  text: string;
}

const XML_TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w.:-]*)\s*>|<([A-Za-z_][\w.:-]*)(?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*(\/?)>|([^<]+)/g;

const XML_ENTITY = /&(lt|gt|amp|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);/g;

const MAX_CODE_POINT = 0x10ffff;

const NAMED_ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const decodeEntities = (text: string) =>
  text.replace(XML_ENTITY, (_, entity: string) => {
    if (!entity.startsWith("#")) {
      return NAMED_ENTITIES[entity] ?? "";
    }

    const code = entity.startsWith("#x") ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));

    return code <= MAX_CODE_POINT ? String.fromCodePoint(code) : "";
  });

const xmlStep = (stack: XmlElement[] | undefined, token: RegExpMatchArray) => {
  const top = stack?.at(-1);

  if (stack === undefined || top === undefined) {
    return undefined;
  }

  const [, cdata, closing, opening, selfClosing, text] = token;

  if (opening !== undefined) {
    const element = { name: opening, children: [], text: "" };

    top.children.push(element);

    return selfClosing === "/" ? stack : [...stack, element];
  }

  if (closing !== undefined) {
    return closing === top.name ? stack.slice(0, -1) : undefined;
  }

  const content = cdata ?? (text === undefined ? undefined : decodeEntities(text));

  top.text += content ?? "";

  return stack;
};

const parseXml = (text: string) => {
  const root: XmlElement = { name: "", children: [], text: "" };
  const stack = [...text.matchAll(XML_TOKEN)].reduce<XmlElement[] | undefined>(xmlStep, [root]);

  return stack?.length === 1 ? root : undefined;
};

const childrenOf = (element: XmlElement | undefined, name: string) =>
  element?.children.filter((child) => child.name === name) ?? [];

const childText = (element: XmlElement, name: string) => {
  const value = childrenOf(element, name)[0]?.text.trim();

  return value === undefined || value === "" ? undefined : value;
};

const nested = (elements: XmlElement[], path: string[]): XmlElement[] =>
  path.reduce((level, name) => level.flatMap((element) => childrenOf(element, name)), elements);

const HEADER_KEY = /^(.+)\/httpHeaders\/(.+)$/;

const headerValue = (server: XmlElement, name: string) =>
  nested([server], ["configuration", "httpHeaders", "property"])
    .filter((property) => childText(property, "name") === name)
    .map((property) => childText(property, "value"))
    .find((value) => value !== undefined);

export const mavenServerSecret = (text: string, key: string) => {
  const settings = childrenOf(parseXml(text), "settings");

  if (settings.length !== 1) {
    return undefined;
  }

  const header = HEADER_KEY.exec(key);
  const id = header?.[1] ?? key;
  const server = nested(settings, ["servers", "server"]).find((element) => childText(element, "id") === id);

  if (server === undefined) {
    return undefined;
  }

  return header === null ? childText(server, "password") : headerValue(server, header[2] ?? "");
};

/**
 * Reads a DTD: a port of the part of expat's `doProlog` that acts on each token's role.
 *
 * The grammar in `roles.ts` says what a token is; this says what to do about it — record an entity, build a
 * content model and report it, follow a parameter entity into its replacement text, hand an external entity to
 * whoever can fetch it. One processor reads one entity: a document's doctype declaration, or an external subset.
 * What it learns goes into the {@link Dtd} it shares with the other processors of the same document.
 */
import { type ContentModel, type Dtd, type Entity, type Scaffold, buildModel, model } from "./dtd.js";
import { type ExpatError, expatErrorAt } from "./errors.js";
import { PREDEFINED, attributeValueTok, badPublicIdChar, charRef, entityValueTok, normalizePublicId, parseTextDecl } from "./literals.js";
import { type Tok, ignoreSectionTok, prologTok } from "./prolog-tok.js";
import { type Handler, PrologState, type Role } from "./roles.js";

/** The parser a processor works for: where the DTD is kept and who is told about what it declares. */
export interface DtdHost {
  /** The declarations so far. */
  readonly dtd: Dtd;
  /** True for a parser created to read an external entity, false for a document's own. */
  readonly isParamEntity: boolean;
  /** Whether anyone wants element declarations; content models are only built when someone does. */
  wantsElementDecl(): boolean;
  /** Report an element's content model. */
  elementDecl(name: string, content: ContentModel): void;
  /** Report one attribute of an `<!ATTLIST>`. */
  attlistDecl(element: string, attribute: string, type: string, value: string | null, required: boolean): void;
  /** Report an entity. */
  entityDecl(name: string, isParameter: boolean, value: string | null, systemId: string | null, publicId: string | null, notation: string | null): void;
  /** Report the text declaration an external entity began with. */
  xmlDecl(version: string | null, encoding: string | null, standalone: number): void;
  /** Whether anyone can fetch an external entity. */
  hasExternalEntityRef(): boolean;
  /** Fetch and parse an external entity. A false answer is an error. */
  externalEntityRef(systemId: string | null, publicId: string | null): boolean;
}

/** Thrown when a document ends inside its doctype declaration, which is only an error once no more of it is coming. */
export class Incomplete extends Error {
  /**
   * @param reason - Expat's wording: `unclosed token` inside a token, `no element found` between two.
   * @param index - The character to blame.
   */
  constructor(readonly reason: string, readonly index: number) {
    super(reason);
  }
}

const QUANT: Partial<Record<Role, number>> = {
  contentElement: model.XML_CQUANT_NONE, contentElementOpt: model.XML_CQUANT_OPT, contentElementRep: model.XML_CQUANT_REP,
  contentElementPlus: model.XML_CQUANT_PLUS, groupClose: model.XML_CQUANT_NONE, groupCloseOpt: model.XML_CQUANT_OPT,
  groupCloseRep: model.XML_CQUANT_REP, groupClosePlus: model.XML_CQUANT_PLUS,
};

/**
 * The text a token is known by: a name, or a keyword without the punctuation that marks it.
 *
 * @param tok - The token. @param s - The text. @param start - Where it starts. @param next - Where it ends.
 * @returns The word the grammar and the declarations use.
 */
function wordOf(tok: Tok, s: string, start: number, next: number): string {
  if (tok === "declOpen") return s.slice(start + 2, next);
  if (tok === "poundName") return s.slice(start + 1, next);
  if (tok === "nameQuestion" || tok === "nameAsterisk" || tok === "namePlus") return s.slice(start, next - 1);
  return s.slice(start, next);
}

/** Reads one entity of a DTD. */
export class PrologProcessor {
  private readonly state: PrologState;
  private readonly dtd: Dtd;
  /** How many internal parameter entities are open. */
  private depth = 0;
  /** Where, in this processor's own text, the outermost open entity was referred to. */
  private rootAt = 0;
  /** Where the literal being stored starts, which is where expat blames a problem found inside an entity in it. */
  private literalAt = 0;
  private pool = "";
  private declEntity: Entity | null = null;
  private declIsParam = false;
  private declElement = "";
  private declAttribute = "";
  private declCdata = false;
  private declIsId = false;
  private declType: string | null = null;
  private modelName = "";
  private inEldecl = false;
  private modelRoot: Scaffold | null = null;
  private readonly modelStack: Scaffold[] = [];
  private readonly groupConnector: string[] = [];
  private doctypeSysid: string | null = null;
  private doctypePubid: string | null = null;

  /**
   * @param host - The parser this reads for.
   * @param text - The entity's text: a whole document, or a whole external entity.
   * @param documentEntity - True when `text` is a document and the reading starts inside its doctype declaration.
   */
  constructor(private readonly host: DtdHost, private readonly text: string, documentEntity: boolean) {
    const start: Handler = documentEntity ? "doctype0" : "externalSubset0";
    this.state = new PrologState(documentEntity, start);
    this.dtd = host.dtd;
  }

  /**
   * Read from a place in the text.
   *
   * @param from - Just after `<!DOCTYPE` for a document; 0 for an external entity.
   * @returns Where the reading stopped: just after the declaration's `>`, or the end of the entity.
   * @throws {@link ExpatError} for a DTD that is not well-formed.
   * @throws {@link Incomplete} when a document ends inside its declaration.
   */
  run(from: number): number {
    // Expat looks at an external entity's first token before it starts reading in earnest, and if that is not a
    // token at all it says so without saying where: the position it reports is the start of the entity.
    if (!this.state.documentEntity && prologTok(this.text, from, this.text.length).tok === "invalid") throw this.error("not well-formed (invalid token)", from);
    return this.process(this.text, from, this.text.length, null);
  }

  /** The error for a place in the text being read, which inside an entity is the place the entity was referred to. */
  private error(reason: string, index: number): ExpatError {
    return expatErrorAt(reason, this.text, this.depth > 0 ? this.rootAt : index);
  }

  /**
   * Read tokens until the text, or the declaration, ends.
   *
   * @param s - The text. @param ptr - Where to start. @param end - Where it ends.
   * @param betweenDecl - Null for the entity itself; for a parameter entity's replacement text, whether the
   *   reference stood between declarations, which obliges the text to hold whole declarations.
   * @returns Where the reading stopped.
   */
  private process(s: string, ptr: number, end: number, betweenDecl: boolean | null): number {
    const dtd = this.dtd;
    for (;;) {
      const start = ptr;
      const { tok, next } = prologTok(s, ptr, end);
      if (tok === "invalid") throw this.error("not well-formed (invalid token)", next);
      if (tok === "partial") {
        if (this.state.documentEntity && this.depth === 0) throw new Incomplete("unclosed token", start);
        throw this.error("unclosed token", start);
      }
      if (tok === "none") {
        if (betweenDecl === false) return end;
        if (this.host.isParamEntity || betweenDecl === true) {
          if (this.state.tokenRole("none", "") === "error") throw this.error("incomplete markup in parameter entity", start);
          return end;
        }
        throw new Incomplete("no element found", end);
      }
      const word = wordOf(tok, s, start, next);
      const role = this.state.tokenRole(tok, word);
      const level = this.state.level;
      switch (role) {
        case "error":
          if (tok === "paramEntityRef") throw this.error("illegal parameter entity reference", start);
          if (tok === "xmlDecl") throw this.error("XML or text declaration not at start of entity", start);
          throw this.error("syntax error", start);
        case "textDecl": {
          const decl = parseTextDecl(s, start + 5, next - 2);
          if ("bad" in decl) throw this.error("text declaration not well-formed", decl.bad);
          this.host.xmlDecl(decl.version, decl.encoding, -1);
          break;
        }
        case "doctypePublicId": case "entityPublicId": case "notationPublicId": {
          const bad = badPublicIdChar(s, start + 1, next - 1);
          if (bad !== -1) throw this.error("illegal character(s) in public id", bad);
          const id = normalizePublicId(s.slice(start + 1, next - 1));
          if (role === "doctypePublicId") { dtd.hasParamEntityRefs = true; this.doctypePubid = id; }
          else if (role === "entityPublicId" && dtd.keepProcessing && this.declEntity !== null) this.declEntity.publicId = id;
          break;
        }
        case "doctypeSystemId":
          dtd.hasParamEntityRefs = true;
          this.doctypeSysid = s.slice(start + 1, next - 1);
          break;
        case "doctypeClose":
          if (this.doctypeSysid !== null) {
            dtd.hasParamEntityRefs = true;
            if (this.host.hasExternalEntityRef()) {
              dtd.paramEntityRead = false;
              if (!this.host.externalEntityRef(this.doctypeSysid, this.doctypePubid)) throw this.error("error in processing external entity reference", start);
            }
          }
          return next;
        case "generalEntityName": case "paramEntityName": {
          const param = role === "paramEntityName";
          const table = param ? dtd.params : dtd.general;
          this.declIsParam = param;
          this.declEntity = null;
          // The first declaration of a name is the one that counts, and the five built-in entities cannot be redeclared.
          if ((param || !Object.hasOwn(PREDEFINED, word)) && dtd.keepProcessing && !table.has(word)) {
            this.declEntity = { name: word, text: null, systemId: null, publicId: null, notation: null, open: false, internal: !this.host.isParamEntity && this.depth === 0 };
            table.set(word, this.declEntity);
          }
          break;
        }
        case "entityValue":
          if (dtd.keepProcessing) {
            this.pool = "";
            this.literalAt = start;
            let failure: unknown = null;
            try {
              this.storeEntityValue(s, start + 1, next - 1, false);
            } catch (e) {
              failure = e;
            }
            const entity = this.declEntity;
            if (entity !== null) {
              entity.text = this.pool;
              if (!this.declIsParam) dtd.entities.set(entity.name, entity.text);
              this.host.entityDecl(entity.name, this.declIsParam, entity.text, null, null, null);
            }
            if (failure !== null) throw failure;
          }
          break;
        case "entitySystemId":
          if (dtd.keepProcessing && this.declEntity !== null) this.declEntity.systemId = s.slice(start + 1, next - 1);
          break;
        case "entityComplete": case "entityNotationName": {
          const entity = this.declEntity;
          if (dtd.keepProcessing && entity !== null) {
            if (role === "entityNotationName") entity.notation = word;
            if (!this.declIsParam) dtd.entities.set(entity.name, null);
            this.host.entityDecl(entity.name, this.declIsParam, null, entity.systemId, entity.publicId, entity.notation);
          }
          break;
        }
        case "attlistElementName": this.declElement = word; break;
        case "attributeName":
          this.declAttribute = word;
          this.declCdata = false;
          this.declIsId = false;
          this.declType = null;
          break;
        case "attributeType":
          this.declType = word;
          this.declCdata = word === "CDATA";
          this.declIsId = word === "ID";
          break;
        case "attributeEnumValue": case "attributeNotationValue":
          if (dtd.keepProcessing) {
            const prefix = this.declType !== null ? "|" : role === "attributeNotationValue" ? "NOTATION(" : "(";
            this.declType = (this.declType ?? "") + prefix + word;
          }
          break;
        case "impliedAttributeValue": case "requiredAttributeValue":
          if (dtd.keepProcessing) {
            this.defineAttribute(null, this.declIsId);
            this.reportAttribute(null, role === "requiredAttributeValue");
          }
          break;
        case "defaultAttributeValue": case "fixedAttributeValue":
          if (dtd.keepProcessing) {
            this.pool = "";
            this.literalAt = start;
            this.appendAttributeValue(s, start + 1, next - 1, this.declCdata, false);
            if (!this.declCdata && this.pool.endsWith(" ")) this.pool = this.pool.slice(0, -1);
            const value = this.pool;
            this.defineAttribute(value, false);
            this.reportAttribute(value, role === "fixedAttributeValue");
          }
          break;
        case "elementName":
          if (this.host.wantsElementDecl()) {
            this.modelName = word;
            this.modelRoot = null;
            this.modelStack.length = 0;
            this.inEldecl = true;
          }
          break;
        case "contentAny": case "contentEmpty":
          if (this.inEldecl) {
            this.inEldecl = false;
            this.host.elementDecl(this.modelName, [role === "contentAny" ? model.XML_CTYPE_ANY : model.XML_CTYPE_EMPTY, model.XML_CQUANT_NONE, null, []]);
          }
          break;
        case "contentPcdata":
          if (this.inEldecl) this.modelStack.at(-1)!.type = model.XML_CTYPE_MIXED;
          break;
        case "groupOpen":
          this.groupConnector[level] = "";
          if (this.inEldecl) {
            const part: Scaffold = { type: model.XML_CTYPE_SEQ, quant: model.XML_CQUANT_NONE, name: null, children: [] };
            const parent = this.modelStack.at(-1);
            if (parent === undefined) this.modelRoot = part;
            else parent.children.push(part);
            this.modelStack.push(part);
          }
          break;
        case "groupSequence":
          if (this.groupConnector[level] === "|") throw this.error("syntax error", start);
          this.groupConnector[level] = ",";
          break;
        case "groupChoice": {
          if (this.groupConnector[level] === ",") throw this.error("syntax error", start);
          const group = this.modelStack.at(-1);
          if (this.inEldecl && !this.groupConnector[level] && group !== undefined && group.type !== model.XML_CTYPE_MIXED) group.type = model.XML_CTYPE_CHOICE;
          this.groupConnector[level] = "|";
          break;
        }
        case "contentElement": case "contentElementOpt": case "contentElementRep": case "contentElementPlus":
          if (this.inEldecl) this.modelStack.at(-1)!.children.push({ type: model.XML_CTYPE_NAME, quant: QUANT[role]!, name: word, children: [] });
          break;
        case "groupClose": case "groupCloseOpt": case "groupCloseRep": case "groupClosePlus":
          if (this.inEldecl) {
            this.modelStack.pop()!.quant = QUANT[role]!;
            if (this.modelStack.length === 0) {
              this.inEldecl = false;
              this.host.elementDecl(this.modelName, buildModel(this.modelRoot!));
            }
          }
          break;
        case "paramEntityRef": case "innerParamEntityRef":
          this.paramEntityRef(s.slice(start + 1, next - 1), role === "paramEntityRef", start);
          break;
        case "ignoreSect": {
          const section = ignoreSectionTok(s, next, end);
          if (section.tok === "invalid") throw this.error("not well-formed (invalid token)", section.next);
          if (section.tok === "partial") throw this.error("syntax error", next);
          ptr = section.next;
          continue;
        }
        default: break;
      }
      ptr = next;
    }
  }

  /**
   * Follow a parameter entity reference: into its replacement text if it has one, out to whoever fetches
   * external entities if it does not.
   *
   * @param name - The entity. @param betweenDecl - Whether the reference stood between declarations.
   * @param at - Where the reference is.
   */
  private paramEntityRef(name: string, betweenDecl: boolean, at: number): void {
    const dtd = this.dtd;
    dtd.hasParamEntityRefs = true;
    const entity = dtd.params.get(name);
    // Only a standalone document's own subset is in a position to know that an entity was never declared.
    if (this.state.documentEntity && dtd.standalone && this.depth === 0) {
      if (entity === undefined) throw this.error("undefined entity", at);
      if (!entity.internal) throw this.error("entity declared in parameter entity", at);
    } else if (entity === undefined) {
      dtd.keepProcessing = dtd.standalone;
      return;
    }
    if (entity.open) throw this.error("recursive entity reference", at);
    if (entity.text !== null) {
      entity.open = true;
      if (this.depth === 0) this.rootAt = at;
      this.depth++;
      this.process(entity.text, 0, entity.text.length, betweenDecl);
      this.depth--;
      entity.open = false;
      return;
    }
    this.external(entity, at);
  }

  /** Have an external parameter entity fetched and read, or note that it could not be. */
  private external(entity: Entity, at: number): void {
    const dtd = this.dtd;
    if (!this.host.hasExternalEntityRef()) {
      dtd.keepProcessing = dtd.standalone;
      return;
    }
    dtd.paramEntityRead = false;
    entity.open = true;
    const handled = this.host.externalEntityRef(entity.systemId, entity.publicId);
    entity.open = false;
    if (!handled) throw this.error("error in processing external entity reference", at);
    if (!dtd.paramEntityRead) dtd.keepProcessing = dtd.standalone;
  }

  /** Record the attribute being declared, unless a default for it is already on record. */
  private defineAttribute(value: string | null, isId: boolean): void {
    let list = this.dtd.attlists.get(this.declElement);
    if (list === undefined) this.dtd.attlists.set(this.declElement, (list = []));
    if ((value !== null || isId) && list.some((d) => d.name === this.declAttribute)) return;
    list.push({ name: this.declAttribute, cdata: this.declCdata, value });
  }

  /** Tell the host about the attribute being declared, with its type written as expat writes it. */
  private reportAttribute(value: string | null, flag: boolean): void {
    let type = this.declType;
    if (type === null) return;
    if (type.startsWith("(") || type.startsWith("NOTATION(")) type += ")";
    this.host.attlistDecl(this.declElement, this.declAttribute, type, value, flag);
  }

  /**
   * Add an entity's value to the pool: character references resolved, parameter entities included, references
   * to general entities left as written.
   *
   * @param s - The text. @param ptr - Where the value starts. @param end - Where it ends.
   * @param nested - Whether this is the replacement text of a parameter entity the value referred to.
   */
  private storeEntityValue(s: string, ptr: number, end: number, nested: boolean): void {
    const dtd = this.dtd;
    const inEntity = nested || this.depth > 0;
    const at = (index: number) => (inEntity ? this.literalAt : index);
    for (;;) {
      const { tok, next } = entityValueTok(s, ptr, end);
      switch (tok) {
        case "none": return;
        case "paramEntityRef": {
          // In a document's own subset a parameter entity may not be referred to inside a declaration at all.
          if (!this.host.isParamEntity && !inEntity) throw this.error("illegal parameter entity reference", ptr);
          const entity = dtd.params.get(s.slice(ptr + 1, next - 1));
          if (entity === undefined) {
            // The reference contributes nothing, and nothing declared after it can be relied on.
            dtd.keepProcessing = dtd.standalone;
            break;
          }
          if (entity.open || entity === this.declEntity) throw this.error("recursive entity reference", at(ptr));
          if (entity.text === null) this.external(entity, at(ptr));
          else {
            entity.open = true;
            this.storeEntityValue(entity.text, 0, entity.text.length, true);
            entity.open = false;
          }
          break;
        }
        case "entityRef": case "dataChars": this.pool += s.slice(ptr, next); break;
        case "trailingCr": case "dataNewline": this.pool += "\n"; break;
        case "charRef": {
          const c = charRef(s.slice(ptr, next));
          if (c === null) throw this.error("reference to invalid character number", at(ptr));
          this.pool += c;
          break;
        }
        case "partial": throw this.error("not well-formed (invalid token)", at(ptr));
        default: throw this.error("not well-formed (invalid token)", at(next));
      }
      ptr = next;
    }
  }

  /**
   * Add an attribute's default value to the pool, normalised as an attribute value is: white space to spaces,
   * references followed, and for a type other than CDATA no doubled or leading space.
   *
   * @param s - The text. @param ptr - Where the value starts. @param end - Where it ends.
   * @param cdata - Whether the attribute's type is CDATA. @param nested - Whether this is an entity's text.
   */
  private appendAttributeValue(s: string, ptr: number, end: number, cdata: boolean, nested: boolean): void {
    const dtd = this.dtd;
    const at = (index: number) => (nested || this.depth > 0 ? this.literalAt : index);
    const squeezed = () => !cdata && (this.pool === "" || this.pool.endsWith(" "));
    for (;;) {
      const { tok, next } = attributeValueTok(s, ptr, end);
      switch (tok) {
        case "none": return;
        case "invalid": throw this.error("not well-formed (invalid token)", at(next));
        case "partial": throw this.error("not well-formed (invalid token)", at(ptr));
        case "charRef": {
          const c = charRef(s.slice(ptr, next));
          if (c === null) throw this.error("reference to invalid character number", at(ptr));
          if (!(c === " " && squeezed())) this.pool += c;
          break;
        }
        case "dataChars": this.pool += s.slice(ptr, next); break;
        case "trailingCr": case "attributeValueS": case "dataNewline":
          if (!squeezed()) this.pool += " ";
          break;
        default: {
          const name = s.slice(ptr + 1, next - 1);
          if (Object.hasOwn(PREDEFINED, name)) { this.pool += PREDEFINED[name]!; break; }
          const entity = dtd.general.get(name);
          const mustBeDeclared = this.state.documentEntity && (dtd.standalone ? this.depth === 0 : !dtd.hasParamEntityRefs);
          if (mustBeDeclared) {
            if (entity === undefined) throw this.error("undefined entity", this.literalAt);
            if (!entity.internal) throw this.error("entity declared in parameter entity", this.literalAt);
          } else if (entity === undefined) break;
          if (entity.open) throw this.error("recursive entity reference", at(ptr));
          if (entity.notation !== null) throw this.error("reference to binary entity", at(ptr));
          if (entity.text === null) throw this.error("reference to external entity in attribute", at(ptr));
          entity.open = true;
          this.appendAttributeValue(entity.text, 0, entity.text.length, cdata, true);
          entity.open = false;
        }
      }
      ptr = next;
    }
  }
}
